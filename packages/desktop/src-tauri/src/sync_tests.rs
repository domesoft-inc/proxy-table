//! The shared folder here is a small server on this computer with invented files; nothing in these
//! tests goes further than 127.0.0.1.

use std::io::{BufRead, BufReader};
use std::net::{TcpListener, TcpStream};

use super::*;

type Answer = dyn Fn(&str, usize) -> Reply + Send + Sync;

/// What the server says to one request.
struct Reply {
  status: u16,
  headers: String,
  body: Vec<u8>,
  /// Hang up after this much of the body.
  cut: Option<usize>,
  /// Say nothing for this long first.
  wait: Duration,
}

fn reply(status: u16, body: &[u8]) -> Reply {
  Reply { status, headers: String::new(), body: body.to_vec(), cut: None, wait: Duration::ZERO }
}

struct Server {
  base: String,
  asked: Arc<Mutex<Vec<String>>>,
}

/// `answer` is given the file's id (or the path) and how often it was asked for before.
fn server(answer: Box<Answer>) -> Server {
  let listener = TcpListener::bind("127.0.0.1:0").unwrap();
  let base = format!("http://127.0.0.1:{}", listener.local_addr().unwrap().port());
  let asked = Arc::new(Mutex::new(Vec::new()));
  let (seen, answer) = (asked.clone(), Arc::new(answer));
  std::thread::spawn(move || {
    for stream in listener.incoming().flatten() {
      let (seen, answer) = (seen.clone(), answer.clone());
      std::thread::spawn(move || serve(stream, &seen, &**answer));
    }
  });
  Server { base, asked }
}

fn serve(mut stream: TcpStream, seen: &Mutex<Vec<String>>, answer: &Answer) -> Option<()> {
  let mut reader = BufReader::new(stream.try_clone().ok()?);
  loop {
    let mut first = String::new();
    if reader.read_line(&mut first).ok()? == 0 {
      return None;
    }
    let mut line = String::new();
    while reader.read_line(&mut line).ok()? > 2 {
      line.clear();
    }
    let path = first.split(' ').nth(1)?;
    let what = path.split("id=").nth(1).and_then(|rest| rest.split('&').next()).unwrap_or(path).to_string();
    let before = {
      let mut seen = lock(seen);
      seen.push(what.clone());
      seen.iter().filter(|x| **x == what).count() - 1
    };
    let reply = answer(&what, before);
    std::thread::sleep(reply.wait);
    write!(stream, "HTTP/1.1 {} X\r\nContent-Length: {}\r\n{}\r\n", reply.status, reply.body.len(), reply.headers).ok()?;
    stream.write_all(&reply.body[..reply.cut.unwrap_or(reply.body.len())]).ok()?;
    if reply.cut.is_some() {
      return None;
    }
  }
}

impl Server {
  fn net(&self) -> Arc<Net> {
    fn here(url: &Url) -> bool {
      url.host_str() == Some("127.0.0.1")
    }
    Arc::new(Net::new(here, here, &format!("{}/download", self.base), Duration::from_millis(1)).unwrap())
  }
  fn asked(&self) -> Vec<String> {
    let mut asked = lock(&self.asked).clone();
    asked.sort();
    asked
  }
}

struct Temp(PathBuf);
impl Temp {
  fn new() -> Temp {
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let path = std::env::temp_dir().join(format!("proxy-table-sync-test-{}-{}", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed)));
    fs::create_dir_all(&path).unwrap();
    Temp(path)
  }
  fn put(&self, path: &str, bytes: &[u8]) {
    let at = self.0.join(path);
    fs::create_dir_all(at.parent().unwrap()).unwrap();
    fs::write(at, bytes).unwrap();
  }
  fn get(&self, path: &str) -> Option<Vec<u8>> {
    fs::read(self.0.join(path)).ok()
  }
  fn index(&self) -> Index {
    Folder::open(&self.0).unwrap().unwrap().read_index()
  }
  /// Every file under the folder but the record, in order.
  fn files(&self) -> Vec<String> {
    fn walk(root: &Path, at: &Path, out: &mut Vec<String>) {
      for item in fs::read_dir(at).unwrap().flatten() {
        if item.path().is_dir() {
          walk(root, &item.path(), out);
        } else {
          out.push(item.path().strip_prefix(root).unwrap().to_string_lossy().replace('\\', "/"));
        }
      }
    }
    let mut out = Vec::new();
    walk(&self.0, &self.0, &mut out);
    out.retain(|path| path != STATE_FILE);
    out.sort();
    out
  }
}
impl Drop for Temp {
  fn drop(&mut self) {
    let _ = fs::remove_dir_all(&self.0);
  }
}

fn sum(bytes: &[u8]) -> String {
  hex(Md5::new_with_prefix(bytes))
}

const WOLF: &[u8] = b"picture of a wolf";
const COAST: &[u8] = b"picture of a coast";
const ALPHA: &[u8] = b"<set>Alpha</set>";
const WOLF_AT: &str = "pics/CUSTOM/Alpha/Ash Wolf.png";
const COAST_AT: &str = "pics/CUSTOM/Alpha/Brine's Edge.jpg";
const ALPHA_AT: &str = "customsets/Alpha.xml";

