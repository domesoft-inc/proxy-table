//! Brings the app's own card folder up to date with the group's shared folder, off the page's
//! thread: reads the list the folder's script gives, compares it with what is on the disk, fetches
//! what is new or changed straight to files, and removes what the list no longer has. The page
//! (packages/client/src/desktop/shellSync.ts) only shows the progress, and does the same work itself
//! (cardSync.ts, syncRun.ts) when this fails, so the two must agree on the rules and on the record.
//!
//! The list, the downloads and the record on the disk are all taken as untrusted: a path is only
//! ever one of the four forms `in_layout` knows, and nothing is followed through a link.

use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};
use std::fs::{self, File, OpenOptions};
use std::io::{ErrorKind, Read, Write};
use std::path::{Component, Path, PathBuf, Prefix};
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant, UNIX_EPOCH};

use md5::{Digest, Md5};
use serde::{Deserialize, Serialize};
use tauri::ipc::Channel;
use tauri::{Manager, State, WebviewWindow, WindowEvent};
use tauri_plugin_fs::FsExt;
use tauri_plugin_http::reqwest::{Client, Response, StatusCode, Url, header, redirect};

/// The record of what the sync put in the folder; the page reads and writes the same file.
const STATE_FILE: &str = "sync-state.json";
const AT_ONCE: usize = 4;
const TRIES: u32 = 3;
const SAVE_EVERY: usize = 50;
const TELL_EVERY: Duration = Duration::from_millis(100);
/// This many files in a row without a connection, and the rest are left for next time.
const LOST_AFTER: u32 = 8;
const MAX_MANIFEST: usize = 16 * 1024 * 1024;
const MAX_RECORD: u64 = 64 * 1024 * 1024;
const MAX_ENTRIES: usize = 100_000;
const MAX_FILE: u64 = 512 * 1024 * 1024;
const DOWNLOADS: &str = "https://drive.usercontent.google.com/download";
const CANCELLED: &str = "the sync was stopped";

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
  mutex.lock().unwrap_or_else(|broken| broken.into_inner())
}

// ---- The list ----------------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Serialize)]
struct RemoteFile {
  name: String,
  id: String,
  /// None for things Google stores without one: those are skipped.
  md5: Option<String>,
  size: u64,
}

#[derive(Debug, Default, Serialize)]
struct RemoteSet {
  xml: Option<RemoteFile>,
  cards: Vec<RemoteFile>,
}

/// The list, in the form the page's `Manifest` has.
#[derive(Debug, Serialize)]
pub struct Manifest {
  version: u32,
  sets: BTreeMap<String, RemoteSet>,
  extra: Vec<RemoteFile>,
}

#[derive(Debug, Clone, PartialEq)]
struct Want {
  path: String,
  id: String,
  md5: String,
  size: u64,
}

fn is_md5(text: &str) -> bool {
  text.len() == 32 && text.bytes().all(|b| b.is_ascii_hexdigit())
}

/// Whether a name is safe as one file or folder name. The same rule as `safeName` in cardSync.ts.
fn safe_name(name: &str) -> bool {
  let odd = |c: char| {
    c.is_control() || matches!(c, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|' | '\u{feff}' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
  };
  if name.is_empty() || name.encode_utf16().count() > 200 || name != name.trim() || name.ends_with('.') || name.chars().any(odd) {
    return false;
  }
  // Windows takes "nul.png" and "nul .png" for the device too.
  let stem = name.split('.').next().unwrap_or("").trim_end().to_lowercase();
  let numbered = |port: &str| {
    stem.strip_prefix(port).is_some_and(|n| matches!(n, "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³"))
  };
  !(matches!(stem.as_str(), "con" | "prn" | "aux" | "nul" | "conin$" | "conout$") || numbered("com") || numbered("lpt")) && !is_part(name)
}

fn stock_list(name: &str) -> bool {
  name.eq_ignore_ascii_case("cards.xml") || name.eq_ignore_ascii_case("tokens.xml")
}

/// Whether a path is one the sync may write or remove.
fn in_layout(path: &str) -> bool {
  match path.split('/').collect::<Vec<_>>()[..] {
    [list] => list == "cards.xml" || list == "tokens.xml",
    ["customsets", file] => file.strip_suffix(".xml").is_some_and(safe_name),
    ["pics", "CUSTOM", set, picture] => safe_name(set) && safe_name(picture),
    _ => false,
  }
}

fn parse_manifest(bytes: &[u8]) -> Result<Manifest, String> {
  use serde_json::Value;
  let unread = || "the card folder's list is not in a form this version understands".to_string();
  fn file(value: &Value) -> Option<RemoteFile> {
    let id = value.get("id")?.as_str()?;
    if !(10..=200).contains(&id.len()) || !id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-') {
      return None;
    }
    Some(RemoteFile {
      name: value.get("name")?.as_str()?.to_string(),
      id: id.to_string(),
      md5: value.get("md5").and_then(Value::as_str).filter(|sum| is_md5(sum)).map(str::to_ascii_lowercase),
      size: value.get("size").and_then(Value::as_u64).unwrap_or(0),
    })
  }
  let files = |value: Option<&Value>| -> Vec<RemoteFile> {
    value.and_then(Value::as_array).map(|list| list.iter().filter_map(file).collect()).unwrap_or_default()
  };
  let json: Value = serde_json::from_slice(bytes).map_err(|_| unread())?;
  if json.get("version").and_then(Value::as_f64) != Some(1.0) {
    return Err(unread());
  }
  let mut out = Manifest { version: 1, sets: BTreeMap::new(), extra: files(json.get("extra")) };
  let mut entries = out.extra.len();
  for (name, value) in json.get("sets").and_then(Value::as_object).ok_or_else(unread)? {
    if value.is_object() {
      let set = RemoteSet { xml: value.get("xml").and_then(file), cards: files(value.get("cards")) };
      entries += 1 + set.cards.len();
      out.sets.insert(name.clone(), set);
    }
  }
  if entries > MAX_ENTRIES {
    return Err("the card folder's list is longer than this app accepts".into());
  }
  Ok(out)
}

