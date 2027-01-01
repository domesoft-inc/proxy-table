//! Card pictures at the size they are shown. Pictures made for printing are megabytes each; here the
//! shell makes the two small copies the window shows, keeps them in the app's cache folder, and hands
//! them to the window as ordinary picture addresses, so that the page never holds or decodes an
//! original. The page names a picture inside the card folder and is given names of copies; it cannot
//! ask for a file by address. When anything here fails the page does the work itself
//! (`packages/client/src/data/shrinkImage.ts`, whose sizes and rules these are).

use std::{
  collections::HashMap,
  fs,
  io::{BufReader, Cursor, Read},
  path::{Component, Path, PathBuf, Prefix},
  sync::{
    Arc, Mutex,
    atomic::{AtomicU64, Ordering},
  },
  time::{Duration, SystemTime, UNIX_EPOCH},
};

use fast_image_resize::{FilterType, ResizeAlg, ResizeOptions, Resizer};
use image::{
  DynamicImage, ExtendedColorType, ImageDecoder, ImageEncoder, ImageFormat, ImageReader, Limits,
  codecs::{jpeg::JpegEncoder, webp::WebPEncoder},
  metadata::Orientation,
};
use serde::Serialize;
use sha2::{Digest, Sha256};
use tauri::{
  AppHandle, Manager, Runtime, State,
  http::{Response, StatusCode, header},
  plugin::TauriPlugin,
};
use tauri_plugin_fs::FsExt;
use tokio::sync::Semaphore;

/// For reading a card; `SHOWN_WIDTH` in shrinkImage.ts.
const FULL_WIDTH: u32 = 672;
/// For a card on the table; `TABLE_WIDTH` in shrinkImage.ts.
const TABLE_WIDTH: u32 = 336;
/// A larger file that is not too wide is written again, if that makes it smaller.
const REWRITE_ABOVE_BYTES: u64 = 350 * 1024;
const JPEG_QUALITY: u8 = 88;
/// Part of every copy's name: raise it when the sizes, the filter or the encoding change.
const RECIPE: &str = "1:672:336:lanczos3:jpeg88:webp-lossless";

/// Beyond these a file is not a card picture, and is refused before it is decoded.
const MAX_FILE_BYTES: u64 = 64 * 1024 * 1024;
const MAX_SIDE: u32 = 10_000;
const MAX_PIXELS: u64 = 24_000_000;
const MAX_DECODER_BYTES: u64 = 256 * 1024 * 1024;
const MAX_PROFILE_BYTES: usize = 64 * 1024;

/// How large the folder of copies may grow; the ones unused for longest go first.
const CACHE_BYTES: u64 = 512 * 1024 * 1024;
/// A copy's last use is noted in its file time, at most once in this long.
const NOTE_USE_EVERY: Duration = Duration::from_secs(24 * 60 * 60);
const AT_ONCE: usize = 3;

/// The address the copies are served at: `http://cardpic.localhost/<name>` on Windows.
const SCHEME: &str = "cardpic";

type Outcome<T> = Result<T, String>;

fn told<E: std::fmt::Display>(error: E) -> String {
  error.to_string()
}

/// The names of a picture's copies, to be asked for at `SCHEME`. Both may be the same one.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Copies {
  full: String,
  table: String,
}

/// What a name given to the page stands for.
#[derive(Clone)]
struct Known {
  root: PathBuf,
  relative: String,
  table: bool,
  /// The copy's file; none where the picture itself is small enough to be shown.
  copy: Option<PathBuf>,
}

pub struct Pictures {
  folder: PathBuf,
  budget: u64,
  /// Bytes in the folder; none until it has been looked through.
  used: Mutex<Option<u64>>,
  known: Mutex<HashMap<String, Known>>,
}

impl Pictures {
  pub fn new(folder: PathBuf, budget: u64) -> Self {
    Self { folder, budget, used: Mutex::new(None), known: Mutex::new(HashMap::new()) }
  }

