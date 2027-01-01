// What stands in for the destruction of a permanent (CR 614.8, 701.8): a regeneration shield (CR 701.19a), a
// shield counter (CR 122.1c, against an effect; damage it prevents is not dealt at all) and Auras with umbra
// armor (CR 702.89a), each of which is destroyed in place of what it enchants. Where two or more could apply to
// one permanent its controller says which (CR 616.1), and nothing is destroyed before every such choice is made.
// Asked by an effect that destroys (effects/zones.ts) and for damage by the state-based actions (sba.ts).
import { chars, controllerOf } from './characteristics.js';
import type { CardLibrary } from './library.js';
import type { OrderAsk } from './replace.js';
import { regenerateNow, useRegeneration, useShieldCounter } from './replace.js';
import type { GameState, ObjId } from './state.js';
import { apnapOrder, findObject, hasKeyword, makeMoveRequest, stamp } from './state.js';
import { keywordAbility } from './ir.js';
import { sacrificeBarred } from './playerRules.js';
import { newId } from './rng.js';
import { ruleBoard } from './rules.js';
import { moveObject } from './zones.js';

/** What was chosen for a permanent: the shield, the counter, or the id of an Aura. */
export type Saves = Record<ObjId, string>;
const REGENERATE = 'regenerate';
const SHIELD = 'shield';
/** Before the id of a shield that a trigger waits on ("When it regenerates this way", CR 603.7c). */
const NAMED = 'regenerate:';

/** The Auras with umbra armor on a permanent, the one there longest first. */
const armorOf = (state: GameState, lib: CardLibrary, id: ObjId): ObjId[] => state.zones.battlefield
  .filter((x) => { const on = findObject(state, x)?.attachedTo; return on !== null && on !== undefined && 'obj' in on && on.obj === id && hasKeyword(chars(state, lib, x), 'umbraArmor'); })
  .sort((a, b) => (findObject(state, a)?.timestamp ?? 0) - (findObject(state, b)?.timestamp ?? 0));

/** The Auras that are sacrificed for what they enchant: "if enchanted land would be destroyed, instead sacrifice ~ and that land gains indestructible until end of turn" (CR 614.1a). */
const GIVEN_UP = 'sacrifice:';
const guards = (state: GameState, lib: CardLibrary, id: ObjId): ObjId[] => ruleBoard(state, lib).mods.flatMap((m) => {
  const on = m.rule.k === 'sacrificedForHost' ? findObject(state, m.src.id)?.attachedTo : null;
  return on && 'obj' in on && on.obj === id && !sacrificeBarred(state, lib, m.src.id) ? [m.src.id] : [];
});

/** Each effect that could stand in for the destruction of this permanent now. byDamage: it is damage that destroys it. */
function standIns(state: GameState, lib: CardLibrary, id: ObjId, byDamage: boolean, noRegenerate: boolean): string[] {
  const obj = findObject(state, id);
  const shield = obj?.regeneration;
  // "If ~ would be destroyed, regenerate it" (CR 701.19b): as often as it happens, unless it can't be regenerated this turn.
  const itself = !noRegenerate && !(shield && shield.turn === state.turn.number && shield.cant) && chars(state, lib, id).abilities.some((a) => a.ir.kind === 'static' && a.ir.mods.some((m) => 'rule' in m && m.rule.k === 'regeneratesItself'));
  const able = !noRegenerate && shield && shield.turn === state.turn.number && shield.n > 0 && !shield.cant ? shield : null;
  const named = able?.told ?? [];
  return [
    // Shields that come to the same are one answer; one that something waits on is not always wanted, so it is asked about.
    ...named.filter((x, i) => named.findIndex((y) => y.how === x.how) === i).map((x) => NAMED + x.id),
    ...(itself || (able && able.n > named.length) ? [REGENERATE] : []),
    ...(!byDamage && (obj?.counters.shield ?? 0) > 0 ? [SHIELD] : []),
    ...armorOf(state, lib, id),
    ...guards(state, lib, id).map((x) => GIVEN_UP + x),
  ];
}

