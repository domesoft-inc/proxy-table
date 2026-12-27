# Handoff: Proxy Table

For whoever picks this up. Last updated: 2026-12-20.

## What this is

An online browser tabletop for Tyler and friends to play their homemade Magic proxy cards. It reads
each player's own Cockatrice folder, does bookkeeping (draw, untap, turns, life, counters) and
highlights castable cards. It never judges or blocks a play. Original name and look, not a copy of
any existing product.

## Get going

1. Install [Git](https://git-scm.com) and [Node.js](https://nodejs.org) 22 or newer. Building
   `ProxyTable.exe` needs Windows and Node 25.5 or newer.
2. Clone and check:
   ```
   git clone https://github.com/domesoft-inc/proxy-table
   cd proxy-table
   npm ci
   npm test
   npm run typecheck
   ```
   Every test should pass; those that need a real Cockatrice folder are skipped.
3. See it with no Cockatrice folder: run `npm run server` and `npm run client` in two terminals, then
   open the Vite address with `?demo` (sample table) or `?fixtures` (real multiplayer with invented
   decks; open two tabs, create a room in one and press Join on its row in the other).
4. Play for real: have Cockatrice with its card database downloaded (run Oracle), the group's custom
   sets in `customsets\`, their pictures in `pics\CUSTOM\<Set>\`, and decks in `decks\`. **The
   sets, pictures and decks are not in this repo**: get them from the group. Then follow
   [docs/PLAYING.md](docs/PLAYING.md).

Tyler's public game link (Tailscale Funnel from Tyler's PC) is https://gametable.tail947478.ts.net.
It works only while Tyler's server is running. Pushing code here does not update it.

## State

Everything in [docs/PLAYING.md](docs/PLAYING.md) and [docs/UI-ENHANCEMENTS.md](docs/UI-ENHANCEMENTS.md)
is built, covered by automated tests, and was driven in a headless browser with two to four players
and with the group's real sets. It has **not** been played in a full real game.

Not tried yet: a real playtest with friends, hearing the sounds, touch screens, Windows and
`ProxyTable.exe` since the last round of fixes, Chrome's own folder window, and play over the
internet link.

Open work, decisions waiting on Tyler and known limits are in [TODO.md](TODO.md).

**Rules engine (in progress, branch `feature/rules-engine`).** The table is manual today. A
Commander-only rules engine that also reads card text is being built in stages as a new pure package,
`packages/rules`, with the manual table kept as a room setting. Stage 1 is done: the engine core
plays whole Commander games in tests (turns, priority, the stack, mana and payment, combat with
keywords, state-based actions, commander rules, mulligans, leaving, the fix tool, per-seat views),
with abilities given as data and anything with an effect resolved by hand. The card-text compiler
(Stage 2) is exported from it. Stage 3a is built: the server hosts the engine in a room created with `mode: 'rules'` and speaks the
rules-room protocol; the client does not know it yet (Stage 3b-3e). What it does, what it does not,
its public API, the protocol as built and where the next stages start are in section 6 of
[docs/RULES-ENGINE.md](docs/RULES-ENGINE.md). Its random-game tests run small by default;
`RULES_PROPERTY_RUNS=300 npm test` is the long run. Its golden replay is
`packages/rules/src/__snapshots__/golden.txt`: change it only on purpose.

The engine now carries out effects itself (Stages 4 and 5 of the plan): an understood spell or
ability resolves without the table doing it by hand, a partly understood one asks only for the part
that was not read, and anything else still resolves by hand. Targets, hexproof, protection and
ward, static abilities read from permanents, Equipment and Auras, the commoner keywords,
replacement effects such as "enters tapped", and triggers that look back are in. What runs, what
does not and what was simplified on purpose is under "Stage 4 and Stage 5" in section 6 of
docs/RULES-ENGINE.md; what card text still cannot say is listed in
`packages/rules/src/text/gaps.ts`. The host also gets `eventsFor` (the events a seat may be sent),
`setupEvents`, `checkDeck` and `isAutomatic` from `packages/rules/src/index.ts`.

## Map

- `packages/shared`: pure logic (Cockatrice XML, mana costs and sources, affordability, decks,
  picture paths, protocol types; `rulesProtocol.ts` is the rules-room protocol). `fixtures/` holds
  invented sets and decks for tests.
- `packages/rules`: the rules engine (pure, no Node or DOM, plain JSON state). `src/index.ts` is
  the public API (`newGame`, `apply`, `viewFor`, `legalActions`, `defaultAnswer`, `waitingOn`);
  `src/contracts.ts` says what each module exports and lists the decisions made when they were put
  together; one file per rules area (`turn`, `priority`, `stack`, `casting`, `costs`, `combat`,
  `sba`, `triggers`, `zones`, `layers`, `fix`, `view`, ...). `src/testing/` builds invented cards,
  whole games and a random table for tests.
- `packages/server`: authoritative WebSocket server.
  - `src/game.ts` routes messages; the rules are in `src/game/` (view, cards, seats, library, moves,
    lobby, turns, undo). `game/view.ts` decides what each seat may see.
  - Rules rooms: `game/rulesApi.ts` is what `game.ts` asks of the engine's host, which the server
    injects, so the demo never imports the engine; `game/rules/host.ts` holds each room's card data,
    library and game, undo, leaving and what each seat is sent (only `viewFor` and the events it may
    see); `game/rules/cards.ts` checks card data and reads it (`compileCard` + `makeDef`, keyed by
    owner) for the compile report; `rulesClock.ts` answers for away players. `rooms.ts` sends the
    standing rules messages and holds spectators. Tests: `server.rules.test.ts`,
    `game/rules/host.test.ts`, `game/rulesGolden.test.ts` (snapshot `__snapshots__/rulesGolden.txt`,
    change it only on purpose) and `game/rulesHiddenInfo.test.ts`.
  - `src/server.ts`, `rooms.ts`, `playmats.ts`, `rateLimit.ts`: transport, rooms and limits.
  - The room list: there are no room codes for players. A socket that is in no room sends
    `{t:'rooms'}` and is pushed `roomList` (`RoomSummary[]` from `Room.summary()`: id, name, kind,
    host, seat names, watcher count, started, turn, age; never a card or a deck) now and after every
    change (`Room.onChange`, fired by every broadcast and every removal). `create` makes a room with
    an id from the server (still four letters); `join` with `create: false` enters one and never
    makes one; a `join` without that flag still makes the room it names, which only the tests use.
    Tests: `server.rooms.test.ts`.
  - Watching: both kinds of room hold up to 8 spectators (`Room.watching`). A free table's watcher
    gets `viewFor(g, -1)`, the same filter every seat goes through with a seat nobody sits in, plus
    the public log lines and cues (`GameState.publicOut`); it may send nothing but `leave`.
    `game/spectatorHiddenInfo.test.ts` and the socket property test in `server.rooms.test.ts` guard
    it, each with a test that proves the check fails when the filter is broken.
  - `src/clock.ts`: injectable timers (`realTimers`, `ManualClock`).
- After a rules game: `server/src/profiles/counter.ts` counts each seat's statistics and card feats,
  `shared/src/progress/mvp.ts` picks the Match MVP, `client/src/progress/scoreboard.ts` is the
  screen (try it on `xp.html`). The built-in table sounds are `client/src/audio/defaults.ts`; the dev
  page `sounds.html` plays each beside the sound it replaced (`audio/classic.ts`).
- `packages/client`: Vite, plain DOM, no framework. `screens.ts` opens the deck editor, Store,
  Inventory, hub, history and scoreboard, each fetched when first opened (`startup.node.test.ts`
  keeps them out of what loads at the start). `data/` reads the folder (`data/rescan.ts` reads it
  again for "Re-scan cards"), `net/` is the
  connection, `ui/` the screens. New table features register through `ui/features.ts`,
  `ui/tableFeatures.ts` and `ui/settingsDialog.ts`. `testing/` has the fake DOM and file system.
  The UI, file by file:
  - Look: `ui/theme.css` (colours, type scale, spacing as CSS variables), `ui/styles.css` (the
    table), `ui/lobby.css` (the screens before the table), each feature's own `.css` beside it.
    `ui/layers.node.test.ts` reads the stylesheets and keeps the stacking order (arrows under panels,
    menus and dialogs) and the classes the rules layer shares with the table from drifting apart.
  - Before the table: `folderScreen.ts`, `roomList.ts` (the home screen: name, Create room, the
    live list with Join / Rejoin / Watch, and a Deck editor button when `onDeckEditor` is given),
    `createRoomDialog.ts` (Free or Rules table, room name), `deckPicker.ts`, `waitingRoom.ts` with
    `lobby.ts` / `lobbyModel.ts` / `lobbyKit.ts` and `roomSettings.ts`. `net/roomFeed.ts` is the
    list's own small connection; `net/connection.ts` is the connection to one room. `lobby.ts`
    moves between them: `enterLobby()` returns `{ showHome }`. `?room=<id>` opens the game at a room.
    Someone watching a free table gets the ordinary table with `TableContext.watching`; the CSS at
    the end of `lobby.css` puts their own area and the controls away.
  - The deck editor (`ui/deckEditor/`): `index.ts` exports `openDeckEditor(host, deps)`, which
    mounts the editor and returns the unmount; `deps` needs only the loaded card index and
    `onClose`. It is modelled on Cockatrice's visual deck editor (the project is GPL-2.0; files with
    ported logic name the Cockatrice files in their header). Logic without DOM: `model.ts` (deck
    operations and the undo history), `state.ts` (the open deck, autosave, preferences),
    `cardDb.ts` (the card rows, indexed once, searched and sorted), `filterString.ts` and
    `searchHelp.ts` (the search syntax), `filterTree.ts` (the filter builder), `deckGroups.ts`,
    `rulesRead.ts` (the Commander deck check and how the rules engine reads a card),
    `importDeck.ts`. Panels: `dbView.ts` (database, table or pictures, on `virtual.ts`),
    `cardInfo.ts`, `deckDock.ts` (the list), `deckView.ts` (the deck as pictures),
    `analyticsView.ts`, `sampleHand.ts`, `dialogs.ts`, `kit.ts`, `deckEditor.css`. Decks are
    stored by `data/myDecks.ts` in the browser (never in the Cockatrice folder);
    `withMyDecks` in `data/cardIndex.ts` adds them to `listDecks` / `loadDeck` so the deck picker
    and the join flow treat them as folder decks. `packages/shared` has the pure parts:
    `deckWrite.ts` (.cod as Cockatrice writes it), `deckText.ts` (text lists), `deckStats.ts`.
    `deck-editor.html` with `src/deckEditorMain.ts` is a dev-server page that opens the editor on
    its own (`?fixtures` for the invented cards, `?picker` for the deck picker).
  - The table: `table.ts` builds it; `playerArea.ts` (seat plates, battlefields, piles),
    `cards.ts` and `cardFace.ts` (a card with no picture drawn as text), `hand.ts`,
    `lifePanel.ts` (your plate), `turnBar.ts` (the free table's turn bar), `rail.ts` (the right
    panel and its fold), `overlays.ts` (pile viewer, look and search panel, token picker), `escape.ts` (which of the open panels Escape closes),
    `menus.ts`, `hoverZoom.ts` (the enlarged card), `layout/` (sizes of the regions, compact tiles
    on crowded boards).
  - Settings and polish: `settingsDialog.ts` (tabs Gameplay, Board, Display and Sound),
    `boardSettings.ts`, `cardSize.ts`, `motion.ts` (Full, Minimal, Off), `attention.ts` (the
    flashing tab title and the chime when the table needs you; it reads the `r-waiting` class the
    rules layer puts on your seat), `../audio/`, `../playmat/`.
  - Rules games (`ui/rules/`): `feature.ts` hooks the rules layer onto the table (seat classes,
    refusal note, keys); `controller.ts` holds the rules state and sends actions; `rulesBar.ts` is
    the dock (step dots, status, big button, pass buttons, Fix… / Stops… / More); `promptPanel.ts` and
    `draft.ts` the questions and the answer being built; `pay.ts` the pay window; `stackPanel.ts`
    the stack above the dock; `arrows.ts` the attack, block and target arrows; `keys.ts` the
    keyboard; `stops.ts` the stops; `fixPanel.ts` and `fixOps.ts` the fix window; `cardRules.ts`
    clicks on cards; `translate.ts` turns free-table moves into rules actions; `lobbyPanel.ts` the
    waiting room's rules section. `../demo/rulesDemo.ts` is `?demo=rules` against
    `demo/localRulesRoom.ts`.
- `design.md`: the approved design. `docs/DECISIONS.md`: judgment calls made while building.
  `docs/superpowers/plans/`: the original plan. `START-HERE.html`: the illustrated player guide.

## Desktop app (branch `feature/desktop-app`, first released 23 December 2026)

One Windows app the group downloads, in place of cloning the repo: the same client in a Tauri
window, with its own card folder kept up to date from the group's shared Google Drive folder, the
game server found from a list in that folder, and updates from GitHub Releases. How it works, how
to try a change and how to release are in `docs/DESKTOP.md`; read it first.

- `packages/desktop/src-tauri`: the shell (plugins, permissions, the updater's public key).
- `packages/client/src/desktop`: card sync, migration from a Cockatrice folder, the choice of card
  folder, the hosts list, the update prompt, the start screen.
- `packages/client/src/net/findHost.ts` and the server card in `ui/lobby.ts`: which host is used.
- `packages/client/src/data/shrinkImage.ts`: large card pictures are shown as screen-size copies
  (in the browser version too).
- `.github/workflows/desktop.yml`: a Windows build of every push to a branch; a release when a
  new version reaches `main`. Ask before raising the version or merging.
- Player profiles are local to each player: `client/src/progress/profile.ts` (desktop file:
  `client/src/desktop/profileFile.ts`). The server stores nothing about players; after a rules game
  it sends each seat its own `gameResult`. Reward rules are in `shared/src/progress`; after changing
  the store's items, run `node scripts/build-items.mjs`.
- `tools/drive-manifest/Code.gs`: the script the card folder's owner deploys so the app can list it.
- Tried by hand on Windows: install, update from 0.1.0 to 0.1.1, card sync, migration, choosing a
  folder. Not built yet: hosting a game from the app.

## Working notes

- Commands and the rules that must not be broken are in [CLAUDE.md](CLAUDE.md).
- Real-data tests run when `COCKATRICE_DIR` points at a Cockatrice folder. They read whatever it
  holds and skip when `decks/` or `tokens.xml` is missing.
- `game/golden.test.ts` compares a scripted game against a saved snapshot. If a rule change is meant
  to alter it, update the snapshot on purpose and say so in the commit.
- Listening on the network can raise a Windows Firewall prompt; use `HOST=127.0.0.1` for checks.
- The main line of work is `main` on GitHub.