  /// Makes sure the copies of a picture exist. `root` is the card folder, `relative` the picture in it.
  pub fn prepare(&self, root: &Path, relative: &str) -> Outcome<Copies> {
    let source = resolve(root, relative)?;
    // Nothing is ever written into the card folder, not even when it is the app's data folder itself.
    let above = self.folder.parent().and_then(|above| fs::canonicalize(above).ok());
    if above.is_some_and(|above| fs::canonicalize(root).is_ok_and(|root| above.starts_with(root))) {
      return Err("the copies would be kept inside the card folder".into());
    }
    let (id, size) = identity_now(&source)?;
    if size > MAX_FILE_BYTES {
      return Err("the picture's file is too large".into());
    }
    let (full, table) = (format!("{id}-{FULL_WIDTH}"), format!("{id}-{TABLE_WIDTH}"));
    let (full_file, table_file) = (self.folder.join(&full), self.folder.join(&table));
    let have = |file: &Path| fs::metadata(file).is_ok_and(|m| m.is_file() && m.len() > 0);
    let know = |name: &str, table: bool, copy: Option<&Path>| {
      let known = Known { root: root.into(), relative: relative.into(), table, copy: copy.map(Into::into) };
      self.known.lock().unwrap().insert(name.into(), known);
    };

    if have(&full_file) && have(&table_file) {
      note_use(&full_file);
      note_use(&table_file);
      know(&full, false, Some(&full_file));
      know(&table, true, Some(&table_file));
      return Ok(Copies { full, table });
    }

    let opened = Opened::open(&source)?;
    let (width, _) = opened.upright();
    // Small enough to be shown as it is, moving if it moves. A copy of a moving picture stands still.
    let as_it_is = width <= FULL_WIDTH && size <= REWRITE_ABOVE_BYTES;
    let one = width <= TABLE_WIDTH;
    let missing_full = !as_it_is && !have(&full_file);
    let missing_table = !one && !have(&table_file);
    if missing_full || missing_table {
      let picture = opened.decode()?;
      let mut made = Vec::new();
      if missing_full {
        let mut bytes = picture.copy(FULL_WIDTH)?;
        if width <= FULL_WIDTH && bytes.len() as u64 >= size {
          let own = read_up_to(&source, MAX_FILE_BYTES)?;
          // One with something after its end would be taken for a damaged copy each time it is shown.
          if intact(&own) {
            bytes = own;
          }
        }
        made.push((&full_file, bytes));
      }
      if missing_table {
        made.push((&table_file, picture.copy(TABLE_WIDTH)?));
      }
      // The name says which file the copies are of: not of one that was changed while it was read.
      if identity_now(&source)?.0 != id {
        return Err("the picture was changed just now".into());
      }
      for (file, bytes) in made {
        self.store(file, &bytes)?;
      }
    }
    // Nothing happens for one that is not there.
    note_use(&full_file);
    note_use(&table_file);
    know(&full, false, (!as_it_is).then_some(&full_file));
    if one {
      return Ok(Copies { table: full.clone(), full });
    }
    know(&table, true, Some(&table_file));
    Ok(Copies { full, table })
  }

  /// The bytes for a name `prepare` gave, if they are at hand. None: ask `remake`.
  fn ready(&self, name: &str) -> Outcome<Option<Vec<u8>>> {
    let known = self.known(name)?;
    let Some(copy) = known.copy else {
      return read_up_to(&resolve(&known.root, &known.relative)?, MAX_FILE_BYTES).map(Some);
    };
    Ok(fs::read(copy).ok().filter(|bytes| intact(bytes)))
  }

  /// For a copy that was deleted or damaged since `prepare`: makes it again. Refused when the picture has
  /// changed since: its copies have other names, which the page is given when it next asks for them.
  fn remake(&self, name: &str) -> Outcome<Vec<u8>> {
    let known = self.known(name)?;
    if let Some(copy) = &known.copy {
      let _ = fs::remove_file(copy);
    }
    let copies = self.prepare(&known.root, &known.relative)?;
    let again = if known.table { copies.table } else { copies.full };
    if again != name {
      return Err("the picture has changed".into());
    }
    self.ready(name)?.ok_or_else(|| "the copy could not be kept".into())
  }

  /// Whether a name stands for the same bytes for ever, so that the window may keep them. A copy's does. A
  /// picture shown as it is comes from the card folder each time, whatever is in the file by then.
  fn is_lasting(&self, name: &str) -> bool {
    self.known(name).is_ok_and(|known| known.copy.is_some())
  }

