// Zone changes: the only code that edits state.zones (CR 400-408, 400.7, 111.8, 121, 701.24, 903.9b).
//
// Every zone change makes a new object (CR 400.7): the old one is deleted, and a new one with a
// fresh random id and timestamp (CR 613.7d) appears in the destination with its battlefield state
// dropped (CR 122.2 counters, 110.5 status, 120.3 damage, 506.4 combat). Ids are random and new on
// every move, so nobody can link a card entering a hidden zone with what it was (rng.newObjId).
// Each move emits one 'zone' event carrying the old object's last known information (CR 603.10)
// and a visibility that only names seats who could see the object at one end of the move.
import { auraHosts } from './attach.js';
import { hasKeyword } from './state.js';
import { ask, makePrompt, takeAnswer, takeAnswers } from './agenda.js';
import { chars } from './characteristics.js';
import { clone } from './clone.js';
import { copiableValuesOf, isCopying } from './copyValues.js';
import { defenderFor, removeFromCombat } from './combat.js';
import type { MoveResult, StackAbilityInit, ZonesModule } from './contracts.js';
import type { Visibility } from './events.js';
import { emit } from './events.js';
import { enteringChanges, enteringLoyalty, orderPrompt, replaceEntering, replaceLeaving, stripCounters, revealsInstead, untapInstead, markUsed, tokenPlan } from './replace.js';
import { askUntapInstead, deferDraw, drawCount, gainLife, isReplaceTask, putCounters, runReplaceTask } from './replaceTasks.js';
import { riotAfterEntering, runReadAhead, runRiot } from './keywordEnters.js';
import { chooseAfterEntering, runEnterChoice } from './enterChoice.js';
import { copyAfterEntering, runEnterCopy } from './enterCopy.js';
import { ENTER_REVEAL, PAY_LIFE, payLifeAfterEntering, revealAfterEntering, runEnterReveal, runPayLife } from './enterReveal.js';
import { ENTERS_UNDER, entersUnderAfterEntering, runEntersUnder } from './control.js';
import { newId, shuffle } from './rng.js';
import { rememberCastMana } from './spent.js';
import { chooseProtector, PROTECTOR, runProtector } from './battles.js';
import type { CopiableValues, Derived, GameObject, GameState, Json, MoveRequest, ObjId, Seat, StackData, Task, TaskOf, TokenDef, ZoneName } from './state.js';
import type { TokenSpec } from './ir.js';
import { statedToken } from './tokenDefs.js';
import {
  HIDDEN_ZONES, cardOf, findObject, getObject, makeMoveRequest, makeObject, makeStackData, objectsIn,
  playerOf, stamp, task, zoneList,
} from './state.js';
import type { CardLibrary } from './library.js';
import { printedValues } from './library.js';
import { canSee } from './view.js';
import { afterMove } from './linked.js';
import { enterForbidden } from './playerRules.js';

// ---------------------------------------------------------------------------------------------
// Ids
// ---------------------------------------------------------------------------------------------

/**
 * Ids still known to anyone: the live objects and the ids the event ring remembers. A new id
 * avoids all of them, so an id seen once never comes back for another object (a card leaving a
 * hidden zone and one entering it can never be confused, CR 400.7).
 */
function idTaken(state: GameState): (id: string) => boolean {
  let recent: Set<string> | null = null;
  return (id) => {
    if (Object.hasOwn(state.objects, id)) return true;
    if (recent === null) {
      recent = new Set<string>();
      for (const ev of state.events) {
        const e = ev.e;
        if (e.k === 'zone') {
          recent.add(e.old);
          if (e.new !== null) recent.add(e.new);
        } else if ('obj' in e && typeof e.obj === 'string') recent.add(e.obj);
      }
    }
    return recent.has(id);
  };
}

function freshId(state: GameState, taken: (id: string) => boolean = idTaken(state)): ObjId {
  return newId(state, 'o', taken);
}

// ---------------------------------------------------------------------------------------------
// Visibility of a move
// ---------------------------------------------------------------------------------------------

/**
 * Who may learn of a move: the seats that could see the object before it moved or can see it
 * after (CR 400.2: hidden zones). 'public' when a spectator could see it at either end, so the
 * event (and the last known information it carries) never names a card to someone who could
 * not see it. A draw is visible to its owner only; a card shuffled away is visible to nobody.
 */
function moveVisibility(state: GameState, before: GameObject, after: GameObject | null): Visibility {
  const at = (obj: GameObject | null, seat: Seat | null): boolean => obj !== null && canSee(state, obj, seat);
  if (at(before, null) || at(after, null)) return 'public';
  const seats: Seat[] = [];
  for (let seat = 0; seat < state.seats; seat++) {
    if (at(before, seat) || at(after, seat)) seats.push(seat);
  }
  return seats;
}

// ---------------------------------------------------------------------------------------------
// moveObject
// ---------------------------------------------------------------------------------------------

/** What the commander rule (CR 903.9b) needs from a move: does the owner have to choose first? */
function needsCommanderChoice(state: GameState, obj: GameObject, req: MoveRequest): boolean {
  if (req.commanderChoiceMade) return false;
  if (req.to !== 'hand' && req.to !== 'library') return false;
  if (cardOf(state, obj)?.commander !== true) return false;
  return playerOf(state, obj.owner).status === 'playing';
}

/**
 * Extra data a deferred move carries: draws still to make, and whose, once the commander has
 * moved. plain: how many of them come first without the replacement effects on draws being asked
 * again (the rest of a draw that was replaced by several, CR 614.5).
 */
interface MoveMemo { thenDraw: number; seat: Seat; plain?: number }

