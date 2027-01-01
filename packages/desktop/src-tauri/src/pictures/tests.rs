use super::*;
use image::{Rgb, RgbImage, Rgba, RgbaImage, codecs::png::PngEncoder};

/// A card folder and a cache of their own, removed afterwards.
struct Place {
  dir: PathBuf,
  pictures: Pictures,
}

impl Place {
  fn new() -> Self {
    Self::with_budget(CACHE_BYTES)
  }
  fn with_budget(budget: u64) -> Self {
    static COUNT: AtomicU64 = AtomicU64::new(0);
    let dir = std::env::temp_dir().join(format!("pt-pictures-{}-{}", std::process::id(), COUNT.fetch_add(1, Ordering::Relaxed)));
    fs::create_dir_all(dir.join("cards/pics/CUSTOM/Thicket")).unwrap();
    Self { pictures: Pictures::new(dir.join("cache"), budget), dir }
  }
  fn root(&self) -> PathBuf {
    self.dir.join("cards")
  }
  fn put(&self, name: &str, bytes: &[u8]) -> String {
    let relative = format!("pics/CUSTOM/Thicket/{name}");
    fs::write(self.root().join(&relative), bytes).unwrap();
    relative
  }
  fn prepare(&self, relative: &str) -> Outcome<Copies> {
    self.pictures.prepare(&self.root(), relative)
  }
  fn show(&self, name: &str) -> DynamicImage {
    image::load_from_memory(&self.pictures.ready(name).unwrap().expect("a copy")).unwrap()
  }
  fn cached(&self) -> usize {
    fs::read_dir(self.dir.join("cache")).map_or(0, |entries| entries.count())
  }
}

impl Drop for Place {
  fn drop(&mut self) {
    let _ = fs::remove_dir_all(&self.dir);
  }
}

/// Something like a card: slopes, edges and a little noise.
fn drawing(width: u32, height: u32) -> RgbImage {
  RgbImage::from_fn(width, height, |x, y| {
    let noise = (x.wrapping_mul(2_654_435_761) ^ y.wrapping_mul(1_597_334_677)).rotate_left(13) % 9;
    let line = if (x / 24 + y / 40) % 7 == 0 { 70 } else { 0 };
    Rgb([(x * 180 / width + noise + line) as u8, (y * 180 / height + noise) as u8, ((x + y) * 120 / (width + height) + line) as u8])
  })
}

fn see_through(width: u32, height: u32) -> RgbaImage {
  let mut image = DynamicImage::from(drawing(width, height)).into_rgba8();
  for (x, y, pixel) in image.enumerate_pixels_mut() {
    if x + y < width / 8 {
      *pixel = Rgba([0, 0, 0, 0]);
    }
  }
  image
}

fn jpeg(image: &RgbImage) -> Vec<u8> {
  let mut out = Vec::new();
  image.write_with_encoder(JpegEncoder::new_with_quality(&mut out, 92)).unwrap();
  out
}

fn png(image: impl Into<DynamicImage>) -> Vec<u8> {
  let mut out = Vec::new();
  image.into().write_with_encoder(PngEncoder::new(&mut out)).unwrap();
  out
}

fn webp(image: impl Into<DynamicImage>) -> Vec<u8> {
  let mut out = Vec::new();
  image.into().write_with_encoder(WebPEncoder::new_lossless(&mut out)).unwrap();
  out
}

#[test]
fn a_wide_picture_of_each_kind_gets_two_copies() {
  let place = Place::new();
  let image = drawing(1500, 2100);
  for (name, bytes) in [("A.jpg", jpeg(&image)), ("B.png", png(image.clone())), ("C.webp", webp(image.clone())), ("D.jpeg", jpeg(&image))] {
    let copies = place.prepare(&place.put(name, &bytes)).unwrap();
    let (full, table) = (place.show(&copies.full), place.show(&copies.table));
    assert_eq!((full.width(), full.height()), (672, 941), "{name}");
    assert_eq!((table.width(), table.height()), (336, 470), "{name}");
    assert_eq!(kind(&place.pictures.ready(&copies.full).unwrap().unwrap()), Some("image/jpeg"), "{name}");
    // The same picture, not just one of the right size.
    let expected = DynamicImage::from(image.clone()).resize_exact(336, 470, image::imageops::FilterType::Lanczos3).into_rgb8();
    let off: u64 = expected.as_raw().iter().zip(table.into_rgb8().as_raw()).map(|(a, b)| u64::from(a.abs_diff(*b))).sum();
    assert!(off / (expected.as_raw().len() as u64) < 6, "{name}");
  }
}