  fn known(&self, name: &str) -> Outcome<Known> {
    self.known.lock().unwrap().get(name).cloned().ok_or_else(|| "no such picture".into())
  }

  /// Written beside its place and then moved there, so a copy is whole or absent.
  fn store(&self, file: &Path, bytes: &[u8]) -> Outcome<()> {
    static COUNT: AtomicU64 = AtomicU64::new(0);
    fs::create_dir_all(&self.folder).map_err(told)?;
    let beside = self.folder.join(format!("{}-{}.tmp", std::process::id(), COUNT.fetch_add(1, Ordering::Relaxed)));
    if let Err(error) = fs::write(&beside, bytes).and_then(|()| fs::rename(&beside, file)) {
      let _ = fs::remove_file(&beside);
      return Err(told(error));
    }
    let mut used = self.used.lock().unwrap();
    let now = match *used {
      Some(before) => before + bytes.len() as u64,
      None => self.trim(u64::MAX, file),
    };
    *used = Some(if now > self.budget { self.trim(self.budget / 10 * 8, file) } else { now });
    Ok(())
  }

  /// Removes the copies unused for longest until `target` bytes are left; `keep` stays. Gives the bytes left.
  fn trim(&self, target: u64, keep: &Path) -> u64 {
    let hour_ago = SystemTime::now() - Duration::from_secs(60 * 60);
    let mut files = Vec::new();
    for entry in fs::read_dir(&self.folder).into_iter().flatten().flatten() {
      let Ok(about) = entry.metadata() else { continue };
      let name = entry.file_name().to_string_lossy().into_owned();
      let at = about.modified().unwrap_or(UNIX_EPOCH);
      if name.ends_with(".tmp") {
        // Left by a run that was cut off.
        if at < hour_ago {
          let _ = fs::remove_file(entry.path());
        }
      } else if about.is_file() && is_copy_name(&name) {
        files.push((at, about.len(), entry.path()));
      }
    }
    files.sort();
    let mut left: u64 = files.iter().map(|(_, bytes, _)| bytes).sum();
    for (_, bytes, file) in files {
      if left <= target {
        break;
      }
      if file != keep && fs::remove_file(&file).is_ok() {
        left -= bytes;
      }
    }
    left
  }
}

/// `<40 hex digits>-<width>`.
fn is_copy_name(name: &str) -> bool {
  name.split_once('-').is_some_and(|(id, width)| {
    id.len() == 40 && id.bytes().all(|b| b.is_ascii_hexdigit()) && [FULL_WIDTH.to_string(), TABLE_WIDTH.to_string()].contains(&width.to_string())
  })
}

fn note_use(file: &Path) {
  let now = SystemTime::now();
  let last = fs::metadata(file).and_then(|m| m.modified()).unwrap_or(now);
  if now.duration_since(last).is_ok_and(|age| age > NOTE_USE_EVERY) {
    let _ = fs::File::options().write(true).open(file).and_then(|f| f.set_modified(now));
  }
}

fn identity(source: &Path, modified: SystemTime, bytes: u64) -> String {
  let when = modified.duration_since(UNIX_EPOCH).map_or(0, |d| d.as_nanos());
  let mut hash = Sha256::new();
  hash.update(source.as_os_str().as_encoded_bytes());
  hash.update(format!("\0{when}\0{bytes}\0{RECIPE}"));
  hash.finalize().iter().take(20).map(|byte| format!("{byte:02x}")).collect()
}

/// The identity of a picture's file as it is now, and its size.
fn identity_now(source: &Path) -> Outcome<(String, u64)> {
  let about = fs::metadata(source).map_err(told)?;
  Ok((identity(source, about.modified().map_err(told)?, about.len()), about.len()))
}

/// A drive of this computer. Elsewhere than on Windows, any absolute path.
fn is_local(path: &Path) -> bool {
  match path.components().next() {
    Some(Component::Prefix(prefix)) => matches!(prefix.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_)) && path.has_root(),
    _ => cfg!(not(windows)) && path.is_absolute(),
  }
}

