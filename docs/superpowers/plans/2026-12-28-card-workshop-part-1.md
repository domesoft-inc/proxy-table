# Card Workshop, Part 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In the desktop app, edit any card of any set in a private copy and collect the changed set files for uploading by hand.

**Architecture:** Pure modules under `packages/client/src/workshop/` edit a set file as text, one `<card>` block at a time, so untouched bytes stay as they were. A store over the existing `Disk` interface keeps the copy under the app's local data folder. A screen under `ui/workshop/` sits on top, and the desktop wiring opens it from the home screen.

**Tech Stack:** TypeScript, Vite, vitest, Tauri 2 (`plugin-fs`, `plugin-opener`), `fast-xml-parser` (already used by `@proxytable/shared`). No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-28-card-workshop-design.md`. Parts 2 (engine reading) and 3 (Card Anvil, pictures) get their own plans.

## Global Constraints

- The synced card folder is only read. The workshop writes only under `workshop/` in the app's local data.
- Editing a card changes only that card's block; every other byte of the set file stays, BOM and line ends included.
- Two cards of one name in a set file stay two cards.
- Upload folder layout follows Drive: `upload/XML's/<set>.xml`.
- Desktop permissions stay as narrow as possible. No new packages (`npm ci`, never `npm install`).
- Tests use invented cards only; never the group's set, deck or card names.
- `npm test` and `npm run typecheck` from the root pass before every commit.
- No version bump, push, or merge without asking.

## Review Focus

1. A set file with a BOM and CRLF line ends: saved bytes differ only inside the edited card (Tasks 1, 4).
2. Typed `&`, `<`, `>` or quotes in any field: escaped, and the file still parses (Task 2).
3. Hand-edited XML that is broken, holds two cards, or has no name: refused with a reason, nothing saved (Task 1).
4. A set file that is not valid UTF-8: listed as not editable, never rewritten (Task 4).
5. `<card>` inside an XML comment: not treated as a card (Task 1).

## Files

| File | Holds |
|---|---|
| `packages/shared/src/cockatriceXml.ts` (modify) | `validateXml` |
| `packages/client/src/workshop/setFile.ts` | finding and splicing `<card>` blocks |
| `packages/client/src/workshop/fields.ts` | a block's fields, read and written |
| `packages/client/src/workshop/doc.ts` | one set being edited: list, edit, delete, undo |
| `packages/client/src/workshop/store.ts` | the copy on disk and what a sync did to it |
| `packages/client/src/ui/workshop/{workshop.ts,workshop.css}` | the screen |
| `packages/client/src/desktop/workshop.ts` | desktop wiring |

---

### Task 1: Card blocks in a set file

**Files:**
- Create: `packages/client/src/workshop/setFile.ts`, `setFile.test.ts`
- Modify: `packages/shared/src/cockatriceXml.ts`, `packages/shared/src/index.ts`

**Interfaces (produces):**
```ts
// shared
export function validateXml(xml: string): string | null; // reason, or null when well formed
// setFile.ts
export interface Block { start: number; end: number; xml: string; name: string }
export function cardBlocks(file: string): Block[];          // file order; comments ignored
export function setCode(file: string): string | undefined;  // <sets><set><name>
export function replaceBlock(file: string, index: number, block: string): string;
export function removeBlock(file: string, index: number): string;            // takes its whole line
export function insertBlock(file: string, before: number, block: string): string; // before === count appends
export function checkBlock(block: string): string | null;
```