/// The files the list asks for, by their place in the card folder. The same rules as `planSync` in
/// cardSync.ts, which also tells the player what was left out.
fn wanted(manifest: &Manifest) -> Vec<Want> {
  let mut seen = HashSet::new();
  let mut out = Vec::new();
  let mut want = |path: String, file: &RemoteFile| {
    // Two entries that would be one file here (Windows does not tell "A.png" from "a.png"): the first is kept.
    if let Some(md5) = &file.md5
      && in_layout(&path)
      && seen.insert(path.to_lowercase())
    {
      out.push(Want { path, id: file.id.clone(), md5: md5.clone(), size: file.size });
    }
  };
  for (set, entry) in &manifest.sets {
    if !safe_name(set) {
      continue;
    }
    if let Some(xml) = &entry.xml {
      let name = format!("{set}.xml");
      if entry.cards.is_empty() && stock_list(&name) {
        want(name.to_lowercase(), xml);
        continue;
      }
      want(format!("customsets/{name}"), xml);
    }
    for card in &entry.cards {
      want(format!("pics/CUSTOM/{set}/{}", card.name), card);
    }
  }
  for file in manifest.extra.iter().filter(|file| stock_list(&file.name)) {
    want(file.name.to_lowercase(), file);
  }
  out
}

// ---- The card folder ---------------------------------------------------------------------------

/// What is known of a file the sync put there. Size and time are missing where the page wrote the
/// record; with them, a file that has not been touched since is not read again.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Entry {
  md5: String,
  #[serde(default, skip_serializing_if = "Option::is_none")]
  size: Option<u64>,
  /// Milliseconds since 1970.
  #[serde(default, skip_serializing_if = "Option::is_none")]
  modified: Option<u64>,
  /// Its removal was held back once: see `needs_yes`.
  #[serde(default, skip_serializing_if = "std::ops::Not::not")]
  kept: bool,
}

type Index = BTreeMap<String, Entry>;

#[derive(Debug, Clone, Copy, PartialEq)]
struct Stat {
  size: u64,
  modified: u64,
}

fn stat(info: &fs::Metadata) -> Stat {
  let modified = info.modified().ok().and_then(|at| at.duration_since(UNIX_EPOCH).ok()).map_or(0, |d| d.as_millis() as u64);
  Stat { size: info.len(), modified }
}

fn entry(md5: &str, at: Stat) -> Entry {
  Entry { md5: md5.to_string(), size: Some(at.size), modified: Some(at.modified), kept: false }
}

const PART_START: &str = ".ptsync-";
const PART_END: &str = ".part";

/// Whether a name is one this module gives to a download under way.
fn is_part(name: &str) -> bool {
  name
    .strip_prefix(PART_START)
    .and_then(|rest| rest.strip_suffix(PART_END))
    .is_some_and(|middle| middle.len() == 24 && middle.bytes().all(|b| b.is_ascii_hexdigit()))
}

/// A file being written beside the one it will replace; gone again unless it is kept.
struct Part {
  path: PathBuf,
  file: Option<File>,
}

