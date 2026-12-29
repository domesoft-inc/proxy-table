# Card Anvil to XML

Date: 2026-12-28. Status: waiting for approval.

## What it is for

Cards are made in Card Anvil. Adding them to a set file means retyping every one. This turns a
Card Anvil backup into `<card>` blocks to copy and paste into the set's XML.

## What it does

A **Card Anvil to XML** button on the desktop app's home screen opens one screen:

1. Choose the Card Anvil backup (`.zip`).
2. Choose which set file the cards are for.
3. The backup's cards are listed by Card Anvil group. Those whose name is not in that set file are
   ticked; the rest are marked as already there and left unticked.
4. The ticked cards appear as XML in a box that can be edited, with a **Copy** button.

It writes nothing. The set file is pasted into and uploaded by hand.

## How a card becomes XML

- The same elements the set files carry: name, text, layout, side, type, maintype, mana cost, cmc,
  colors, color identity, power/toughness, loyalty, flavor text, set, rarity, number, token,
  tablerow. `format-commander` is added when the set file's cards carry it.
- A card with a nickname is written under the nickname.
- Set code: the set file's own, not the one typed into Card Anvil.
- Number: the next free ones after the file's highest, padded as the file pads them. A card already
  in the file keeps its number.
- Type line: ` - ` becomes ` — `, `Legendary` goes before the card type, stray spaces go.
- Text: `**` and `*` marks are removed, blank lines are dropped, and a line broken by hand in the
  middle of a sentence is joined to the one before.
- Each card that needs a person's eye is marked in the list: two-faced (the back and the link
  between them are added by hand), a type line that was reordered, lines that were joined, a
  missing name or type.

## Not included

Writing or uploading set files; card pictures; `related` links to tokens; the back of a two-faced
card; reading Card Anvil's data without a backup.

It would be a failure if it changed a file, or if a pasted block broke the set file.

## Approaches

1. **A screen in the desktop app (chosen).** It already knows the set files, so only the backup is
   picked. Reaches others with a release.
2. **A single web page.** No install or release, but both files are picked every time.
3. **A command run in a terminal.** Smallest, and only of use to whoever runs commands.

## Constraints

Built on `main`, not on the card maker branch, so it can be released without it; the few functions
that write a card are copied from that branch. Tests use invented cards only. No version bump or
merge without asking.

## Left to the builder

Module layout (suggested: `packages/client/src/anvil/` for reading the backup and writing XML, as
pure code with tests, and `packages/client/src/desktop/` for the screen).
