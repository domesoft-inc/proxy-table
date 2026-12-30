// The deck being edited and everything that can be done to it, without any DOM: adding and removing
// cards, moving them between zones, the commander slots, and the undo history.
//
// The operations and the wording of the history entries follow Cockatrice
// (https://github.com/Cockatrice/Cockatrice), licensed GPL-2.0:
//   cockatrice/src/interface/widgets/deck_editor/deck_state_manager.cpp (add, increment, decrement,
//     swap, remove, move to zone, and the reasons recorded in the history)
//   libcockatrice_deck_list/libcockatrice/deck_list/deck_list_history_manager.cpp (undo and redo)
// The commander slots, setCount and the played-card total are ours.
import { COMMANDER_ZONE_NAME, type DeckEntry, type DeckZone } from '@proxytable/shared';
import type { StoredDeck } from '../../data/myDecks.js';

/** Where a deck row sits: one of Cockatrice's zones, or a zone of the deck's own nested in one. */
export interface ZoneRef {
  zone: DeckZone;
  customZone?: string;
}

export const MAIN: ZoneRef = { zone: 'main' };
export const SIDE: ZoneRef = { zone: 'side' };
export const MAYBE: ZoneRef = { zone: 'maybe' };
export const COMMANDER: ZoneRef = { zone: 'commander', customZone: COMMANDER_ZONE_NAME };
export const MAX_COMMANDERS = 2;
/** The most copies a row's count can be typed as. */
export const MAX_COPIES = 999;

/** The zone's name as Cockatrice shows it. */
export function zoneLabel(ref: ZoneRef): string {
  if (ref.customZone !== undefined) return ref.customZone;
  return { main: 'Maindeck', side: 'Sideboard', tokens: 'Tokens', maybe: 'Maybeboard', commander: COMMANDER_ZONE_NAME }[ref.zone];
}
/** The zone's name as the deck file and the history write it. */
const zoneName = (ref: ZoneRef): string => ref.customZone ?? { main: 'main', side: 'side', tokens: 'tokens', maybe: 'maybeboard', commander: COMMANDER_ZONE_NAME }[ref.zone];

const sameZone = (e: DeckEntry, ref: ZoneRef): boolean => e.zone === ref.zone && (e.customZone ?? '') === (ref.customZone ?? (ref.zone === 'commander' ? COMMANDER_ZONE_NAME : ''));
const refOf = (e: DeckEntry): ZoneRef => (e.customZone === undefined ? { zone: e.zone } : { zone: e.zone, customZone: e.customZone });

/** Identifies a row of the deck: its zone, name and printing. */
export function entryKey(e: Pick<DeckEntry, 'zone' | 'customZone' | 'name' | 'set' | 'num' | 'uuid'>): string {
  return [e.zone, e.customZone ?? (e.zone === 'commander' ? COMMANDER_ZONE_NAME : ''), e.name, e.set, e.num, ...(e.set === '' && e.uuid ? [e.uuid] : [])].join('\x01');
}

/** A card to put in the deck: its name, the printing, and whether it is a token. */
export interface CardToAdd {
  name: string;
  set: string;
  num: string;
  uuid?: string;
  isToken?: boolean;
}

/** The outcome of an operation: the new deck, what the history calls it, and the row to show. */
export interface Change {
  deck: StoredDeck;
  reason: string;
  focus?: string;
}

const withEntries = (deck: StoredDeck, entries: DeckEntry[]): StoredDeck => ({ ...deck, entries });
const printingOf = (e: Pick<DeckEntry, 'set' | 'num'>): string => (e.set !== '' ? ' (' + e.set + ') ' + e.num : '').trimEnd();
const idOf = (e: Pick<DeckEntry, 'uuid' | 'set' | 'num'>): string => e.uuid ?? (e.set !== '' ? e.set + (e.num !== '' ? ' ' + e.num : '') : '');