/// A picture's real place, which is inside `pics/CUSTOM` of the card folder or refused.
fn resolve(root: &Path, relative: &str) -> Outcome<PathBuf> {
  let parts: Vec<&str> = relative.split('/').collect();
  let in_pictures = parts.len() >= 3 && parts.len() <= 6 && parts[0].eq_ignore_ascii_case("pics") && parts[1].eq_ignore_ascii_case("custom");
  if !in_pictures || !parts.iter().all(|part| is_plain_name(part)) {
    return Err("not a picture of the card folder".into());
  }
  let ending = relative.rsplit('.').next().unwrap_or_default().to_ascii_lowercase();
  if !["jpg", "jpeg", "png", "webp"].contains(&ending.as_str()) {
    return Err("not a kind of picture that cards have".into());
  }
  // Looked at before the file system is asked: opening a network path is already a message to its server.
  if !is_local(root) {
    return Err("the card folder is not on a drive of this computer".into());
  }
  let root = fs::canonicalize(root).map_err(told)?;
  let pictures = fs::canonicalize(root.join(parts[0]).join(parts[1])).map_err(told)?;
  let file = parts[2..].iter().fold(pictures.clone(), |path, part| path.join(part));
  let file = fs::canonicalize(file).map_err(told)?;
  if !is_local(&root) || !pictures.starts_with(&root) || !file.starts_with(&pictures) {
    return Err("the picture is outside the card folder".into());
  }
  if !fs::metadata(&file).map_err(told)?.is_file() {
    return Err("not a file".into());
  }
  Ok(file)
}

/// The name of one file or folder, and nothing Windows would read as something else.
fn is_plain_name(part: &str) -> bool {
  let stem = part.split('.').next().unwrap_or_default().trim_end().to_uppercase();
  let numbered = |device: &str| stem.strip_prefix(device).is_some_and(|n| n.chars().count() == 1 && n.chars().all(|c| c.is_ascii_digit() || "¹²³".contains(c)));
  let device = ["CON", "PRN", "AUX", "NUL", "CONIN$", "CONOUT$"].contains(&stem.as_str()) || numbered("COM") || numbered("LPT");
  !part.is_empty() && !device && !part.ends_with(['.', ' ']) && !part.chars().any(|c| c.is_control() || "<>:\"/\\|?*".contains(c))
}

/// A whole file, refused when it is larger than this; it may have grown since it was looked at.
fn read_up_to(file: &Path, most: u64) -> Outcome<Vec<u8>> {
  let mut bytes = Vec::new();
  fs::File::open(file).and_then(|file| file.take(most + 1).read_to_end(&mut bytes)).map_err(told)?;
  if bytes.len() as u64 > most { Err("the picture's file is too large".into()) } else { Ok(bytes) }
}

/// A picture of which only the header has been read.
struct Opened<D> {
  decoder: D,
  orientation: Orientation,
  profile: Option<Vec<u8>>,
}

impl Opened<()> {
  fn open(source: &Path) -> Outcome<Opened<impl ImageDecoder + use<>>> {
    let file = BufReader::new(fs::File::open(source).map_err(told)?);
    // By its content: the name may say otherwise.
    let mut reader = ImageReader::new(file).with_guessed_format().map_err(told)?;
    if !matches!(reader.format(), Some(ImageFormat::Jpeg | ImageFormat::Png | ImageFormat::WebP)) {
      return Err("not a kind of picture that cards have".into());
    }
    let mut limits = Limits::default();
    limits.max_image_width = Some(MAX_SIDE);
    limits.max_image_height = Some(MAX_SIDE);
    limits.max_alloc = Some(MAX_DECODER_BYTES);
    reader.limits(limits);
    let mut decoder = reader.into_decoder().map_err(told)?;
    let (width, height) = decoder.dimensions();
    if width == 0 || height == 0 || u64::from(width) * u64::from(height) > MAX_PIXELS {
      return Err("the picture is too large".into());
    }
    // Ink colours need a colour profile to look right, which the page's own decoder has.
    if matches!(decoder.original_color_type(), ExtendedColorType::Cmyk8 | ExtendedColorType::Cmyk16) {
      return Err("the picture is in ink colours".into());
    }
    let orientation = decoder.orientation().unwrap_or(Orientation::NoTransforms);
    // Kept with the copies, for colours outside the ordinary range. One for grey pictures would not fit them.
    let profile = decoder.icc_profile().ok().flatten().filter(|p| p.len() <= MAX_PROFILE_BYTES && p.get(16..20) == Some(b"RGB "));
    Ok(Opened { decoder, orientation, profile })
  }
}

