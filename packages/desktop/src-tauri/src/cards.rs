//! Loading the card folder's lists for the window: `cards.xml`, `tokens.xml` and `customsets\*.xml`
//! are read and parsed here, so the page never holds the XML, and what was read is kept in the app's
//! own data folder, so the next start parses only what changed. The card folder is only ever read.
//!
//! An error is not shown to anybody: the window then reads that file by itself
//! (packages/client/src/desktop/cardLists.ts).

mod pack;
mod parse;

use std::fs::{self, File};
use std::io::Read;
use std::path::{Component, Path, PathBuf, Prefix};
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::UNIX_EPOCH;

use tauri::Manager;
use tauri_plugin_fs::FsExt;

/// Several times the size of the stock card list.
const MAX_FILE: u64 = 512 * 1024 * 1024;
/// What the saved lists may take together; the ones not written for longest go first.
const MAX_SAVED: u64 = 128 * 1024 * 1024;

/// One file of the card folder, packed (`pack.rs`). `folder` is the card folder the player chose, or
/// none for the app's own; `file` is its path in there. An answer in bytes, not JSON.
#[tauri::command]
pub async fn read_card_list(app: tauri::AppHandle, folder: Option<String>, file: String) -> Result<tauri::ipc::Response, String> {
  let data = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
  let chosen = folder.is_some();
  let folder = folder.map_or_else(|| data.join("library"), PathBuf::from);
  let cache = data.join("card-lists");
  tauri::async_runtime::spawn_blocking(move || {
    let source = Source::find(&folder, &file)?;
    // A folder of the player's is one they picked in the system's folder window, now or in an earlier run.
    if chosen && !app.fs_scope().is_allowed(&source.path) {
      return Err("that folder was not chosen by the player".to_owned());
    }
    source.load(&cache, MAX_SAVED)
  })
  .await
  .map_err(|e| e.to_string())?
  .map(tauri::ipc::Response::new)
}

/// A card list in the card folder, by its real path.
#[derive(Debug)]
struct Source {
  root: PathBuf,
  path: PathBuf,
}

impl Source {
  /// Finds `file` in `folder`. Only the names a card folder has are taken, and only a file that is
  /// really inside it, whatever links lead to.
  fn find(folder: &Path, file: &str) -> Result<Source, String> {
    let names: Vec<&str> = file.split('/').collect();
    let known = match names[..] {
      ["cards.xml" | "tokens.xml"] => true,
      ["customsets", name] => {
        name.len() > 4
          && name.is_char_boundary(name.len() - 4)
          && name[name.len() - 4..].eq_ignore_ascii_case(".xml")
          && !name.contains(|c: char| c.is_control() || matches!(c, '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|'))
      }
      _ => false,
    };
    if !known {
      return Err("not a card list".to_owned());
    }
    if !on_a_disk(folder) {
      return Err("not a folder on this computer".to_owned());
    }
    let root = folder.canonicalize().map_err(|e| e.to_string())?;
    if !on_a_disk(&root) {
      return Err("not a folder on this computer".to_owned());
    }
    // Name by name: a real path on Windows is taken literally, "/" included.
    let path = names.iter().fold(root.clone(), |path, name| path.join(name)).canonicalize().map_err(|e| e.to_string())?;
    if !path.starts_with(&root) || !path.is_file() {
      return Err("not in the card folder".to_owned());
    }
    Ok(Source { root, path })
  }

  fn load(&self, cache: &Path, max_saved: u64) -> Result<Vec<u8>, String> {
    let mut file = File::open(&self.path).map_err(|e| e.to_string())?;
    let key = self.key(&file)?;
    // Nothing is ever written into the card folder, not even when it is the app's data folder itself.
    let outside = cache.parent().and_then(|above| above.canonicalize().ok()).is_some_and(|above| !above.starts_with(&self.root));
    let saved = outside.then(|| cache.join(format!("{:016x}.bin", fnv(self.path.to_string_lossy().as_bytes()))));
    if let Some(packed) = saved.as_deref().and_then(|at| read_saved(at, &key)) {
      return Ok(packed);
    }

    let mut xml = Vec::new();
    file.by_ref().take(MAX_FILE + 1).read_to_end(&mut xml).map_err(|e| e.to_string())?;
    if xml.len() as u64 > MAX_FILE {
      return Err("too large".to_owned());
    }
    let mut packer = pack::Packer::default();
    parse::parse(&xml, |card| packer.add(card)).map_err(|declined| declined.0.to_owned())?;
    drop(xml);
    let packed = packer.finish();

    // A file written to in the meantime is not kept: what was read may be neither the old nor the new.
    // Not being able to keep it only makes the next start slower.
    if let Some(at) = saved.filter(|_| self.key(&file).is_ok_and(|now| now == key))
      && let Err(error) = save(&at, &key, &packed).and_then(|()| prune(cache, &at, max_saved))
    {
      log::warn!("the card list could not be kept: {error}");
    }
    Ok(packed)
  }