impl Part {
  fn new(dir: &Path) -> std::io::Result<Part> {
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let name = format!("{PART_START}{:08x}{:016x}{PART_END}", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed));
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    // Nobody else may delete it while it is open: a second copy of the app tidying up, say.
    #[cfg(windows)]
    std::os::windows::fs::OpenOptionsExt::share_mode(&mut options, 1);
    let path = dir.join(name);
    let file = options.open(&path)?;
    Ok(Part { path, file: Some(file) })
  }

  fn write(&mut self, bytes: &[u8]) -> std::io::Result<()> {
    self.file.as_mut().map_or(Ok(()), |file| file.write_all(bytes))
  }

  /// Puts it in the place of `target`, in one step.
  fn keep(mut self, target: &Path) -> std::io::Result<Stat> {
    if let Some(file) = self.file.take() {
      file.sync_all()?;
    }
    let mut tries = 0;
    // A virus scanner or a viewer may hold the old file for a moment.
    while let Err(error) = fs::rename(&self.path, target) {
      tries += 1;
      if tries == 5 {
        return Err(error);
      }
      std::thread::sleep(Duration::from_millis(100));
    }
    self.path = PathBuf::new();
    Ok(stat(&fs::symlink_metadata(target)?))
  }
}

impl Drop for Part {
  fn drop(&mut self) {
    self.file = None;
    if !self.path.as_os_str().is_empty() {
      let _ = fs::remove_file(&self.path);
    }
  }
}

fn hash_file(path: &Path, cancel: &Cancel) -> Result<String, String> {
  let mut file = File::open(path).map_err(|e| e.to_string())?;
  let mut hash = Md5::new();
  let mut buffer = vec![0; 256 * 1024];
  loop {
    if cancel.is_set() {
      return Err(CANCELLED.into());
    }
    match file.read(&mut buffer).map_err(|e| e.to_string())? {
      0 => return Ok(hex(hash)),
      n => hash.update(&buffer[..n]),
    }
  }
}

fn hex(hash: Md5) -> String {
  hash.finalize().iter().map(|byte| format!("{byte:02x}")).collect()
}

/// The names Windows would take for one another are one key.
fn key(name: &str) -> String {
  if cfg!(windows) { name.to_lowercase() } else { name.to_string() }
}

fn split(path: &str) -> (&str, &str) {
  path.rsplit_once('/').unwrap_or(("", path))
}

/// The app's card folder, by its real path.
#[derive(Clone)]
struct Folder(PathBuf);

impl Folder {
  /// None when it does not exist yet.
  fn open(path: &Path) -> Result<Option<Folder>, String> {
    let real = match fs::canonicalize(path) {
      Ok(real) => real,
      Err(error) if error.kind() == ErrorKind::NotFound => return Ok(None),
      Err(error) => return Err(error.to_string()),
    };
    if !on_a_drive(&real) || !real.is_dir() {
      return Err("the card folder is not a folder on a drive of this computer".into());
    }
    Ok(Some(Folder(real)))
  }

  /// A folder of the layout ('' is the card folder itself); None when it is not there. Refused when
  /// any step of the way is a link.
  fn dir(&self, dir: &str, make: bool) -> Result<Option<PathBuf>, String> {
    let mut at = self.0.clone();
    for step in dir.split('/').filter(|step| !step.is_empty()) {
      at.push(step);
      if make && let Err(error) = fs::create_dir(&at) && error.kind() != ErrorKind::AlreadyExists {
        return Err(error.to_string());
      }
      match fs::symlink_metadata(&at) {
        Ok(info) if info.is_dir() => {}
        Ok(_) => return Err(format!("{dir} in the card folder is a link or a file")),
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(error.to_string()),
      }
    }
    Ok(Some(at))
  }

  /// The ordinary files of a folder, by `key`. Downloads left by a crash are removed on the way.
  fn list(&self, dir: &str) -> Result<HashMap<String, Stat>, String> {
    let mut out = HashMap::new();
    let Some(at) = self.dir(dir, false)? else { return Ok(out) };
    for item in fs::read_dir(at).map_err(|e| e.to_string())? {
      let item = item.map_err(|e| e.to_string())?;
      // On Windows this comes with the listing: no file is opened. A link is not followed.
      let Ok(info) = item.metadata() else { continue };
      let Ok(name) = item.file_name().into_string() else { continue };
      if !info.is_file() {
        continue;
      }
      if is_part(&name) {
        let _ = fs::remove_file(item.path());
      } else {
        out.insert(key(&name), stat(&info));
      }
    }
    Ok(out)
  }

