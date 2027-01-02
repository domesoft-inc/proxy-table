# The booth

Two commentators for a rules game: J.A.R.V.I.S. calls the play, and Veronica has opinions. The host opens
the booth, in the waiting room or later in Settings; everyone at the table and everyone watching reads the
same lines at the same moment. `docs/PLAYING.md` has the page for players.

## Where it is

| File | What it does |
| --- | --- |
| `packages/rules/src/booth/booth.ts` | `Booth`: events in, moments out, each with a heat from 0 to 10. `Director`: which one to talk about next. `Talker`: a moment into words. Pure; the same dice give the same words. |
| `packages/rules/src/booth/lines.ts` | What they say. A line that starts with `!` holds a word not everyone wants to hear; "Keep it clean" leaves it out. |
| `packages/server/src/booth.ts` | `RoomBooth`: runs it for a room and sends each `booth` message. |
| `packages/client/src/ui/booth.ts` | The captions and the switches. |

## Rules

- It is given what a watcher without a seat is sent (`eventsFor` and `viewFor` for nobody), so it cannot give away a hand.
- Play never waits for it. While they talk, moments gather, and old or small ones are dropped.
- The words are written in the game. It calls no AI service, and neither of them is connected to anybody's personal assistant.
- The roasts are about the play, never about the person. Names of real cards, sets or players do not belong in `lines.ts`.
- Every kind of moment keeps at least one clean line (a test checks this).

## Time

The server works out how long the lines stay up from their length, and sends the next ones after that.
A game is followed while the booth is closed too, so that one opened later knows what has happened.

## Voices

There are none. The first version had them, and they cost every player about 100 MB whether the booth was
open or not. If they ever come back they are a pull request of their own: off until a player asks for
them, the model loaded once, and measured on an ordinary laptop first.

J.A.R.V.I.S. has accepted this with his usual grace (`start` in `lines.ts`). Veronica has not.
