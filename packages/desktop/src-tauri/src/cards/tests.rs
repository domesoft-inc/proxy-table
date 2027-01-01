use super::parse::{Card, Declined, Printing, Related, parse};
use super::*;

const FIXTURES: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../shared/fixtures");

fn pack(xml: &[u8]) -> Result<Vec<u8>, Declined> {
  let mut packer = pack::Packer::default();
  parse(xml, |card| packer.add(card))?;
  Ok(packer.finish())
}

fn cards(inside: &str) -> Result<Vec<Card>, Declined> {
  let mut out = Vec::new();
  parse(format!("<cockatrice_carddatabase><cards>{inside}</cards></cockatrice_carddatabase>").as_bytes(), |card| out.push(card))?;
  Ok(out)
}

/// The .xml files of a folder, by name.
fn xml_files(folder: &Path) -> Vec<PathBuf> {
  let mut files: Vec<_> = fs::read_dir(folder).unwrap().map(|e| e.unwrap().path()).filter(|p| p.extension().is_some_and(|e| e == "xml")).collect();
  files.sort();
  assert!(!files.is_empty());
  files
}

/// The .bin beside each file is what this parser made of it, and packages/client/src/data/cardPack.node.test.ts
/// holds the same .bin against what the TypeScript parser makes of the same .xml. So neither side can
/// change what it reads alone. After a change on purpose: `UPDATE_CARD_PACKS=1 cargo test`.
#[test]
fn reads_the_shared_files_as_agreed() {
  let folder = Path::new(FIXTURES).join("card-lists/read");
  let mut sources = xml_files(&folder);
  sources.extend(xml_files(Path::new(FIXTURES)));
  for source in sources {
    let packed = pack(&fs::read(&source).unwrap()).unwrap_or_else(|e| panic!("{source:?}: {e:?}"));
    let agreed = folder.join(source.file_name().unwrap()).with_extension("bin");
    if std::env::var_os("UPDATE_CARD_PACKS").is_some() {
      fs::write(&agreed, &packed).unwrap();
    }
    assert!(fs::read(&agreed).is_ok_and(|bytes| bytes == packed), "{source:?} is read differently from {agreed:?}");
  }
}

#[test]
fn leaves_doubtful_files_to_the_window() {
  for source in xml_files(&Path::new(FIXTURES).join("card-lists/declined")) {
    assert!(pack(&fs::read(&source).unwrap()).is_err(), "{source:?}");
  }
}

#[test]
fn reads_a_whole_card() {
  let found = cards(
    r#"<card><name>Alien </name><text> Fly &amp; hide </text>
    <prop><layout>transform</layout><side>back</side><type>Token Creature</type><maintype>Creature</maintype><manacost>1{W/U}</manacost>
    <cmc>2.5</cmc><colors>WU</colors><coloridentity>W U</coloridentity><pt>1/2</pt><loyalty>3</loyalty></prop><token>1</token>
    <related attach="transform">Other </related><reverse-related>Maker</reverse-related><set num="007" rarity="rare">ABC</set><set>DEF</set></card>"#,
  );
  let expected = Card {
    name: "Alien ".into(),
    text: "Fly & hide".into(),
    type_line: "Token Creature".into(),
    main_type: "Creature".into(),
    mana_cost: "1{W/U}".into(),
    cmc: 2.5,
    colors: "WU".into(),
    color_identity: "WU".into(),
    pt: Some("1/2".into()),
    loyalty: Some("3".into()),
    layout: "transform".into(),
    back: true,
    is_token: true,
    related: vec![Related { name: "Other ".into(), attach: Some("transform".into()) }],
    made_by: vec!["Maker".into()],
    printings: vec![
      Printing { set: "ABC".into(), num: "007".into(), rarity: Some("rare".into()) },
      Printing { set: "DEF".into(), num: String::new(), rarity: None },
    ],
  };
  assert_eq!(found, Ok(vec![expected]));
}

#[test]
fn an_element_written_twice_has_no_text_and_a_nameless_card_is_left_out() {
  let found = cards("<card><name>A</name><text>x</text><text>y</text></card><card><name>B</name><name>C</name></card><card/>").unwrap();
  assert_eq!(found.iter().map(|c| (&*c.name, &*c.text, &*c.layout)).collect::<Vec<_>>(), [("A", "", "normal")]);
}

#[test]
fn numeric_references_stay_as_written_and_forbidden_ones_are_declined() {
  assert_eq!(cards("<card><name>&#8217;&#x41;</name></card>").unwrap()[0].name, "&#8217;&#x41;");
  for odd in ["&#0;", "&#x1F;", "&#xD800;", "&#;", "&#12a;"] {
    assert!(cards(&format!("<card><name>{odd}</name></card>")).is_err(), "{odd}");
  }
}

