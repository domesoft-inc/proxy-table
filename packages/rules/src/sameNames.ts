// "For each of those permanents, ... a card with the same name as that permanent" (CR 201.2): at most one card of a name for each
// thing of that name. The names and how many things have each, and as many cards of a list as they allow.
import { chars } from './characteristics.js';
import type { Run } from './effects/context.js';
import { objectsOf } from './effects/context.js';
import type { NamesOf } from './ir.js';
import type { ObjId } from './state.js';
import { findObject } from './state.js';

/** The names of these things, in lower case, with how many of them have each. What has no name shares none (CR 708.2a). */
export function namesIn(run: Run, names: NamesOf): Record<string, number> {
  const out = new Map<string, number>();
  for (const id of objectsOf(run, names.of)) {
    if (findObject(run.state, id) === undefined) continue;
    const name = chars(run.state, run.lib, id).name.toLowerCase();
    if (name !== '') out.set(name, (out.get(name) ?? 0) + 1);
  }
  return Object.fromEntries(out);
}

/** The names of a card or permanent, in lower case: one with two parts has both (CR 201.2a, 709.4a), a Room those of its unlocked doors (CR 709.5). */
const namesOf = (name: string): string[] => name.toLowerCase().split(' // ').filter((x) => x !== '');

/** Whether two things have a name in common (CR 201.2a); what has no name shares none. */
export const sharesName = (a: string, b: string): boolean => { const of = namesOf(b); return namesOf(a).some((x) => of.includes(x)); };

/** Whether something with this name shares one with any of these. */
export const isNamed = (limits: Record<string, number>, name: string): boolean => Object.keys(limits).some((x) => sharesName(x, name));

/** The first of these for each time their name is allowed: each stands for one thing it shares a name with, and one that could stand for several makes room for the others. */
export function withinNames(ids: readonly ObjId[], limits: Record<string, number>, nameOf: (id: ObjId) => string): ObjId[] {
  const keys = Object.keys(limits);
  const held = new Map<string, ObjId[]>(keys.map((k) => [k, []]));
  const fits = new Map(ids.map((id) => { const name = nameOf(id); return [id, keys.filter((k) => sharesName(k, name))]; }));
  const place = (id: ObjId, tried: Set<string>): boolean => (fits.get(id) ?? []).some((k) => {
    if (tried.has(k)) return false;
    tried.add(k);
    const there = held.get(k) ?? [];
    const at = there.length < (limits[k] ?? 0) ? there.length : there.findIndex((x) => place(x, tried));
    if (at < 0) return false;
    there[at] = id;
    return true;
  });
  return ids.filter((id) => place(id, new Set()));
}
