// One set being edited: the file as it is now, the file it was copied from, and which card of one
// came from which card of the other. Cards are told apart by position, so two of one name stay two.
import { cardBlocks, formerPlaces, insertBlock, removeBlock, replaceBlock, type Block } from './setFile.js';

export interface SetDoc {
  file: string;
  xml: string;
  base: string;
  /** origins[i]: where card i of `xml` is in `base`; null for a new card. */
  origins: (number | null)[];
  /** The edited block of a deleted card, by its place in `base`, so that undoing brings the edits back. */
  deleted?: Record<number, string>;
}

export interface Entry {
  /** Where the card is now; null when deleted. */
  index: number | null;
  origin: number | null;
  name: string;
  state: 'same' | 'changed' | 'new' | 'deleted';
}

export const freshDoc = (file: string, base: string): SetDoc => ({ file, xml: base, base, origins: cardBlocks(base).map((_, i) => i) });
export const changed = (doc: SetDoc): boolean => doc.xml !== doc.base;

export function cardList(doc: SetDoc): Entry[] {
  const base = cardBlocks(doc.base);
  const list: Entry[] = cardBlocks(doc.xml).map((block, index) => {
    const origin = doc.origins[index] ?? null;
    const state = origin === null ? 'new' : base[origin]?.xml === block.xml ? 'same' : 'changed';
    return { index, origin, name: block.name, state };
  });
  const present = new Set(doc.origins);
  base.forEach((block, origin) => {
    if (present.has(origin)) return;
    const at = list.findIndex((e) => e.origin === null || e.origin > origin);
    list.splice(at < 0 ? list.length : at, 0, { index: null, origin, name: block.name, state: 'deleted' });
  });
  return list;
}

export function editCard(doc: SetDoc, index: number, block: string): SetDoc {
  const xml = replaceBlock(doc.xml, index, block);
  const cards = cardBlocks(xml);
  // A block that is not one whole card would shift every card after it.
  if (cards.length !== doc.origins.length || cards[index]?.xml !== block) throw new Error('That is not one whole card.');
  return { ...doc, xml };
}

export function deleteCard(doc: SetDoc, index: number): SetDoc {
  const origin = doc.origins[index];
  const block = cardBlocks(doc.xml)[index]?.xml;
  const next: SetDoc = { ...doc, xml: removeBlock(doc.xml, index), origins: doc.origins.filter((_, i) => i !== index) };
  if (origin !== null && origin !== undefined && block !== undefined && block !== cardBlocks(doc.base)[origin]?.xml) next.deleted = { ...doc.deleted, [origin]: block };
  return next;
}

export function addCard(doc: SetDoc, block: string): SetDoc {
  return { ...doc, xml: insertBlock(doc.xml, doc.origins.length, block), origins: [...doc.origins, null] };
}

export function undoCard(doc: SetDoc, entry: Entry): SetDoc {
  if (entry.origin === null) return entry.index === null ? doc : deleteCard(doc, entry.index);
  const original = cardBlocks(doc.base)[entry.origin];
  if (!original) return doc;
  if (entry.index !== null) return editCard(doc, entry.index, original.xml);
  const origin = entry.origin;
  let at = doc.origins.findIndex((o) => o === null || o > origin);
  if (at < 0) at = doc.origins.length;
  const { [origin]: edited, ...others } = doc.deleted ?? {};
  const next: SetDoc = { ...doc, xml: insertBlock(doc.xml, at, edited ?? original.xml), origins: [...doc.origins.slice(0, at), origin, ...doc.origins.slice(at)] };
  if (Object.keys(others).length > 0) next.deleted = others;
  else delete next.deleted;
  return next;
}

/**
 * A doc whose `origins` and `deleted` go by the listing of versions up to 0.1.21, as today's listing
 * has it; null when they do not fit its files. A card that was not listed then could not be changed
 * either: it is found in the original by its text, else its name.
 */