#[test]
fn never_panics_on_a_cut_or_damaged_file() {
  let whole = fs::read(Path::new(FIXTURES).join("card-lists/read/links-and-printings.xml")).unwrap();
  for at in 0..whole.len() {
    let _ = pack(&whole[..at]);
    for byte in [b'<', b'>', b'"', b'&', b'/', b'!', 0xff] {
      let mut damaged = whole.clone();
      damaged[at] = byte;
      let _ = pack(&damaged);
    }
  }
}

/// A folder of its own for one test, removed afterwards.
struct Folder(PathBuf);

impl Folder {
  fn new(name: &str) -> Folder {
    let at = std::env::temp_dir().join(format!("proxy-table-cards-{}-{name}", std::process::id()));
    let _ = fs::remove_dir_all(&at);
    fs::create_dir_all(at.join("cards/customsets")).unwrap();
    Folder(at)
  }
  fn cards(&self) -> PathBuf {
    self.0.join("cards")
  }
  fn cache(&self) -> PathBuf {
    self.0.join("cache")
  }
  fn write(&self, path: &str, name: &str) {
    let xml = format!("<cockatrice_carddatabase><cards><card><name>{name}</name></card></cards></cockatrice_carddatabase>");
    fs::write(self.0.join(path), xml).unwrap();
  }
  fn load(&self, file: &str) -> Result<Vec<u8>, String> {
    Source::find(&self.cards(), file)?.load(&self.cache(), MAX_SAVED)
  }
  fn saved(&self) -> Vec<PathBuf> {
    fs::read_dir(self.cache()).map(|entries| entries.map(|e| e.unwrap().path()).collect()).unwrap_or_default()
  }
}

impl Drop for Folder {
  fn drop(&mut self) {
    let _ = fs::remove_dir_all(&self.0);
  }
}

fn named(packed: &[u8], name: &str) -> bool {
  packed.windows(name.len()).any(|part| part == name.as_bytes())
}

#[test]
fn takes_only_card_lists_inside_the_folder() {
  let folder = Folder::new("paths");
  folder.write("cards/cards.xml", "Inside");
  folder.write("cards/customsets/A set.XML", "Custom");
  folder.write("cards/other.xml", "Other");
  folder.write("secret.xml", "Outside");
  assert!(folder.load("cards.xml").is_ok());
  assert!(folder.load("customsets/A set.XML").is_ok());
  let refused = [
    "", ".", "other.xml", "tokens.xml", "../secret.xml", "customsets/../cards.xml", "customsets/../../secret.xml", "customsets/..\\..\\secret.xml",
    "customsets/.xml", "customsets", "customsets/", "customsets/a.txt", "customsets/a.xml/b.xml", "/cards.xml", "C:/cards.xml", "C:\\cards.xml",
    "customsets/C:a.xml", "customsets/A set.XML:stream.xml", "customsets/a\0.xml", "\\\\server\\share\\cards.xml", "//server/share/cards.xml", "customsets/é.xm",
  ];
  for file in refused {
    assert!(folder.load(file).is_err(), "{file}");
  }
}

#[test]
fn takes_no_relative_folder_share_or_device() {
  for root in ["", ".", "cards", "..", "relative/cards"] {
    assert!(Source::find(Path::new(root), "cards.xml").is_err(), "{root}");
  }
  #[cfg(windows)]
  for root in [r"\\server\share", r"//server/share", r"\\?\UNC\server\share", r"\\.\C:\", r"\\.\pipe\x", r"C:cards", r"\cards"] {
    assert_eq!(Source::find(Path::new(root), "cards.xml").unwrap_err(), "not a folder on this computer", "{root}");
  }
}

#[test]
fn follows_no_link_out_of_the_folder() {
  let folder = Folder::new("links");
  folder.write("secret.xml", "Outside");
  let link = folder.cards().join("customsets/link.xml");
  #[cfg(unix)]
  let made = std::os::unix::fs::symlink(folder.0.join("secret.xml"), &link);
  // Windows lets only some people make links; a linked folder (a junction) needs no such right.
  #[cfg(windows)]
  let made = std::os::windows::fs::symlink_file(folder.0.join("secret.xml"), &link);
  if made.is_ok() {
    assert_eq!(folder.load("customsets/link.xml").unwrap_err(), "not in the card folder");
  }
  #[cfg(windows)]
  {
    fs::create_dir(folder.0.join("elsewhere")).unwrap();
    folder.write("elsewhere/a.xml", "Outside");
    fs::remove_dir_all(folder.cards().join("customsets")).unwrap();
    let done = std::process::Command::new("cmd").args(["/c", "mklink", "/J"]).arg(folder.cards().join("customsets")).arg(folder.0.join("elsewhere")).output().unwrap();
    assert!(done.status.success());
    assert_eq!(folder.load("customsets/a.xml").unwrap_err(), "not in the card folder");
  }
}