- [ ] **Step 1: Write the failing tests** (`setFile.test.ts`; `FILE` is a BOM + CRLF set file with code `Test`, cards `Alpha Ox`, `Beta Imp`, `Alpha Ox`, and a comment holding `<card><name>Ghost</name></card>`)
  - `lists cards in file order, not those in comments`: names equal `['Alpha Ox','Beta Imp','Alpha Ox']`.
  - `replacing a block leaves every other byte`: `replaceBlock(FILE, 1, FILE_BLOCKS[1].xml) === FILE`; with a changed block, the text before `start` and after `end` is identical.
  - `remove then insert gives the file back`: for each index `i`, `insertBlock(removeBlock(FILE,i), i, cardBlocks(FILE)[i].xml) === FILE`.
  - `appends before </cards> with the file's indent and line end`: no `\n` without a preceding `\r`; `cardBlocks` count is 4.
  - `checkBlock` returns `null` for a good block and a non-null string for each of: unclosed tag, two `<card>` elements, text outside the card, empty `<name>`, a bare `&`.
- [ ] **Step 2:** `npx vitest run packages/client/src/workshop/setFile.test.ts`: FAIL, module not found.
- [ ] **Step 3: Implement.** Find blocks with `<card>[\s\S]*?</card>` over a copy of the file whose comments are blanked with spaces (same length, so offsets hold). `validateXml` wraps `XMLValidator.validate`; `checkBlock` also refuses `&` not starting an entity, which the validator lets through.
- [ ] **Step 4:** Run the same command: PASS.
- [ ] **Step 5:** Commit `feat(workshop): read and splice the cards of a set file`.

### Task 2: A card's fields

**Files:** Create `packages/client/src/workshop/fields.ts`, `fields.test.ts`

**Interfaces:**
- Consumes: `checkBlock`; `parseCardDatabase`, `colorIdentityOf`, `parseManaCost` from `@proxytable/shared`.
- Produces:
```ts
export interface CardFields {
  name: string; manaCost: string; typeLine: string; text: string; flavorText: string;
  power: string; toughness: string; loyalty: string; rarity: string; number: string; token: boolean;
}
export function readFields(block: string, code: string): CardFields;
export function writeFields(block: string, fields: CardFields, code: string): string;
```

`manaCost` is as the file writes it (`2WU`). `text` and `flavorText` use `\n`; the block's own line end is used on writing. `rarity` and `number` are the attributes of the `<set>` naming `code` (the first `<set>` when none does).

- [ ] **Step 1: Write the failing tests**
  - `writing what was read changes nothing`: `writeFields(b, readFields(b,'Test'), 'Test') === b`, for a creature, a land, a token and a card holding `<related>`, `<format-commander>` and an unknown element.
  - `changing the text changes only <text> and, if needed, <coloridentity>`: adding `{R}: Draw a card.` to a `W` card gives `<coloridentity>WR</coloridentity>`; unknown elements survive.
  - `a new mana cost recomputes cmc, colors and identity`: `3BR` gives cmc `5`, colors `BR`, identity `BR`.
  - `a new type line recomputes maintype and tablerow`: `Instant` gives `Instant`, `3`; `Land` gives `0` and removes `<cmc>` and `<colors>`; `Artifact` gives `1`.
  - `an emptied field removes its element; a filled one adds it` (flavor text, loyalty, pt, token, number).
  - `typed markup is escaped`: name `A & <B>`, text `"x" > y`: `checkBlock` is `null` and `readFields` returns the typed values.
- [ ] **Step 2:** `npx vitest run packages/client/src/workshop/fields.test.ts`: FAIL.
- [ ] **Step 3: Implement** by comparing `fields` with `readFields(block, code)` and rewriting only the elements behind the fields that differ. Order for added elements and the maintype and tablerow rules follow `cardXml` in `feat/card-maker`'s `packages/client/src/cardMaker/setXml.ts` (`git show feat/card-maker:packages/client/src/cardMaker/setXml.ts`; copy what is needed, do not import).
- [ ] **Step 4:** PASS. **Step 5:** Commit `feat(workshop): read and write a card's fields`.

### Task 3: One set being edited

**Files:** Create `packages/client/src/workshop/doc.ts`, `doc.test.ts`