  /// What names this version of the file, and of what reads it.
  fn key(&self, file: &File) -> Result<String, String> {
    let about = file.metadata().map_err(|e| e.to_string())?;
    if about.len() > MAX_FILE {
      return Err("too large".to_owned());
    }
    let modified = about.modified().map_err(|e| e.to_string())?;
    let modified = modified.duration_since(UNIX_EPOCH).map_or_else(|e| -(e.duration().as_nanos() as i128), |d| d.as_nanos() as i128);
    Ok(key_of(parse::PARSER_VERSION, &self.path, modified, about.len()))
  }
}

fn key_of(parser: u32, path: &Path, modified: i128, size: u64) -> String {
  format!("{parser}.{}|{modified}|{size}|{}", pack::PACK_VERSION, path.to_string_lossy())
}

/// Whether a path is a plain absolute one: not a network share, nor a device.
fn on_a_disk(path: &Path) -> bool {
  let disk = match path.components().next() {
    Some(Component::Prefix(prefix)) => matches!(prefix.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_)),
    _ => true,
  };
  disk && path.is_absolute()
}

/// FNV-1a: names saved files and notices damaged ones. Not a guard against anybody.
fn fnv(bytes: &[u8]) -> u64 {
  bytes.iter().fold(0xcbf2_9ce4_8422_2325, |hash, byte| (hash ^ u64::from(*byte)).wrapping_mul(0x100_0000_01b3))
}

// A saved list: "PTCC", the key's length (u32), the check of all that follows (u64), the key, the packed cards.
const SAVED: &[u8; 4] = b"PTCC";
const HEAD: usize = 16;

/// The saved cards; none when there are none, they are of another version of the file, or are damaged.
fn read_saved(at: &Path, key: &str) -> Option<Vec<u8>> {
  if fs::metadata(at).ok()?.len() > MAX_FILE {
    return None;
  }
  let mut bytes = fs::read(at).ok()?;
  let body = bytes.strip_prefix(SAVED)?;
  let key_length = u32::from_le_bytes(body.get(..4)?.try_into().ok()?) as usize;
  let check = u64::from_le_bytes(body.get(4..12)?.try_into().ok()?);
  let body = &body[12..];
  if body.get(..key_length)? != key.as_bytes() || fnv(body) != check {
    return None;
  }
  bytes.drain(..HEAD + key_length);
  Some(bytes)
}

fn save(at: &Path, key: &str, packed: &[u8]) -> std::io::Result<()> {
  static COUNT: AtomicU32 = AtomicU32::new(0);
  let mut bytes = Vec::with_capacity(HEAD + key.len() + packed.len());
  bytes.extend_from_slice(SAVED);
  bytes.extend_from_slice(&(key.len() as u32).to_le_bytes());
  bytes.extend_from_slice(&[0; 8]);
  bytes.extend_from_slice(key.as_bytes());
  bytes.extend_from_slice(packed);
  let check = fnv(&bytes[HEAD..]);
  bytes[8..HEAD].copy_from_slice(&check.to_le_bytes());

  if let Some(folder) = at.parent() {
    fs::create_dir_all(folder)?;
  }
  // Written beside it first: two copies of the app may be starting at once.
  let new = at.with_extension(format!("{}-{}.tmp", std::process::id(), COUNT.fetch_add(1, Ordering::Relaxed)));
  let done = fs::write(&new, bytes).and_then(|()| fs::rename(&new, at));
  if done.is_err() {
    let _ = fs::remove_file(&new);
  }
  done
}

/// Removes saved lists, oldest first, until the rest fit in `max`. The one just written stays.
fn prune(cache: &Path, keep: &Path, max: u64) -> std::io::Result<()> {
  let mut saved = Vec::new();
  for entry in fs::read_dir(cache)?.flatten() {
    let Ok(about) = entry.metadata() else { continue };
    if about.is_file() && entry.path().extension().is_some_and(|e| e == "bin" || e == "tmp") {
      saved.push((about.modified().unwrap_or(UNIX_EPOCH), about.len(), entry.path()));
    }
  }
  saved.sort();
  let mut total: u64 = saved.iter().map(|(_, size, _)| size).sum();
  for (_, size, path) in saved {
    if total <= max {
      break;
    }
    if path != keep && fs::remove_file(&path).is_ok() {
      total -= size;
    }
  }
  Ok(())
}

#[cfg(test)]
mod tests;
