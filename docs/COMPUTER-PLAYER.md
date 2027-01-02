# The computer player

J.A.R.V.I.S. takes a seat at a rules table so that someone can test a deck with nobody around. He is
for trying a deck, not for proving one: he curves out, attacks when the numbers are good, blocks to
stay alive and points removal at what matters, but he does not plan combos.

More of them at one table are his colleagues: Veronica, E.D.I.T.H. and F.R.I.D.A.Y. (`COLLEAGUES` in
`packages/server/src/bot.ts`). They are the same player under other names.

`docs/PLAYING.md` has the page for players. This one is for whoever changes the code.

## Where it is

| File | What it does |
| --- | --- |
| `packages/rules/src/bot/mind.ts` | `decide(view, memory, options)`: one `SeatView` in, one `Action` out (or null). Pure; what it remembers is plain JSON the caller keeps. |
| `packages/rules/src/bot/combat.ts`, `words.ts`, `table.ts` | Attacks and blocks; what a card's words are for; what is on the table and how much it matters. |
| `packages/rules/src/bot/banter.ts` | His remarks: when to say one, and the butler's own lines (`LINES`). |
| `packages/rules/src/bot/personas.ts` | The other personalities: their lines, their replies, and what a chat line sounds like (`hearing`). |
| `packages/rules/src/bot/riffs.ts` | More replies for each personality, and what may stand before and after a line. The group's own lines (`docs/bot-lines.example.txt`) are added to these. |
| `packages/rules/src/bot/brew.ts` | `brew(library, { dice, avoid })`: a Commander deck from the cards there are, or null. Pure. Only cards the engine carries out entirely by itself. |
| `packages/rules/src/bot/precons.ts` | Preconstructed decks as lists of card names. |
| `packages/server/src/bot.ts` | `BotSeat`: a seat's connection with nobody behind it. His memory, his pace, his chair. |
| `packages/server/src/rooms.ts` | `commandBot`: the host's `bot` messages. |
| `packages/client/src/offline/offlineRoom.ts` | "Play against J.A.R.V.I.S." with no server: the same room, engine and `BotSeat` inside the app, in a worker of their own (`offlineWorker.ts`, `workerRoom.ts`) so the table keeps moving while he thinks. |
| `packages/client/src/ui/botPanel.ts` | The host's controls in the waiting room. |
| `packages/client/src/ui/botDecks.ts` | `ownDeck`: which deck he brings. |
| `packages/client/src/ui/botLines.ts` | Fetches a random part of the group's own `bot-lines.txt`; `packages/shared/src/botLines.ts` reads the format. |

It is imported as `@proxytable/rules/bot`, apart from the engine, so the client's bundle does not
carry it. The deck builder is `@proxytable/rules/bot/decks`, which brings the engine with it, so the
client loads it only when he builds a deck: a precon or one of his own files needs neither.

## What he may know

- He is sent the messages a person in his seat would be sent (`Room.sendState`), and nothing else. He
  holds no reference to the game's state, so he cannot see a hand, a library or a face-down card.
  `bot.test.ts` in the server reads every view he gets and checks this.
- The one thing he has besides is the printed text of his **own** deck, as the host sent it for his seat.
- His remarks are made from what everyone can see. They never read his hand.
- An open hand is a watcher's view (`RoomPov.share`), as when a person lets watchers see theirs. The
  players are told that it is open and are never sent it.
- He runs where the room runs (the server, or a worker of the app in an offline game) and calls nothing outside
  it: no network, no files, no AI service, no log. He is only a character here. He is not connected to anybody's personal assistant, and there is
  nothing about any player in his code.

## The deck he brings

The host's client chooses it (the server has no card library) and sends it with `give`, like any other:

1. One time in five, a precon, if the host's library has every card of it.
2. Otherwise, about two times in three, one of his own files, when the deck folder has any: a file named
   `J.A.R.V.I.S. plays <name>.cod` (`Veronica plays <name>.cod` for her, and so on). Nothing makes these files; anyone may put some there.
3. Otherwise a new deck from `brew`: a legendary creature, cards that go with it, and lands to cast them.

The last ten he played are kept in the host's browser (`proxytable:bot-recent`) so that he does not
repeat himself. In a trial of 72 games against six real Commander decks, with him playing both sides,
decks from `brew` won 50.

His mat comes the same way (`ownMat`): a picture named `J.A.R.V.I.S. <name>` from the card folder's
`playmats` folder, or a built-in mat. No such pictures are part of the app.

## How he acts