**Interfaces:**
- Consumes: Task 1.
- Produces:
```ts
export interface SetDoc { file: string; xml: string; base: string; origins: (number | null)[] } // origins[i]: card i's index in base
export interface Entry { index: number | null; origin: number | null; name: string; state: 'same' | 'changed' | 'new' | 'deleted' }
export function freshDoc(file: string, base: string): SetDoc;
export function cardList(doc: SetDoc): Entry[];               // current order, deleted cards where they were
export function editCard(doc: SetDoc, index: number, block: string): SetDoc;
export function deleteCard(doc: SetDoc, index: number): SetDoc;
export function addCard(doc: SetDoc, block: string): SetDoc;  // for part 3
export function undoCard(doc: SetDoc, entry: Entry): SetDoc;  // changed: restore; deleted: put back; new: remove
export function rebase(doc: SetDoc, newBase: string): SetDoc; // keeps xml; matches origins by name and nth of that name
export const changed: (doc: SetDoc) => boolean;               // xml !== base
```

- [ ] **Step 1: Write the failing tests**
  - `editing one of two same-named cards marks only that one`.
  - `edit then undo gives back the base bytes` and `delete then undo gives back the base bytes` (first, middle, last card).
  - `a deleted card is listed as deleted in its place`.
  - `an added card is 'new' and undo removes it`.
  - `rebase onto a file with an extra card keeps the states`, and a card present only in the new base lists as `deleted`.
- [ ] **Step 2:** `npx vitest run packages/client/src/workshop/doc.test.ts`: FAIL.
- [ ] **Step 3: Implement.** Every function returns a new `SetDoc`; `editCard` with a block equal to the base one leaves `xml === base`.
- [ ] **Step 4:** PASS. **Step 5:** Commit `feat(workshop): edit, delete and undo cards of one set`.

### Task 4: The copy on disk

**Files:** Create `packages/client/src/workshop/store.ts`, `store.test.ts`

**Interfaces:**
- Consumes: `Disk`, `memoryDisk` (`desktop/disk.ts`), `md5` (`desktop/md5.ts`), Task 3.
- Produces:
```ts
export type Incoming = 'none' | 'arrived' | 'conflict';
export interface Workshop {
  sets(): Promise<{ file: string; changed: boolean; editable: boolean }[]>; // customsets/*.xml of the library
  open(file: string): Promise<{ doc: SetDoc; incoming: Incoming }>;
  save(doc: SetDoc): Promise<void>;          // calls run one at a time, in order
  discard(file: string): Promise<SetDoc>;    // drop the copy, take the synced file
  keep(doc: SetDoc): Promise<SetDoc>;        // conflict answered "keep mine": rebase onto the synced file
  offerUpload(): Promise<string[]>;          // remembers what is in upload/ now; returns the file names
}
export function createWorkshop(library: Disk, work: Disk): Workshop;
```

On `work`: the copy is `upload/XML's/<file>`, what it was copied from `base/<file>`, `{ origins, offered: string[] }` in `state/<file>.json`. A doc with `!changed(doc)` leaves none of the three.

`open` with a copy, comparing the synced file: equal to the copy: `arrived`, copy dropped. Equal to the base: `none`. Its md5 in `offered` (an earlier upload, edited since): rebased, `none`. Anything else: `conflict`, copy untouched.

- [ ] **Step 1: Write the failing tests**
  - `nothing is written until a card changes`; `the library is never written` (its map is unchanged after edit, save, discard).
  - `a saved edit survives a new Workshop over the same disks`, byte for byte, BOM and CRLF kept.
  - one test per `open` outcome above: `arrived`, `none`, offered-then-edited, `conflict`.
  - `saving a doc back to base removes the copy`.
  - `two saves not awaited leave the second`.
  - `a file that is not UTF-8 is not editable` (bytes `[0x3c,0xff,0x3e]`): `editable: false`, and `open` rejects.