function makeEntry(card: CardToAdd, ref: ZoneRef, count: number): DeckEntry {
  const entry: DeckEntry = { name: card.name, set: card.set, num: card.num, count, zone: ref.zone };
  if (card.uuid !== undefined && card.uuid !== '') entry.uuid = card.uuid;
  const custom = ref.customZone ?? (ref.zone === 'commander' ? COMMANDER_ZONE_NAME : undefined);
  if (custom !== undefined) entry.customZone = custom;
  return entry;
}

/** The row of a zone that holds this card: same name and, where both say, the same printing. */
function findRow(entries: readonly DeckEntry[], card: Pick<CardToAdd, 'name' | 'set' | 'num' | 'uuid'>, ref: ZoneRef): number {
  // With no set or number, the uuid is all that says which printing it is.
  const otherPrinting = (e: DeckEntry): boolean => !!card.uuid && !!e.uuid && card.uuid !== e.uuid && (card.set === '' || e.set === '');
  return entries.findIndex(
    (e) => sameZone(e, ref) && e.name === card.name && !otherPrinting(e) && (card.set === '' || e.set === '' || e.set.toLowerCase() === card.set.toLowerCase()) && (card.num === '' || e.num === '' || e.num === card.num),
  );
}

function put(entries: DeckEntry[], card: CardToAdd, ref: ZoneRef, amount: number): DeckEntry {
  const at = findRow(entries, card, ref);
  const known = entries[at];
  if (known) {
    // The printing asked for wins, as in Cockatrice: a row without one takes it.
    const merged: DeckEntry = { ...known, count: known.count + amount, set: card.set !== '' ? card.set : known.set, num: card.num !== '' ? card.num : known.num };
    if (card.uuid !== undefined && card.uuid !== '') merged.uuid = card.uuid;
    entries[at] = merged;
    return merged;
  }
  const entry = makeEntry(card, ref, amount);
  entries.push(entry);
  return entry;
}

/** Adds copies of a card to a zone. A token always goes to the tokens zone. */
export function addCard(deck: StoredDeck, card: CardToAdd, target: ZoneRef = MAIN, amount = 1): Change | null {
  if (amount < 1 || card.name.trim() === '') return null;
  const ref: ZoneRef = card.isToken ? { zone: 'tokens' } : target;
  const entries = [...deck.entries];
  const entry = put(entries, card, ref, amount);
  return { deck: withEntries(deck, entries), reason: 'Added (' + zoneName(ref) + '): ' + card.name + printingOf(card), focus: entryKey(entry) };
}

/** One copy more or fewer of a row; a row that reaches no copies goes. */
export function changeCount(deck: StoredDeck, key: string, delta: number): Change | null {
  const at = deck.entries.findIndex((e) => entryKey(e) === key);
  const entry = deck.entries[at];
  if (!entry || delta === 0) return null;
  const entries = [...deck.entries];
  const count = entry.count + delta;
  if (count < 1) entries.splice(at, 1);
  else entries[at] = { ...entry, count };
  const reason = (delta > 0 ? 'Added ' : 'Removed ') + Math.abs(delta) + ' × "' + entry.name + '" (' + idOf(entry) + ')';
  return count < 1 ? { deck: withEntries(deck, entries), reason } : { deck: withEntries(deck, entries), reason, focus: key };
}

/** Ours: a row's count typed in. Zero or less removes the row. */
export function setCount(deck: StoredDeck, key: string, count: number): Change | null {
  const entry = deck.entries.find((e) => entryKey(e) === key);
  if (!entry || !Number.isFinite(count)) return null;
  const wanted = Math.max(0, Math.min(MAX_COPIES, Math.floor(count)));
  if (entry.zone === 'commander' && wanted > 1) return null;
  return changeCount(deck, key, wanted - entry.count);
}

/** Takes a card out of a zone, as the database's "decrement" does: one copy of that printing, if the zone has it. */
export function decrementCard(deck: StoredDeck, card: CardToAdd, target: ZoneRef = MAIN): Change | null {
  let at = findRow(deck.entries, card, target);
  if (at < 0 && card.isToken) at = findRow(deck.entries, card, { zone: 'tokens' });
  const entry = deck.entries[at];
  return entry ? changeCount(deck, entryKey(entry), -1) : null;
}

