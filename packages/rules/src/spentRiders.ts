// "When that mana is spent to cast a creature spell that shares a creature type with your
// commander, scry 1" (CR 106.6a, 603.7): a delayed triggered ability the mana carries. It triggers
// as the spell that mana was spent on becomes cast, once for each such unit of mana, and what the
// spell and the commander are is looked at then, not when the mana was made.
import { chars } from './characteristics.js';
import { clone } from './clone.js';
import { shareCreatureType } from './creatureTypes.js';
import { addEnterCounters } from './spellEffects.js';
import { emit } from './events.js';
import { castsOfThis, quantityAsEntering } from './statics.js';
import type { AbilityOf, StepIR } from './ir.js';
import { dataSpan } from './ir.js';
import type { CardLibrary } from './library.js';
import { matchesFilter } from './mana.js';
import { newId } from './rng.js';
import type { Derived, GameObject, GameState, Seat } from './state.js';
import { findObject, stamp } from './state.js';

/** A seat's commanders as they are now, wherever they are (the spell being cast may be one of them). */
function commandersOf(state: GameState, lib: CardLibrary, seat: Seat): Derived[] {
  const out: Derived[] = [];
  for (const o of Object.values(state.objects)) {
    const card = o.card === null ? undefined : state.cards[o.card];
    if (card && card.commander && card.owner === seat) out.push(chars(state, lib, o.id));
  }
  return out;
}

/** "It enters with ... counters", "it gains haste until end of turn" (CR 106.6): fixed on the spell as it is cast, and on the permanent it becomes (CR 400.7a). */
function applyNow(state: GameState, lib: CardLibrary, steps: readonly StepIR[], spell: GameObject, seat: Seat): void {
  for (const s of steps) {
    if (s.op === 'enterWith') {
      const n = typeof s.n === 'object' && 'commanderCasts' in s.n ? castsOfThis(state, spell.id) : quantityAsEntering(state, lib, s.n, seat, spell.id);
      if (n !== null) addEnterCounters(state, spell.id, s.kind, n);
      else emit(state, 'public', { k: 'note', text: chars(state, lib, spell.id).name + ' enters with more counters, but the engine cannot tell how many: put them on by hand.' });
    } else if (s.op === 'uncounterable') {
      if (spell.stack) spell.stack.uncounterable = true;
    } else if (s.op === 'grant') {
      state.effects.push({
        id: newId(state, 'e', (id) => state.effects.some((e) => e.id === id)), layer: '6', timestamp: stamp(state), source: null, controller: seat,
        affected: { locked: [spell.id] }, modify: { k: 'addAbilities', abilities: clone(s.abilities) }, cda: false, duration: s.dur === 'permanent' ? 'permanent' : 'untilEOT', createdTurn: state.turn.number, origin: 'resolved',
      });
    }
  }
}

/**
 * Called as a spell becomes cast (CR 601.2i), with the seq of its cast event: every unit of mana
 * spent on it that carries a "when that mana is spent" ability and whose words fit the spell
 * makes one pending trigger for the spell's caster.
 */
export function manaSpentTriggers(state: GameState, lib: CardLibrary, spell: GameObject, seat: Seat, event: number): void {
  const st = spell.stack;
  // Of an ability, only the riders that speak of one; a mana ability can't be copied and sets off nothing of the kind.
  const ability = st?.kind === 'activated';
  if (!st || (st.kind !== 'spell' && !ability) || (ability && st.ability?.kind === 'activated' && st.ability.mana)) return;
  let d: Derived | null = null;
  for (const unit of st.paid.mana) {
    const rider = unit.whenSpent;
    if (!rider || (ability && !rider.orAbility)) continue;
    d ??= chars(state, lib, spell.id);
    if (rider.on && !matchesFilter(rider.on, d)) continue;
    if (rider.yours && state.cards[spell.card ?? '']?.owner !== seat) continue;
    if (rider.sharesCommanderType && !commandersOf(state, lib, seat).some((c) => shareCreatureType(c, d as Derived))) continue;
    if (rider.now) { applyNow(state, lib, rider.effect.steps, spell, seat); continue; }
    const made: AbilityOf<'triggered'> = { kind: 'triggered', conf: 'understood', span: dataSpan(rider.text), when: { ev: 'cast' }, optional: false, effect: clone(rider.effect) };
    const source = unit.source !== null && findObject(state, unit.source) ? unit.source : null;
    state.pendingTriggers.push({
      id: newId(state, 't', (id) => state.pendingTriggers.some((t) => t.id === id)), controller: seat, source,
      sourceLki: source === null ? null : clone(chars(state, lib, source)), ability: made, abilityIndex: null, delayed: null, builtin: null,
      event, bindings: { it: { obj: spell.id } }, confidence: 'understood', text: rider.text,
    });
  }
}