fn is_sideways(orientation: Orientation) -> bool {
  matches!(orientation, Orientation::Rotate90 | Orientation::Rotate270 | Orientation::Rotate90FlipH | Orientation::Rotate270FlipH)
}

impl<D: ImageDecoder> Opened<D> {
  /// Width and height the right way up.
  fn upright(&self) -> (u32, u32) {
    let (width, height) = self.decoder.dimensions();
    if is_sideways(self.orientation) { (height, width) } else { (width, height) }
  }

  fn decode(self) -> Outcome<Decoded> {
    let image = DynamicImage::from_decoder(self.decoder).map_err(told)?;
    let alpha = image.color().has_alpha();
    Ok(Decoded { image: image.into_rgba8().into(), alpha, orientation: self.orientation, profile: self.profile })
  }
}

struct Decoded {
  /// Always RGBA, which is what the resizer is built for.
  image: DynamicImage,
  alpha: bool,
  orientation: Orientation,
  profile: Option<Vec<u8>>,
}

impl Decoded {
  /// The picture the right way up and no wider than this: JPEG, or WebP where one can see through it.
  fn copy(&self, width: u32) -> Outcome<Vec<u8>> {
    let (w, h) = (self.image.width(), self.image.height());
    let across = if is_sideways(self.orientation) { h } else { w };
    let scaled = |side: u32| ((u64::from(side) * u64::from(width) + u64::from(across) / 2) / u64::from(across)).max(1) as u32;
    let mut small = if across <= width {
      self.image.clone()
    } else {
      let mut small = DynamicImage::new(scaled(w), scaled(h), self.image.color());
      let how = ResizeOptions::new().resize_alg(ResizeAlg::Convolution(FilterType::Lanczos3)).use_alpha(self.alpha);
      Resizer::new().resize(&self.image, &mut small, &how).map_err(told)?;
      small
    };
    small.apply_orientation(self.orientation);

    let mut out = Cursor::new(Vec::new());
    let see_through = self.alpha && small.as_rgba8().is_some_and(|image| image.pixels().any(|pixel| pixel[3] < 255));
    if see_through {
      let mut encoder = WebPEncoder::new_lossless(&mut out);
      if let Some(profile) = &self.profile {
        let _ = encoder.set_icc_profile(profile.clone());
      }
      small.write_with_encoder(encoder).map_err(told)?;
    } else {
      let mut encoder = JpegEncoder::new_with_quality(&mut out, JPEG_QUALITY);
      if let Some(profile) = &self.profile {
        let _ = encoder.set_icc_profile(profile.clone());
      }
      DynamicImage::from(small.into_rgb8()).write_with_encoder(encoder).map_err(told)?;
    }
    Ok(out.into_inner())
  }
}

/// What kind of picture these bytes are, by their beginning.
fn kind(bytes: &[u8]) -> Option<&'static str> {
  match bytes {
    [0xff, 0xd8, 0xff, ..] => Some("image/jpeg"),
    [0x89, b'P', b'N', b'G', ..] => Some("image/png"),
    [b'R', b'I', b'F', b'F', _, _, _, _, b'W', b'E', b'B', b'P', ..] => Some("image/webp"),
    _ => None,
  }
}

/// Whether a copy has its beginning and its end: one cut off by a crash or a full disk has not.
fn intact(bytes: &[u8]) -> bool {
  match kind(bytes) {
    Some("image/jpeg") => bytes.ends_with(&[0xff, 0xd9]),
    Some("image/webp") => u32::from_le_bytes([bytes[4], bytes[5], bytes[6], bytes[7]]) as usize + 8 == bytes.len(),
    Some(_) => bytes.ends_with(b"IEND\xae\x42\x60\x82"),
    None => false,
  }
}

// ---- The window's side ----