  /// The record, less anything that is not a place the sync writes to. A broken one is an empty one.
  fn read_index(&self) -> Index {
    let path = self.0.join(STATE_FILE);
    if fs::symlink_metadata(&path).map_or(true, |info| !info.is_file() || info.len() > MAX_RECORD) {
      return Index::new();
    }
    let json: BTreeMap<String, serde_json::Value> = fs::read(path).ok().and_then(|bytes| serde_json::from_slice(&bytes).ok()).unwrap_or_default();
    json
      .into_iter()
      .filter(|(path, _)| in_layout(path))
      .filter_map(|(path, value)| {
        let sum = value.get("md5")?.as_str().filter(|sum| is_md5(sum))?.to_ascii_lowercase();
        let number = |name: &str| value.get(name).and_then(serde_json::Value::as_u64);
        let kept = value.get("kept").and_then(serde_json::Value::as_bool) == Some(true);
        Some((path, Entry { md5: sum, size: number("size"), modified: number("modified"), kept }))
      })
      .collect()
  }

  fn write_index(&self, index: &Index) -> Result<(), String> {
    let bytes = serde_json::to_vec(index).map_err(|e| e.to_string())?;
    let mut part = Part::new(&self.0).map_err(|e| e.to_string())?;
    part.write(&bytes).and_then(|()| part.keep(&self.0.join(STATE_FILE))).map_err(|e| e.to_string())?;
    Ok(())
  }
}

/// A plain path on a lettered drive: no network share, no device.
fn on_a_drive(path: &Path) -> bool {
  let plain = !path.components().any(|step| step == Component::ParentDir);
  if cfg!(windows) {
    let drive = matches!(path.components().next(), Some(Component::Prefix(p)) if matches!(p.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_)));
    return plain && drive && path.is_absolute();
  }
  plain && path.is_absolute()
}

/// From this many files on, losing more than half of what the sync brought is not taken for ordinary upkeep.
const MANY: usize = 10;

/// Whether a list would take away so much that it is more likely broken than meant: every file the sync
/// brought, or, from `MANY` on, more than half of them. The same rule as `removesTooMuch` in cardSync.ts.
fn removes_too_much(remove: usize, held: usize) -> bool {
  remove > 0 && (remove >= held || (remove >= MANY && remove > held / 2))
}

/// Whether these may only be removed once the player has said yes to these very files: too many at once,
/// or any that stayed when that was the case before. The same rule as `needsYes` in cardSync.ts, where
/// the player is asked.
fn needs_yes(remove: &[String], index: &Index) -> bool {
  removes_too_much(remove.len(), index.len()) || remove.iter().any(|path| index.get(path).is_some_and(|was| was.kept))
}

struct Compared {
  download: Vec<Want>,
  /// Files the record names that the list no longer has. Nothing else is ever removed.
  remove: Vec<String>,
  index: Index,
  /// How many files had to be read to know what they are.
  read: usize,
}

/// Compares the list with what is on the disk. The record is believed for a file whose size and time
/// are still what it says; any other file is read. After this the record tells what is really there.
fn compare(folder: &Folder, manifest: &Manifest, old: &Index, cancel: &Cancel) -> Result<Compared, String> {
  let mut listings: HashMap<String, HashMap<String, Stat>> = HashMap::new();
  let mut find = |path: &str| -> Result<Option<Stat>, String> {
    let (dir, name) = split(path);
    if !listings.contains_key(dir) {
      listings.insert(dir.to_string(), folder.list(dir)?);
    }
    Ok(listings[dir].get(&key(name)).copied())
  };
  // Looked through even when the list has nothing for it: a crash may have left a half-written record.
  let written = find(STATE_FILE)?.map_or(0, |at| at.modified);
  let mut out = Compared { download: Vec::new(), remove: Vec::new(), index: Index::new(), read: 0 };
  let mut places = HashSet::new();
  for want in wanted(manifest) {
    places.insert(want.path.to_lowercase());
    let known = old.get(&want.path);
    let now = match (find(&want.path)?, known) {
      (None, _) => None,
      (Some(at), Some(was)) if was.size == Some(at.size) && was.modified == Some(at.modified) => Some(was.clone()),
      // The page's record has no size or time: right by the list's own size, or out of date anyway. A
      // file changed since that record was written is read, and so is one of the same millisecond: it
      // cannot be told which came first.
      (Some(_), Some(was)) if was.size.is_none() && was.md5 != want.md5 => Some(was.clone()),
      (Some(at), Some(was)) if was.size.is_none() && want.size > 0 && want.size == at.size && at.modified < written => Some(entry(&was.md5, at)),
      // Not from the sync as far as is known, and not what it would bring: replaced when that is fetched.
      (Some(at), None) if want.size > 0 && want.size != at.size => None,
      (Some(at), known) => {
        out.read += 1;
        let (dir, name) = split(&want.path);
        let sum = match folder.dir(dir, false)? {
          Some(dir) => hash_file(&dir.join(name), cancel),
          None => continue,
        };
        match sum {
          Ok(sum) if known.is_some() || sum == want.md5 => Some(entry(&sum, at)),
          Ok(_) => None,
          Err(why) if why == CANCELLED => return Err(why),
          // It cannot be read: fetched again.
          Err(_) => None,
        }
      }
    };
    let right = now.as_ref().is_some_and(|now| now.md5 == want.md5);
    if let Some(mut now) = now {
      now.kept = known.is_some_and(|was| was.kept);
      out.index.insert(want.path.clone(), now);
    }
    if !right {
      out.download.push(want);
    }
  }
  for (path, was) in old {
    if out.index.contains_key(path) || find(path)?.is_none() {
      continue;
    }
    if places.contains(&path.to_lowercase()) {
      // Listed now in other capitals: still the sync's own. (One about to be fetched because it could
      // not be read stays out: the page would take the old record for a file that is right.)
      if !out.download.iter().any(|want| want.path == *path) {
        out.index.insert(path.clone(), was.clone());
      }
    } else {
      out.index.insert(path.clone(), was.clone());
      out.remove.push(path.clone());
    }
  }
  Ok(out)
}