#[test]
fn see_through_corners_stay_see_through_with_no_dark_edge() {
  let place = Place::new();
  let image = RgbaImage::from_fn(1000, 1400, |x, y| if x + y < 300 { Rgba([0, 0, 0, 0]) } else { Rgba([240, 240, 240, 255]) });
  let copies = place.prepare(&place.put("A.png", &png(image))).unwrap();
  let table = place.show(&copies.table).into_rgba8();
  assert_eq!(table.get_pixel(2, 2)[3], 0);
  assert_eq!(table.get_pixel(300, 400).0, [240, 240, 240, 255]);
  assert!(table.pixels().all(|p| p[3] < 40 || p[0] > 200));
  // One that could be seen through, but nowhere is, is written as JPEG.
  let solid = place.prepare(&place.put("B.png", &png(DynamicImage::from(drawing(1000, 1400)).into_rgba8()))).unwrap();
  assert_eq!(kind(&place.pictures.ready(&solid.full).unwrap().unwrap()), Some("image/jpeg"));
}

#[test]
fn small_pictures_are_shown_as_they_are() {
  let place = Place::new();
  let tiny = jpeg(&drawing(300, 420));
  let copies = place.prepare(&place.put("A.jpg", &tiny)).unwrap();
  assert_eq!(copies.full, copies.table);
  assert_eq!(place.pictures.ready(&copies.full).unwrap(), Some(tiny));
  assert_eq!(place.cached(), 0);

  let stock = jpeg(&drawing(488, 680));
  assert!((stock.len() as u64) < REWRITE_ABOVE_BYTES);
  let copies = place.prepare(&place.put("B.jpg", &stock)).unwrap();
  assert_eq!(place.pictures.ready(&copies.full).unwrap(), Some(stock));
  assert_eq!(place.show(&copies.table).width(), 336);
  assert_eq!(place.cached(), 1);
}

#[test]
fn a_narrow_but_heavy_file_is_written_again() {
  let place = Place::new();
  let heavy = png(RgbImage::from_fn(600, 840, |x, y| Rgb([(x * y) as u8, ((x * 7) ^ (y * 13)) as u8, (x ^ y) as u8])));
  assert!(heavy.len() as u64 > REWRITE_ABOVE_BYTES);
  let copies = place.prepare(&place.put("A.png", &heavy)).unwrap();
  let full = place.pictures.ready(&copies.full).unwrap().unwrap();
  assert!(full.len() < heavy.len());
  assert_eq!(place.show(&copies.full).width(), 600);
}

#[test]
fn a_heavy_file_with_something_after_its_end_is_shown() {
  let place = Place::new();
  // At a low quality the copy, of a higher one, is the larger.
  let mut low = Vec::new();
  let noise = RgbImage::from_fn(672, 2400, |x, y| Rgb([(x * y) as u8, ((x * 7) ^ (y * 13)) as u8, (x ^ y) as u8]));
  noise.write_with_encoder(JpegEncoder::new_with_quality(&mut low, 40)).unwrap();
  assert!(low.len() as u64 > REWRITE_ABOVE_BYTES);
  let plain = place.prepare(&place.put("A.jpg", &low)).unwrap();
  assert_eq!(place.pictures.ready(&plain.full).unwrap(), Some(low.clone()));
  low.extend(b"left by some program");
  let copies = place.prepare(&place.put("B.jpg", &low)).unwrap();
  assert_eq!(place.show(&copies.full).width(), 672);
}

/// An animated WebP of two frames, put together by hand from two still ones.
fn moving(width: u32, height: u32) -> Vec<u8> {
  let u24 = |n: u32| n.to_le_bytes()[..3].to_vec();
  let chunk = |name: &[u8; 4], body: &[u8]| {
    let mut out = [name.as_slice(), &(body.len() as u32).to_le_bytes(), body].concat();
    if body.len() % 2 == 1 {
      out.push(0);
    }
    out
  };
  let mut body = b"WEBP".to_vec();
  body.extend(chunk(b"VP8X", &[vec![2, 0, 0, 0], u24(width - 1), u24(height - 1)].concat()));
  body.extend(chunk(b"ANIM", &[0, 0, 0, 0, 0, 0]));
  for colour in [[200, 20, 20], [20, 20, 200]] {
    let still = webp(RgbImage::from_pixel(width, height, Rgb(colour)));
    let head = [u24(0), u24(0), u24(width - 1), u24(height - 1), u24(100), vec![0]].concat();
    body.extend(chunk(b"ANMF", &[head, still[12..].to_vec()].concat()));
  }
  [b"RIFF".as_slice(), &(body.len() as u32).to_le_bytes(), &body].concat()
}

