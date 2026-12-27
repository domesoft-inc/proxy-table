// What a saved profile holds that this version's catalogue does not know: an item that was renamed or
// taken out, or one from a newer version. It is not shown and cannot be used, but it is never thrown
// away: it sits in the profile's `kept` until a version that knows it puts it back in its place.
import { chestId, isCardKind, isWheelKind, itemEntry, SLOTS, type Category } from './catalog.js';
import { templateOf, type Challenge } from './challenges.js';

export interface Kept {
  chests?: string[];
  /** Offers of which no chest is known. One with a known chest in it stays on offer without the others. */
  drafts?: string[][];
  board?: unknown[];
  copies?: Record<string, unknown>;
  /** By card name, then by kind. */
  worn?: Record<string, Record<string, unknown>>;
  /** At their positions, '' for the others. */
  equipped?: Record<string, string[]>;
  /** Whole parts of the profile that this version has no name for. */
  fields?: Record<string, unknown>;
}

type Saved = Record<string, unknown>;
const record = (v: unknown): Saved => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Saved) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const strings = (v: unknown): string[] => list(v).filter((x): x is string => typeof x === 'string');
const isCategory = (c: string): c is Category => Object.hasOwn(SLOTS, c);

/** Owned, but not in this version's catalogue. */
export const isUnknownItem = (owned: readonly string[], id: unknown): boolean => typeof id === 'string' && id !== '' && !itemEntry(id) && owned.includes(id);

/** The saved profile with what was kept aside back in its place, except where the player has since put something else. */
export function putBack(saved: Saved): Saved {
  if (saved.kept === undefined) return saved;
  const { kept: aside, ...rest } = saved;
  const kept = record(aside);
  const raw: Saved = { ...record(kept.fields), ...rest };
  for (const field of ['chests', 'drafts', 'board']) raw[field] = [...list(raw[field]), ...list(kept[field])];
  raw.copies = { ...record(kept.copies), ...record(raw.copies) };

  const worn = new Map(Object.entries(record(raw.worn)));
  for (const [card, look] of Object.entries(record(kept.worn))) worn.set(card, { ...record(look), ...record(worn.get(card)) });
  raw.worn = Object.fromEntries(worn);

  const equipped = record(raw.equipped);
  const all = new Map(Object.entries(equipped));
  for (const [category, ids] of Object.entries(record(kept.equipped))) {
    const now = strings(all.get(category));
    const then = strings(ids);
    const wheel = isCategory(category) && isWheelKind(category);
    if (wheel) all.set(category, Array.from({ length: Math.max(now.length, then.length) }, (_, i) => now[i] || then[i] || ''));
    else if (now.length === 0) all.set(category, then);
  }
  raw.equipped = Object.fromEntries(all);
  return raw;
}

/**
 * What to keep aside of a saved profile; `known`: the names of the parts this version reads;
 * `waiting`: challenges this version knows that the full board has no place for.
 */
export function setAside(raw: Saved, owned: readonly string[], known: object, waiting: readonly Challenge[] = []): Kept | undefined {
  const unknown = (id: unknown): boolean => isUnknownItem(owned, id);
  const worn = Object.entries(record(raw.worn)).flatMap(([card, look]) => {
    const parts = Object.entries(record(look)).filter(([, id]) => unknown(id));
    return parts.length ? [[card, Object.fromEntries(parts)] as const] : [];
  });
  const equipped = Object.entries(record(raw.equipped)).flatMap(([category, value]) => {
    if (isCategory(category) && isCardKind(category)) return [];
    const ids = strings(value).slice(isCategory(category) ? -SLOTS[category] : 0);
    return ids.some(unknown) ? [[category, ids.map((id) => (unknown(id) ? id : ''))] as const] : [];
  });
  const kept: Required<Kept> = {
    chests: strings(raw.chests).filter((id) => chestId(id) === null),
    drafts: list(raw.drafts).map(strings).filter((ids) => ids.length > 0 && ids.every((id) => chestId(id) === null)),
    board: [...list(raw.board).filter((c) => typeof record(c).key === 'string' && typeof record(c).template === 'string' && !templateOf(c as Challenge)), ...waiting],
    copies: Object.fromEntries(Object.entries(record(raw.copies)).filter(([id]) => unknown(id))),
    worn: Object.fromEntries(worn),
    equipped: Object.fromEntries(equipped),
    fields: Object.fromEntries(Object.entries(raw).filter(([name]) => !Object.hasOwn(known, name))),
  };
  const some = Object.entries(kept).filter(([, value]) => Object.keys(value).length > 0);
  return some.length ? (Object.fromEntries(some) as Kept) : undefined;
}