/**
 * The question about the order of the replacement effects on a move (CR 616.1), for the
 * controller of the object, and a 'move' task that waits for the answer (memo.q says which
 * question it was). Queued beneath the open prompts when there are any, as a commander's choice is.
 */
function deferForOrder(state: GameState, obj: GameObject, req: MoveRequest, q: { seat: Seat; options: string[] }, memo: MoveMemo | null, queueAt: { index: number } | null): void {
  const moveTask: TaskOf<'move'> = task({ k: 'move', req: clone(req) });
  moveTask.memo = { ...(memo ? { thenDraw: memo.thenDraw, seat: memo.seat, ...(memo.plain ? { plain: memo.plain } : {}) } : {}), q: 'order' };
  if (state.pending) {
    const index = queueAt ? queueAt.index : state.agenda.length - 1;
    state.agenda.splice(Math.max(0, index), 0, moveTask);
    if (queueAt) queueAt.index = index + 1;
    return;
  }
  moveTask.stage = 1;
  ask(state, orderPrompt(state, q, obj.id), moveTask);
}

/**
 * The commander rule's choice (CR 903.9b). Answered at once when the owner said so in their
 * stops; otherwise a 'commanderToCommand' prompt is asked (default yes) and a 'move' task waits
 * for it. When other prompts are already waiting, the move task is queued beneath the task that
 * takes their answers and asks when it runs.
 */
function deferForCommander(state: GameState, obj: GameObject, req: MoveRequest, memo: MoveMemo | null, queueAt: { index: number } | null): void {
  const moveTask: TaskOf<'move'> = task({ k: 'move', req: clone(req) });
  if (memo) moveTask.memo = { thenDraw: memo.thenDraw, seat: memo.seat, ...(memo.plain ? { plain: memo.plain } : {}) };
  if (state.pending) {
    // Keep the continuation that waits for the open prompts on top (agenda.ts): run after it.
    const index = queueAt ? queueAt.index : state.agenda.length - 1;
    state.agenda.splice(Math.max(0, index), 0, moveTask);
    if (queueAt) queueAt.index = index + 1;
    return;
  }
  const seat = obj.owner;
  const hiddenFrom = HIDDEN_ZONES.includes(obj.zone);
  const prompt = makePrompt(state, {
    seat,
    title: 'choosing whether their commander goes to the command zone',
    body: { k: 'commanderToCommand', obj: obj.id, from: obj.zone, to: req.to },
    default: { k: 'commanderToCommand', move: true },
    for: canSee(state, obj, seat) ? obj.id : null,
    private: hiddenFrom,
  });
  moveTask.stage = 1;
  ask(state, prompt, moveTask);
}

/** Where a new object goes in its zone list (CR 401.4-401.5 library positions; the top is the last element). */
function insert(list: ObjId[], id: ObjId, zone: ZoneName, pos: MoveRequest['pos']): void {
  if (zone !== 'library' || pos === 'top') {
    list.push(id);
    return;
  }
  if (pos === 'bottom') {
    list.unshift(id);
    return;
  }
  const down = Number.isFinite(pos) ? Math.max(0, Math.floor(pos)) : 0;
  list.splice(Math.max(0, list.length - down), 0, id);
}

/** True when the object stops existing instead of arriving (CR 111.8, 704.5d, 707.10a, 800.4a). */
function ceasesToExist(state: GameState, obj: GameObject, to: ZoneName): boolean {
  if (playerOf(state, obj.owner).status !== 'playing') return true;
  switch (obj.kind) {
    case 'token': return obj.zone !== 'battlefield' || to !== 'battlefield';
    case 'ability':
    case 'spellCopy': return true;
    case 'emblem': return to !== 'command';
    default: return false;
  }
}

/** Positive whole counters only (invariants). */
function cleanCounters(counters: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [kind, n] of Object.entries(counters)) {
    if (typeof n === 'number' && Number.isInteger(n) && n > 0) out[kind] = n;
  }
  return out;
}