export function fromFormer(doc: SetDoc): SetDoc | null {
  const here = formerPlaces(doc.xml);
  const there = formerPlaces(doc.base);
  if (!here || !there || here.length !== doc.origins.length) return null;
  const base = cardBlocks(doc.base);
  const current = cardBlocks(doc.xml);
  const origins: (number | null)[] = current.map(() => null);
  for (const [i, origin] of doc.origins.entries()) {
    const at = origin === null ? null : there[origin];
    if (at === undefined) return null;
    origins[here[i]!] = at;
  }
  const unlisted = new Set(base.keys());
  for (const at of there) unlisted.delete(at);
  // One it did list and called new is new, whatever its name.
  const listed = new Set(here);
  for (const same of ['xml', 'name'] as const) {
    current.forEach((block, i) => {
      const found = origins[i] === null && !listed.has(i) ? [...unlisted].find((at) => base[at]![same] === block[same]) : undefined;
      if (found === undefined) return;
      origins[i] = found;
      unlisted.delete(found);
    });
  }
  const next: SetDoc = { file: doc.file, xml: doc.xml, base: doc.base, origins };
  for (const [origin, block] of Object.entries(doc.deleted ?? {})) {
    const at = there[Number(origin)];
    if (at === undefined) return null;
    next.deleted = { ...next.deleted, [at]: block };
  }
  return next;
}

/** `name` and which of that name it is, for matching cards between two versions of a file. */
function keys(blocks: Block[]): string[] {
  const seen = new Map<string, number>();
  return blocks.map((b) => {
    const nth = seen.get(b.name) ?? 0;
    seen.set(b.name, nth + 1);
    return `${b.name}\x01${nth}`;
  });
}

/**
 * Keeps the edited file and measures it against a newer original. A card is matched by being the
 * very same, else by the card it came from, else by its name now; never two to one.
 */
export function rebase(doc: SetDoc, newBase: string): SetDoc {
  const oldBase = cardBlocks(doc.base);
  const fresh = cardBlocks(newBase);
  const current = cardBlocks(doc.xml);
  const origins: (number | null)[] = current.map(() => null);
  const taken = new Set<number>();
  const match = (wanted: (i: number) => string | undefined, offered: string[]): void => {
    current.forEach((_, i) => {
      if (origins[i] !== null) return;
      const key = wanted(i);
      if (key === undefined) return;
      const found = offered.findIndex((k, at) => k === key && !taken.has(at));
      if (found < 0) return;
      origins[i] = found;
      taken.add(found);
    });
  };
  const freshKeys = keys(fresh);
  const oldKeys = keys(oldBase);
  const nowKeys = keys(current);
  // Which card of the newer original each card of the old one is: the very same, else by name.
  const moved = new Map<number, number>();
  const claimed = new Set<number>();
  for (const same of [(o: number, f: number) => oldBase[o]!.xml === fresh[f]!.xml, (o: number, f: number) => oldKeys[o] === freshKeys[f]]) {
    oldBase.forEach((_, o) => {
      const found = moved.has(o) ? -1 : fresh.findIndex((__, f) => !claimed.has(f) && same(o, f));
      if (found < 0) return;
      moved.set(o, found);
      claimed.add(found);
    });
  }
  match((i) => current[i]!.xml, fresh.map((b) => b.xml));
  current.forEach((_, i) => {
    const found = origins[i] === null ? moved.get(doc.origins[i] ?? -1) : undefined;
    if (found === undefined || taken.has(found)) return;
    origins[i] = found;
    taken.add(found);
  });
  match((i) => nowKeys[i], freshKeys);

  const next: SetDoc = { file: doc.file, xml: doc.xml, base: newBase, origins };
  const deleted: Record<number, string> = {};
  for (const [origin, block] of Object.entries(doc.deleted ?? {})) {
    const found = moved.get(Number(origin));
    if (found !== undefined && !taken.has(found)) deleted[found] = block;
  }
  if (Object.keys(deleted).length > 0) next.deleted = deleted;
  return next;
}
