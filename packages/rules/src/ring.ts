// The Ring tempts you (CR 701.54). A player keeps how many times it has tempted them
// (PlayerState.ring) and has an emblem whose abilities grow with that number, up to four; the
// creature they choose is their Ring-bearer, a mark on the object (GameObject.designations) that is
// no copiable value (CR 701.54b) and ends when they choose another or another player gains control
// of it (CR 701.54a; control.ts). "Your Ring-bearer" is a creature with that mark you control.
import type { AbilityIR, ObjectFilter } from './ir.js';
import { dataSpan } from './ir.js';
import { createEmblem, emblemsOf } from './emblems.js';
import { emit } from './events.js';
import type { GameObject, GameState, ObjId, Seat } from './state.js';
import { findObject, objectsIn, stamp } from './state.js';

export const RING_BEARER = 'ringBearer';
const THE_RING = 'The Ring';
const BEARER: ObjectFilter = { controller: 'you', designation: RING_BEARER };

const read = (text: string): { conf: 'understood'; span: ReturnType<typeof dataSpan> } => ({ conf: 'understood', span: dataSpan(text) });

/** CR 701.54c, in the order the emblem gets them. */
const ABILITIES: readonly AbilityIR[] = [
  { ...read("Your Ring-bearer is legendary, and creatures with greater power can't block it."), kind: 'static', mods: [
    { layer: '4', affected: { filter: BEARER }, modify: { k: 'addTypes', supertypes: ['legendary'], types: [], subtypes: [] } },
    { rule: { k: 'cantBeBlockedBy', affected: { filter: BEARER }, by: {}, byPower: '>' } },
  ] },
  { ...read('Whenever your Ring-bearer attacks, draw a card, then discard a card.'), kind: 'triggered', when: { ev: 'attacks', filter: BEARER }, optional: false,
    effect: { steps: [{ op: 'draw', who: 'you', n: 1 }, { op: 'discard', who: 'you', n: 1 }] } },
  { ...read('Whenever a creature blocks your Ring-bearer, its controller sacrifices it at end of combat.'), kind: 'triggered', when: { ev: 'becomesBlocked', filter: BEARER, opposing: { types: ['creature'] } }, optional: false,
    effect: { steps: [{ op: 'delayed', when: { ev: 'step', step: 'endCombat', whose: 'each' }, body: { steps: [{ op: 'sacrifice', what: { t: 'it' }, byController: true }] } }] } },
  { ...read('Whenever your Ring-bearer deals combat damage to a player, each opponent loses 3 life.'), kind: 'triggered', when: { ev: 'dealsDamage', filter: BEARER, whose: 'each', combat: true }, optional: false,
    effect: { steps: [{ op: 'loseLife', who: 'eachOpponent', n: 3 }] } },
];

/** One more temptation: the emblem is there, with the abilities the number of times gives it (CR 701.54c). */
export function growRing(state: GameState, seat: Seat): void {
  const p = state.players[seat];
  if (!p) return;
  p.ring = (p.ring ?? 0) + 1;
  const now = JSON.parse(JSON.stringify(ABILITIES.slice(0, p.ring))) as AbilityIR[];
  const emblem = emblemsOf(state, seat).find((o) => o.copyOf?.name === THE_RING);
  if (emblem?.copyOf) {
    emblem.copyOf.abilities = now;
    stamp(state);
    return;
  }
  const made = findObject(state, createEmblem(state, seat, now));
  if (made?.copyOf) made.copyOf.name = THE_RING;
}

/** CR 701.54a: the chosen creature is the one Ring-bearer of its controller. */
export function bearRing(state: GameState, seat: Seat, id: ObjId, controllerOf: (o: GameObject) => Seat): void {
  for (const o of objectsIn(state, 'battlefield')) if (o.id !== id && controllerOf(o) === seat) dropRing(o);
  // Also one that is phased out: it would come back a second one (CR 702.26d).
  for (const p of state.phased ?? []) { const o = p.seat === seat && p.id !== id ? findObject(state, p.id) : undefined; if (o) dropRing(o); }
  const o = findObject(state, id);
  if (o && !(o.designations ?? []).includes(RING_BEARER)) o.designations = [...(o.designations ?? []), RING_BEARER];
  stamp(state);
}

/** It bears the Ring no more: another creature does, or another player gained control of it. */
export function dropRing(o: GameObject): void {
  if (!(o.designations ?? []).includes(RING_BEARER)) return;
  o.designations = (o.designations ?? []).filter((x) => x !== RING_BEARER);
}

/** CR 701.54d: the Ring has tempted that player, whether or not they could choose a creature. */
export const ringTempted = (state: GameState, seat: Seat, bearer: ObjId | null): void => { emit(state, 'public', { k: 'ringTempts', seat, bearer }); };
