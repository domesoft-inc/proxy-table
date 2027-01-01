// What a permanent tapped for mana produces instead (CR 106.12b, 614.1a): "If you tap a permanent for mana, it
// produces three times as much of that mana instead", "If a land is tapped for mana, it produces {B} instead of any
// other type". It changes the ability's own mana; what other abilities add to it (RuleModIR tapBonus) stays as it is.
import { allChars } from './characteristics.js';
import type { RuleModIR } from './ir.js';
import { matchBody } from './layers.js';
import { libraryFacts, type CardLibrary } from './library.js';
import type { Derived, GameState, ManaType, ObjId, Seat } from './state.js';
import { COLORS } from './state.js';

type TapMade = Extract<RuleModIR, { k: 'tapMade' }>;

/** The rules of kind k in force: what permanents say, and what resolved effects made for a while. */
export function manaRules<K extends 'tapMade' | 'tapBonus'>(state: GameState, lib: CardLibrary, k: K, field?: readonly Derived[]): { rule: Extract<RuleModIR, { k: K }>; src: Derived | null; controller: Seat; source: ObjId | null }[] {
  type Of = Extract<RuleModIR, { k: K }>;
  return [
    ...(field ?? allChars(state, lib, 'battlefield')).flatMap((src) => src.abilities.flatMap((a) =>
      (a.ir.kind !== 'static' ? [] : a.ir.mods.flatMap((m) => ('rule' in m && m.rule.k === k ? [{ rule: m.rule as Of, src, controller: src.controller, source: src.id }] : []))))),
    ...(state.playerRules ?? []).flatMap((e) => (e.rule.k === k ? [{ rule: e.rule as RuleModIR as Of, src: null, controller: e.controller, source: e.source }] : [])),
  ];
}

const inForce = (state: GameState, lib: CardLibrary, d: Derived, field?: readonly Derived[]): TapMade[] =>
  (!libraryFacts(lib).tapMade ? [] : manaRules(state, lib, 'tapMade', field)
    .filter((r) => (!r.rule.youTap || d.controller === r.controller) && matchBody(state, r.rule.of, d, r.controller, r.source ?? '')).map((r) => r.rule));

/**
 * What d tapped for made comes to: each way its controller may have it, with the places of given among it. Two effects
 * that change the type apply in the order that player chooses (CR 616.1), so what the last one makes is what comes out:
 * each of them is a way. "Three times as much" applies after those, which is never less.
 */
export function tappedFor(state: GameState, lib: CardLibrary, d: Derived, made: readonly ManaType[], given: readonly number[] = [], field?: readonly Derived[]): { made: ManaType[]; given: number[] }[] {
  const plain = { made: [...made], given: [...given] };
  const rules = made.length === 0 ? [] : inForce(state, lib, d, field);
  if (rules.length === 0) return [plain];
  const types = rules.filter((r) => r.make !== undefined && made.length >= (r.atLeast ?? 1));
  const ways = types.length === 0 ? [plain] : types.flatMap((r) => (r.make === 'anyColor' ? COLORS : r.make ?? []).map((t) =>
    (r.one ? { made: [t as ManaType], given: given.length > 0 ? [0] : [] } : { made: made.map(() => t as ManaType), given: [...given] })));
  const times = rules.reduce((n, r) => n * (r.times ?? 1), 1);
  return ways.map((w) => ({
    made: Array.from({ length: times }, () => w.made).flat(),
    given: Array.from({ length: times }, (_, i) => w.given.map((g) => g + i * w.made.length)).flat(),
  }));
}

/** The types of mana d could produce when tapped, once those effects have changed each of its outputs, whole (CR 106.7). */
export function typesTapped(state: GameState, lib: CardLibrary, d: Derived, outputs: readonly (readonly ManaType[])[], field?: readonly Derived[]): ManaType[] {
  if (!libraryFacts(lib).tapMade) return [...new Set(outputs.flat())];
  return [...new Set(outputs.flatMap((o) => tappedFor(state, lib, d, o, [], field).flatMap((w) => w.made)))];
}