#[test]
fn keeps_what_it_read_and_reads_again_only_what_changed() {
  let folder = Folder::new("cache");
  folder.write("cards/cards.xml", "First");
  let first = folder.load("cards.xml").unwrap();
  let saved = folder.saved();
  assert_eq!(saved.len(), 1);

  // Proof that the saved one is used: it is swapped for another with the same key.
  let source = Source::find(&folder.cards(), "cards.xml").unwrap();
  let key = source.key(&File::open(&source.path).unwrap()).unwrap();
  assert_eq!(read_saved(&saved[0], &key), Some(first));
  save(&saved[0], &key, b"swapped").unwrap();
  assert_eq!(folder.load("cards.xml").unwrap(), b"swapped");

  folder.write("cards/cards.xml", "Second, of another size");
  assert!(named(&folder.load("cards.xml").unwrap(), "Second"));

  // The same size at another time.
  folder.write("cards/cards.xml", "Third., of another size");
  File::options().write(true).open(folder.cards().join("cards.xml")).unwrap().set_modified(UNIX_EPOCH + std::time::Duration::from_secs(1_000_000)).unwrap();
  assert!(named(&folder.load("cards.xml").unwrap(), "Third."));
  // Each file has one place, which is written over.
  assert_eq!(folder.saved(), saved);
}

#[test]
fn does_not_use_a_list_saved_by_another_version_or_for_another_file() {
  let path = Path::new("cards.xml");
  let key = key_of(parse::PARSER_VERSION, path, 5, 6);
  for other in [key_of(parse::PARSER_VERSION + 1, path, 5, 6), key_of(parse::PARSER_VERSION, path, 4, 6), key_of(parse::PARSER_VERSION, path, 5, 7), key_of(parse::PARSER_VERSION, Path::new("tokens.xml"), 5, 6)] {
    assert_ne!(key, other);
    let folder = Folder::new("versions");
    let at = folder.cache().join("x.bin");
    save(&at, &other, b"cards").unwrap();
    assert_eq!((read_saved(&at, &key), read_saved(&at, &other)), (None, Some(b"cards".to_vec())));
  }
}

#[test]
fn reads_the_file_again_when_the_saved_list_is_damaged() {
  let folder = Folder::new("damage");
  folder.write("cards/cards.xml", "Whole");
  let whole = folder.load("cards.xml").unwrap();
  let at = folder.saved().remove(0);
  let saved = fs::read(&at).unwrap();
  let mut damages: Vec<Vec<u8>> = [0, 3, 10, 16, 40, saved.len() - 1].map(|n| saved[..n].to_vec()).into();
  for place in 0..saved.len() {
    let mut damaged = saved.clone();
    damaged[place] ^= 0x41;
    damages.push(damaged);
  }
  for damaged in damages {
    fs::write(&at, &damaged).unwrap();
    assert_eq!(folder.load("cards.xml").unwrap(), whole);
    assert_eq!(fs::read(&at).unwrap(), saved);
  }
}

#[test]
fn writes_nothing_into_the_card_folder_and_works_without_a_place_to_save() {
  let folder = Folder::new("read-only");
  folder.write("cards/cards.xml", "Only read");
  let source = Source::find(&folder.cards(), "cards.xml").unwrap();
  for root in [&source.root, &folder.cards()] {
    assert!(source.load(&root.join("card-lists"), MAX_SAVED).is_ok());
  }
  let inside: Vec<_> = fs::read_dir(folder.cards()).unwrap().map(|e| e.unwrap().file_name()).collect();
  assert_eq!(inside.len(), 2, "{inside:?}");
  // A file where the folder should be.
  assert!(source.load(&folder.0.join("cards/cards.xml/x"), MAX_SAVED).is_ok());
  fs::write(folder.cache(), "in the way").unwrap();
  assert!(folder.load("cards.xml").is_ok());
}

#[test]
fn a_file_that_is_declined_or_gone_leaves_nothing_behind() {
  let folder = Folder::new("declined");
  fs::write(folder.cards().join("cards.xml"), "<cockatrice_carddatabase><cards>").unwrap();
  assert_eq!(folder.load("cards.xml").unwrap_err(), "cut off");
  assert!(folder.load("tokens.xml").is_err());
  assert!(folder.saved().is_empty());
}

#[test]
fn saved_lists_are_bounded_and_the_newest_stays() {
  let folder = Folder::new("bound");
  for name in ["a", "b", "c"] {
    folder.write(&format!("cards/customsets/{name}.xml"), name);
    Source::find(&folder.cards(), &format!("customsets/{name}.xml")).unwrap().load(&folder.cache(), 1).unwrap();
  }
  assert_eq!(folder.saved().len(), 1);
  assert!(named(&fs::read(&folder.saved()[0]).unwrap(), "c.xml"));
}

/// How long the real thing takes: `CARD_BENCH=<file> cargo test --release -- --nocapture times_a_large_file`.
#[test]
fn times_a_large_file() {
  let Some(file) = std::env::var_os("CARD_BENCH") else { return };
  let folder = Folder::new("bench");
  fs::copy(file, folder.cards().join("cards.xml")).unwrap();
  for what in ["parsed", "saved"] {
    let start = std::time::Instant::now();
    let size = folder.load("cards.xml").unwrap().len();
    println!("{what}: {:?}, {size} bytes", start.elapsed());
  }
}