fn listed(name: &str, id: &str, bytes: &[u8]) -> serde_json::Value {
  serde_json::json!({ "name": name, "id": id, "md5": sum(bytes), "size": bytes.len() })
}

fn list_of(cards: Vec<serde_json::Value>) -> Arc<Manifest> {
  let json = serde_json::json!({ "version": 1, "sets": { "Alpha": { "xml": listed("Alpha.xml", "id-alpha-00", ALPHA), "cards": cards } } });
  Arc::new(parse_manifest(json.to_string().as_bytes()).unwrap())
}

fn both() -> Arc<Manifest> {
  list_of(vec![listed("Ash Wolf.png", "id-wolf-000", WOLF), listed("Brine's Edge.jpg", "id-coast-00", COAST)])
}

fn content(id: &str) -> Reply {
  match id {
    "id-alpha-00" => reply(200, ALPHA),
    "id-wolf-000" => reply(200, WOLF),
    "id-coast-00" => reply(200, COAST),
    _ => reply(404, b"no such file"),
  }
}

fn drive() -> Server {
  server(Box::new(|id, _| content(id)))
}

fn sync(temp: &Temp, list: &Arc<Manifest>, server: &Server) -> Result<Outcome, String> {
  tauri::async_runtime::block_on(run(temp.0.clone(), list.clone(), Vec::new(), server.net(), Cancel::new(), Box::new(|_| {})))
}

fn sync_agreed(temp: &Temp, list: &Arc<Manifest>, agreed: &[&str], server: &Server) -> Outcome {
  tauri::async_runtime::block_on(run(temp.0.clone(), list.clone(), agreed.iter().map(|path| path.to_string()).collect(), server.net(), Cancel::new(), Box::new(|_| {}))).unwrap()
}

fn look(temp: &Temp, list: &Arc<Manifest>) -> Compared {
  let folder = Folder::open(&temp.0).unwrap().unwrap();
  compare(&folder, list, &folder.read_index(), &Cancel::new()).unwrap()
}

fn paths(list: &[Want]) -> Vec<&str> {
  list.iter().map(|want| want.path.as_str()).collect()
}

#[test]
fn names_that_could_leave_the_folder_or_name_a_device_are_refused() {
  let long = "a".repeat(201);
  for name in [
    "", ".", "..", "../up.png", "..\\up.png", "/etc", "C:", "C:\\x.png", "x.png:stream", "a\0b", "a\nb", "a\u{85}b", "a\u{202e}gnp.exe", " a", "a ", "a.", "nul", "NUL.png", "nul .png", "con",
    "COM1.xml", "lpt9", "COM¹.png", "conin$", "what?.png", "a*b", "a|b", "<a>", "\"a\"", &long,
  ] {
    assert!(!safe_name(name), "{name:?}");
  }
  for name in ["Ash Wolf.png", "Brine's Edge.jpg", "Éclair // no".replace('/', "").as_str(), ".hidden", "console.png", "com10.png", "a..b.png", &"a".repeat(200)] {
    assert!(safe_name(name), "{name:?}");
  }
}

#[test]
fn only_the_places_of_the_layout_are_ever_written_or_removed() {
  for path in ["cards.xml", "tokens.xml", ALPHA_AT, WOLF_AT] {
    assert!(in_layout(path), "{path}");
  }
  for path in [
    "decks/Mine.cod", "sync-state.json", "customsets/Alpha.txt", "customsets/../cards.xml", "pics/CUSTOM/../x/y.png", "pics/CUSTOM/Alpha", "pics/downloadedPics/A/b.png", "/cards.xml", "C:/cards.xml",
    "customsets\\Alpha.xml", "pics/CUSTOM/Alpha/deep/er.png", "",
  ] {
    assert!(!in_layout(path), "{path}");
  }
}

#[test]
fn every_place_a_list_asks_for_is_one_of_the_layout_however_long_the_names() {
  let long = "x".repeat(200);
  let json = serde_json::json!({ "version": 1, "sets": { &long: { "xml": listed("x.xml", "id-alpha-00", ALPHA), "cards": [listed(&long, "id-wolf-000", WOLF)] } } });
  let wants = wanted(&parse_manifest(json.to_string().as_bytes()).unwrap());
  assert_eq!(paths(&wants), [format!("customsets/{long}.xml"), format!("pics/CUSTOM/{long}/{long}")]);
  for path in [&format!("customsets/{long}x.xml"), "customsets/.xml", "customsets/nul.xml"] {
    assert!(!in_layout(path), "{path}");
  }
}