#[test]
fn a_wide_moving_picture_stands_still_and_a_small_one_moves() {
  let place = Place::new();
  let copies = place.prepare(&place.put("Wide.webp", &moving(900, 1260))).unwrap();
  let first = place.show(&copies.table).into_rgb8();
  assert_eq!(first.width(), 336);
  assert!(first.get_pixel(100, 100)[0] > 180 && first.get_pixel(100, 100)[2] < 40);
  let small = moving(320, 448);
  let copies = place.prepare(&place.put("Small.webp", &small)).unwrap();
  assert_eq!(place.pictures.ready(&copies.table).unwrap(), Some(small));
}

#[test]
fn a_picture_lying_on_its_side_is_turned() {
  let place = Place::new();
  let lying = DynamicImage::from(drawing(1500, 2100)).rotate270().into_rgb8();
  let plain = jpeg(&lying);
  // The mark a camera leaves: "turn by 90 degrees" (orientation 6).
  let exif = [b"Exif\0\0MM\0\x2a\0\0\0\x08\0\x01\x01\x12\0\x03\0\0\0\x01\0\x06\0\0\0\0\0\0".as_slice()].concat();
  let marked = [&plain[..2], &[0xff, 0xe1], &((exif.len() + 2) as u16).to_be_bytes(), &exif, &plain[2..]].concat();
  let copies = place.prepare(&place.put("A.jpg", &marked)).unwrap();
  let full = place.show(&copies.full);
  assert_eq!((full.width(), full.height()), (672, 941));
}

#[test]
fn copies_are_named_for_the_file_as_it_is_and_used_again() {
  let place = Place::new();
  let path = place.put("A.jpg", &jpeg(&drawing(1000, 1400)));
  let first = place.prepare(&path).unwrap();
  assert!(is_copy_name(&first.full) && is_copy_name(&first.table));
  let copy = place.dir.join("cache").join(&first.full);
  let made = fs::metadata(&copy).unwrap().modified().unwrap();
  // Another run of the app finds them.
  let later = Pictures::new(place.dir.join("cache"), CACHE_BYTES);
  assert_eq!(later.prepare(&place.root(), &path).unwrap(), first);
  assert_eq!(fs::metadata(&copy).unwrap().modified().unwrap(), made);
  assert_eq!(place.cached(), 2);

  place.put("A.jpg", &jpeg(&drawing(1001, 1400)));
  assert_ne!(place.prepare(&path).unwrap().full, first.full);
  let (at, there) = (SystemTime::UNIX_EPOCH, Path::new("a"));
  let id = identity(there, at, 5);
  assert_ne!(id, identity(Path::new("b"), at, 5));
  assert_ne!(id, identity(there, at + Duration::from_millis(1), 5));
  assert_ne!(id, identity(there, at, 6));
}

#[test]
fn a_name_the_window_may_keep_never_stands_for_other_bytes() {
  let place = Place::new();
  let wide = place.put("A.jpg", &jpeg(&drawing(1000, 1400)));
  let old = place.prepare(&wide).unwrap();
  let names = [&old.full, &old.table];
  let before = names.map(|name| place.pictures.ready(name).unwrap());
  assert_eq!(place.prepare(&wide).unwrap(), old);
  assert!(names.iter().all(|name| place.pictures.is_lasting(name)));

  // Changed: other names. The old ones give the old picture while its copies are there, and then nothing.
  place.put("A.jpg", &jpeg(&drawing(1000, 1500)));
  let new = place.prepare(&wide).unwrap();
  assert!(new.full != old.full && new.table != old.table);
  assert_eq!(names.map(|name| place.pictures.ready(name).unwrap()), before);
  for name in names {
    fs::remove_file(place.dir.join("cache").join(name)).unwrap();
    assert_eq!(place.pictures.ready(name).unwrap(), None);
    assert!(place.pictures.remake(name).unwrap_err().contains("changed"));
    assert_eq!(place.pictures.ready(name).unwrap(), None);
  }
  assert!(place.pictures.ready(&new.full).unwrap().is_some() && place.pictures.is_lasting(&new.full));
}