/** The question for one permanent, or what is destroyed and what was saved, with the shields used up and the damage gone. */
export type Destruction = { ask: OrderAsk; about: ObjId; options: string[] } | { goes: ObjId[]; saved: ObjId[] };

/**
 * Of permanents that would be destroyed at one moment (none of them indestructible), what is destroyed: an Aura in place
 * of the permanent it guards. An Aura something keeps from being destroyed guards all the same, and stays. saves: what
 * was chosen so far. With ask nothing has happened yet.
 */
export function settleDestruction(state: GameState, lib: CardLibrary, ids: readonly ObjId[], how: { byDamage?: boolean; noRegenerate?: (id: ObjId) => boolean }, saves: Saves): Destruction {
  const seats = apnapOrder(state);
  const seatOf = (id: ObjId): number => { const o = findObject(state, id); return o ? seats.indexOf(controllerOf(state, lib, o)) : -1; };
  // CR 101.4: the players choose in turn order, the active one first.
  const list = [...new Set(ids)].sort((a, b) => seatOf(a) - seatOf(b));
  const plan: { id: ObjId; by: string | null }[] = [];
  for (let i = 0; i < list.length; i++) {
    const id = list[i] as ObjId;
    const could = standIns(state, lib, id, how.byDamage === true && ids.includes(id), how.noRegenerate?.(id) === true);
    const chosen = could.includes(saves[id] ?? '') ? saves[id] as string : could.length < 2 ? could[0] ?? null : undefined;
    if (chosen === undefined) {
      const words = (x: string): string => (x === REGENERATE ? 'Regenerate it' : x.startsWith(NAMED) ? 'Regenerate it as ' + (findObject(state, id)?.regeneration?.told?.find((y) => NAMED + y.id === x)?.by || 'the effect') + ' says, with what follows from that' : x === SHIELD ? 'Remove a shield counter from it' : x.startsWith(GIVEN_UP) ? 'Sacrifice ' + chars(state, lib, x.slice(GIVEN_UP.length)).name + ' instead' : 'Destroy ' + chars(state, lib, x).name + ' instead');
      return { ask: { seat: chars(state, lib, id).controller, options: could.map(words) }, about: id, options: could };
    }
    plan.push({ id, by: chosen });
    // The Aura is destroyed by the replaced event, unless it goes with the rest anyway (CR 614.6).
    if (chosen !== null && chosen !== REGENERATE && !chosen.startsWith(NAMED) && !chosen.startsWith(GIVEN_UP) && chosen !== SHIELD && !list.includes(chosen) && !hasKeyword(chars(state, lib, chosen), 'indestructible')) list.push(chosen);
  }
  const goes: ObjId[] = [];
  const saved: ObjId[] = [];
  for (const { id, by } of plan) {
    if (by === null) { goes.push(id); continue; }
    saved.push(id);
    if (by === REGENERATE) { if (!useRegeneration(state, id)) regenerateNow(state, id); }
    else if (by.startsWith(NAMED)) useRegeneration(state, id, by.slice(NAMED.length));
    else if (by === SHIELD) useShieldCounter(state, id);
    else if (by.startsWith(GIVEN_UP)) {
      const aura = by.slice(GIVEN_UP.length);
      const seat = findObject(state, id)?.controller ?? 0;
      moveObject(state, lib, makeMoveRequest(aura, 'graveyard', 'sacrifice'));
      state.effects.push({
        id: newId(state, 'e', (x) => state.effects.some((e) => e.id === x)), layer: '6', timestamp: stamp(state), source: null, controller: seat,
        affected: { locked: [id] }, modify: { k: 'addAbilities', abilities: [keywordAbility('indestructible')] }, cda: false, duration: 'untilEOT', createdTurn: state.turn.number, origin: 'resolved',
      });
    }
    else {
      const obj = findObject(state, id);
      if (obj) { obj.damage = 0; obj.deathtouched = false; }
    }
  }
  // In the order they were named, the Auras after them.
  const order = (id: ObjId): number => (ids.includes(id) ? ids.indexOf(id) : ids.length);
  return { goes: goes.sort((a, b) => order(a) - order(b)), saved };
}