/** The move itself, with the last known information already taken. */
function carryOut(state: GameState, req: MoveRequest, lki: Derived, batch: ReadonlySet<ObjId>, batchNo: number): MoveResult {
  const old = findObject(state, req.obj);
  if (!old) return { k: 'gone' };
  const from = old.zone;
  const to = req.to;

  // Leaving the battlefield: out of combat (CR 506.4); whatever was attached falls off (CR 303.4c, 301.5c).
  const held: ObjId[] = [];
  if (from === 'battlefield') {
    removeFromCombat(state, old.id);
    for (const other of [...objectsIn(state, 'battlefield'), ...objectsIn(state, 'phased')]) {
      if (other.id === old.id || batch.has(other.id) || other.attachedTo === null) continue;
      if ('obj' in other.attachedTo && other.attachedTo.obj === old.id) {
        other.attachedTo = null;
        held.push(other.id);
        emit(state, 'public', { k: 'attach', obj: other.id, to: null, from: old.id });
      }
    }
  }

  // Off its zone list.
  const fromList = zoneList(state, from, old.owner);
  const at = fromList.indexOf(old.id);
  if (at >= 0) fromList.splice(at, 1);
  delete state.objects[old.id];

  const card = cardOf(state, old);
  let created: GameObject | null = null;
  if (!ceasesToExist(state, old, to)) {
    const onBattlefield = to === 'battlefield';
    const controller = (onBattlefield || to === 'stack') && req.controller !== null && req.controller >= 0 && req.controller < state.seats
      ? req.controller : old.owner;
    created = makeObject({
      id: freshId(state), kind: old.kind, owner: old.owner, zone: to, timestamp: stamp(state),
      card: old.card, tokenDef: old.tokenDef ? clone(old.tokenDef) : null,
      controller, controlSinceTurn: state.turn.number,
    });
    if (onBattlefield) {
      created.status.tapped = req.tapped;
      if (req.face) created.face = req.face;
      created.counters = cleanCounters(req.counters);
      const target = req.attachTo;
      if (target !== null) {
        const ok = 'obj' in target
          // A graveyard card too ("enchant creature card in a graveyard", CR 303.4a); the state-based check removes any other Aura put there.
          ? ['battlefield', 'graveyard'].includes(findObject(state, target.obj)?.zone ?? '')
          : Number.isInteger(target.player) && target.player >= 0 && target.player < state.seats;
        if (ok) created.attachedTo = clone(target);
        if (ok && 'obj' in target && findObject(state, target.obj)?.zone === 'graveyard') created.onGraveyard = true;
      }
    }
    // Face down is a status of permanents and spells, and the way of exiling face down (CR 406.3, 708).
    if (req.faceDown && (to === 'battlefield' || to === 'stack' || to === 'exile')) created.status.faceDown = true;
    if (req.unseen && created.status.faceDown) created.unseen = true;
    if (req.prepared && to === 'battlefield') created.prepared = true;
    if (req.putBy !== undefined && to === 'battlefield') created.putBy = req.putBy;
    // Casting fills the stack data (casting.ts); until then the object is a spell nobody has read.
    if (to === 'stack') created.stack = makeStackData({ kind: 'spell', text: '', confidence: 'none', castFrom: from });
    state.objects[created.id] = created;
    // CR 400.3: a hand, library or graveyard is always the owner's.
    insert(zoneList(state, to, old.owner), created.id, to, req.pos);
  }
  if (card) card.obj = created ? created.id : null;

  emit(state, moveVisibility(state, old, created), {
    k: 'zone', from, to, old: old.id, new: created ? created.id : null, card: old.card, seat: old.owner, cause: req.cause, lki, batch: batchNo, ...(held.length > 0 ? { held } : {}),
  });
  return { k: 'moved', old: old.id, obj: created ? created.id : null, to };
}

/** The most permanents that have left whose copiable values are kept (GameState.leftValues): the latest ones. */
const MAX_LEFT_VALUES = 24;

/**
 * A permanent is about to leave the battlefield: its copiable values are kept by the id it has
 * there, so that a copy of it made afterwards is of what it last was (CR 608.2h, 707.2).
 */
function rememberValues(state: GameState, obj: GameObject, values: CopiableValues): void {
  const left: Record<ObjId, TokenDef> = { ...(state.leftValues ?? {}) };
  left[obj.id] = { values: clone(values) as CopiableValues, def: obj.tokenDef ? obj.tokenDef.def : obj.card !== null ? state.cards[obj.card]?.def ?? null : null };
  const keys = Object.keys(left);
  for (const k of keys.slice(0, Math.max(0, keys.length - MAX_LEFT_VALUES))) delete left[k];
  state.leftValues = left;
}

/** The object's last known information (CR 603.10, 608.2h), taken before it moves. */
function lastKnown(state: GameState, lib: CardLibrary, id: ObjId): Derived {
  const lki = clone(chars(state, lib, id));
  if (state.turn.combat?.attackers.some((a) => a.id === id)) lki.leftAttacking = true;
  // The engine keeps no copiable values of an object that is gone; that they were another's is kept (CR 707.2).
  const obj = findObject(state, id);
  if (obj && isCopying(state, obj)) lki.copied = true;
  const on = objectsIn(state, 'battlefield').filter((o) => o.attachedTo !== null && 'obj' in o.attachedTo && o.attachedTo.obj === id);
  const seats = on.map((o) => chars(state, lib, o.id)).filter((d) => d.subtypes.includes('Aura')).map((d) => d.controller);
  if (seats.length > 0) lki.auraSeats = seats;
  return lki;
}

