// Keywords a spell on the stack has besides its own: replicate that a permanent gives to the spells its
// controller casts (CR 702.56a, 611.3a; PlayerRuleIR spellsHave), and sunburst that an effect gave to this
// spell (CR 702.44a; what an effect fixed on a permanent spell goes on to the permanent, CR 400.7a). The
// layers work out permanents only (layers.ts), so characteristics.ts adds these before it reads the
// keywords. A static ability that says it of spells ("instant and sorcery spells you control have
// lifelink", CR 611.3a) gives them every keyword it names: the source of the damage is the spell (CR
// 702.15b). The other abilities an effect gives a spell are of use on the permanent it becomes.
import type { AbilityIR, ObjectFilter } from './ir.js';
import type { CardLibrary } from './library.js';
import { printedValues } from './library.js';
import { matchBody } from './layers.js';
import type { Derived, GameState, ObjId } from './state.js';
import { findObject, objectsIn } from './state.js';
import { staticEffects, staticInfo } from './statics.js';

type Gift = { spells: ObjectFilter; ability: AbilityIR };
const giftsOf = (abilities: readonly AbilityIR[]): Gift[] => abilities.flatMap((a) =>
  (a.kind !== 'static' || a.cond ? [] : a.mods.flatMap((m) => ('rule' in m && m.rule.k === 'spellsHave' ? [{ spells: m.rule.spells, ability: m.rule.ability }] : []))));

/** Adds the keywords d, a spell on the stack, was given. charsOf: characteristics.chars, handed in so that this file does not import it. */
export function givenToSpell(state: GameState, lib: CardLibrary, d: Derived, charsOf: (id: ObjId) => Derived): void {
  if (d.zone !== 'stack' || findObject(state, d.id)?.stack?.kind !== 'spell') return;
  const given: AbilityIR[] = [];
  for (const e of state.effects) {
    if (e.modify.k !== 'addAbilities' || !('locked' in e.affected) || !e.affected.locked.includes(d.id)) continue;
    given.push(...e.modify.abilities.filter((a) => a.kind === 'keyword' && a.kw === 'sunburst'));
  }
  for (const o of objectsIn(state, 'battlefield')) {
    // Printed first: hardly any game has such a permanent, and then no layers are worked out here.
    if (giftsOf(printedValues(state, lib, o)?.abilities ?? []).length === 0) continue;
    const source = charsOf(o.id);
    if (source.controller !== d.controller) continue;
    for (const g of giftsOf(source.abilities.map((a) => a.ir))) if (matchBody(state, g.spells, d, d.controller, o.id)) given.push(g.ability);
  }
  for (const e of staticEffects(state, lib)) {
    if (e.modify.k !== 'addAbilities' || !('filter' in e.affected) || e.affected.filter.zone !== 'stack') continue;
    // Only while the permanent still has the ability that says it (CR 611.3a).
    const from = staticInfo(e)?.index ?? null;
    if (e.source !== null && from !== null && findObject(state, e.source)?.zone === 'battlefield' && !charsOf(e.source).abilities.some((a) => a.origin.k === 'printed' && a.origin.index === from)) continue;
    if (matchBody(state, e.affected.filter, d, e.controller, e.source)) given.push(...e.modify.abilities.filter((a) => a.kind === 'keyword'));
  }
  for (const ir of given) {
    if (ir.kind !== 'keyword') continue;
    d.abilities = [...d.abilities, { ir, origin: { k: 'rule', rule: 'given' } }];
    if (!d.keywords.includes(ir.kw)) d.keywords = [...d.keywords, ir.kw];
  }
}
