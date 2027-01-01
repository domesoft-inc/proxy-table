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

/** Whether a name is among these, and not only a word every object knows (a card may be called "Constructor"). */
export const isNamed = (limits: Record<string, number>, name: string): boolean => Object.hasOwn(limits, name.toLowerCase());

/** The first of these for each time their name is allowed. */
export function withinNames(ids: readonly ObjId[], limits: Record<string, number>, nameOf: (id: ObjId) => string): ObjId[] {
  const left = new Map(Object.entries(limits));
  return ids.filter((id) => {
    const name = nameOf(id).toLowerCase();
    const n = left.get(name) ?? 0;
    if (n <= 0) return false;
    left.set(name, n - 1);
    return true;
  });
}