#[test]
fn a_hostile_list_asks_for_nothing_outside_the_layout() {
  let ok = listed("Ash Wolf.png", "id-wolf-000", WOLF);
  let json = serde_json::json!({ "version": 1, "sets": {
    "..": { "xml": listed("x", "id-000000", WOLF), "cards": [ok] },
    "C:\\Windows": { "xml": null, "cards": [ok] },
    "Alpha": { "xml": null, "cards": [
      ok,
      listed("ASH WOLF.PNG", "id-again-00", COAST),
      listed("../../profile.json", "id-000000", WOLF),
      listed("nul.png", "id-000000", WOLF),
      listed("bad id.png", "id&x=../../", WOLF),
      { "name": "no sum.png", "id": "id-0000000", "md5": null, "size": 3 },
      { "name": "odd sum.png", "id": "id-0000000", "md5": "zz", "size": 3 },
      { "name": 7 }, null, "text",
    ] },
    "cards": { "xml": listed("cards.xml", "id-stock-00", ALPHA), "cards": [] },
    "Beta": 3,
  }, "extra": [listed("hosts.txt", "id-hosts-00", ALPHA), listed("Tokens.xml", "id-token-00", ALPHA)] });
  let list = parse_manifest(json.to_string().as_bytes()).unwrap();
  let mut wants = wanted(&list);
  wants.sort_by(|a, b| a.path.cmp(&b.path));
  assert_eq!(paths(&wants), ["cards.xml", WOLF_AT, "tokens.xml"]);
  assert_eq!(wants[1].id, "id-wolf-000");
}

#[test]
fn a_list_in_another_form_or_too_long_is_refused() {
  for text in ["", "<html>Sign in</html>", "[]", "null", r#"{"version":2,"sets":{}}"#, r#"{"version":1}"#, r#"{"version":1,"sets":[]}"#] {
    assert!(parse_manifest(text.as_bytes()).is_err(), "{text}");
  }
  let many = vec![listed("a.png", "id-0000000", b""); MAX_ENTRIES + 1];
  assert!(parse_manifest(serde_json::json!({ "version": 1, "sets": {}, "extra": many }).to_string().as_bytes()).is_err());
  let server = server(Box::new(|_, _| reply(200, &vec![b' '; MAX_MANIFEST + 1])));
  let answer = tauri::async_runtime::block_on(server.net().manifest(&format!("{}/exec", server.base)));
  assert!(answer.unwrap_err().contains("longer"));
}

#[test]
fn only_googles_own_addresses_are_allowed() {
  let url = |text: &str| Url::parse(text).unwrap();
  assert!(list_address(&url("https://script.google.com/macros/s/x/exec")));
  assert!(list_address(&url("https://script.googleusercontent.com/macros/echo?x=y")));
  assert!(file_address(&url("https://drive.usercontent.google.com/download?id=x")));
  assert!(file_address(&url("https://doc-0a-docs.googleusercontent.com/x")));
  for bad in [
    "http://script.google.com/x", "https://script.google.com:8443/x", "https://me@script.google.com/x", "https://script.google.com.example.com/x", "https://example.com/script.google.com", "https://accounts.google.com/x",
    "https://127.0.0.1/x", "file:///c:/x",
  ] {
    assert!(!list_address(&url(bad)) && !file_address(&url(bad)), "{bad}");
  }
  assert!(!file_address(&url("https://evilgoogleusercontent.com/x")));
  let refused = tauri::async_runtime::block_on(Net::google().unwrap().manifest("https://example.com/exec"));
  assert!(refused.unwrap_err().contains("does not allow"));
}

#[test]
fn a_redirect_is_followed_to_an_allowed_address_only() {
  let json = serde_json::json!({ "version": 1, "sets": {} }).to_string();
  let server = server(Box::new(move |path, _| match path {
    "/exec" => Reply { headers: "Location: /echo\r\n".into(), ..reply(302, b"") },
    "/echo" => reply(200, json.as_bytes()),
    // Were it followed, the answer would be that no connection could be made.
    _ => Reply { headers: "Location: http://localhost:1/stolen\r\n".into(), ..reply(302, b"") },
  }));
  let list = |path: &str| tauri::async_runtime::block_on(server.net().manifest(&format!("{}{path}", server.base)));
  assert!(list("/exec").is_ok());
  assert_eq!(list("/away").unwrap_err(), "the download was sent on to an address this app does not allow");
  let temp = Temp::new();
  let result = sync(&temp, &both(), &server).unwrap();
  assert_eq!(result.failed.len(), 3);
  assert!(result.failed.iter().all(|line| line.ends_with("does not allow")));
  assert!(temp.files().is_empty());
}

#[test]
fn a_first_run_fetches_everything_and_the_next_asks_for_nothing() {
  let (temp, server) = (Temp::new(), drive());
  let told = Arc::new(Mutex::new(Vec::new()));
  let seen = told.clone();
  let result = tauri::async_runtime::block_on(run(temp.0.join("library"), both(), Vec::new(), server.net(), Cancel::new(), Box::new(move |p| lock(&seen).push(p)))).unwrap();
  assert_eq!((result.downloaded, result.removed, result.failed.len(), result.state.len()), (3, 0, 0, 3));
  assert_eq!(temp.files(), ["library/customsets/Alpha.xml", "library/pics/CUSTOM/Alpha/Ash Wolf.png", "library/pics/CUSTOM/Alpha/Brine's Edge.jpg", "library/sync-state.json"]);
  let told = lock(&told);
  let bytes = (WOLF.len() + COAST.len() + ALPHA.len()) as u64;
  assert_eq!((told[0].done, told[0].total, told[0].bytes_total), (0, 3, bytes));
  let last = told.last().unwrap();
  assert_eq!((last.done, last.bytes_done), (3, bytes));
  let library = Temp(temp.0.join("library"));
  let again = look(&library, &both());
  assert_eq!((again.download.len(), again.remove.len(), again.read), (0, 0, 0));
  assert_eq!(sync(&library, &both(), &server).unwrap().downloaded, 0);
  assert_eq!(server.asked().len(), 3);
}