/** Removes a row, every copy. */
export function removeEntry(deck: StoredDeck, key: string): Change | null {
  const entry = deck.entries.find((e) => entryKey(e) === key);
  if (!entry) return null;
  return { deck: withEntries(deck, deck.entries.filter((e) => e !== entry)), reason: 'Removed "' + entry.name + '" (all copies)' };
}

function moveCopies(deck: StoredDeck, entry: DeckEntry, target: ZoneRef, amount: number): { deck: StoredDeck; moved: DeckEntry } {
  const entries = [...deck.entries];
  const at = entries.indexOf(entry);
  if (entry.count - amount < 1) entries.splice(at, 1);
  else entries[at] = { ...entry, count: entry.count - amount };
  const card: CardToAdd = { name: entry.name, set: entry.set, num: entry.num, ...(entry.uuid !== undefined ? { uuid: entry.uuid } : {}) };
  const moved = put(entries, card, target, amount);
  return { deck: withEntries(deck, entries), moved };
}

/**
 * Cockatrice's swap: one copy of a main-deck card goes to the sideboard, one copy of anything else
 * (the sideboard, the maybeboard, a zone of the deck's own such as Commander) goes to the main deck.
 * Tokens stay where they are.
 */
export function swapEntry(deck: StoredDeck, key: string): Change | null {
  const entry = deck.entries.find((e) => entryKey(e) === key);
  if (!entry || entry.zone === 'tokens') return null;
  const target: ZoneRef = entry.zone === 'main' && entry.customZone === undefined ? SIDE : MAIN;
  const { deck: next, moved } = moveCopies(deck, entry, target, 1);
  return { deck: next, reason: 'Moved to ' + zoneName(target) + ' 1 × "' + entry.name + '" (' + idOf(entry) + ')', focus: entryKey(moved) };
}

/** Moves a row, every copy, to another zone. Tokens are refused, and so is a third commander. */
export function moveEntry(deck: StoredDeck, key: string, target: ZoneRef): Change | null {
  const entry = deck.entries.find((e) => entryKey(e) === key);
  if (!entry || entry.zone === 'tokens' || target.zone === 'tokens' || sameZone(entry, target)) return null;
  if (target.zone === 'commander') return setCommander(deck, key);
  const { deck: next, moved } = moveCopies(deck, entry, target, entry.count);
  return { deck: next, reason: 'Moved ' + entry.count + ' × "' + entry.name + '" (' + idOf(entry) + ') to ' + zoneName(target), focus: entryKey(moved) };
}

// ---- commanders (ours) ----------------------------------------------------------------------

/** Whether a row is of the deck that is played: the main deck and its commanders. */
export const isPlayed = (e: Pick<DeckEntry, 'zone'>): boolean => e.zone === 'main' || e.zone === 'commander';
export const commandersOf = (deck: StoredDeck): DeckEntry[] => deck.entries.filter((e) => e.zone === 'commander');

/**
 * Makes one copy of a deck row a commander. A deck has one or two (partners): the card takes the
 * given slot, or the first free one, or the second when both are taken; a commander it replaces
 * goes back to the main deck. The deck's banner card follows its first commander until one is
 * chosen by hand.
 */
export function setCommander(deck: StoredDeck, key: string, slot?: number): Change | null {
  const entry = deck.entries.find((e) => entryKey(e) === key);
  if (!entry || entry.zone === 'tokens' || entry.zone === 'commander') return null;
  const before = commandersOf(deck);
  const at = slot !== undefined && slot >= 0 && slot < MAX_COMMANDERS ? Math.min(slot, before.length) : before.length < MAX_COMMANDERS ? before.length : MAX_COMMANDERS - 1;
  let next = deck;
  const replaced = before[at];
  if (replaced) next = moveCopies(next, replaced, MAIN, replaced.count).deck;
  const source = next.entries.find((e) => entryKey(e) === key);
  if (!source) return null;
  const { deck: moved, moved: commander } = moveCopies(next, source, COMMANDER, 1);
  // Keep the commanders in slot order.
  const commanders = commandersOf(moved).filter((e) => e !== commander);
  commanders.splice(at, 0, commander);
  const entries = [...moved.entries.filter((e) => e.zone !== 'commander'), ...commanders];
  const followsCommander = deck.bannerCard === '' || before.some((c) => c.name === deck.bannerCard);
  const first = commanders[0];
  const result: StoredDeck = { ...moved, entries, bannerCard: followsCommander && first ? first.name : deck.bannerCard };
  return { deck: result, reason: 'Moved 1 × "' + entry.name + '" (' + idOf(entry) + ') to ' + COMMANDER_ZONE_NAME, focus: entryKey(commander) };
}

