# Card workshop

Date: 2026-12-28. Status: waiting for approval.

## What it is for

One person keeps the group's set files and pictures. Cards are made in Card Anvil. Today each one is
retyped into a set file. The workshop brings them in from a Card Anvil backup, lets every card be
edited, shows what the rules engine understands of it, and keeps all of that to one side until the
person uploads it.

## Goals, non-goals, anti-goals

Goals: add Card Anvil cards without retyping; edit any card of any set; see the engine's reading
while editing; nothing reaches the others until uploaded by hand.

Not included: uploading to Drive; more than one editor, so no merging of two people's changes; making
card pictures; editing decks; `related` links and the back of a two-faced card made for you (both can
be typed); trying unpushed cards in a game.

It would be a failure if it changed the synced card folder, broke a set file, or altered a card
nobody touched.

## What the person sees

A **Card workshop** button on the desktop app's home screen. One screen:

- A set picker, then the set's cards with a search box. Changed and new cards are marked, and each
  card carries the engine's verdict: done for you, partly by hand, by hand (the deck editor's words).
- The chosen card: its picture and its fields (name, mana cost, type line, text, flavor text, power
  and toughness, loyalty, rarity, number, token). Under them, its XML, which can also be edited.
- **How the game reads it**: each line of rules text with what the engine takes it to mean, or that
  it is left to the players. It updates as the text changes. A list filter shows only cards the engine
  does not fully understand.
- **Add from Card Anvil**: pick the backup (`.zip`), tick the cards (those not in the set are ticked
  already), add them.
- **Picture**: drop a picture on a card to give it that one.
- **Delete card** and **Undo my changes to this card**.
- **Files to upload**: opens a folder holding only the changed set files and new pictures, laid out as
  the Drive folder is. The person drags them into Drive.

## The copy

The workshop keeps its own folder in the app's local data, outside the synced card folder. A set file
is copied into it the first time something in that set is changed; other sets are read from the synced
folder. Edits are saved as they are made and stay after closing the app.

When a sync brings down a set file identical to the copy, the upload has arrived: the copy and its
pictures are dropped. If the synced file changes to something else while a copy exists, the screen
says so and offers to keep the copy or take the new file (losing the unuploaded changes, after a
yes).

## From Card Anvil to a card

- A card with a nickname is written under the nickname.
- Set: the set file's own code. Number: the next free after the file's highest, padded as the file
  pads them. A card already in the set keeps its number and is replaced only if ticked.
- Type line: ` - ` becomes ` — `, `Legendary` goes before the card type, stray spaces go.
- Text: `**` and `*` marks are removed, blank lines dropped, and a line broken by hand in the middle
  of a sentence is joined to the one before.
- A card whose type or text was changed by these rules, or that is two-faced, is marked "check this".
- `format-commander` is added where the set file's cards carry it.

Writing a card edits only that card's block and keeps any element the workshop does not show. Two
cards of one name in a set file stay two cards: editing one leaves the other alone.

## Pictures

A new picture is saved as `pics/CUSTOM/<set>/<card name>.<ext>`, with characters Windows forbids
replaced as the app already does. The backup holds only the artwork, not the finished card, so
finished pictures are exported from Card Anvil and dropped on the card (several at once are matched
by file name). Renaming a card renames its new picture; a card with an older picture is offered a
copy under the new name.

## Approaches

For where it lives: **a screen in the desktop app (chosen)**, which already has the set files and the
rules engine; a single web page, which has neither; a terminal command, of use only to whoever runs
commands. For getting changes out: **upload by hand (chosen)**; a push button, which needs a Google
sign-in and write access.

## Constraints

Built on `main`, so it can be released without the card maker; the code that writes a card into a set
file is copied from that branch. The engine's reading reuses the deck editor's. Desktop permissions
stay as narrow as possible. Tests use invented cards only. No version bump or merge without asking.

## Built in three parts

Each is usable on its own, with its own plan:

1. The copy, the card list, editing fields and XML, and Files to upload.
2. The engine's reading and its filter.
3. Card Anvil import and pictures.

## Left to the builder

Module layout (suggested: pure code with tests in `packages/client/src/workshop/`, the screen in
`packages/client/src/desktop/` or `ui/workshop/`), and how the screen is laid out in detail.