#[test]
fn a_changed_file_is_fetched_a_deleted_one_removed_and_the_players_own_left_alone() {
  let (temp, server) = (Temp::new(), server(Box::new(|id, _| if id == "id-wolf-new" { reply(200, b"a better wolf") } else { content(id) })));
  for (path, text) in [("decks/Mine.cod", "deck"), ("pics/CUSTOM/Alpha/My scan.png", "mine"), ("customsets/Mine.xml", "mine"), ("pics/CUSTOM/Mine/a.png", "mine")] {
    temp.put(path, text.as_bytes());
  }
  sync(&temp, &both(), &server).unwrap();
  let next = list_of(vec![listed("Ash Wolf.png", "id-wolf-new", b"a better wolf")]);
  let result = sync(&temp, &next, &server).unwrap();
  assert_eq!((result.downloaded, result.removed, result.failed.len()), (1, 1, 0));
  assert_eq!(temp.get(WOLF_AT).unwrap(), b"a better wolf");
  assert_eq!(temp.files(), [ALPHA_AT, "customsets/Mine.xml", "decks/Mine.cod", WOLF_AT, "pics/CUSTOM/Alpha/My scan.png", "pics/CUSTOM/Mine/a.png"]);
}

#[test]
fn a_list_that_takes_away_too_much_is_told_from_upkeep() {
  // The same cases as in cardSync.test.ts.
  for (remove, held, much) in [(0, 0, false), (0, 50, false), (1, 1, true), (3, 3, true), (2, 3, false), (9, 12, false), (10, 20, false), (10, 19, true), (11, 21, true), (400, 1000, false), (501, 1000, true)] {
    assert_eq!(removes_too_much(remove, held), much, "{remove} of {held}");
  }
}