#[test]
fn a_picture_shown_as_it_is_is_not_kept_by_the_window() {
  let place = Place::new();
  let small = place.put("A.jpg", &jpeg(&drawing(300, 420)));
  let old = place.prepare(&small).unwrap().full;
  assert!(!place.pictures.is_lasting(&old) && !place.pictures.is_lasting("nothing"));
  place.put("A.jpg", &jpeg(&drawing(310, 420)));
  assert_eq!(place.show(&old).width(), 310);
  assert_ne!(place.prepare(&small).unwrap().full, old);
  // Of one with a copy for the table, that copy is.
  let stock = place.prepare(&place.put("B.jpg", &jpeg(&drawing(488, 680)))).unwrap();
  assert!(!place.pictures.is_lasting(&stock.full) && place.pictures.is_lasting(&stock.table));
}

#[test]
fn only_a_lasting_answer_is_marked_so() {
  let label = |bytes, lasting| answer(bytes, lasting).headers().get(header::CACHE_CONTROL).map(|value| value.to_str().unwrap().to_owned());
  let picture = || Ok(jpeg(&drawing(10, 10)));
  assert!(label(picture(), true).unwrap().contains("immutable"));
  assert_eq!(label(picture(), false).unwrap(), "no-store");
  assert_eq!(answer(Err("changed".into()), true).status(), StatusCode::NOT_FOUND);
  assert_eq!(label(Err("changed".into()), true), None);
}

#[test]
fn a_deleted_or_damaged_copy_is_made_again() {
  let place = Place::new();
  let copies = place.prepare(&place.put("A.jpg", &jpeg(&drawing(1000, 1400)))).unwrap();
  let good = place.pictures.ready(&copies.table).unwrap().unwrap();
  let file = place.dir.join("cache").join(&copies.table);
  for damage in [None, Some(vec![]), Some(vec![0; good.len()]), Some(good[..good.len() / 2].to_vec())] {
    match damage {
      None => fs::remove_file(&file).unwrap(),
      Some(bytes) => fs::write(&file, bytes).unwrap(),
    }
    assert_eq!(place.pictures.ready(&copies.table).unwrap(), None);
    assert_eq!(place.pictures.remake(&copies.table).unwrap(), good);
    assert_eq!(place.pictures.ready(&copies.table).unwrap(), Some(good.clone()));
  }
  // The picture itself gone, the copies still serve; without them there is nothing to show.
  fs::remove_file(place.root().join("pics/CUSTOM/Thicket/A.jpg")).unwrap();
  assert!(place.pictures.ready(&copies.table).unwrap().is_some());
  fs::remove_file(&file).unwrap();
  assert!(place.pictures.remake(&copies.table).is_err());
}

#[test]
fn only_names_that_were_given_out_are_served() {
  let place = Place::new();
  let copies = place.prepare(&place.put("A.jpg", &jpeg(&drawing(1000, 1400)))).unwrap();
  let long_way = format!("../cache/{}", copies.full);
  for name in ["", "..", "../cards/cards.xml", long_way.as_str(), &"a".repeat(40)] {
    assert!(place.pictures.ready(name).is_err(), "{name}");
    assert!(place.pictures.remake(name).is_err(), "{name}");
  }
}

#[test]
fn the_folder_of_copies_stays_within_its_size() {
  let place = Place::new();
  place.prepare(&place.put("0.jpg", &jpeg(&drawing(1000, 1400)))).unwrap();
  let size: u64 = fs::read_dir(place.dir.join("cache")).unwrap().map(|e| e.unwrap().metadata().unwrap().len()).sum();

  let small = Place::with_budget(size * 7 / 2);
  let cache = small.dir.join("cache");
  fs::create_dir_all(&cache).unwrap();
  fs::write(cache.join("notes.txt"), "not a copy").unwrap();
  let mut made = Vec::new();
  for n in 0..4u32 {
    // Each a pixel taller, so that they are different pictures of one size.
    let copies = small.prepare(&small.put(&format!("{n}.jpg"), &jpeg(&drawing(1000, 1400 + n)))).unwrap();
    // The first was used most recently, the others in the order they were made.
    let age = if n == 0 { 0 } else { 60 * (10 - u64::from(n)) };
    for name in [&copies.full, &copies.table] {
      if let Ok(file) = fs::File::options().write(true).open(cache.join(name)) {
        file.set_modified(SystemTime::now() - Duration::from_secs(age)).unwrap();
      }
    }
    made.push(copies);
  }
  let there = |copies: &Copies| cache.join(&copies.full).exists() || cache.join(&copies.table).exists();
  assert!(there(&made[0]) && there(&made[3]));
  assert!(!cache.join(&made[1].full).exists());
  assert!(cache.join("notes.txt").exists());
  let left: u64 = fs::read_dir(&cache).unwrap().map(|e| e.unwrap().metadata().unwrap().len()).sum();
  assert!(left <= size * 7 / 2 + 10);
  // One that was removed comes back when it is shown again.
  assert!(small.pictures.remake(&made[1].full).is_ok());
}