function moveOne(
  state: GameState, lib: CardLibrary, req: MoveRequest, lki: Derived | null, batch: ReadonlySet<ObjId>,
  memo: MoveMemo | null, queueAt: { index: number } | null, batchNo: number = state.eventSeq,
): MoveResult {
  const obj = findObject(state, req.obj);
  if (!obj) return { k: 'gone' };
  if (needsCommanderChoice(state, obj, req)) {
    if (playerOf(state, obj.owner).stops.autoCommanderToCommand) {
      // Answered at once from the owner's stops (CR 903.9b).
      req = { ...req, asked: req.to, to: 'command', cause: 'commander', commanderChoiceMade: true };
    } else {
      deferForCommander(state, obj, req, memo, queueAt);
      return { k: 'deferred' };
    }
  }
  // CR 101.2, 614.17a: what can't enter from there stays where it is. A fix places it all the same.
  if (req.to === 'battlefield' && obj.zone !== 'battlefield' && obj.zone !== 'stack' && req.cause !== 'fix' && enterForbidden(state, lib, obj, req.controller ?? obj.owner, req.faceDown)) {
    emit(state, 'public', { k: 'note', text: "A card can't enter the battlefield from there now: it stays where it is." });
    return { k: 'gone' };
  }
  // CR 614: where it goes instead, and how it enters. Two or more effects on where it goes: its controller says which first (CR 616.1).
  const leaving = replaceLeaving(state, lib, obj, req);
  if ('ask' in leaving) {
    deferForOrder(state, obj, req, leaving.ask, memo, queueAt);
    return { k: 'deferred' };
  }
  const entering = replaceEntering(state, lib, obj, leaving.req, leaving.returned);
  // "... exile that card and create a token": the token comes with the replaced move (CR 614.6).
  if (leaving.life) gainLife(state, lib, leaving.life.seat, leaving.life.n);
  const instead = leaving.token;
  if (instead) {
    const defOf = (s: TokenSpec): TokenDef => statedToken(lib, s, { seats: [instead.seat] }, (n) => (typeof n === 'number' ? { n, star: false } : null));
    // CR 614.1a: "twice that many" and the like meet it too; two or more apply in the order listed (nothing can be asked mid-move).
    const plan = tokenPlan(state, lib, instead.seat, [{ def: defOf(instead.spec), n: 1 }], { picks: Array<number>(16).fill(0), used: 0 }, (s, q) => (typeof q === 'number' && s.types.length > 0 ? { def: defOf(s), n: q } : null));
    for (const c of plan.applied) markUsed(state, c);
    for (const g of plan.groups) createToken(state, lib, g.def, instead.seat, { n: g.n, tapped: false, attacking: null });
    for (const text of plan.byHand) emit(state, 'public', { k: 'note', text });
  }
  req = entering.req;
  const enters = req.to === 'battlefield' && (obj.zone !== 'battlefield' || leaving.returned);
  // CR 306.5b: a planeswalker enters with loyalty counters equal to its printed loyalty. This is
  // what a planeswalker is, not an effect a fix would be overriding, so a fix move gets it too.
  // CR 310.4b: a battle likewise enters with defense counters, from the number the file gives as loyalty.
  let loyalty: number | 'ask' | null = null;
  // A card that enters face down is a creature and nothing else (CR 708.2a).
  const before = enters && !req.faceDown ? chars(state, lib, obj.id) : null;
  const kind = before ? startingCounter(before.types) : null;
  if (kind && req.counters[kind] === undefined) {
    loyalty = enteringLoyalty(printedValues(state, lib, obj)?.loyalty ?? null, obj.stack?.x ?? null);
    // CR 702.150a: compleated, and life was paid for the Phyrexian symbol: two fewer.
    if (typeof loyalty === 'number' && obj.zone === 'stack' && hasKeyword(before!, 'compleated')) loyalty = Math.max(0, loyalty - (obj.stack?.paid.symbolLife ?? 0));
    if (typeof loyalty === 'number' && loyalty > 0) req = { ...req, counters: { ...req.counters, [kind]: loyalty } };
  }
  const battleTypes = before?.types.includes('battle') ? [...before.subtypes] : null;
  const spell = obj.zone === 'stack' ? obj.stack : null;
  const was = obj.zone === 'battlefield' && req.to !== 'battlefield' ? copiableValuesOf(state, lib, obj) : null;
  if (was !== null) rememberValues(state, obj, was);
  const last = lki ?? lastKnown(state, lib, obj.id);
  // CR 608.2h: an ability whose source leaves remembers it as it was then, not as it was when activated.
  if (obj.zone === 'battlefield' && req.to !== 'battlefield') {
    for (const id of state.zones.stack) {
      const waiting = findObject(state, id)?.stack;
      if (waiting && waiting.kind !== 'spell' && waiting.source === obj.id) waiting.sourceLki = clone(last);
    }
  }
  const result: MoveResult = carryOut(state, req, last, batch, batchNo);
  // CR 712.21: the other cards a melded permanent stood for go where it goes, back to the battlefield too when it
  // returns instead of dying. Each is a move of its own, so an owner may send a commander to the command zone.
  if (obj.melded && obj.zone === 'battlefield' && result.k === 'moved' && (result.to !== 'battlefield' || leaving.returned)) {
    const to = req.asked ?? result.to;
    const cause = req.cause === 'commander' ? 'effect' : req.cause;
    const also: ObjId[] = [];
    for (const id of obj.melded) {
      if (findObject(state, id)?.zone !== 'exile') continue;
      const part = moveOne(state, lib, makeMoveRequest(id, to, cause, { pos: req.pos, faceDown: req.faceDown, tapped: req.tapped, controller: req.controller }), null, batch, null, queueAt, batchNo);
      if (part.k === 'moved' && part.obj !== null) also.push(part.obj);
    }
    if (also.length > 0) result.also = also;
  }
  // What the object had exiled comes back when it leaves the battlefield, and its links are remembered (CR 610.3, 607.2; linked.ts).
  if (obj.linked !== undefined || req.linkTo !== undefined) afterMove(state, lib, obj, req, result, moveObjects);
  // "The amount of mana spent to cast it": the permanent remembers what its spell was paid with (spent.ts).
  if (spell && result.k === 'moved' && result.to === 'battlefield') rememberCastMana(state, lib, spell, result.obj);
  // CR 303.4f: an Aura that enters some way other than by resolving as a spell has no target to
  // enter attached to, so whoever puts it there chooses what it enchants.
  if (result.k === 'moved' && result.obj !== null && result.to === 'battlefield' && obj.zone !== 'stack') {
    const came = findObject(state, result.obj);
    if (came && came.attachedTo === null && !came.status.faceDown && printedValues(state, lib, came)?.subtypes.includes('Aura')) askAuraHost(state, came.id, req.creatureHostsOnly === true);
  }
  if (loyalty === 'ask' && result.k === 'moved' && result.obj !== null && result.to === 'battlefield') askLoyalty(state, result.obj, 1);
  // CR 310.9a: a battle gets its protector as it enters, by a fix too.
  if (battleTypes && result.k === 'moved' && result.obj !== null && result.to === 'battlefield') chooseProtector(state, lib, result.obj, battleTypes);
  // CR 702.136a: riot's choice, for a permanent that entered by the rules (a fix places it as the players say).
  if (result.k === 'moved' && result.obj !== null && result.to === 'battlefield' && enters && req.cause !== 'fix') riotAfterEntering(state, lib, result.obj);
  // "As ~ enters, choose an opponent. ~ enters under their control" (control.ts), the same way.
  if (result.k === 'moved' && result.obj !== null && result.to === 'battlefield' && enters && req.cause !== 'fix') entersUnderAfterEntering(state, lib, result.obj);
  // "As ~ enters, you may reveal a Dragon card from your hand. ~ enters tapped unless ..." (enterReveal.ts), likewise.
  if (result.k === 'moved' && result.obj !== null && result.to === 'battlefield' && enters && req.cause !== 'fix') revealAfterEntering(state, lib, result.obj, entering.reveal);
  // "As ~ enters, you may pay 2 life. If you don't, it enters tapped" (enterReveal.ts).
  if (entering.payLife !== undefined && result.k === 'moved' && result.obj !== null && result.to === 'battlefield' && enters && req.cause !== 'fix') payLifeAfterEntering(state, lib, result.obj, entering.payLife);
  // CR 614.12: "As ~ enters, choose ..." (enterChoice.ts), likewise.
  // A permanent that enters as a copy makes the other choices after that one (enterCopy.ts).
  if (result.k === 'moved' && result.obj !== null && result.to === 'battlefield' && enters && req.cause !== 'fix' && !copyAfterEntering(state, lib, result.obj)) chooseAfterEntering(state, lib, result.obj);
  // Counters it entered with whose number two or more effects change: its controller is asked about their order now.
  if (result.k === 'moved' && result.obj !== null && result.to === 'battlefield') for (const l of entering.later) putCounters(state, lib, result.obj, l.kind, l.n, undefined, l.n);
  // Said in the log: players expect a death here, and there was none (CR 614.6).
  if (leaving.returned && result.k === 'moved' && result.obj !== null) emit(state, 'public', { k: 'note', text: chars(state, lib, result.obj).name + ' returned to the battlefield instead of dying.' });
  return result;
}