#[test]
fn an_empty_list_removes_nothing_until_the_player_agrees() {
  let (temp, server) = (Temp::new(), drive());
  temp.put("pics/CUSTOM/Alpha/My scan.png", b"mine");
  sync(&temp, &both(), &server).unwrap();
  let had = temp.files();
  let empty = Arc::new(parse_manifest(br#"{"version":1,"sets":{}}"#).unwrap());
  // Agreeing to lose some, or as many others, is not agreeing to this.
  for agreed in [&[][..], &[WOLF_AT, COAST_AT], &[WOLF_AT, COAST_AT, "customsets/Beta.xml"]] {
    let result = sync_agreed(&temp, &empty, agreed, &server);
    assert_eq!((result.downloaded, result.removed), (0, 0));
    assert_eq!((temp.files(), temp.index().len()), (had.clone(), 3));
  }
  assert_eq!(sync_agreed(&temp, &empty, &[WOLF_AT, COAST_AT, ALPHA_AT], &server).removed, 3);
  assert_eq!(temp.files(), ["pics/CUSTOM/Alpha/My scan.png"]);
}

#[test]
fn files_are_still_fetched_when_too_many_would_be_removed() {
  let (temp, server) = (Temp::new(), drive());
  let gone: Vec<_> = (0..12).map(|n| format!("pics/CUSTOM/Alpha/Old {n}.png")).collect();
  let record: BTreeMap<_, _> = gone.iter().map(|path| (path, serde_json::json!({ "md5": sum(b"old") }))).collect();
  gone.iter().for_each(|path| temp.put(path, b"old"));
  temp.put(STATE_FILE, &serde_json::to_vec(&record).unwrap());
  let result = sync(&temp, &both(), &server).unwrap();
  assert_eq!((result.downloaded, result.removed, temp.files().len(), result.state.len()), (3, 0, 15, 15));
}

/// A folder holding the listed files and these many more, which the list no longer has.
fn with_old(count: usize) -> (Temp, Vec<String>) {
  let temp = Temp::new();
  let gone: Vec<_> = (10..10 + count).map(|n| format!("pics/CUSTOM/Alpha/Old {n}.png")).collect();
  gone.iter().for_each(|path| temp.put(path, b"old"));
  temp.put(STATE_FILE, &serde_json::to_vec(&gone.iter().map(|path| (path, serde_json::json!({ "md5": sum(b"old") }))).collect::<BTreeMap<_, _>>()).unwrap());
  (temp, gone)
}

/// A list of the set file, these many pictures, and the old files named.
fn list_with(pictures: usize, old: &[String]) -> Arc<Manifest> {
  let mut cards: Vec<_> = (0..pictures).map(|n| listed(&format!("New {n}.png"), "id-wolf-000", WOLF)).collect();
  cards.extend(old.iter().map(|path| listed(split(path).1, "id-old-0000", b"old")));
  list_of(cards)
}

#[test]
fn what_was_held_back_is_not_removed_later_without_a_yes() {
  let (temp, gone) = with_old(12);
  let server = server(Box::new(|id, _| if id == "id-old-0000" { reply(200, b"old") } else { content(id) }));
  let there = || gone.iter().filter(|path| temp.get(path).is_some()).count();
  // Held back; and so many files came that twelve are no longer too many.
  sync(&temp, &list_with(40, &[]), &server).unwrap();
  assert!(!removes_too_much(12, temp.index().len()));
  assert_eq!((sync(&temp, &list_with(40, &[]), &server).unwrap().removed, there()), (0, 12));
  // The same after a look, by a list that takes fewer, and by one that had them all again in between.
  tauri::async_runtime::block_on(check(temp.0.clone(), list_with(40, &[]), Cancel::new())).unwrap();
  assert_eq!((sync(&temp, &list_with(40, &gone[2..]), &server).unwrap().removed, there()), (0, 12));
  sync(&temp, &list_with(40, &gone), &server).unwrap();
  assert_eq!((sync(&temp, &list_with(40, &gone[1..]), &server).unwrap().removed, there()), (0, 12));
  // A yes to two of them is no yes to all, and a yes to all of them is one.
  let agreed: Vec<_> = gone.iter().map(String::as_str).collect();
  assert_eq!((sync_agreed(&temp, &list_with(40, &[]), &agreed[..2], &server).removed, there()), (0, 12));
  assert_eq!((sync_agreed(&temp, &list_with(40, &[]), &agreed, &server).removed, there()), (12, 0));
  // Files never held back are ordinary upkeep still.
  assert_eq!(sync(&temp, &list_with(39, &[]), &server).unwrap().removed, 1);
}

#[test]
fn a_file_the_player_kept_stays_so_when_it_is_fetched_anew() {
  let (temp, gone) = with_old(12);
  let server = drive();
  sync(&temp, &list_with(40, &[]), &server).unwrap();
  let mut cards: Vec<_> = (0..40).map(|n| listed(&format!("New {n}.png"), "id-wolf-000", WOLF)).collect();
  cards.push(listed(split(&gone[0]).1, "id-coast-00", COAST));
  sync(&temp, &list_of(cards), &server).unwrap();
  assert_eq!(temp.get(&gone[0]).unwrap(), COAST);
  assert_eq!(sync(&temp, &list_with(40, &gone[1..]), &server).unwrap().removed, 0);
  assert!(temp.get(&gone[0]).is_some());
}

#[test]
fn the_pages_note_that_a_file_was_kept_is_heeded() {
  let (temp, server) = (Temp::new(), drive());
  sync(&temp, &both(), &server).unwrap();
  let record: BTreeMap<_, _> = temp.index().iter().map(|(path, entry)| (path.clone(), serde_json::json!({ "md5": entry.md5, "kept": path == WOLF_AT }))).collect();
  temp.put(STATE_FILE, &serde_json::to_vec(&record).unwrap());
  let next = list_of(vec![listed("Brine's Edge.jpg", "id-coast-00", COAST)]);
  assert_eq!(sync(&temp, &next, &server).unwrap().removed, 0);
  assert_eq!(sync_agreed(&temp, &next, &[WOLF_AT], &server).removed, 1);
}

#[test]
fn a_record_that_names_other_places_removes_nothing_there() {
  let (temp, server) = (Temp::new(), drive());
  let outside = Temp::new();
  outside.put("keep.png", b"keep");
  temp.put("decks/Mine.cod", b"deck");
  let away = format!("../{}/keep.png", outside.0.file_name().unwrap().to_string_lossy());
  let record = serde_json::json!({ "decks/Mine.cod": { "md5": sum(b"deck") }, away: { "md5": sum(b"keep") }, "sync-state.json": { "md5": sum(b"x") } });
  temp.put(STATE_FILE, record.to_string().as_bytes());
  assert_eq!(sync(&temp, &both(), &server).unwrap().removed, 0);
  assert!(outside.get("keep.png").is_some() && temp.get("decks/Mine.cod").is_some());
}

#[test]
fn what_is_not_the_listed_file_is_never_kept_and_the_old_one_stays() {
  let temp = Temp::new();
  sync(&temp, &both(), &drive()).unwrap();
  let next = list_of(vec![listed("Ash Wolf.png", "id-wolf-bad", b"a better wolf"), listed("Brine's Edge.jpg", "id-gone-000", b"a better coast")]);
  // As long as the listed one but not it; the other is gone.
  let server = server(Box::new(|id, _| if id == "id-wolf-bad" { reply(200, b"a_better_wolf") } else { content(id) }));
  let mut result = sync(&temp, &next, &server).unwrap();
  result.failed.sort();
  assert_eq!(result.failed, [format!("{WOLF_AT}: what arrived is not the file the folder lists"), format!("{COAST_AT}: the download answered 404")]);
  assert_eq!(server.asked(), ["id-gone-000", "id-wolf-bad", "id-wolf-bad", "id-wolf-bad"]);
  assert_eq!((temp.get(WOLF_AT).unwrap(), temp.get(COAST_AT).unwrap()), (WOLF.to_vec(), COAST.to_vec()));
  // Asked for again next time.
  assert_eq!(paths(&look(&temp, &next).download), [WOLF_AT, COAST_AT]);
  assert_eq!(temp.files(), [ALPHA_AT, WOLF_AT, COAST_AT]);
}

#[test]
fn a_download_cut_short_or_refused_for_now_is_tried_again() {
  let temp = Temp::new();
  let server = server(Box::new(|id, before| match (id, before) {
    ("id-wolf-000", 0) => Reply { cut: Some(5), ..reply(200, WOLF) },
    ("id-coast-00", 0) => reply(503, b"busy"),
    ("id-coast-00", 1) => reply(200, &[b'x'; 5000]),
    _ => content(id),
  }));
  let result = sync(&temp, &both(), &server).unwrap();
  assert_eq!((result.downloaded, result.failed.len()), (3, 0));
  assert_eq!(server.asked().len(), 6);
  assert_eq!(temp.files(), [ALPHA_AT, WOLF_AT, COAST_AT]);
}

#[test]
fn a_file_too_large_is_not_asked_for() {
  let (temp, server) = (Temp::new(), drive());
  let huge = serde_json::json!({ "name": "Huge.png", "id": "id-huge-000", "md5": sum(b""), "size": MAX_FILE + 1 });
  let result = sync(&temp, &list_of(vec![huge]), &server).unwrap();
  assert_eq!(result.failed, ["pics/CUSTOM/Alpha/Huge.png: it is larger than this app accepts"]);
  assert_eq!(server.asked(), ["id-alpha-00"]);
}

#[test]
fn sizes_that_add_up_to_more_than_a_number_holds_are_only_refused() {
  let (temp, server) = (Temp::new(), drive());
  let huge = |name: &str, id: &str| serde_json::json!({ "name": name, "id": id, "md5": sum(WOLF), "size": u64::MAX });
  let result = sync(&temp, &list_of(vec![huge("A.png", "id-wolf-000"), huge("B.png", "id-wolf-000")]), &server).unwrap();
  assert_eq!((result.downloaded, result.failed.len()), (1, 2));
}

#[test]
fn without_a_connection_the_rest_is_left_for_next_time() {
  let temp = Temp::new();
  // A port that was free a moment ago, with nobody behind it.
  let port = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
  let nobody = Server { base: format!("http://127.0.0.1:{port}"), asked: Arc::default() };
  let cards = (0..40).map(|n| listed(&format!("Card {n}.png"), "id-0000000", WOLF)).collect();
  let result = sync(&temp, &list_of(cards), &nobody).unwrap();
  assert_eq!((result.downloaded, result.failed.len()), (0, 41));
  assert!(result.failed[0].ends_with("no connection could be made"));
  assert!(result.failed[40].ends_with("the connection was lost"));
}

#[test]
fn what_a_crash_left_is_removed_and_nothing_that_only_looks_like_it() {
  let (temp, server) = (Temp::new(), drive());
  let left = format!("{PART_START}{}{PART_END}", "0".repeat(24));
  for dir in ["", "customsets/", "pics/CUSTOM/Alpha/"] {
    temp.put(&format!("{dir}{left}"), b"half a pic");
  }
  temp.put("pics/CUSTOM/Alpha/.ptsync-mine.part", b"mine");
  sync(&temp, &list_of(vec![listed("Ash Wolf.png", "id-wolf-000", WOLF)]), &server).unwrap();
  let mut left_over = temp.files();
  left_over.retain(|path| path.contains(PART_START));
  assert_eq!(left_over, ["pics/CUSTOM/Alpha/.ptsync-mine.part"]);
}

#[test]
fn a_file_is_replaced_in_one_step() {
  let temp = Temp::new();
  temp.put("a.png", b"old");
  let mut part = Part::new(&temp.0).unwrap();
  part.write(b"new and longer").unwrap();
  assert_eq!(temp.get("a.png").unwrap(), b"old");
  let at = part.keep(&temp.0.join("a.png")).unwrap();
  assert_eq!((temp.get("a.png").unwrap(), at.size), (b"new and longer".to_vec(), 14));
  drop(Part::new(&temp.0).unwrap());
  assert_eq!(temp.files(), ["a.png"]);
}

#[test]
fn the_record_is_believed_only_while_size_and_time_agree() {
  let (temp, server) = (Temp::new(), drive());
  sync(&temp, &both(), &server).unwrap();
  // Same content, other time: read once, then known again.
  let file = OpenOptions::new().write(true).open(temp.0.join(WOLF_AT)).unwrap();
  file.set_modified(UNIX_EPOCH + Duration::from_secs(1_000_000)).unwrap();
  drop(file);
  let stale = look(&temp, &both());
  assert_eq!((stale.read, stale.download.len()), (1, 0));
  tauri::async_runtime::block_on(check(temp.0.clone(), both(), Cancel::new())).unwrap();
  assert_eq!(look(&temp, &both()).read, 0);
  // Damaged: fetched again, and the record says what is really there, for the page too.
  temp.put(WOLF_AT, b"picture of a w0lf");
  let damaged = look(&temp, &both());
  assert_eq!(paths(&damaged.download), [WOLF_AT]);
  assert_eq!(damaged.index[WOLF_AT].md5, sum(b"picture of a w0lf"));
  // Deleted by hand: fetched again.
  fs::remove_file(temp.0.join(COAST_AT)).unwrap();
  assert_eq!(paths(&look(&temp, &both()).download), [WOLF_AT, COAST_AT]);
}

#[test]
fn a_broken_record_is_made_again_from_the_files() {
  let (temp, server) = (Temp::new(), drive());
  sync(&temp, &both(), &server).unwrap();
  let good = temp.index();
  for text in ["{ not json", "[]", r#"{"customsets/Alpha.xml":{"md5":7}}"#, ""] {
    temp.put(STATE_FILE, text.as_bytes());
    let found = look(&temp, &both());
    assert_eq!((found.read, found.download.len()), (3, 0), "{text}");
    assert_eq!(found.index, good);
  }
  // A file of the player's own that the list does not name is not taken into the record.
  temp.put("pics/CUSTOM/Alpha/My scan.png", b"mine");
  assert_eq!(look(&temp, &both()).index, good);
}

/// Sets when a file was last changed, in milliseconds from now.
fn date(temp: &Temp, path: &str, from_now: i64) {
  let (now, by) = (std::time::SystemTime::now(), Duration::from_millis(from_now.unsigned_abs()));
  let at = if from_now < 0 { now - by } else { now + by };
  OpenOptions::new().write(true).open(temp.0.join(path)).unwrap().set_modified(at).unwrap();
}

#[test]
fn the_pages_record_is_taken_over_without_reading_the_files() {
  let (temp, server) = (Temp::new(), drive());
  sync(&temp, &both(), &server).unwrap();
  let good = temp.index();
  let pages: BTreeMap<_, _> = good.iter().map(|(path, entry)| (path, serde_json::json!({ "md5": entry.md5 }))).collect();
  temp.put(STATE_FILE, &serde_json::to_vec(&pages).unwrap());
  // The files land one by one and the record after them; here all may be of one millisecond.
  date(&temp, STATE_FILE, 60_000);
  let found = look(&temp, &both());
  assert_eq!((found.read, found.download.len()), (0, 0));
  assert_eq!(found.index, good);
}

#[test]
fn a_file_damaged_since_the_page_wrote_its_record_is_read_and_fetched_again() {
  let (temp, server) = (Temp::new(), drive());
  sync(&temp, &both(), &server).unwrap();
  let pages: BTreeMap<_, _> = temp.index().iter().map(|(path, entry)| (path.clone(), serde_json::json!({ "md5": entry.md5 }))).collect();
  temp.put(STATE_FILE, &serde_json::to_vec(&pages).unwrap());
  // As long as it was.
  temp.put(WOLF_AT, b"picture of a w0lf");
  date(&temp, STATE_FILE, 60_000);
  date(&temp, WOLF_AT, 120_000);
  let found = look(&temp, &both());
  assert_eq!((found.read, paths(&found.download)), (1, vec![WOLF_AT]));
  sync(&temp, &both(), &server).unwrap();
  assert_eq!(temp.get(WOLF_AT).unwrap(), WOLF);
}

#[test]
fn a_file_of_the_same_millisecond_as_the_pages_record_is_read_once() {
  let (temp, server) = (Temp::new(), drive());
  sync(&temp, &both(), &server).unwrap();
  let pages: BTreeMap<_, _> = temp.index().iter().map(|(path, entry)| (path.clone(), serde_json::json!({ "md5": entry.md5 }))).collect();
  temp.put(STATE_FILE, &serde_json::to_vec(&pages).unwrap());
  temp.put(WOLF_AT, b"picture of a w0lf");
  // Within one millisecond, the damage after the record.
  let at = UNIX_EPOCH + Duration::from_millis(4_000_000_000_000);
  for (path, at) in [(STATE_FILE, at + Duration::from_micros(200)), (WOLF_AT, at + Duration::from_micros(700))] {
    OpenOptions::new().write(true).open(temp.0.join(path)).unwrap().set_modified(at).unwrap();
  }
  let found = look(&temp, &both());
  assert_eq!((found.read, paths(&found.download)), (1, vec![WOLF_AT]));
  // From then on the record has its size and time.
  tauri::async_runtime::block_on(check(temp.0.clone(), both(), Cancel::new())).unwrap();
  assert_eq!(look(&temp, &both()).read, 0);
}

#[test]
fn stopping_leaves_no_half_file_and_keeps_what_had_landed() {
  let temp = Temp::new();
  let server = server(Box::new(|id, _| if id == "id-wolf-000" { Reply { wait: Duration::from_secs(20), ..content(id) } } else { content(id) }));
  let cancel = Cancel::new();
  let stop = cancel.clone();
  let started = Instant::now();
  // Stopped once the other two are in and the third is under way.
  let tell = move |p: Progress| {
    if p.done == 2 {
      stop.set();
    }
  };
  let tell = Box::new(tell);
  let net = server.net();
  let watched = cancel.clone();
  let path = temp.0.clone();
  let look_on = std::thread::spawn(move || {
    // Progress is told at most every so often: stop by the files if it kept quiet.
    while !(path.join(ALPHA_AT).exists() && path.join(COAST_AT).exists()) && started.elapsed() < Duration::from_secs(10) {
      std::thread::sleep(Duration::from_millis(5));
    }
    std::thread::sleep(Duration::from_millis(50));
    watched.set();
  });
  let result = tauri::async_runtime::block_on(run(temp.0.clone(), both(), Vec::new(), net, cancel, tell));
  look_on.join().unwrap();
  assert_eq!(result.unwrap_err(), CANCELLED);
  assert!(started.elapsed() < Duration::from_secs(10));
  assert_eq!(temp.files(), [ALPHA_AT, COAST_AT]);
  assert_eq!(temp.index().len(), 2);
}

#[test]
fn a_folder_that_is_a_link_is_not_followed() {
  let (temp, other, server) = (Temp::new(), Temp::new(), drive());
  let link = temp.0.join("customsets");
  // A junction needs no rights on Windows, where a symbolic link does.
  #[cfg(windows)]
  assert!(std::process::Command::new("cmd").args(["/c", "mklink", "/J"]).arg(&link).arg(&other.0).output().unwrap().status.success());
  #[cfg(unix)]
  std::os::unix::fs::symlink(&other.0, &link).unwrap();
  assert!(sync(&temp, &both(), &server).unwrap_err().contains("link"));
  assert!(other.files().is_empty() && server.asked().is_empty());
}

#[test]
#[cfg(windows)]
fn network_and_device_paths_are_refused() {
  for path in ["\\\\server\\share\\cards", "\\\\?\\UNC\\server\\share", "\\\\.\\C:\\cards", "cards", "C:cards", "\\cards", "C:\\cards\\..\\Windows"] {
    assert!(!on_a_drive(Path::new(path)), "{path}");
  }
  assert!(on_a_drive(Path::new("C:\\cards")));
}

/// The most memory this process has used so far, in bytes, as Windows counts it.
fn peak_memory() -> String {
  let ask = format!("(Get-Process -Id {}).PeakWorkingSet64", std::process::id());
  let answer = std::process::Command::new("powershell").args(["-NoProfile", "-Command", &ask]).output();
  answer.map_or("unknown".into(), |out| String::from_utf8_lossy(&out.stdout).trim().to_string())
}

/// Not a check: how long a first sync of a realistic size takes from a server on this computer.
/// SYNC_BENCH_DIR=<an empty folder> cargo test --release -- --ignored --nocapture first_sync
#[test]
#[ignore]
fn first_sync_of_a_realistic_size() {
  let temp = Temp(PathBuf::from(std::env::var("SYNC_BENCH_DIR").expect("SYNC_BENCH_DIR")).join("sync-bench"));
  let mut x = 1u64;
  let noise: Arc<Vec<u8>> = Arc::new(
    (0..48 << 20)
      .map(|_| {
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        x as u8
      })
      .collect(),
  );
  // 3,000 pictures of 0.3 to 3 MB, 30 set files of 200 kB, one list of 40 MB.
  let size = |n: usize| if n < 3000 { 300_000 + n * 900 } else if n < 3030 { 200_000 } else { 40_000_000 };
  let part = move |n: usize| n * 7..n * 7 + size(n);
  let file = |n: usize, name: String| listed(&name, &format!("id-{n:08}"), &noise[part(n)]);
  let sets: serde_json::Map<_, _> = (0..30)
    .map(|s| (format!("Set {s}"), serde_json::json!({ "xml": file(3000 + s, "x".into()), "cards": (0..100).map(|c| file(s * 100 + c, format!("Card {c}.png"))).collect::<Vec<_>>() })))
    .collect();
  let json = serde_json::json!({ "version": 1, "sets": sets, "extra": [file(3030, "cards.xml".into())] }).to_string();
  let list = Arc::new(parse_manifest(json.as_bytes()).unwrap());
  let bytes = noise.clone();
  let server = server(Box::new(move |id, _| reply(200, &bytes[part(id[3..].parse().unwrap())])));
  let events = Arc::new(AtomicU32::new(0));
  let count = events.clone();
  println!("peak memory before, with the server's 50 MB of content: {}", peak_memory());
  let started = Instant::now();
  let tell = Box::new(move |_| {
    count.fetch_add(1, Ordering::Relaxed);
  });
  let result = tauri::async_runtime::block_on(run(temp.0.clone(), list.clone(), Vec::new(), server.net(), Cancel::new(), tell)).unwrap();
  let took = started.elapsed();
  assert_eq!((result.downloaded, result.failed.len()), (3031, 0));
  println!("peak memory after: {}", peak_memory());
  println!("first sync: {took:?}, {} progress messages, list {} bytes, record {} bytes", events.load(Ordering::Relaxed), json.len(), serde_json::to_vec(&result.state).unwrap().len());
  let started = Instant::now();
  assert_eq!(look(&temp, &list).read, 0);
  println!("nothing to do: {:?}", started.elapsed());
  fs::remove_file(temp.0.join(STATE_FILE)).unwrap();
  let started = Instant::now();
  assert_eq!(look(&temp, &list).read, 3031);
  println!("record lost, every file read: {:?}", started.elapsed());
}