#[test]
fn a_copy_long_unused_is_marked_when_it_is_used() {
  let place = Place::new();
  let path = place.put("A.jpg", &jpeg(&drawing(1000, 1400)));
  let copies = place.prepare(&path).unwrap();
  let file = place.dir.join("cache").join(&copies.full);
  let long_ago = SystemTime::now() - Duration::from_secs(90 * 24 * 60 * 60);
  fs::File::options().write(true).open(&file).unwrap().set_modified(long_ago).unwrap();
  place.prepare(&path).unwrap();
  assert!(fs::metadata(&file).unwrap().modified().unwrap() > long_ago + Duration::from_secs(60));
}

#[test]
fn the_only_copy_of_a_picture_is_marked_too() {
  let place = Place::new();
  // One shown as it is, with a copy for the table; and one so narrow that it has a single copy.
  let noise = png(RgbImage::from_fn(330, 460, |x, y| Rgb([(x * y) as u8, ((x * 7) ^ (y * 13)) as u8, x.wrapping_mul(2_654_435_761).rotate_left(y % 32) as u8])));
  assert!(noise.len() as u64 > REWRITE_ABOVE_BYTES);
  for path in [place.put("A.jpg", &jpeg(&drawing(488, 680))), place.put("B.png", &noise)] {
    let before = place.cached();
    let copies = place.prepare(&path).unwrap();
    assert_eq!(place.cached(), before + 1);
    let file = place.dir.join("cache").join(&copies.table);
    let long_ago = SystemTime::now() - Duration::from_secs(90 * 24 * 60 * 60);
    fs::File::options().write(true).open(&file).unwrap().set_modified(long_ago).unwrap();
    place.prepare(&path).unwrap();
    assert!(fs::metadata(&file).unwrap().modified().unwrap() > long_ago + Duration::from_secs(60), "{path}");
  }
}

#[test]
fn broken_and_foreign_files_are_refused() {
  let place = Place::new();
  let good = jpeg(&drawing(1000, 1400));
  let gif = b"GIF89a\x01\0\x01\0\0\0\0;".to_vec();
  let svg = b"<svg xmlns='http://www.w3.org/2000/svg'/>".to_vec();
  for (name, bytes) in [("Empty.jpg", vec![]), ("Words.png", b"hello".to_vec()), ("Head.jpg", good[..40].to_vec()), ("Gif.png", gif), ("Svg.jpg", svg)] {
    assert!(place.prepare(&place.put(name, &bytes)).is_err(), "{name}");
  }
  assert_eq!(place.cached(), 0);
  // A name that says one kind and holds another is read by what it holds.
  assert!(place.prepare(&place.put("Really a jpeg.png", &good)).is_ok());
}

#[test]
fn pictures_beyond_the_caps_are_refused_from_their_header() {
  let place = Place::new();
  // Headers that claim a size; there are no pixels behind them.
  let claims = |width: u32, height: u32| {
    let mut bytes = png(RgbImage::new(1, 1));
    bytes[16..20].copy_from_slice(&width.to_be_bytes());
    bytes[20..24].copy_from_slice(&height.to_be_bytes());
    let mut crc = !0u32;
    for byte in &bytes[12..29] {
      crc ^= u32::from(*byte);
      for _ in 0..8 {
        crc = if crc & 1 == 1 { crc >> 1 ^ 0xedb8_8320 } else { crc >> 1 };
      }
    }
    bytes[29..33].copy_from_slice(&(!crc).to_be_bytes());
    bytes
  };
  assert!(Opened::open(&place.root().join(place.put("Fine.png", &claims(4000, 5600)))).is_ok());
  for (width, height) in [(MAX_SIDE + 1, 10), (10, MAX_SIDE + 1), (6000, 8000), (u32::MAX >> 1, u32::MAX >> 1)] {
    assert!(place.prepare(&place.put("Huge.png", &claims(width, height))).is_err(), "{width}x{height}");
  }
  let heavy = place.put("Heavy.jpg", b"");
  fs::File::options().write(true).open(place.root().join(&heavy)).unwrap().set_len(MAX_FILE_BYTES + 1).unwrap();
  assert!(place.prepare(&heavy).unwrap_err().contains("too large"));
}

