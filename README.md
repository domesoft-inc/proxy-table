# Proxy Table

An online tabletop for one friend group's homemade Magic cards. It reads a Cockatrice-style card
folder, seats two to eight players and does the bookkeeping: shuffling, drawing, untapping, life,
counters, and showing what you can cast. It is made for about ten people and is not a public service.

There are two kinds of table:

- **Free table:** you move the cards yourself. Nothing is ever refused or corrected.
- **Rules table:** a Commander rules engine runs turns, mana, the stack and combat, and carries out the
  card text it can read. Anything it gets wrong, the players can put right.

## Playing

The group plays in the Windows app: download the setup exe from
[Releases](https://github.com/domesoft-inc/proxy-table/releases) and run it (Windows warns that it is
unsigned: "More info", then "Run anyway"). It downloads the group's cards, finds whoever is hosting,
can host a game itself, and updates itself. The same client still opens as a page in Chrome or Edge
from a server somebody hosts, which is how it is developed; nobody plays that way, and it is not
tried before a release.

[docs/PLAYING.md](docs/PLAYING.md) is the guide for players and hosts.

## Running it from the code

Needs [Node.js](https://nodejs.org) 22.15 or newer (of Node 23, only 23.5 and later).

```
npm ci               # install exactly what package-lock.json says
npm test             # all tests
npm run typecheck    # TypeScript, every package
npm run server       # game server on port 8787 (PORT and HOST change that)
npm run client       # Vite dev server for the client; needs the game server running
```

Open the address Vite prints with `?demo` for a sample table, or `?fixtures` to play for real with
invented decks (open two tabs: create a room in one, join it in the other). Neither needs a card
folder. The group's own cards, pictures and decks are not in this repo.

```
npm run build -w @proxytable/client   # production client, which `npm run server` then serves
npm run package                       # release/ProxyTable.exe: server and client in one file
                                      # (Windows, Node 25.5 or newer)
```

The keyword explanations beside the enlarged card are generated from Scryfall's card file; after a new
Magic set, or a change to the lines we wrote ourselves, run `node scripts/build-keyword-help.mjs <file>`
(its header says where the file comes from).

Tests that read a real Cockatrice folder are skipped unless `COCKATRICE_DIR` points at one.

## How it fits together

npm workspaces, all TypeScript apart from the small Rust shell of the desktop app:

| Package | What it is |
| --- | --- |
| `packages/shared` | Pure logic both sides use: Cockatrice XML, decks, mana, "can I cast this", the messages between client and server |
| `packages/server` | The game server (Node, WebSocket). It holds every room and decides what each player may see |
| `packages/rules` | The rules engine: pure functions over plain JSON, with a reader that turns card text into abilities |
| `packages/client` | The client the app shows (Vite, plain DOM, no framework): lobby, table, deck editor, store, card workshop |
| `packages/desktop` | The Windows app: the same client in a Tauri window |

- **Client and server.** Each client reads its player's card folder on their own computer and sends the
  server names, sets and numbers of cards, never pictures. The server shuffles, keeps the game in
  memory, and sends each player only what they may see.
- **Rules engine.** A rules room on the server runs `packages/rules`. For it, each client also sends the
  rules text of its player's own deck, which is kept in memory while the room lasts. A game against the
  computer alone runs the same server code inside the page.
- **Desktop app and card sync.** On start the app compares its own card folder with the group's shared
  Google Drive folder and downloads what is new. A list in that folder tells it which game servers to try.
- **Releases.** Merging a new version number to `main` builds the installer and publishes it on GitHub;
  installed apps offer it on their next start. A merge that leaves the version alone releases nothing.

## More

- [CLAUDE.md](CLAUDE.md): the rules for changing this project, for AI assistants and people
- [docs/PLAYING.md](docs/PLAYING.md): the guide for players and hosts
- [docs/DESKTOP.md](docs/DESKTOP.md): the desktop app, the card sync, the card workshop, releases
- [docs/RULES-ENGINE.md](docs/RULES-ENGINE.md): how the rules engine works
- [docs/COMPUTER-PLAYER.md](docs/COMPUTER-PLAYER.md): the computer player
- [docs/BOOTH.md](docs/BOOTH.md): the two commentators
- [docs/REVIEWS.md](docs/REVIEWS.md): how pull requests are reviewed

Open work is in the [GitHub issues](https://github.com/domesoft-inc/proxy-table/issues).

## Licence

Proxy Table is free software under the GNU General Public License, version 2 (see [LICENSE](LICENSE)).
The deck editor is modelled on, and in parts ported from, the deck editor of
[Cockatrice](https://github.com/Cockatrice/Cockatrice), which is under the same licence. Files that
carry ported code say so at the top.

The keyword explanations (`packages/client/src/keywordHelp/dictionary.json`) are reminder text from Magic
cards, © Wizards of the Coast; this is unofficial fan content, not approved or endorsed by Wizards.