- [ ] **Step 2:** `npx vitest run packages/client/src/workshop/store.test.ts`: FAIL.
- [ ] **Step 3: Implement.** Decode with `new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })`; without `ignoreBOM` the BOM is lost on saving.
- [ ] **Step 4:** PASS. **Step 5:** Commit `feat(workshop): keep the edited copy apart from the synced cards`.

### Task 5: The screen

**Files:**
- Create: `packages/client/src/ui/workshop/workshop.ts`, `workshop.css`, `model.ts`, `model.test.ts`
- Modify: `packages/client/src/main.ts` (dev-only `?workshop`, beside `?demo`, using `memoryDisk` with invented cards)

**Interfaces:**
- Consumes: Tasks 2 to 4; `h` (`ui/dom.ts`); `customImageCandidates`.
- Produces:
```ts
// model.ts
export function filterEntries(entries: Entry[], query: string, onlyChanged: boolean): Entry[];
// workshop.ts
export interface WorkshopDeps { workshop: Workshop; library: Disk; showUploads(): Promise<void> }
export function openWorkshop(deps: WorkshopDeps): void; // full-screen layer on document.body with a Close button
```

Screen text: title `Card workshop`; buttons `Delete card`, `Undo my changes to this card`, `Files to upload`, `Close`; marks `edited`, `new`, `deleted`; XML section `Card XML` with `Apply`; conflict `The shared copy of this set changed since you started editing.` with `Keep mine` and `Take the new one` (the second asks first).

Left: set picker, search, cards. Right: picture (read from the library's `pics/CUSTOM/<set>/`, "No picture" otherwise), the `CardFields` inputs, then `Card XML`. A field saves on change and on Close. XML saves only on Apply, and only when `checkBlock` is `null`; otherwise its reason is shown and the typed text stays. A save that fails says so on screen.

- [ ] **Step 1: Write the failing test** `filters by name without regard to case, and to changed, new and deleted cards`.
- [ ] **Step 2:** `npx vitest run packages/client/src/ui/workshop/model.test.ts`: FAIL.
- [ ] **Step 3: Implement** model, screen, dev route.
- [ ] **Step 4:** PASS, then `npm run client` and in the browser at `?workshop`: edit a field and see `edited` and the XML change; undo; delete and undo; paste broken XML and Apply shows a reason; search. No console errors.
- [ ] **Step 5:** Commit `feat(workshop): the card workshop screen`.

### Task 6: In the desktop app

**Files:**
- Create: `packages/client/src/desktop/workshop.ts`
- Modify: `packages/client/src/desktop/disk.ts`, `desktop/startScreen.ts` (`libraryRow`), `packages/desktop/src-tauri/capabilities/default.json`, `docs/DESKTOP.md`

**Interfaces:**
- Consumes: `createWorkshop`, `openWorkshop`, `appDisk`.
- Produces: `workshopDisk(): Promise<Disk>` (`workshop/` under AppLocalData, never the chosen card folder); `openDesktopWorkshop(): Promise<void>`.

- [ ] **Step 1:** Share `appDisk`'s body as a private `tauriDisk(base, at)` and add `workshopDisk`. `appDisk`'s behaviour is unchanged.
- [ ] **Step 2:** Add a `Card workshop` button to `libraryRow`, importing `desktop/workshop.js` when pressed. `showUploads` calls `offerUpload()`, then `revealItemInDir` on the first file; with none it says `Nothing to upload yet.`
- [ ] **Step 3:** Add `opener:allow-reveal-item-in-dir` to the capability file and name it in its description. Add a short "Card workshop" section to `docs/DESKTOP.md`, in plain words: what it keeps where, and how to upload.
- [ ] **Step 4:** `npm test` and `npm run typecheck`: PASS.
- [ ] **Step 5:** Commit `feat(desktop): open the card workshop from the home screen`.

The desktop shell itself is only compiled on GitHub, so the button, the real folders and "Files to upload" are untried until the branch is pushed (ask first) and the built app is run.
