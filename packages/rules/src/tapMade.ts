// What a permanent tapped for mana produces instead (CR 106.12b, 614.1a): "If you tap a permanent for mana, it
// produces three times as much of that mana instead", "If a land is tapped for mana, it produces {B} instead of any
// other type". It changes the ability's own mana; what other abilities add to it (RuleModIR tapBonus) stays as it is.
import { allChars } from './characteristics.js';
import { emblemChars } from './emblems.js';
import type { RuleModIR } from './ir.js';
import { matchBody } from './layers.js';
import { libraryFacts, type CardLibrary } from './library.js';
import type { Derived, GameState, ManaType, ObjId, Seat } from './state.js';
import { COLORS } from './state.js';
import { condition } from './triggers.js';

type TapMade = Extract<RuleModIR, { k: 'tapMade' }>;

/** The rules of kind k in force: what permanents and emblems say (CR 114.4) while the condition they say it under holds (CR 611.3a), and what resolved effects made for a while. field: the permanents, where the caller has them. paid: the game such a condition is asked of, where that is not the one there is yet (mana.ts stateOnceMade). */
export function manaRules<K extends 'tapMade' | 'tapBonus'>(state: GameState, lib: CardLibrary, k: K, field?: readonly Derived[], paid: () => GameState = () => state): { rule: Extract<RuleModIR, { k: K }>; src: Derived | null; controller: Seat; source: ObjId | null }[] {
  type Of = Extract<RuleModIR, { k: K }>;
  return [
    ...[...(field ?? allChars(state, lib, 'battlefield')), ...emblemChars(state, lib)].flatMap((src) => src.abilities.flatMap(({ ir }) => {
      if (ir.kind !== 'static') return [];
      const said = ir.mods.flatMap((m) => ('rule' in m && m.rule.k === k ? [{ rule: m.rule as Of, src, controller: src.controller, source: src.id }] : []));
      return said.length > 0 && ir.cond && condition(paid(), lib, ir.cond, { controller: src.controller, source: src.id }) !== true ? [] : said;
    })),
    ...(state.playerRules ?? []).flatMap((e) => (e.rule.k === k ? [{ rule: e.rule as RuleModIR as Of, src: null, controller: e.controller, source: e.source }] : [])),
  ];
}

const inForce = (state: GameState, lib: CardLibrary, d: Derived, field?: readonly Derived[], paid?: () => GameState): TapMade[] =>
  (!libraryFacts(lib).tapMade ? [] : manaRules(state, lib, 'tapMade', field, paid)
    .filter((r) => (!r.rule.youTap || d.controller === r.controller) && matchBody(state, r.rule.of, d, r.controller, r.source ?? '')).map((r) => r.rule));

type Made = { made: ManaType[]; given: number[] };

/** What one of those effects makes of the mana as it is by then: each way its controller may have it. None where it does not apply to it. */
function changed(r: TapMade, { made, given }: Made): Made[] {
  if (made.length < (r.atLeast ?? 1)) return [];
  const ways: Made[] = r.make === undefined ? [{ made, given }] : (r.make === 'anyColor' ? COLORS : r.make).map((t) =>
    (r.one ? { made: [t as ManaType], given: given.length > 0 ? [0] : [] } : { made: made.map(() => t as ManaType), given }));
  const times = r.times ?? 1;
  return times === 1 ? ways : ways.map((w) => ({
    made: Array.from({ length: times }, () => w.made).flat(),
    given: Array.from({ length: times }, (_, i) => w.given.map((g) => g + i * w.made.length)).flat(),
  }));
}

/**
 * What d tapped for made comes to: each way its controller may have it, with the places of given among it. The effects
 * apply one after the other in the order that player chooses, each once and to what the one before it has left (CR 614.5,
 * 616.1): one that asks for two or more mana may no longer apply, or apply only then. An order that comes to the same types
 * and less of them than another is not offered.
 */
export function tappedFor(state: GameState, lib: CardLibrary, d: Derived, made: readonly ManaType[], given: readonly number[] = [], field?: readonly Derived[], paid?: () => GameState): Made[] {
  const plain = { made: [...made], given: [...given] };
  const rules = made.length === 0 ? [] : inForce(state, lib, d, field, paid);
  if (rules.length === 0) return [plain];
  // Which of them do the same: of those one after the other comes to the same as the other after the one, so only how many are left of each counts.
  const does = rules.map(({ make, one, times, atLeast }) => JSON.stringify([make, one, times, atLeast]));
  const kinds = does.map((w) => does.indexOf(w));
  const ends = new Map<string, Made>();
  const seen = new Set<string>();
  const go = (now: Made, left: readonly number[]): void => {
    const key = now.made.join() + '/' + now.given.join();
    const open = left.map((i) => kinds[i] as number);
    const at = key + '/' + [...open].sort((a, b) => a - b).join();
    if (seen.has(at)) return;
    seen.add(at);
    let last = true;
    for (const i of left.filter((_, k) => open.indexOf(open[k] as number) === k)) for (const next of changed(rules[i] as TapMade, now)) { last = false; go(next, left.filter((j) => j !== i)); }
    if (last) ends.set(key, now);
  };
  go(plain, rules.map((_, i) => i));
  const ways = [...ends.values()];
  const count = (w: Made, t: ManaType): number => w.made.filter((m) => m === t).length;
  const less = (a: Made, b: Made): boolean => a.made.length < b.made.length && b.made.every((t) => count(a, t) > 0) && a.made.every((t) => count(a, t) <= count(b, t));
  return ways.filter((w) => !ways.some((o) => less(w, o)));
}

/** The types of mana d could produce when tapped, once those effects have changed each of its outputs, whole (CR 106.7). */
export function typesTapped(state: GameState, lib: CardLibrary, d: Derived, outputs: readonly (readonly ManaType[])[], field?: readonly Derived[]): ManaType[] {
  if (!libraryFacts(lib).tapMade) return [...new Set(outputs.flat())];
  return [...new Set(outputs.flatMap((o) => tappedFor(state, lib, d, o, [], field).flatMap((w) => w.made)))];
}
