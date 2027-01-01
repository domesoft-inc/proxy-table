# The booth

Two commentators for a rules game: J.A.R.V.I.S. calls the play, and Veronica has opinions. The host opens
the booth, in the waiting room or later in Settings; everyone at the table and everyone watching hears the
same lines at the same moment. `docs/PLAYING.md` has the page for players.

## Where it is

| File | What it does |
| --- | --- |
| `packages/rules/src/booth/booth.ts` | `Booth`: events in, moments out, each with a heat from 0 to 10. `Director`: which one to talk about next. `Talker`: a moment into words. Pure; the same dice give the same words. |
| `packages/rules/src/booth/lines.ts` | What they say. A line that starts with `!` holds a word not everyone wants to hear; "Keep it clean" leaves it out. |
| `packages/server/src/booth.ts` | `RoomBooth`: runs it for a room and sends each `booth` message. |
| `packages/client/src/ui/booth.ts` | Captions, playing the voices, the switches. |
| `packages/client/src/booth/` | The voices: fetching them (`files.ts`), words to sounds (`phonemes.ts`), sounds to numbers for the model (`model.ts`), the worker that runs it (`voiceWorker.ts`). |

## Rules

- It is given what a watcher without a seat is sent (`eventsFor` and `viewFor` for nobody), so it cannot give away a hand.
- Play never waits for it. While they talk, moments gather, and old or small ones are dropped.
- The words are written in the game. It calls no AI service, and neither of them is connected to anybody's personal assistant.
- The roasts are about the play, never about the person. Names of real cards, sets or players do not belong in `lines.ts`.
- Every kind of moment keeps at least one clean line (a test checks this).

## Time

The server sends the lines `leadMs` before they are due and works out how long they take from their length.
An app uses that head start to make the voice, so that all of them begin together. A voice that is more
than a second late is left out, and the words are shown by themselves.

A game is followed while the booth is closed too, so that one opened later knows what has happened.

## The voices

They are not in this repository or in the installer. The app fetches them once, by itself, 20 seconds after
it has started (about 100 MB, `files.ts`), checks the sums and keeps them in IndexedDB. Until they are here, or
where they cannot be had, there are captions. Both collections are under the Apache 2.0 licence and pinned to one version:
the voice model Kokoro-82M (as converted by onnx-community) and misaki's British dictionary.

They are made on the processor, one thread for each voice, and never on the graphics card. On an i7-10700F
the model takes about 1.3 seconds for each second of speech, which is why a voice is a worker of its own
and why J.A.R.V.I.S. is made a sentence at a time.