/** Adds a card from the database straight into a commander slot. */
export function addCommander(deck: StoredDeck, card: CardToAdd, slot?: number): Change | null {
  if (card.isToken) return null;
  const already = commandersOf(deck).some((e) => e.name === card.name);
  if (already) return null;
  const added = addCard(deck, card, MAIN, 1);
  if (!added?.focus) return null;
  // The copy just added is the one that becomes the commander.
  const change = setCommander(added.deck, added.focus, slot);
  return change ? { ...change, reason: 'Added (' + COMMANDER_ZONE_NAME + '): ' + card.name + printingOf(card) } : null;
}

// ---- the deck's own fields ------------------------------------------------------------------

export function setName(deck: StoredDeck, name: string): Change | null {
  const next = name.slice(0, 255);
  return next === deck.name ? null : { deck: { ...deck, name: next }, reason: 'Rename deck to "' + next + '" from "' + deck.name + '"' };
}

export function setComments(deck: StoredDeck, comments: string): Change | null {
  return comments === deck.comments ? null : { deck: { ...deck, comments }, reason: 'Updated comments (was ' + deck.comments.length + ' chars, now ' + comments.length + ' chars)' };
}

export function setFormat(deck: StoredDeck, format: string): Change | null {
  return format === deck.format ? null : { deck: { ...deck, format }, reason: 'Set format to ' + format };
}

export function setBannerCard(deck: StoredDeck, name: string): Change | null {
  if (name === deck.bannerCard) return null;
  const entry = deck.entries.find((e) => e.name === name);
  return { deck: { ...deck, bannerCard: name }, reason: 'Set banner card to ' + name + ' (' + (entry ? idOf(entry) : '') + ')' };
}

export function setTags(deck: StoredDeck, tags: readonly string[]): Change | null {
  const clean = [...new Set(tags.map((t) => t.trim()).filter((t) => t !== ''))];
  return clean.join('\x01') === deck.tags.join('\x01') ? null : { deck: { ...deck, tags: clean }, reason: 'Tags changed' };
}

/** Sets the printing of a row (the printing selector). A row of the zone that already has that printing takes the copies. */
export function setPrinting(deck: StoredDeck, key: string, set: string, num: string): Change | null {
  const entry = deck.entries.find((e) => entryKey(e) === key);
  if (!entry || (entry.set === set && entry.num === num)) return null;
  const entries = deck.entries.filter((e) => e !== entry);
  const { uuid: _dropped, ...rest } = entry;
  const changed: DeckEntry = { ...rest, set, num };
  const twin = entries.findIndex((e) => entryKey(e) === entryKey(changed));
  const known = entries[twin];
  if (known) entries[twin] = { ...known, count: known.count + entry.count };
  else entries.splice(deck.entries.indexOf(entry), 0, changed);
  return { deck: withEntries(deck, entries), reason: 'Added (' + zoneName(refOf(entry)) + '): ' + entry.name + printingOf(changed), focus: entryKey(changed) };
}

/** Ours: every copy of a card, in every zone, becomes one printing, in one step. */
export function setAllPrintings(deck: StoredDeck, name: string, set: string, num: string): Change | null {
  const entries: DeckEntry[] = [];
  let changed = false;
  for (const entry of deck.entries) {
    let next = entry;
    if (entry.name === name && (entry.set !== set || entry.num !== num)) {
      const { uuid: _dropped, ...rest } = entry;
      next = { ...rest, set, num };
      changed = true;
    }
    const twin = entries.findIndex((e) => entryKey(e) === entryKey(next));
    const known = entries[twin];
    if (known) entries[twin] = { ...known, count: known.count + next.count };
    else entries.push(next);
  }
  if (!changed) return null;
  return { deck: withEntries(deck, entries), reason: 'Chose printing: ' + name + printingOf({ set, num } as DeckEntry) };
}