// ---- The network -------------------------------------------------------------------------------

/// Tells everything under way to stop.
#[derive(Clone)]
struct Cancel(Arc<tokio::sync::watch::Sender<bool>>);

impl Cancel {
  fn new() -> Cancel {
    Cancel(Arc::new(tokio::sync::watch::Sender::new(false)))
  }
  fn set(&self) {
    self.0.send_replace(true);
  }
  fn is_set(&self) -> bool {
    *self.0.borrow()
  }
  /// The outcome of `work`, or None once stopped.
  async fn or<T>(&self, work: impl Future<Output = T>) -> Option<T> {
    let mut stopped = self.0.subscribe();
    tokio::select! {
      biased;
      _ = stopped.wait_for(|stop| *stop) => None,
      value = work => Some(value),
    }
  }
}

fn plain_https(url: &Url) -> bool {
  url.scheme() == "https" && url.port().is_none() && url.username().is_empty() && url.password().is_none()
}

/// Where the list may come from: Google Apps Script, and the address it sends its answers from.
fn list_address(url: &Url) -> bool {
  plain_https(url) && matches!(url.host_str(), Some("script.google.com" | "script.googleusercontent.com"))
}

/// Where files may come from: Drive's download address (the one capabilities/default.json allows
/// the page), and Google's own content addresses should it send a download on.
fn file_address(url: &Url) -> bool {
  plain_https(url) && url.host_str().is_some_and(|host| host == "drive.usercontent.google.com" || host.ends_with(".googleusercontent.com"))
}

struct Net {
  list: Client,
  files: Client,
  may_list: fn(&Url) -> bool,
  downloads: String,
  /// The first wait before trying again; the next is three times as long.
  pause: Duration,
}

impl Net {
  fn google() -> Result<Net, String> {
    Net::new(list_address, file_address, DOWNLOADS, Duration::from_secs(1))
  }

  fn new(may_list: fn(&Url) -> bool, may_fetch: fn(&Url) -> bool, downloads: &str, pause: Duration) -> Result<Net, String> {
    let client = |may: fn(&Url) -> bool, silence: u64| {
      Client::builder()
        .user_agent("ProxyTable")
        .redirect(redirect::Policy::custom(move |attempt| {
          if attempt.previous().len() > 5 || !may(attempt.url()) { attempt.error("not an allowed address") } else { attempt.follow() }
        }))
        .connect_timeout(Duration::from_secs(15))
        .read_timeout(Duration::from_secs(silence))
        .build()
        .map_err(|e| e.to_string())
    };
    // The script goes through the whole shared folder before it answers.
    Ok(Net { list: client(may_list, 120)?, files: client(may_fetch, 45)?, may_list, downloads: downloads.to_string(), pause })
  }

  async fn manifest(&self, url: &str) -> Result<Manifest, String> {
    let url = Url::parse(url).ok().filter(|url| (self.may_list)(url)).ok_or("the card folder's list is at an address this app does not allow")?;
    let mut response = self.list.get(url).send().await.map_err(|e| describe(&e))?;
    if !response.status().is_success() {
      return Err(format!("the card folder's list answered {}", response.status().as_u16()));
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|e| describe(&e))? {
      if bytes.len() + chunk.len() > MAX_MANIFEST {
        return Err("the card folder's list is longer than this app accepts".into());
      }
      bytes.extend_from_slice(&chunk);
    }
    parse_manifest(&bytes)
  }
}

/// What went wrong, without the address.
fn describe(error: &tauri_plugin_http::reqwest::Error) -> String {
  let text = if error.is_redirect() {
    "the download was sent on to an address this app does not allow"
  } else if error.is_connect() {
    "no connection could be made"
  } else if error.is_timeout() {
    "the download stopped answering"
  } else {
    "the download was cut short"
  };
  text.into()
}

