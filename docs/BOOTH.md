# The booth

Two commentators for a rules game: J.A.R.V.I.S. calls the play, and Veronica has opinions. The host opens
the booth, in the waiting room or later in Settings; everyone at the table and everyone watching is told the
same lines at the same moment. `docs/PLAYING.md` has the page for players.

## Where it is

| File | What it does |
| --- | --- |
| `packages/rules/src/booth/booth.ts` | `Booth`: events in, moments out, each with a heat from 0 to 10. `Director`: which one to talk about next. `Talker`: a moment into words. Pure; the same dice give the same words. |
| `packages/rules/src/booth/story.ts` | `Story`: what they remember of this game, so that a line can be about it: first blood, who owes whom a card, a winner who was nearly dead. |
| `packages/rules/src/booth/lines.ts` | What they say. A line that starts with `!` holds a word not everyone wants to hear; "Keep it clean" leaves it out. The top of the file says how a line is written. |
| `packages/rules/src/booth/recording.ts` | Which sentences of these are recorded. |
| `packages/server/src/booth.ts` | `RoomBooth`: runs it for a room and sends each `booth` message. |
| `packages/client/src/ui/booth.ts` | The captions and the switches. |
| `packages/client/src/booth/` | `jarvis.bin` and `veronica.bin`, the recordings, and `voices.ts`, which plays them. |
| `scripts/booth-voices/` | How the recordings are made. By hand, and only when a line has changed. |

## Rules

- It is given what a watcher without a seat is sent (`eventsFor` and `viewFor` for nobody), so it cannot give away a hand.
- Play never waits for it. While they talk, moments gather, and old or small ones are dropped.
- The words are written in the game. It calls no AI service, and neither of them is connected to anybody's personal assistant.
- The roasts are about the play, never about the person. Names of real cards, sets or players do not belong in `lines.ts`.
- Every kind of moment keeps at least one clean line (a test checks this).

## Time

The server works out how long the lines stay up from their length, and sends the next ones after that.
A game is followed while the booth is closed too, so that one opened later knows what has happened.

## No two games alike

A line can hold choices (`[one|another]`), and some lines are only said when they are true of this game (`?revenge`).
The server remembers which lines it has used from one game to the next, and takes the others first.

## Voices

They are recordings: two files in the app, 4.4 megabytes together. Nothing is downloaded, and nothing is made on a
player's computer: there is no model and no new dependency. The app reads them when a booth opens and the player
wants to hear it, and unpacks a sentence when it is about to be said.

Nobody recorded the players' names or the cards', so a sentence with one in it is written and not heard. That is why
every line has a sentence without, and has to make sense when only those are heard. Veronica never uses a name.

A changed line has no voice until it is recorded, and `voices.node.test.ts` says which are missing. Run
`scripts/booth-voices/record.py` (its first lines say how); it only makes what is new. The voices come from the model
Kokoro-82M and the pronunciations from misaki, both under the Apache 2.0 licence. Neither is in the app.
