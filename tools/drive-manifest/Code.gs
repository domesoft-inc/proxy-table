/**
 * Proxy Table card manifest: lists every card picture and set file in the shared Drive folder with
 * its checksum, so the desktop app downloads only what changed. It also keeps the statistics of
 * finished games that the app sends, in a folder "Match Stats" that it makes itself.
 *
 * Setup, once, by the owner of the folder:
 *   1. script.google.com > New project. Paste this file over Code.gs.
 *   2. Left bar > Services (+) > "Drive API" > version v3 > Add.
 *   3. Put the folder's id in ROOT below (the last part of its link).
 *   4. Pick testStats next to Run and press Run: Google asks for permission to write to Drive.
 *   5. Deploy > New deployment > type "Web app" > Execute as: Me > Who has access: Anyone > Deploy.
 *   6. Send the "Web app URL" to whoever builds the app.
 * After editing this file: Deploy > Manage deployments > edit > Version: New version.
 * A project from before the statistics: paste this file in, put the folder's id back in ROOT (the card
 * list is empty without it), run testStats once and allow it, then do the line above. Without that the script may not write to the Drive, and every upload of statistics fails.
 *
 * POSSIBLE POINT OF FAILURE: step 5 is for the very first time only. "New deployment" gives the script
 * a new address, and every installed app keeps asking the old one (MANIFEST_URL in
 * packages/client/src/desktop/config.ts): what was changed here (the statistics, say)
 * never reaches it, and once the old deployment is archived its cards stop updating too, until it gets
 * a new version of the app. So edit the deployment there is, as in the line above.
 *
 * Adding, changing or deleting cards in the folder needs nothing here: the list is made on request.
 *
 * Expected layout: a folder whose name starts with "Cards" holding one folder per set with the
 * pictures, and a folder whose name starts with "XML" holding <set>.xml for each set.
 */
const ROOT = 'PUT-THE-FOLDER-ID-HERE';
const FOLDER = 'application/vnd.google-apps.folder';

function doGet() {
  const top = children(ROOT);
  const cards = top.find((f) => f.mimeType === FOLDER && /^cards/i.test(f.name));
  const xmls = top.find((f) => f.mimeType === FOLDER && /^xml/i.test(f.name));
  const out = { version: 1, generated: new Date().toISOString(), sets: {}, extra: [] };
  const set = (name) => (out.sets[name] = out.sets[name] || { xml: null, cards: [] });
  if (cards) {
    for (const dir of children(cards.id)) {
      if (dir.mimeType !== FOLDER) continue;
      set(dir.name).cards = children(dir.id).filter((f) => f.mimeType !== FOLDER).map(entry);
    }
  }
  if (xmls) {
    for (const f of children(xmls.id)) {
      if (f.mimeType === FOLDER) continue;
      if (/\.xml$/i.test(f.name)) set(f.name.replace(/\.xml$/i, '')).xml = entry(f);
      else out.extra.push(entry(f));
    }
  }
  // Other files directly in the folder (a list of hosts, for example).
  for (const f of top) if (f.mimeType !== FOLDER) out.extra.push(entry(f));
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function entry(f) {
  return { name: f.name, id: f.id, md5: f.md5Checksum || null, size: Number(f.size || 0), modified: f.modifiedTime };
}

/** Every file and folder directly inside a folder, not in the bin. */
function children(id) {
  const all = [];
  let pageToken;
  do {
    const page = Drive.Files.list({
      q: "'" + id + "' in parents and trashed = false",
      fields: 'nextPageToken, files(id, name, mimeType, md5Checksum, size, modifiedTime)',
      pageSize: 1000,
      orderBy: 'name',
      pageToken: pageToken,
    });
    for (const f of page.files || []) all.push(f);
    pageToken = page.nextPageToken;
  } while (pageToken);
  return all;
}

// ---- Match stats: one file per player in the "Match Stats" folder ----
// POSSIBLE POINT OF FAILURE: "Who has access: Anyone" means whoever has the script's address can write
// here, not only the app, and nothing checks who is asking. They could make any number of player files
// and fill the owner's Drive, or put false games in a player's file. Accepted for a small group of
// friends. If it goes wrong: a limit on the number of files, and a word the app sends along, would stop
// most of it; removing doPost stops all of it, and the card list goes on working.
const STATS_FOLDER = 'Match Stats';
const GAMES_KEPT = 300;

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    return answer(stats(e.postData.contents));
  } catch (error) {
    return answer({ ok: false, error: String(error) });
  } finally {
    lock.releaseLock();
  }
}

function answer(out) {
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function stats(text) {
  if (text.length > 1000000) throw new Error('Too big');
  const ask = JSON.parse(text);
  if (!/^[a-z0-9-]{8,64}$/i.test(ask.player)) throw new Error('Bad player');
  const folder = statsFolder();
  const files = folder.getFilesByName(ask.player + '.json');
  const file = files.hasNext() ? files.next() : null;
  const kept = file ? JSON.parse(file.getBlob().getDataAsString()).games : [];
  if (ask.read) return { ok: true, games: kept };

  const fresh = ask.games;
  if (!Array.isArray(fresh) || !fresh.length || !fresh.every(goodGame)) throw new Error('Bad games');
  // A game sent twice, or whose ending was taken back, is replaced rather than counted twice.
  const gone = new Set(fresh.map((g) => g.id).concat(Array.isArray(ask.drop) ? ask.drop : []));
  const games = kept.filter((g) => !gone.has(g.id)).concat(fresh).slice(-GAMES_KEPT);
  const content = JSON.stringify({ version: 1, games: games });
  if (file) file.setContent(content);
  else folder.createFile(ask.player + '.json', content, 'application/json');
  return { ok: true, saved: fresh.map((g) => g.id) };
}

function goodGame(g) {
  return g !== null && typeof g === 'object' && typeof g.id === 'string' && g.id.length > 0 && g.id.length <= 100
    && typeof g.at === 'number' && JSON.stringify(g).length <= 20000;
}

function statsFolder() {
  const root = DriveApp.getFolderById(ROOT);
  const found = root.getFoldersByName(STATS_FOLDER);
  return found.hasNext() ? found.next() : root.createFolder(STATS_FOLDER);
}

/** Run this once by hand: it asks for permission and makes a test file. */
function testStats() {
  const player = 'test-player';
  console.log(stats(JSON.stringify({ player: player, games: [{ id: 'test-game', at: Date.now() }] })));
  console.log(stats(JSON.stringify({ player: player, read: true })));
}