struct Desk {
  pictures: Arc<Pictures>,
  /// So that a table full of new cards does not take every processor, or the memory of forty originals.
  turns: Arc<Semaphore>,
}

impl Desk {
  /// Does a piece of heavy work away from the window's thread, when its turn comes.
  async fn heavy<T: Send + 'static>(&self, work: impl FnOnce(&Pictures) -> Outcome<T> + Send + 'static) -> Outcome<T> {
    let turn = self.turns.clone().acquire_owned().await.map_err(told)?;
    let pictures = self.pictures.clone();
    tauri::async_runtime::spawn_blocking(move || {
      let _turn = turn;
      work(&pictures)
    })
    .await
    .map_err(told)?
  }
}

/// The card folder the page means: the app's own, or one the player has picked in the system's folder
/// window. Those are what the file plugin's scope holds, and what the persisted scope brings back
/// after a restart; the page's word alone opens nothing.
fn card_folder<R: Runtime>(app: &AppHandle<R>, chosen: Option<String>) -> Outcome<PathBuf> {
  let Some(chosen) = chosen else {
    return Ok(app.path().app_local_data_dir().map_err(told)?.join("library"));
  };
  let folder = PathBuf::from(chosen);
  if !is_local(&folder) || !app.fs_scope().is_allowed(&folder) {
    return Err("not a card folder the player has chosen".into());
  }
  Ok(folder)
}

/// Makes the copies of a card's picture, and gives their names. `path` is inside the card folder.
#[tauri::command]
async fn prepare<R: Runtime>(app: AppHandle<R>, desk: State<'_, Desk>, folder: Option<String>, path: String) -> Outcome<Copies> {
  let root = card_folder(&app, folder)?;
  desk.heavy(move |pictures| pictures.prepare(&root, &path)).await
}

/// `lasting`: the window may keep it, as this name will never stand for anything else.
fn answer(bytes: Outcome<Vec<u8>>, lasting: bool) -> Response<Vec<u8>> {
  let found = bytes.ok().and_then(|bytes| kind(&bytes).map(|kind| (kind, bytes)));
  let (status, kind, bytes) = found.map_or((StatusCode::NOT_FOUND, "text/plain", Vec::new()), |(kind, bytes)| (StatusCode::OK, kind, bytes));
  let mut response = Response::new(bytes);
  *response.status_mut() = status;
  let headers = response.headers_mut();
  headers.insert(header::CONTENT_TYPE, header::HeaderValue::from_static(kind));
  headers.insert(header::X_CONTENT_TYPE_OPTIONS, header::HeaderValue::from_static("nosniff"));
  if status == StatusCode::OK {
    let keep = if lasting { "private, max-age=31536000, immutable" } else { "no-store" };
    headers.insert(header::CACHE_CONTROL, header::HeaderValue::from_static(keep));
  }
  response
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
  tauri::plugin::Builder::new("pictures")
    .invoke_handler(tauri::generate_handler![prepare])
    .register_asynchronous_uri_scheme_protocol(SCHEME, |context, request, responder| {
      let app = context.app_handle().clone();
      let name = request.uri().path().trim_start_matches('/').to_owned();
      tauri::async_runtime::spawn(async move {
        let desk = app.state::<Desk>();
        let (pictures, asked) = (desk.pictures.clone(), name.clone());
        let ready = tauri::async_runtime::spawn_blocking(move || {
          Ok((pictures.ready(&asked)?, pictures.is_lasting(&asked)))
        });
        let (found, lasting) = match ready.await.map_err(told).flatten() {
          Ok((Some(bytes), lasting)) => (Ok(bytes), lasting),
          Ok((None, lasting)) => (desk.heavy(move |pictures| pictures.remake(&name)).await, lasting),
          Err(error) => (Err(error), false),
        };
        responder.respond(answer(found, lasting));
      });
    })
    .setup(|app, _| {
      let folder = app.path().app_cache_dir()?.join("card-pictures");
      app.manage(Desk { pictures: Arc::new(Pictures::new(folder, CACHE_BYTES)), turns: Arc::new(Semaphore::new(AT_ONCE)) });
      Ok(())
    })
    .build()
}

#[cfg(test)]
mod tests;