// ---------------------------------------------------------------------------------------------
// Loyalty the engine cannot work out (CR 306.5b)
// ---------------------------------------------------------------------------------------------

/** The counters a permanent of these types enters with from its printed number (CR 306.5b, 310.4b), or null. */
const startingCounter = (types: readonly string[]): 'loyalty' | 'defense' | null =>
  (types.includes('planeswalker') ? 'loyalty' : types.includes('battle') ? 'defense' : null);

/**
 * Queues the question "how many loyalty counters does it have?" for the controller of a
 * planeswalker whose loyalty the engine cannot tell: one that entered with a printed loyalty of
 * X or a star, with none, or with one that could not be read, and a permanent that turned into a
 * planeswalker without any counters (a creature that transforms into one). The question is asked
 * before state-based actions are next checked (the agenda runs first), so the planeswalker is
 * not put into a graveyard for having no loyalty (CR 704.5i) before anybody said how much it has.
 */
export function askLoyalty(state: GameState, id: ObjId, suggest: number): void {
  const t: Task = { k: 'custom', module: 'zones', name: 'loyalty', stage: 0, memo: { obj: id, suggest } };
  // Beneath the task that waits for the open prompts (agenda.ts): that one must stay on top.
  if (state.pending) state.agenda.splice(Math.max(0, state.agenda.length - 1), 0, t);
  else state.agenda.push(t);
}

/** After a permanent turned over (CR 701.27): a planeswalker face with no loyalty counters is asked about. */
export function loyaltyAfterTransform(state: GameState, lib: CardLibrary, id: ObjId): void {
  const obj = findObject(state, id);
  if (!obj || obj.zone !== 'battlefield') return;
  const kind = startingCounter(chars(state, lib, id).types);
  if (!kind || (obj.counters[kind] ?? 0) > 0) return;
  const printed = printedValues(state, lib, obj)?.loyalty ?? null;
  askLoyalty(state, id, printed && !printed.star && printed.n > 0 ? printed.n : 1);
}

/** Queues the choice of what an Aura that just entered enchants (CR 303.4f), ahead of state-based actions. */
function askAuraHost(state: GameState, id: ObjId, creatures: boolean): void {
  const t: Task = { k: 'custom', module: 'zones', name: 'auraHost', stage: 0, memo: { obj: id, ...(creatures ? { creatures: true } : {}) } };
  if (state.pending) state.agenda.splice(Math.max(0, state.agenda.length - 1), 0, t);
  else state.agenda.push(t);
}

/** The 'auraHost' task. With one thing it can enchant it goes there; with none, state-based actions take it (CR 704.5m). */
function runAuraHost(state: GameState, lib: CardLibrary, t: Task): void {
  const id = typeof t.memo.obj === 'string' ? t.memo.obj : '';
  const obj = findObject(state, id);
  const answer = t.stage >= 1 && state.pending ? takeAnswers(state).answers[0] : undefined;
  if (!obj || obj.zone !== 'battlefield' || obj.attachedTo !== null) return;
  const hosts = auraHosts(state, lib, id).filter((h) => t.memo.creatures !== true || chars(state, lib, h).types.includes('creature'));
  const picked = answer?.k === 'chooseObjects' ? answer.objs.find((o) => hosts.includes(o)) : undefined;
  const host = t.stage >= 1 ? picked ?? hosts[0] : hosts.length === 1 ? hosts[0] : undefined;
  if (host !== undefined) {
    obj.attachedTo = { obj: host };
    emit(state, 'public', { k: 'attach', obj: id, to: { obj: host } });
  } else if (t.stage === 0 && hosts.length > 1) {
    ask(state, makePrompt(state, {
      seat: chars(state, lib, id).controller, for: id, title: 'choosing what an Aura enchants',
      body: { k: 'chooseObjects', from: hosts, min: 1, max: 1, text: 'What does ' + chars(state, lib, id).name + ' enchant?' },
      default: { k: 'chooseObjects', objs: [hosts[0] as ObjId] },
    }), { ...t, stage: 1 });
  }
}