#[test]
fn a_file_is_read_no_further_than_its_cap() {
  let place = Place::new();
  let file = place.root().join(place.put("A.jpg", &[7; 100]));
  assert_eq!(read_up_to(&file, 100).unwrap().len(), 100);
  assert!(read_up_to(&file, 99).is_err());
}

#[test]
fn no_copy_is_written_inside_the_card_folder() {
  let place = Place::new();
  let picture = place.put("A.jpg", &jpeg(&drawing(800, 1120)));
  let inside = Pictures::new(place.root().join("cache"), CACHE_BYTES);
  assert!(inside.prepare(&place.root(), &picture).is_err());
  assert!(!place.root().join("cache").exists());
}

#[test]
fn only_pictures_of_the_card_folder_are_opened() {
  let place = Place::new();
  let picture = jpeg(&drawing(400, 560));
  let inside = place.put("Buzzer Beater_ It's in.jpg", &picture);
  assert!(resolve(&place.root(), &inside).is_ok());
  fs::write(place.dir.join("Out.jpg"), &picture).unwrap();
  fs::write(place.root().join("Top.jpg"), &picture).unwrap();
  fs::create_dir_all(place.root().join("pics/CUSTOM/Folder.jpg")).unwrap();
  let absolute = place.dir.join("Out.jpg").to_string_lossy().replace('\\', "/");
  for path in [
    "",
    "Top.jpg",
    "pics/CUSTOM/../../Top.jpg",
    "pics/CUSTOM/../../../Out.jpg",
    "pics/CUSTOM/..\\..\\..\\Out.jpg",
    "pics/CUSTOM/Thicket/./A.jpg",
    "pics/CUSTOM//Out.jpg",
    "/pics/CUSTOM/Out.jpg",
    "pics/CUSTOM/Missing.jpg",
    "pics/CUSTOM/Folder.jpg",
    "pics/CUSTOM/Thicket/A.jpg:stream.jpg",
    "pics/CUSTOM/C:/Out.jpg",
    "pics/CUSTOM/Thicket/notes.xml",
    "\\\\server\\share\\pics\\CUSTOM\\A.jpg",
    "//server/share/A.jpg",
    "\\\\?\\C:\\A.jpg",
    "\\\\.\\PhysicalDrive0",
    absolute.as_str(),
  ] {
    assert!(resolve(&place.root(), path).is_err(), "{path}");
  }
}

#[test]
fn names_windows_reads_as_something_else_are_refused() {
  for name in ["Sol Ring.jpg", "Constant.jpg", "Com10.png", "Tidy Card  .jpg", "Azura's Star.webp", ".hidden.png", "Comet.jpg"] {
    assert!(is_plain_name(name), "{name}");
  }
  for name in ["CON", "con.jpg", "Nul .png", "aux.a.jpg", "COM1.jpg", "lpt9.png", "COM¹.jpg", "CONIN$.jpg", "a.jpg.", "a ", "a\0.jpg", "a?.jpg", "a/b", "."] {
    assert!(!is_plain_name(name), "{name}");
  }
}

#[cfg(windows)]
#[test]
fn a_card_folder_elsewhere_than_on_a_drive_is_refused() {
  for root in [r"\\server\share\cards", r"\\?\UNC\server\share\cards", r"\\.\C:\cards", r"\\?\GLOBALROOT\Device", r"C:cards", r"\cards", "cards", "//server/share/cards"] {
    assert!(!is_local(Path::new(root)), "{root}");
    assert!(resolve(Path::new(root), "pics/CUSTOM/Thicket/A.jpg").unwrap_err().contains("not on a drive"), "{root}");
  }
  assert!(is_local(Path::new(r"C:\cards")) && is_local(Path::new(r"\\?\C:\cards")));
}

