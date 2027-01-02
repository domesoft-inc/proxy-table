# The desktop app

For people (and assistants) working on the code. Players need none of this: they run the installer
from the repo's Releases page once, and the app updates itself after that.

## What it is

The same client as the browser version, in a Tauri window (`packages/desktop`, a small Rust shell;
the client stays TypeScript in `packages/client`). Nobody serves the app, so these things differ
from the browser, all under `packages/client/src/desktop/` and switched on by `isDesktopApp()`:

- **Cards.** The app keeps its own card folder, laid out as Cockatrice lays out its data folder
  (`customsets/`, `pics/CUSTOM/<set>/`, `decks/`, `cards.xml`, `tokens.xml`), so the ordinary card
  loader reads it. On start it compares the folder with the group's shared Google Drive folder and
  fetches only what is new or changed. `startScreen.ts` is the screen; the work is done by the shell
  (`src-tauri/src/sync.rs`, asked through `shellSync.ts`). When the shell fails, the page does the
  same itself (`cardSync.ts` plans, `syncRun.ts` carries out), so a rule changed in one must be
  changed in the other. A first run can take the files from a Cockatrice folder already
  on the computer, matched by content (`migrate.ts`). The player may keep the folder anywhere
  (`library.ts`); the default is `library` in the app's local data folder. **Re-scan cards** on
  the home screen does the same again without a restart (`rescan.ts`).
- **Card pictures.** The page never reads an original from the card folder. The shell
  (`packages/desktop/src-tauri/src/pictures.rs`) makes the two copies the screen shows, 672 and 336
  pixels wide, and serves them at `http://cardpic.localhost/<name>`; the page asks for a picture by its
  place in the card folder and gets those names (`shellPictures.ts`). Copies are kept in
  `card-pictures` in the app's local data folder, at most 512 MB, the longest unused going first; the
  folder can be deleted at any time. A picture the shell refuses (damaged, over 64 MB or 24 million
  pixels, in ink colours, or in a card folder on a network drive) is read and shrunk by the page, as in
  a browser. The sizes and rules are those of `data/shrinkImage.ts`: change both together, and raise
  `RECIPE` in `pictures.rs`. Pictures from Scryfall are in the browser's own storage, not in files, and
  stay with the page.
- **Reading the cards.** The shell reads and parses `cards.xml`, `tokens.xml` and `customsets/*.xml`
  (`src-tauri/src/cards.rs`, called from `cardLists.ts`) and hands the window the finished cards in
  a compact form (`cards/pack.rs`, read by `data/cardPack.ts`), so the page never holds the XML. What
  was read is kept in `card-lists` in the app's local data folder, one file per card file, and used
  again while the card file's time and size stay the same; that folder can be deleted at any time.
  The TypeScript parser (`packages/shared/src/cockatriceXml.ts`) decides what a file means. The
  shell's reads well-formed files only and declines any other; the page then reads that file itself,
  as it does in the browser.
- **Game server.** The app asks every address in the shared folder's `hosts.txt` and uses the first
  in list order that answers (`net/findHost.ts`, the server card in `ui/lobby.ts`). A player can
  type an address of their own, which is tried first.
- **Updates.** On start it looks at the latest GitHub release and offers it (`update.ts`).
  On the first start after an update the home screen shows what is new since the version the player had
  (`showNewsAfterUpdate` in `screens.ts`). The notes are `docs/PATCH-NOTES.md`, which is built into the app.
- **Decks.** "My decks" live in the app's own storage. Each is also written as a `.cod` file, into `decks` in the
  app's data folder or a folder the player chose instead ("Open…" in the deck editor; `deckCopies.ts`), and a
  `.cod` file put there by hand becomes one of My decks; the app never writes over or
  removes it (`deckFolder.ts`). Exports ask where to save (`data/saveFile.ts`, `exportDecks.ts`). The app has
  no access to the Documents folder: up to 0.1.23 it kept copies in **Documents\Proxy Table Decks** unasked,
  and those files are left as they are.