/** The most loyalty counters the question accepts. */
const MAX_LOYALTY = 100;

/** The 'loyalty' task: stage 0 asks (the stage rule, agenda.ts), stage 1 takes the answer and puts the counters on. */
function runLoyalty(state: GameState, lib: CardLibrary, t: Task): void {
  const id = typeof t.memo.obj === 'string' ? t.memo.obj : '';
  const obj = findObject(state, id);
  const kind = obj !== undefined && obj.zone === 'battlefield' ? startingCounter(chars(state, lib, id).types) : null;
  const there = kind !== null;
  if (t.stage >= 1) {
    const answer = state.pending ? takeAnswers(state).answers[0] : undefined;
    if (!there || !obj || !answer || answer.k !== 'chooseNumber' || answer.n <= 0 || (obj.counters[kind] ?? 0) > 0) return;
    obj.counters[kind] = Math.min(MAX_LOYALTY, answer.n);
    emit(state, 'public', { k: 'counters', on: { obj: obj.id }, kind, delta: obj.counters[kind] as number });
    return;
  }
  // Gone, no longer a planeswalker, or given counters meanwhile (a fix): nothing to ask.
  if (!there || !obj || (obj.counters[kind] ?? 0) > 0) return;
  const seat = chars(state, lib, id).controller;
  const suggest = typeof t.memo.suggest === 'number' ? Math.max(0, Math.min(MAX_LOYALTY, Math.floor(t.memo.suggest))) : 1;
  ask(state, makePrompt(state, {
    seat, for: obj.id, title: kind === 'defense' ? 'saying how much defense a battle has' : 'saying how much loyalty a planeswalker has',
    body: { k: 'chooseNumber', min: 0, max: MAX_LOYALTY, text: 'How many ' + kind + ' counters does ' + (printedValues(state, lib, obj)?.name ?? 'this card') + ' have? The engine cannot tell from the card.' },
    default: { k: 'chooseNumber', n: suggest },
  }), { ...t, stage: 1 });
}

export const moveObject: ZonesModule['moveObject'] = (state, lib, request) =>
  moveOne(state, lib, request, null, new Set([request.obj]), null, null);

export const moveObjects: ZonesModule['moveObjects'] = (state, lib, requests) => {
  // CR 704.3, 800.4a: simultaneous moves see every object as it was before any of them moved.
  const lkis = requests.map((r) => (findObject(state, r.obj) ? lastKnown(state, lib, r.obj) : null));
  const batch = new Set(requests.map((r) => r.obj));
  const queueAt = { index: -1 };
  // One batch number for the whole call (events.ts): the seq its first event gets.
  const batchNo = state.eventSeq;
  return requests.map((req, i) => {
    // Deferred commanders queue in request order beneath whatever waits for answers.
    if (queueAt.index < 0 && state.pending) queueAt.index = state.agenda.length - 1;
    const result = moveOne(state, lib, req, lkis[i] ?? null, batch, null, state.pending ? queueAt : null, batchNo);
    return result;
  });
};

// ---------------------------------------------------------------------------------------------
// Tokens and stack abilities
// ---------------------------------------------------------------------------------------------

export const createToken: ZonesModule['createToken'] = (state, lib, def, controller, opts) => {
  const ids: ObjId[] = [];
  const taken = idTaken(state);
  // CR 614.12: replacement effects on how it enters, its own and other permanents'.
  const v = def.values;
  const entering = enteringChanges(state, lib, { id: '', types: v.types, subtypes: v.subtypes, supertypes: v.supertypes, colors: v.colors, name: v.name, abilities: [], kind: 'token', owner: controller }, v.abilities, controller, null);
  if (entering.strip) stripCounters(state);
  for (let i = 0; i < opts.n; i++) {
    // CR 111.2: the player who creates a token is its owner; it enters under their control.
    const obj = makeObject({
      id: freshId(state, taken), kind: 'token', owner: controller, controller, zone: 'battlefield',
      timestamp: stamp(state), tokenDef: clone(def), controlSinceTurn: state.turn.number,
    });
    obj.status.tapped = !entering.untapped && (opts.tapped || entering.tapped);
    obj.counters = { ...entering.counters };
    // CR 306.5b: a planeswalker token enters with its loyalty too.
    const kind = startingCounter(v.types);
    const loyalty = kind && obj.counters[kind] === undefined ? enteringLoyalty(v.loyalty, null) : null;
    if (kind && typeof loyalty === 'number' && loyalty > 0) obj.counters[kind] = loyalty;
    state.objects[obj.id] = obj;
    state.zones.battlefield.push(obj.id);
    if (loyalty === 'ask') askLoyalty(state, obj.id, 1);
    for (const l of entering.later) putCounters(state, lib, obj.id, l.kind, l.n, undefined, l.n);
    if (v.types.includes('battle')) chooseProtector(state, lib, obj.id);
    riotAfterEntering(state, lib, obj.id);
    revealAfterEntering(state, lib, obj.id, entering.reveal);
    if (entering.payLife !== undefined) payLifeAfterEntering(state, lib, obj.id, entering.payLife);
    entersUnderAfterEntering(state, lib, obj.id);
    if (!copyAfterEntering(state, lib, obj.id)) chooseAfterEntering(state, lib, obj.id);
    // CR 508.4: put onto the battlefield attacking; it was never declared, so no 'attack' event.
    if (opts.attacking && state.turn.combat) {
      const defender = defenderFor(state, lib, opts.attacking);
      if (defender !== null) state.turn.combat.attackers.push({ id: obj.id, target: clone(opts.attacking), defender, blockedBy: [], blocked: false });
    }
    emit(state, 'public', { k: 'created', obj: obj.id, zone: 'battlefield', controller, ...(opts.copied ? { copied: true as const } : {}) });
    ids.push(obj.id);
  }
  return ids;
};