/// Why a file did not land.
enum Fault {
  Cancelled,
  /// Trying again will not help.
  Final(String),
  /// Worth another try, after at least this long.
  Again(String, Duration),
  /// There was no connection at all.
  NoConnection(String),
}

impl From<tauri_plugin_http::reqwest::Error> for Fault {
  fn from(error: tauri_plugin_http::reqwest::Error) -> Fault {
    match describe(&error) {
      why if error.is_redirect() => Fault::Final(why),
      why if error.is_connect() => Fault::NoConnection(why),
      why => Fault::Again(why, Duration::ZERO),
    }
  }
}

fn refused(response: &Response) -> Fault {
  let status = response.status();
  let why = format!("the download answered {}", status.as_u16());
  if matches!(status, StatusCode::NOT_FOUND | StatusCode::GONE | StatusCode::BAD_REQUEST) {
    return Fault::Final(why);
  }
  let asked = response.headers().get(header::RETRY_AFTER).and_then(|v| v.to_str().ok()).and_then(|v| v.parse().ok()).unwrap_or(0);
  Fault::Again(why, Duration::from_secs(asked.min(30)))
}

// ---- Carrying it out ---------------------------------------------------------------------------

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
  done: usize,
  total: usize,
  bytes_done: u64,
  bytes_total: u64,
  /// The file that was last finished.
  current: String,
}

#[derive(Debug, Serialize)]
pub struct Outcome {
  downloaded: usize,
  removed: usize,
  /// Paths that could not be fetched, each with the reason.
  failed: Vec<String>,
  /// The record after the sync.
  state: Index,
}

struct Run {
  folder: Folder,
  net: Arc<Net>,
  cancel: Cancel,
  queue: Mutex<VecDeque<Want>>,
  index: Mutex<Index>,
  /// Held while the record is written, so an older one never lands on a newer one.
  saving: Mutex<()>,
  progress: Mutex<(Progress, Option<Instant>)>,
  failed: Mutex<Vec<String>>,
  lost: AtomicU32,
  tell: Box<dyn Fn(Progress) + Send + Sync>,
}

impl Run {
  fn save(&self) -> Result<(), String> {
    let _one = lock(&self.saving);
    let index = lock(&self.index).clone();
    self.folder.write_index(&index)
  }

  /// Notes a finished file; true when it is time to save the record.
  fn finished(&self, want: &Want) -> bool {
    let mut guard = lock(&self.progress);
    let (progress, told) = &mut *guard;
    progress.done += 1;
    progress.bytes_done = progress.bytes_done.saturating_add(want.size);
    progress.current.clone_from(&want.path);
    if progress.done == progress.total || told.is_none_or(|at| at.elapsed() >= TELL_EVERY) {
      *told = Some(Instant::now());
      (self.tell)(progress.clone());
    }
    progress.done.is_multiple_of(SAVE_EVERY)
  }

  /// Fetches one file to a place beside its own, checks it, and puts it there.
  async fn fetch(&self, want: &Want) -> Result<Entry, Fault> {
    if want.size > MAX_FILE {
      return Err(Fault::Final("it is larger than this app accepts".into()));
    }
    let disk = |e: std::io::Error| Fault::Final(format!("it could not be written ({e})"));
    let wrong = || Fault::Again("what arrived is not the file the folder lists".into(), Duration::ZERO);
    let (dir, name) = split(&want.path);
    let dir = self.folder.dir(dir, true).map_err(Fault::Final)?.ok_or_else(|| Fault::Final("its folder could not be made".into()))?;
    // The id is letters, digits, "-" and "_" only.
    let url = format!("{}?id={}&export=download&confirm=t", self.net.downloads, want.id);
    let mut response = self.net.files.get(url).send().await?;
    if !response.status().is_success() {
      return Err(refused(&response));
    }
    let limit = if want.size > 0 { want.size } else { MAX_FILE };
    let mut part = Part::new(&dir).map_err(disk)?;
    let mut hash = Md5::new();
    let mut size = 0;
    while let Some(chunk) = response.chunk().await? {
      size += chunk.len() as u64;
      if size > limit {
        return Err(wrong());
      }
      hash.update(&chunk);
      part.write(&chunk).map_err(disk)?;
    }
    if (want.size > 0 && size != want.size) || hex(hash) != want.md5 {
      return Err(wrong());
    }
    let target = dir.join(name);
    let at = tauri::async_runtime::spawn_blocking(move || part.keep(&target)).await.map_err(|e| Fault::Final(e.to_string()))?.map_err(disk)?;
    Ok(entry(&want.md5, at))
  }