- **Hosting.** "Host a game" on the home screen (`hosting.ts`, `hostCard.ts`) starts the game
  server that ships inside the app, on this computer only (127.0.0.1:8787), and runs
  `tailscale funnel 8787` so Tailscale gives it a public address. Each host uses their own free
  Tailscale account; players need none. Both programs are children of the app and end with it.
  The address goes into `hosts.txt` once, by whoever keeps the shared folder. The server is
  `release/ProxyTable.exe` (Node's single-executable build, `scripts/build-server.mjs`), which the
  workflow builds with `npm run package -- --sidecar` and Tauri bundles from
  `packages/desktop/src-tauri/binaries/` (not committed).

The player's profile is `profile.json` in the app's local data folder (`profileFile.ts`). Beside it
are `profile.json.bak` (before the last write), `profile.json.start` (before the first write since
the app was started) and, if one was ever found broken, `profile.json.damaged`; to go back to one,
use "Restore a backup" under XP & Challenges. Before each write the file is read again, so two open
copies of the app keep each other's changes.

## Card workshop

**Card workshop**, at the top of the home screen, edits the set files. It never writes to the card folder. It
keeps its own folder, `workshop` in the app's local data folder:

- `upload\XML's\<set>.xml`: your edited copy of each set you have changed.
- `base\` and `state\`: what each copy was made from, so a card's changes can be undone. A record that
  is found damaged is kept beside itself as `.damaged` and worked out again from the files.

Renaming a card also renames it in its own rules text, where other cards say "named" or
"Partner with" it, and on the cards that link to it (its tokens, its other face), in every
set, unless another card has the old or new name. Two cards with one name, or one number in a set,
are marked as warnings; nothing is refused. The mana cost is picked as symbols and a number, and is
written one way (`2WW`, with braces only round two-part symbols).

Split, adventure, aftermath and flip cards have a box for each half. Double-faced cards are two
cards linked together: choose the back face under **Layout and faces**. **Color** follows the mana
cost until you set it yourself, which is how tokens and back faces get one. A battle's defense is the
**Defense** box. Joke-set symbols the picker lacks can be typed into the card's XML.

**Import from Card Anvil** takes the .zip Card Anvil exports and adds the cards you tick to the set
on screen. Cards the set already has are left unticked. Pictures are not brought in yet. Each card
shows **How the game reads it**, and **Needs your hands** lists those the engine does not do by itself.

Tokens have a **Spaces at end** box beside the name. Card files tell tokens of one name apart this
way ("Soldier", "Soldier "), and the game picks the one that fits. Give each its own number, and name
its picture file the same way.

For one card, copy its JSON in Card Anvil and press **Paste a card**: it is read straight from the clipboard. Ctrl+V does
the same. A new
card gets the set's next number.

Tokens have no cost to take a color from, so an import takes it from Card Anvil's color identity, and
tokens that share a name are renamed by color, keyword or size ("White 44 Soldier"). The **Color**
box sets either by hand.

The card list can be split into groups: **+ New group**, then drag cards onto a group, or pick one
in the **Group** menu under a card. Ctrl-click or Shift-click picks several. Card Anvil's groups come
with an import. Groups are only yours: they are not written into the set files.

**Files to upload** shows the edited set files in that `upload` folder.

**Copy current XMLs** copies the set files as the app has them now, without your unuploaded changes, to
a `Current XMLs` folder inside a folder you pick, for editing by hand. The app never writes there again:
pressing it again makes `Current XMLs (2)`. The workshop does not read your edits to these files.

The card list shows only the cards you brought from Card Anvil, with their other faces. The others stay
in the set files, and are listed after **Copy current XMLs**, until the workshop is closed. A card
brought in before the list worked this way appears once you tick it in an import again, which replaces
its fields with Card Anvil's.

**Keywords** opens a search over every keyword and what it means: first the ones your own sets invent (from the
explanation in brackets on a card), with how many cards use each, then the game's.

**Import from Card Anvil** also lets you choose which group of the set the ticked cards go into.

To give the others your changes, press **Files to upload**. A file window opens: drag the set files
from it into the `XML's` folder of the shared Google Drive folder, replacing the old ones. When the
app next brings those files down, the copies are dropped by themselves. Unuploaded cards are not
used in games yet.

## The shared card folder

A Google Drive folder, shared as "anyone with the link", owned by whoever makes the group's cards:

    Cards/<set>/<picture files>
    XML's/<set>.xml          one per set, named as the set's folder
    XML's/cards.xml          the stock card list, as Cockatrice's Oracle downloads it
    XML's/tokens.xml         the stock token list
    hosts.txt                one game-server address a line; lines starting with # are notes
    bot-lines.txt            optional: more lines for computer players (docs/bot-lines.example.txt)
    Match Stats/<id>.json    made by the script: the last 300 games of one player

The app cannot list a Drive folder by itself, so the folder's owner deploys
`tools/drive-manifest/Code.gs` as a Google Apps Script web app (steps in that file). It answers
with every file's name, id, checksum and size. Its address is `MANIFEST_URL` in
`packages/client/src/desktop/config.ts`; change it there if that address ever changes.
Update the script by editing its existing deployment: a new deployment has a new address, which apps
already installed do not know. A script from before the statistics also needs `testStats` run once in
its editor, or it may not write to the Drive and every upload fails.

The same script keeps match statistics. After a paid rules game the app posts that player's figures
(`desktop/statsUpload.ts`), which wait in the window's `localStorage` until the script answers that
they are saved, and are then deleted there. What could not be sent is tried again every five minutes
and at the next start. Nothing in the app reads them back yet. The script can (`{player, read: true}`).

Files are downloaded by the shell, not the window: Google refuses a download asked for by a page
of another site. The addresses allowed are in `sync.rs` for the sync, and in
`capabilities/default.json` for what the page fetches through the shell (`hosts.txt`, and the sync
when it falls back). A file whose checksum does not match the list is not kept.

The page may also fetch YouTube's search page through the shell, for the casino's TV
(`casino/floor/youtube.ts`): it has no key, and breaks if YouTube changes the page.

`sync-state.json` in the card folder records what the sync put there: only files it names are ever
removed. The shell also notes each file's size and time, and reads a file again only when those have
changed. A synced file that was changed or damaged on this computer is fetched again; files of the
player's own are left alone unless the shared folder has one of the same name.

A list that would remove every synced file, or ten or more that are over half of them, is more likely
broken than meant. The player is then asked, and until they agree nothing is removed; new files are
still fetched. Files that stayed this way are marked `kept` in the record, and from then on are removed
only after a yes, however few they are by then. A yes holds for the files asked about and no others
(`needsYes` in `cardSync.ts`, `needs_yes` in `sync.rs`).

## Trying a change

**Players use the desktop app only, so try a change that players see in the app before counting it as
done.** The browser is fine while working on it and for quick checks, but say which of the two a
change was tried in.

Most of the app is the client, and most client work needs no desktop build:

- `npm test` and `npm run typecheck` from the root, as for everything else. The desktop logic
  (sync planning, the downloader, migration, host finding, checksums) is unit-tested with fakes.
- `npm run server` and `npm run client`, then the Vite address in a browser. The browser version
  never runs the code under `desktop/`. Players use the app only, so the browser is a way to work
  on the client, not something to ship for.

To try the app itself there are two ways:

- **Let GitHub build it.** Every push to a branch that touches the app runs the `desktop`
  workflow, which keeps a bare `proxy-table.exe` (and `proxy-table-server.exe`, which
  must stay in the same folder for "Host a game") for a week under the run's "Artifacts". It needs
  no install and uses the same card folder and settings as an installed copy. It is a **test build**
  (`VITE_TEST_BUILD`, `progress/testBuild.ts`): it runs on a test profile with the casino and the
  sportsbook open, Pizza Rolls to spend and the "Test:" buttons. Your own profile is neither read nor
  written, and it offers no updates.
  It also has the developer tools, which a release does not: Ctrl+Shift+I opens them, and their
  Performance tab records what the window does (feature `devtools` in `Cargo.toml`).
  This is how the app has been tested so far.
- **Build it on Windows**, with Rust and Microsoft's C++ build tools installed:
  `npm run dev -w @proxytable/desktop` (a window on the Vite dev server) or
  `npm run build -w @proxytable/desktop`. Run `npm run package -- --sidecar` first (Node 25.5 or
  newer): the shell will not build without the packed server. It has not been built on Linux or WSL: that needs the
  system packages Tauri lists, and cross-compiling to Windows from there does not work.

The shell's own code has tests: `cargo test` in `packages/desktop/src-tauri`, on Windows, after the
packed server and the client have been built once. No workflow runs them. The sync's use a small server
on the same computer, never the shared folder. `cargo test --release -- --ignored --nocapture` prints
what making the pictures costs.

After a change to `parseCardDatabase`, or to what a `Card` holds, change `src/cards/parse.rs` alike,
raise `PARSER_VERSION` there with `CACHE_VERSION` in `data/cardIndex.ts`, and write the agreed files
again with the environment variable `UPDATE_CARD_PACKS=1` set for `cargo test`. Those files,
`packages/shared/fixtures/card-lists/read/*.bin`, tie the two parsers together: `cargo test` holds the
shell to them and `npm test` holds `parseCardDatabase` to them (`data/cardPack.node.test.ts`).

The window has `dragDropEnabled: false` in `tauri.conf.json`. Leave it: with the shell's own
file-drop handling on, Windows never gives the page a drop, and no card can be dragged on the
table or in the deck editor.

It also has `additionalBrowserArgs`. Setting that replaces the arguments Tauri passes by default
(`--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection`), so they are repeated there; keep
them when adding one. `--js-flags=--max-semi-space-size=4` keeps the page's script engine from
holding on to a large young generation: a game drops a whole state and view at every step, and
without the cap the memory kept for that garbage grew by a hundred megabytes and more.

A change that adds something the window asks the shell for (a file, an address, a plugin) needs
the matching permission in `packages/desktop/src-tauri/capabilities/default.json`, or it fails only
in the built app. A command of the shell's own is also named in `packages/desktop/src-tauri/build.rs`. Keep those permissions narrow.
The shell's own commands in `lib.rs` need none: Tauri lets the app's window call them as long as
`build.rs` declares no `AppManifest`, and each checks what it is asked. A plugin written in the shell
(`pictures`) does need its line.

## Releases

Before a release, read `docs/PATCH-NOTES.md` once more: what stands under **Next version** is what every
player sees after updating. Its heading stays as it is; `node scripts/patch-note.mjs released <x.y.z>`, run
before the next note is written, turns it into the number.

**A release is made by merging to `main` with a new version. Ask the repo's owners before raising
the version or merging, every time.** A release reaches every installed copy, which offers it to
the player on the next start; and a server turns away clients older than itself, so everyone has
to take it. Make one after a batch of changes that have been tried from a branch build, not for
each change.

1. On the branch that carries the last change of the batch, as its last commit before the pull
   request merges, raise the version in the one place it is written, the `version` of the top
   `package.json`: `npm version 0.2.0 --no-git-tag-version` does it and updates the lockfile. The
   desktop app (`tauri.conf.json` points at that file) and `APP_VERSION` in
   `packages/shared/src/version.ts` (what clients and servers tell each other) both read it.
2. Merge that pull request into `main` as usual. If the batch is already on `main`, open a pull
   request that raises only the version, with `[skip review]` in its title (`docs/REVIEWS.md`).
   Never push to `main` directly.
3. The `desktop` workflow sees a version on `main` that has no release yet, builds the installer,
   signs the update, and publishes a GitHub release tagged `desktop-v<version>` with the setup exe
   and `latest.json`. Installed copies read `releases/latest/download/latest.json`.
4. Check it: an installed older copy shows "Proxy Table <version> is out" on its next start.

A merge to `main` that leaves the version as it was makes no release: the run builds an exe to
try, as on any branch, and says so in a warning. That is the way to land work on `main` without
sending it to everyone.

The update is signed with a private key that is not in the repo. It is the repository secret
`TAURI_SIGNING_PRIVATE_KEY` (no password), and whoever made it keeps a backup. Installed copies
trust only updates signed with it: if the key is lost, nobody's copy can update again and everyone
must install afresh from a build with a new key in `tauri.conf.json`. Never commit it or print it.

The installer is not code-signed, so Windows warns when it is run; the group accepts that.

## Not built yet

- Stock card pictures still come from Scryfall as they are first seen.
