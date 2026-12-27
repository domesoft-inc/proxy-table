# Proxy Table

A browser-based online Magic tabletop that reads Cockatrice custom sets and decks.
Players use Chrome or Edge. 2-4 players per room, no accounts.

Developers: start with [HANDOFF.md](HANDOFF.md). See `design.md` for the spec and `docs/` for the plan.

## Playing with friends

**[docs/PLAYING.md](docs/PLAYING.md)** is the guide: starting the host, connecting friends, choosing the
Cockatrice folder, playing, mana settings and known issues.

In short, the host runs `release\ProxyTable.exe` (built with `npm run package`), or:

```
npm ci
npm run build -w @proxytable/client
npm run server
```

and everyone opens the address the server window prints, in Chrome or Edge.

## The desktop app

For players the simplest way in is the Windows app: download the setup exe from this repo's
[Releases](https://github.com/domesoft-inc/proxy-table/releases) page and run it (Windows warns that
it is unsigned: "More info", then "Run anyway"). It downloads the group's cards, finds whoever is
hosting, includes the deck editor, and updates itself. For working on it, see `docs/DESKTOP.md`.

## Layout

npm workspaces monorepo (Node 22 or newer):

- `packages/shared` - pure logic (Cockatrice XML parsing, mana, affordability, deck parsing, protocol types)
- `packages/server` - authoritative WebSocket game server
- `packages/client` - Vite web client

## Commands

```
npm ci           # install all workspaces exactly as package-lock.json says
npm test         # Vitest, all packages
npm run typecheck  # tsc --noEmit for every package (tsconfig.json and tsconfig.test.json)
npm run server   # game server on PORT (default 8787, HOST limits it to one address); serves packages/client/dist once built
npm run client   # Vite dev server for the web client; needs `npm run server` running (GAME_PORT if not 8787)
                 # dev only: ?demo shows a sample table, ?fixtures plays for real with sample decks
npm run build -w @proxytable/client   # production build into packages/client/dist (the server serves it)
npm run package  # build release/ProxyTable.exe (Windows, Node 25.5 or newer): the server with the client inside,
                 # and copy docs/PLAYING.md next to it
```

Tests that read the real Cockatrice folder are skipped unless `COCKATRICE_DIR` points at it
(for example `C:\Users\<you>\AppData\Local\Cockatrice\Cockatrice`). They read whatever sets and decks
that folder holds, and skip when `decks/` or `tokens.xml` is missing:

```
COCKATRICE_DIR="C:\Users\<you>\AppData\Local\Cockatrice\Cockatrice" npm test
```

## Licence

Proxy Table is free software under the GNU General Public License, version 2 (see [LICENSE](LICENSE)).
The deck editor is modelled on, and in parts ported from, the deck editor of
[Cockatrice](https://github.com/Cockatrice/Cockatrice), which is under the same licence. Files that
carry ported code say so at the top.