export const createStackAbility: ZonesModule['createStackAbility'] = (state, lib, init: StackAbilityInit) => {
  const source = init.source === null ? undefined : findObject(state, init.source);
  const obj = makeObject({
    id: freshId(state), kind: 'ability', owner: init.controller, controller: init.controller, zone: 'stack', timestamp: stamp(state),
  });
  obj.stack = makeStackData({
    kind: init.kind,
    text: init.text,
    confidence: init.confidence,
    source: init.source,
    // CR 113.7a: the ability exists independently of its source, so it keeps the source as it was.
    sourceLki: init.sourceLki ? clone(init.sourceLki) : source ? lastKnown(state, lib, source.id) : null,
    ability: init.ability ? clone(init.ability) : null,
    abilityIndex: init.abilityIndex,
    bindings: clone(init.bindings),
    ...(init.bindings.castX && 'n' in init.bindings.castX ? { x: init.bindings.castX.n } : {}),
    // A triggered or manual item is on the stack once it is there (CR 603.3); an activation is
    // complete only at CR 602.2b's end, which casting.ts marks.
    complete: init.kind !== 'activated',
  });
  state.objects[obj.id] = obj;
  state.zones.stack.push(obj.id);
  return obj.id;
};

/**
 * Puts a copy of a spell onto the stack (CR 707.10): an object of kind 'spellCopy' with the
 * copiable values and the stack data it is given, owned and controlled by that player. It is not
 * cast, so no 'cast' event: a 'created' event says it came to be. It ceases to exist anywhere
 * else (ceasesToExist; CR 707.10a). copies.ts says what the values and the stack data are.
 */
export function createSpellCopy(state: GameState, init: { values: CopiableValues; face: 'front' | 'back'; controller: Seat; stack: StackData }): ObjId {
  const obj = makeObject({
    id: freshId(state), kind: 'spellCopy', owner: init.controller, controller: init.controller, zone: 'stack',
    timestamp: stamp(state), controlSinceTurn: state.turn.number,
  });
  obj.copyOf = clone(init.values);
  obj.face = init.face;
  obj.stack = clone(init.stack);
  state.objects[obj.id] = obj;
  state.zones.stack.push(obj.id);
  emit(state, 'public', { k: 'created', obj: obj.id, zone: 'stack', controller: init.controller });
  return obj.id;
}

// ---------------------------------------------------------------------------------------------
// Drawing and shuffling
// ---------------------------------------------------------------------------------------------

/**
 * Draws up to n cards one at a time (CR 121.2); a deferred commander pauses the rest until its
 * owner answers. Each draw may be replaced by several ("draw two cards instead", CR 121.6,
 * 614.11): those are drawn without the same effects applying again (CR 614.5). Two or more
 * effects on one draw: the player is asked about their order (CR 616.1), and the rest of the draw
 * waits for the answer like a commander's. picks: the answers for the first card; plain: cards to
 * draw first that were already replaced; sure: the player chose to draw the first card rather than
 * untap a permanent instead (asked once for each draw, and for each card one draw became, CR 614.5).
 */
/** Whether a draw may be something else instead, so that the player is asked first. */
const offersInstead = (state: GameState, lib: CardLibrary, seat: Seat): boolean => revealsInstead(state, lib, seat) || untapInstead(state, lib, seat).length > 0;

function drawCards(state: GameState, lib: CardLibrary, seat: Seat, n: number, picks: readonly number[] = [], plain = 0, sure = false): ObjId[] {
  const drawn: ObjId[] = [];
  const player = playerOf(state, seat);
  let owed = Math.max(0, plain);
  // One draw made into several: each of those may still be a permanent untapped instead (CR 616.1f).
  let several = owed > 0;
  let settled = sure;
  for (let i = 0; i < n || owed > 0;) {
    if (owed === 0) {
      if (!settled && offersInstead(state, lib, seat)) {
        askUntapInstead(state, lib, seat, n - i, 0, resumeDraw);
        break;
      }
      const count = drawCount(state, lib, seat, i === 0 ? picks : []);
      if ('ask' in count) {
        deferDraw(state, lib, seat, n - i, resumeDraw);
        break;
      }
      owed = count.n;
      i += 1;
      several = owed > 1;
      if (several) settled = false;
      if (owed === 0) { settled = false; continue; }
    }
    if (several && !settled && offersInstead(state, lib, seat)) {
      askUntapInstead(state, lib, seat, n - i, owed, resumeDraw);
      break;
    }
    settled = false;
    const library = zoneList(state, 'library', seat);
    const top = library[library.length - 1];
    if (top === undefined) {
      // CR 121.4, 704.5b: the attempt is what counts; nothing is drawn.
      player.drewFromEmpty = true;
      break;
    }
    owed -= 1;
    const firstHere = state.turn.step === 'draw' && state.turn.active === seat && player.drawStepDraw === undefined;
    if (firstHere) player.drawStepDraw = 'new';
    const result = moveOne(state, lib, makeMoveRequest(top, 'hand', 'draw'), null, new Set([top]), { thenDraw: n - i, seat, plain: owed }, null);
    if (result.k === 'deferred') break;
    if (firstHere && result.k === 'moved' && result.to !== 'hand') delete player.drawStepDraw;
    if (result.k === 'moved' && result.obj !== null && result.to === 'hand') drawn.push(result.obj);
  }
  return drawn;
}

