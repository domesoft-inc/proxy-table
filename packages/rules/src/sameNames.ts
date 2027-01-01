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
  const out: Record<string, number> = {};
  for (const id of objectsOf(run, names.of)) {
    if (findObject(run.state, id) === undefined) continue;
    const name = chars(run.state, run.lib, id).name.toLowerCase();
    if (name !== '') out[name] = (out[name] ?? 0) + 1;
  }
  return out;
}

/** The first of these for each time their name is allowed. */
export function withinNames(ids: readonly ObjId[], limits: Record<string, number>, nameOf: (id: ObjId) => string): ObjId[] {
  const left = { ...limits };
  return ids.filter((id) => {
    const name = nameOf(id).toLowerCase();
    if ((left[name] ?? 0) <= 0) return false;
    left[name] = (left[name] as number) - 1;
    return true;
  });
}