- His actions go through `Game.applyMessage` like anyone's, so the engine checks every one.
- He never uses a fix, and he never pretends to have carried something out.
  - A reading the engine itself doubts (`confirmReading`, "Apply" or "Resolve by hand") he declines:
    the card is then asked by hand as a whole. A room that trusts partly understood readings is not
    asked, and there the reading is applied as for anyone.
  - Whatever he is asked to carry out by hand (`resolveByHand`: a whole card or line the engine did not
    read, or one part of an effect) he answers "done" to without doing it, and each time says so in the
    chat, which is the table's log, even when he is set to be quiet: the card's name and the words that
    were not carried out (`notDoneRemark`, sent by `BotSeat.mention`). He says so as soon as he is
    asked, and answers only after a moment (`BY_HAND_MS`, 15 seconds, counted again from each change of
    the board), so that the people at the table can do it with a fix before the rest of the effect runs. For a card that did nothing at all the engine's own line
    ("... changes nothing as it resolves") follows too.
  - What the engine did carry out before a by-hand part stays carried out; only the part in the quote
    is missing.
- An X he announces is the most he can pay (the engine gives the maximum with the question); with
  nothing to pay X with he takes the spell back and does not try it again that turn.
- After a refusal he does not try that move again that turn. A refused answer, also in the middle of
  a cast, is followed by the engine's default answer, and if that is refused too he takes the spell
  back. After six refusals in a row the game gives his default answer, as the away timer does for a
  person.
- He does not draw from a library that is too small: he says no to "you may draw", and does not
  cast or choose what would draw more cards than his library holds (the count in his own view).
- He waits a moment before each move (`PACE`). If the table changes in that moment he thinks again.
- With nobody connected he does nothing, and he does not count as a player who keeps a room open. If the
  host leaves the lobby he leaves too, so he is never the host.
- He wears cosmetics drawn at random from the whole store (`packages/shared/src/progress/botKit.ts`): a
  card back, looks on some of his cards, and an emote now and then. The room draws them with its own
  chance, apart from the one that decides play. He has no player level, and no receipt is worked out
  for him: his row on the end-of-match screen (`ReceiptRow`) has his name, whether he won and his
  statistics.
- A game with fewer than two people in it sends no `gameResult`: no XP, no Pizza Rolls, no match history.
  With two or more, every person is sent theirs (`Room.settle`).
- When the table waits on one person for about a minute he rings their bell, at most once in three minutes
  and never when he is quiet (`BotSeat.wait`). The rude, mean and evil personalities ring much sooner, and
  when insulted (`PESTS`).

## Messages

`bot` (client to server; rules rooms, seat 0, before the start):

| Message | Meaning |
| --- | --- |
| `{ t: 'bot', op: 'add', level? }` | Seat one. `level`: `gentle` or `steady` (default). |
| `{ t: 'bot', op: 'set', seat, level?, quiet?, open?, persona? }` | Change how he plays; `quiet` stops the remarks; `open` lets watchers see his hand (on unless turned off); `persona` sets how he talks (random when he sits down). |
| `{ t: 'bot', op: 'options', personalities?, chat?, cosmetics? }` | Turn personalities, chat or cosmetics off for every computer player in the room. |
| `{ t: 'bot', op: 'lines', text }` | The group's own lines for this game. |
| `{ t: 'bot', op: 'give', seat, msg }` | `msg` is a `rulesCards` or `deck` message for his seat, checked as a player's own is. |
| `{ t: 'bot', op: 'remove', seat }` | Free the seat. |
| `{ t: 'playmat', seat, mat }` | Lay a mat for him, checked and counted as a player's own is. |

The room's `room` message has `bots` (`BotInfo` in `rulesProtocol.ts`) in a rules room. A server from before
this leaves it out, and then the client offers no computer player.

## The levels

`STYLES` in `mind.ts` holds all that separates them. **Steady** plays the best it knows. **Gentle**
overlooks plays and attacks half the time, is often content with one spell a turn, and attacks timidly.

They were measured by having copies play each other with six real Commander decks: the same deck on both
sides, the same shuffles, and the seats swapped. Over 100 games Gentle won 14 against Steady. Steady
against itself came out even (30 of 60), as it should. An all-out random attacker won 4 of 36 against an
earlier Steady. Bolder attacks, double blocks, holding instants back and saving removal were each tried
as a third, harder level and won no more than Steady did, so there is none.

## Known limits

- He judges cards he has not been taught by reading their words with a few patterns (`words.ts`), so an
  unusual card can be misjudged. That costs him tempo; it never breaks a rule.
- He answers a counterspell or a trick only with what the engine offers him as castable.
- He does not do politics. With several opponents he goes for the strongest board.