/** Ours: swaps a row's card for another (an import's unmatched name for the card that was meant), keeping its count and zone. */
export function replaceCard(deck: StoredDeck, key: string, card: CardToAdd): Change | null {
  const entry = deck.entries.find((e) => entryKey(e) === key);
  if (!entry || entry.name === card.name) return null;
  const entries = deck.entries.filter((e) => e !== entry);
  const moved = put(entries, card, refOf(entry), entry.count);
  return { deck: { ...withEntries(deck, entries), bannerCard: deck.bannerCard === entry.name ? card.name : deck.bannerCard }, reason: 'Replaced "' + entry.name + '" with "' + card.name + '"', focus: entryKey(moved) };
}

/** Ours: the whole card list at once (the deck edited as text). */
export function replaceEntries(deck: StoredDeck, entries: readonly DeckEntry[], reason = 'Edited the deck as text'): Change | null {
  const next = entries.filter((e) => e.count >= 1 && e.name.trim() !== '').map((e) => ({ ...e }));
  if (JSON.stringify(next) === JSON.stringify(deck.entries)) return null;
  return { deck: withEntries(deck, next), reason };
}

// ---- totals -----------------------------------------------------------------------------------

/** Copies in a zone; for the main deck the deck's own zones inside it (the commanders) count too, as in Cockatrice. */
export function zoneCount(deck: StoredDeck, zone: 'main' | 'side' | 'maybe' | 'tokens'): number {
  return deck.entries.reduce((sum, e) => sum + ((zone === 'main' ? e.zone === 'main' || e.zone === 'commander' : e.zone === zone) ? e.count : 0), 0);
}

/** Copies of a card name in the deck's playable zones (not tokens, not the maybeboard). */
export function copiesOf(deck: StoredDeck, name: string): number {
  return deck.entries.reduce((sum, e) => sum + (e.name === name && e.zone !== 'tokens' && e.zone !== 'maybe' ? e.count : 0), 0);
}

// ---- history ----------------------------------------------------------------------------------

interface Memento {
  deck: StoredDeck;
  reason: string;
}

/** The undo and redo stacks: a snapshot of the whole deck before each change, with the reason for it. */
export class DeckHistory {
  private undoStack: Memento[] = [];
  private redoStack: Memento[] = [];

  /** Call before a change is applied: before is the deck as it was. */
  record(before: StoredDeck, reason: string): void {
    this.undoStack.push({ deck: before, reason });
    this.redoStack = [];
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }
  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  /** The deck as it was before the last change; current goes on the redo stack. Null when there is nothing to undo. */
  undo(current: StoredDeck): StoredDeck | null {
    const memento = this.undoStack.pop();
    if (!memento) return null;
    this.redoStack.push({ deck: current, reason: memento.reason });
    return memento.deck;
  }

  redo(current: StoredDeck): StoredDeck | null {
    const memento = this.redoStack.pop();
    if (!memento) return null;
    this.undoStack.push({ deck: current, reason: memento.reason });
    return memento.deck;
  }

  /** The history as Cockatrice lists it: what can be redone (the furthest first), then what can be undone, newest first. */
  entries(): { kind: 'redo' | 'undo'; reason: string; steps: number }[] {
    return [
      ...this.redoStack.map((m, i) => ({ kind: 'redo' as const, reason: m.reason, steps: this.redoStack.length - i })),
      ...this.undoStack.map((m, i) => ({ kind: 'undo' as const, reason: m.reason, steps: this.undoStack.length - i })).reverse(),
    ];
  }

  /** The deck as it was before each change that can be undone, the newest change first. */
  versions(): { reason: string; deck: StoredDeck }[] {
    return [...this.undoStack].reverse();
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
  }
}