/** One public event for cards drawn, saying whether the first of a draw step is among them. */
function emitDraw(state: GameState, seat: Seat, n: number): void {
  const player = state.players[seat];
  const first = n > 0 && player?.drawStepDraw === 'new';
  if (first) player!.drawStepDraw = 'told';
  emit(state, 'public', { k: 'draw', seat, n, ...(first ? { firstOfDrawStep: true as const } : {}) });
}

/** The rest of a draw that waited for the order of the effects on it (replaceTasks.ts), with one public event for what was drawn. */
function resumeDraw(state: GameState, lib: CardLibrary, seat: Seat, n: number, picks: number[], sure = false, plain = 0): void {
  const more = drawCards(state, lib, seat, n, picks, plain, sure).length;
  if (more > 0) emitDraw(state, seat, more);
}

export const draw: ZonesModule['draw'] = (state, lib, seat, n) => {
  const count = Math.max(0, Math.floor(n));
  const drawn = drawCards(state, lib, seat, count);
  // One public event: everyone knows how many cards were drawn, only the owner which (CR 121.1).
  emitDraw(state, seat, drawn.length);
  return drawn;
};

export const shuffleLibrary: ZonesModule['shuffleLibrary'] = (state, _lib, seat) => {
  const library = zoneList(state, 'library', seat);
  // CR 701.24a: randomize with the game's generator.
  shuffle(state, library);
  // CR 701.20d: reordered cards stop being revealed and become new objects; every card gets a
  // new id, given out after the shuffle, so no id says where a card was.
  const taken = idTaken(state);
  for (let i = 0; i < library.length; i++) {
    const old = getObject(state, library[i] as ObjId);
    const fresh = makeObject({
      id: freshId(state, taken), kind: old.kind, owner: old.owner, zone: 'library', timestamp: stamp(state),
      card: old.card, tokenDef: old.tokenDef,
    });
    delete state.objects[old.id];
    state.objects[fresh.id] = fresh;
    library[i] = fresh.id;
    const card = cardOf(state, fresh);
    if (card) card.obj = fresh.id;
  }
  emit(state, 'public', { k: 'shuffle', seat });
};

// ---------------------------------------------------------------------------------------------
// The 'move' task
// ---------------------------------------------------------------------------------------------

function memoOf(t: Task): MoveMemo | null {
  const n: Json | undefined = t.memo.thenDraw;
  const seat: Json | undefined = t.memo.seat;
  const plain: Json | undefined = t.memo.plain;
  return typeof n === 'number' && typeof seat === 'number' ? { thenDraw: n, seat, ...(typeof plain === 'number' ? { plain } : {}) } : null;
}

/**
 * Runs a deferred move (CR 903.9b). Stage 0: it was queued while other prompts waited, so ask
 * now (or move, if the choice no longer applies). Stage 1: take the answer and move, to the
 * command zone if the owner said yes. Draws the move interrupted then go on.
 */
export const runTask: ZonesModule['runTask'] = (state, lib, t) => {
  if (isReplaceTask(t as Task)) return runReplaceTask(state, lib, t as Task, resumeDraw);
  if ((t as Task).k === 'custom' && (t as Task & { name?: string }).name === 'enterChoice') return runEnterChoice(state, lib, t as Task);
  if ((t as Task).k === 'custom' && (t as Task & { name?: string }).name === 'enterCopy') return runEnterCopy(state, lib, t as Task);
  if ((t as Task).k === 'custom' && (t as Task & { name?: string }).name === ENTER_REVEAL) return runEnterReveal(state, lib, t as Task);
  if ((t as Task).k === 'custom' && (t as Task & { name?: string }).name === PAY_LIFE) return runPayLife(state, lib, t as Task);
  if ((t as Task).k === 'custom' && (t as Task & { name?: string }).name === ENTERS_UNDER) return runEntersUnder(state, lib, t as Task);
  if ((t as Task).k === 'custom' && (t as Task & { name?: string }).name === PROTECTOR) return runProtector(state, lib, t as Task);
  if ((t as Task).k === 'custom') {
    const name = (t as Task & { name?: string }).name;
    return name === 'auraHost' ? runAuraHost(state, lib, t as Task) : name === 'riot' ? runRiot(state, lib, t as Task) : name === 'readAhead' ? runReadAhead(state, lib, t as Task) : runLoyalty(state, lib, t as Task);
  }
  const memo = memoOf(t);
  let req = t.req;
  if (t.stage >= 1 && t.memo.q === 'order') {
    // CR 616.1: the controller's answer about which replacement effect applies first.
    const answer = takeAnswer(state, 'replacement');
    req = { ...req, replPicks: [...(req.replPicks ?? []), answer.choice] };
  } else if (t.stage >= 1) {
    const answer = takeAnswer(state, 'commanderToCommand');
    req = answer.move
      ? { ...req, asked: req.to, to: 'command', cause: 'commander', commanderChoiceMade: true }
      : { ...req, commanderChoiceMade: true };
  }
  const result = moveOne(state, lib, req, null, new Set([req.obj]), memo, null);
  // Only a move that interrupted a draw has more to do (its memo says whose draw it was).
  if (result.k === 'deferred' || !memo) return;
  const seat = memo.seat;
  // The rest of an interrupted draw (CR 121.2), and one public event for what was drawn.
  const drewThis = result.k === 'moved' && result.to === 'hand' && req.cause === 'draw' ? 1 : 0;
  // A player who left meanwhile draws nothing more (CR 800.4a).
  const more = playerOf(state, seat).status === 'playing' ? drawCards(state, lib, seat, memo.thenDraw, [], memo.plain ?? 0).length : 0;
  if (drewThis + more > 0) emitDraw(state, seat, drewThis + more);
};