  /// `fetch`, with the tries it is worth. Err holds the reason, None when stopped.
  async fn land(&self, want: &Want) -> Result<Entry, Option<String>> {
    let mut pause = self.net.pause;
    let mut tries = 1;
    loop {
      if self.lost.load(Ordering::Relaxed) >= LOST_AFTER {
        return Err(Some("the connection was lost".into()));
      }
      let (why, wait) = match self.cancel.or(self.fetch(want)).await.unwrap_or(Err(Fault::Cancelled)) {
        Ok(entry) => {
          self.lost.store(0, Ordering::Relaxed);
          return Ok(entry);
        }
        Err(Fault::Cancelled) => return Err(None),
        Err(Fault::Final(why)) => return Err(Some(why)),
        Err(Fault::Again(why, wait)) => (why, wait),
        Err(Fault::NoConnection(why)) => {
          if tries == TRIES {
            self.lost.fetch_add(1, Ordering::Relaxed);
          }
          (why, Duration::ZERO)
        }
      };
      if tries == TRIES {
        return Err(Some(why));
      }
      tries += 1;
      if self.cancel.or(tokio::time::sleep(pause.max(wait))).await.is_none() {
        return Err(None);
      }
      pause *= 3;
    }
  }

  async fn work(self: Arc<Self>) {
    loop {
      let Some(want) = lock(&self.queue).pop_front() else { return };
      match self.land(&want).await {
        Ok(mut entry) => {
          let mut index = lock(&self.index);
          // One the player kept stays so whatever it holds.
          entry.kept = index.get(&want.path).is_some_and(|was| was.kept);
          index.insert(want.path.clone(), entry);
        }
        Err(Some(why)) => lock(&self.failed).push(format!("{}: {why}", want.path)),
        Err(None) => return,
      }
      if self.finished(&want) {
        let run = self.clone();
        // A record that could not be saved now is saved at the end, or its files are read next time.
        let _ = tauri::async_runtime::spawn_blocking(move || run.save()).await;
      }
    }
  }
}

/// Runs something that reads the disk away from the threads that serve the window.
async fn blocking<T: Send + 'static>(work: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
  tauri::async_runtime::spawn_blocking(work).await.map_err(|e| e.to_string())?
}

/// What is in the folder now, by the record, which is put right where it was not.
async fn check(path: PathBuf, manifest: Arc<Manifest>, cancel: Cancel) -> Result<Index, String> {
  blocking(move || {
    let Some(folder) = Folder::open(&path)? else { return Ok(Index::new()) };
    let old = folder.read_index();
    let now = compare(&folder, &manifest, &old, &cancel)?;
    if now.index != old {
      folder.write_index(&now.index)?;
    }
    Ok(now.index)
  })
  .await
}

/// `agreed` are the files the player agreed to lose: a list that needs their yes and removes any other
/// removes none, and what it would have removed is noted as kept.
async fn run(path: PathBuf, manifest: Arc<Manifest>, agreed: Vec<String>, net: Arc<Net>, cancel: Cancel, tell: Box<dyn Fn(Progress) + Send + Sync>) -> Result<Outcome, String> {
  let stop = cancel.clone();
  let (folder, plan, removed) = blocking(move || {
    fs::create_dir_all(&path).map_err(|e| e.to_string())?;
    let folder = Folder::open(&path)?.ok_or("the card folder could not be made")?;
    let mut plan = compare(&folder, &manifest, &folder.read_index(), &stop)?;
    let agreed: HashSet<String> = agreed.into_iter().collect();
    if needs_yes(&plan.remove, &plan.index) && !plan.remove.iter().all(|path| agreed.contains(path)) {
      for path in std::mem::take(&mut plan.remove) {
        if let Some(was) = plan.index.get_mut(&path) {
          was.kept = true;
        }
      }
    }
    let mut removed = 0;
    for path in &plan.remove {
      let (dir, name) = split(path);
      let gone = match folder.dir(dir, false)? {
        Some(dir) => fs::remove_file(dir.join(name)).map_or_else(|e| e.kind() == ErrorKind::NotFound, |()| true),
        None => true,
      };
      // One that is held open stays in the record, to be removed next time.
      if gone {
        plan.index.remove(path);
        removed += 1;
      }
    }
    folder.write_index(&plan.index)?;
    Ok((folder, plan, removed))
  })
  .await?;
  let progress = Progress { total: plan.download.len(), bytes_total: plan.download.iter().fold(0, |sum, want| sum.saturating_add(want.size)), ..Progress::default() };
  let total = progress.total;
  tell(progress.clone());
  let run = Arc::new(Run {
    folder,
    net,
    cancel,
    queue: Mutex::new(plan.download.into()),
    index: Mutex::new(plan.index),
    saving: Mutex::new(()),
    progress: Mutex::new((progress, Some(Instant::now()))),
    failed: Mutex::new(Vec::new()),
    lost: AtomicU32::new(0),
    tell,
  });
  let workers: Vec<_> = (0..AT_ONCE.min(total)).map(|_| tauri::async_runtime::spawn(run.clone().work())).collect();
  let mut broken = None;
  for worker in workers {
    if let Err(error) = worker.await {
      broken = Some(error.to_string());
    }
  }
  let last = run.clone();
  blocking(move || last.save()).await?;
  if run.cancel.is_set() {
    return Err(CANCELLED.into());
  }
  if let Some(why) = broken {
    return Err(why);
  }
  let failed = std::mem::take(&mut *lock(&run.failed));
  let state = std::mem::take(&mut *lock(&run.index));
  Ok(Outcome { downloaded: total - failed.len(), removed, failed, state })
}