/// A link to a folder: a junction on Windows, which needs no rights.
fn link(to: &Path, at: &Path) {
  #[cfg(windows)]
  {
    let plain = |path: &Path| path.to_string_lossy().replace('/', "\\");
    let made = std::process::Command::new("cmd").args(["/c", "mklink", "/J", &plain(at), &plain(to)]).output().unwrap();
    assert!(made.status.success());
  }
  #[cfg(unix)]
  std::os::unix::fs::symlink(to, at).unwrap();
}

#[test]
fn links_out_of_the_pictures_are_not_followed() {
  let place = Place::new();
  let picture = jpeg(&drawing(400, 560));
  place.put("A.jpg", &picture);
  let outside = place.dir.join("elsewhere");
  fs::create_dir_all(outside.join("CUSTOM/Thicket")).unwrap();
  fs::write(outside.join("A.jpg"), &picture).unwrap();
  fs::write(outside.join("CUSTOM/Thicket/A.jpg"), &picture).unwrap();
  let custom = place.root().join("pics/CUSTOM");
  link(&outside, &custom.join("Out"));
  assert!(custom.join("Out/A.jpg").exists());
  assert!(resolve(&place.root(), "pics/CUSTOM/Out/A.jpg").unwrap_err().contains("outside"));
  // A link that stays inside is fine, and so is a card folder that is itself reached by one.
  link(&custom.join("Thicket"), &custom.join("Same"));
  assert!(resolve(&place.root(), "pics/CUSTOM/Same/A.jpg").is_ok());
  link(&place.root(), &place.dir.join("chosen"));
  assert!(resolve(&place.dir.join("chosen"), "pics/CUSTOM/Thicket/A.jpg").is_ok());
  // The pictures folder as a whole led elsewhere.
  let other = place.dir.join("other");
  fs::create_dir_all(&other).unwrap();
  link(&outside, &other.join("pics"));
  assert!(resolve(&other, "pics/CUSTOM/Thicket/A.jpg").unwrap_err().contains("outside"));
}

/// Counts what is held, to say how much the work needs at its most.
struct Counting;
static HELD: AtomicU64 = AtomicU64::new(0);
static MOST: AtomicU64 = AtomicU64::new(0);
#[global_allocator]
static COUNTING: Counting = Counting;
unsafe impl std::alloc::GlobalAlloc for Counting {
  unsafe fn alloc(&self, layout: std::alloc::Layout) -> *mut u8 {
    let held = HELD.fetch_add(layout.size() as u64, Ordering::Relaxed) + layout.size() as u64;
    MOST.fetch_max(held, Ordering::Relaxed);
    unsafe { std::alloc::System.alloc(layout) }
  }
  unsafe fn dealloc(&self, at: *mut u8, layout: std::alloc::Layout) {
    HELD.fetch_sub(layout.size() as u64, Ordering::Relaxed);
    unsafe { std::alloc::System.dealloc(at, layout) }
  }
}

/// `cargo test --release -- --ignored --nocapture pictures`: what the work costs on this computer.
#[test]
#[ignore = "a measurement"]
fn measure() {
  let image = drawing(1500, 2100);
  let cases = [("jpeg", jpeg(&image)), ("png", png(image.clone())), ("webp", webp(image)), ("png, see-through", png(see_through(1500, 2100)))];
  for (what, bytes) in cases {
    let place = Place::new();
    let paths: Vec<String> = (0..60).map(|n| place.put(&format!("{n}.png"), &bytes)).collect();
    let run = |label: &str| {
      let before = HELD.load(Ordering::Relaxed);
      MOST.store(before, Ordering::Relaxed);
      let start = std::time::Instant::now();
      let next = AtomicU64::new(0);
      std::thread::scope(|scope| {
        for _ in 0..AT_ONCE {
          scope.spawn(|| while let Some(path) = paths.get(next.fetch_add(1, Ordering::Relaxed) as usize) {
            place.prepare(path).unwrap();
          });
        }
      });
      println!("{what} ({} KB each), {label}: {:.1} ms a picture, {AT_ONCE} at once, at most {} MB", bytes.len() / 1024, start.elapsed().as_secs_f64() * 1000.0 / paths.len() as f64, (MOST.load(Ordering::Relaxed) - before) >> 20);
    };
    run("made");
    run("found");
    let copies = place.prepare(&paths[0]).unwrap();
    let size = |name: &str| place.pictures.ready(name).unwrap().unwrap().len() / 1024;
    println!("  copies: {} KB and {} KB", size(&copies.full), size(&copies.table));
  }
}
