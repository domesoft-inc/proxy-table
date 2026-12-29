// One set being edited: the file as it is now, the file it was copied from, and which card of one
// came from which card of the other. Cards are told apart by position, so two of one name stay two.
import { cardBlocks, insertBlock, removeBlock, replaceBlock, type Block } from './setFile.js';

export interface SetDoc {
  file: string;
  xml: string;
  base: string;
  /** origins[i]: where card i of `xml` is in `base`; null for a new card. */
  origins: (number | null)[];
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

export const editCard = (doc: SetDoc, index: number, block: string): SetDoc => ({ ...doc, xml: replaceBlock(doc.xml, index, block) });

export const deleteCard = (doc: SetDoc, index: number): SetDoc => ({ ...doc, xml: removeBlock(doc.xml, index), origins: doc.origins.filter((_, i) => i !== index) });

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
  return { ...doc, xml: insertBlock(doc.xml, at, original.xml), origins: [...doc.origins.slice(0, at), origin, ...doc.origins.slice(at)] };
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

/** Keeps the edited file and measures it against a newer original. */
export function rebase(doc: SetDoc, newBase: string): SetDoc {
  const old = keys(cardBlocks(doc.base));
  const next = new Map(keys(cardBlocks(newBase)).map((k, i) => [k, i]));
  const current = keys(cardBlocks(doc.xml));
  const origins = current.map((key, i) => {
    const origin = doc.origins[i] ?? null;
    // A card added here that the newer file now has too is the same card.
    return next.get(origin === null ? key : old[origin]!) ?? null;
  });
  return { ...doc, base: newBase, origins };
}