// ---- What the page may ask ---------------------------------------------------------------------

/// The sync's place in the app: one at a time, with the list as last read.
#[derive(Default)]
pub struct CardSync {
  list: tokio::sync::Mutex<Option<(String, Arc<Manifest>)>>,
  current: Mutex<Option<Cancel>>,
  watching: AtomicBool,
}

impl CardSync {
  /// Stops whatever is under way: the page that asked for it is gone, or asks for something else.
  fn stop(&self) {
    if let Some(cancel) = lock(&self.current).take() {
      cancel.set();
    }
  }

  fn begin(&self, window: &WebviewWindow) -> Cancel {
    let cancel = Cancel::new();
    if let Some(old) = lock(&self.current).replace(cancel.clone()) {
      old.set();
    }
    if !self.watching.swap(true, Ordering::Relaxed) {
      let app = window.app_handle().clone();
      window.on_window_event(move |event| {
        if matches!(event, WindowEvent::Destroyed) {
          app.state::<CardSync>().stop();
        }
      });
    }
    cancel
  }
}

/// The app's own card folder, or the one the player chose in the system's folder window: choosing it
/// there is what put it in the shell's list of allowed folders, and nothing the page says does.
fn card_folder(window: &WebviewWindow, chosen: Option<String>) -> Result<PathBuf, String> {
  let Some(chosen) = chosen else {
    return Ok(window.path().app_local_data_dir().map_err(|e| e.to_string())?.join("library"));
  };
  let path = PathBuf::from(chosen);
  let inside = ["pics", "CUSTOM", "set", "picture"].iter().fold(path.clone(), |at, step| at.join(step));
  let allowed = window.try_fs_scope().is_some_and(|scope| scope.is_allowed(&path) && scope.is_allowed(&inside));
  if on_a_drive(&path) && allowed { Ok(path) } else { Err("that card folder is not one the player chose".into()) }
}

#[derive(Serialize)]
pub struct Checked {
  manifest: Arc<Manifest>,
  state: Index,
}

/// Reads the shared folder's list and says what this computer has of it. Fetches no card.
#[tauri::command]
pub async fn sync_check(window: WebviewWindow, sync: State<'_, CardSync>, url: String, folder: Option<String>) -> Result<Checked, String> {
  let path = card_folder(&window, folder)?;
  let cancel = sync.begin(&window);
  let mut list = sync.list.lock().await;
  let net = Net::google()?;
  let manifest = Arc::new(cancel.or(net.manifest(&url)).await.ok_or(CANCELLED)??);
  *list = Some((url, manifest.clone()));
  let state = check(path, manifest.clone(), cancel).await?;
  Ok(Checked { manifest, state })
}

/// Brings the card folder up to date with the list as last read. `agreed`: see `run`.
#[tauri::command]
pub async fn sync_run(window: WebviewWindow, sync: State<'_, CardSync>, url: String, folder: Option<String>, agreed: Vec<String>, on_progress: Channel<Progress>) -> Result<Outcome, String> {
  let path = card_folder(&window, folder)?;
  let cancel = sync.begin(&window);
  let mut list = sync.list.lock().await;
  let net = Arc::new(Net::google()?);
  let manifest = match &*list {
    Some((from, manifest)) if *from == url => manifest.clone(),
    _ => {
      let manifest = Arc::new(cancel.or(net.manifest(&url)).await.ok_or(CANCELLED)??);
      *list = Some((url, manifest.clone()));
      manifest
    }
  };
  let tell = Box::new(move |progress| {
    let _ = on_progress.send(progress);
  });
  run(path, manifest, agreed, net, cancel, tell).await
}

#[cfg(test)]
#[path = "sync_tests.rs"]
mod tests;
