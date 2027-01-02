// Zone changes: the only code that edits state.zones (CR 400-408, 400.7, 111.8, 121, 701.24, 903.9b).
//
// Every zone change makes a new object (CR 400.7): the old one is deleted, and a new one with a
// fresh random id and timestamp (CR 613.7d) appears in the destination with its battlefield state
// dropped (CR 122.2 counters, 110.5 status, 120.3 damage, 506.4 combat). Ids are random and new on
// every move, so nobody can link a card entering a hidden zone with what it was (rng.newObjId).
// Each move emits one 'zone' event carrying the old object's last known information (CR 603.10)
// and a visibility that only names seats who could see the object at one end of the move.
import { TRIBUTE, runTribute } from './tribute.js';
import { winsOnEmptyDraw } from './rules.js';
import { comeApart } from './merged.js';
import { ARRANGE, runArrange } from './bottom.js';
import { PILE_ORDER, orderPile, runPileOrder } from './pileOrder.js';
import { partAlone } from './library.js';
import { BESTOWED, unattach, isBestowed } from './bestow.js';
import { ask, makePrompt, takeAnswer, takeAnswers } from './agenda.js';
import { chars } from './characteristics.js';
import { clone } from './clone.js';
import { copiableValuesOf, isCopying, otherFace } from './copyValues.js';
import { defenderFor, removeFromCombat } from './combat.js';
import type { MoveResult, StackAbilityInit, ZonesModule } from './contracts.js';
import type { Visibility } from './events.js';
import { freshId, idTaken } from './freshIds.js';
import { emit } from './events.js';
import type { Applicable, AlsoIs } from './replace.js';
import { describeEffect, mostOfOneDraw, takesDraw, drawEffects, drawingEffects, dredgeable, enteredTogether, enteringChanges, enteringLoyalty, leavingEffects, limitedLeaving, orderPrompt, replaceEntering, replaceLeaving, revealsInstead, stripCounters, untapInstead, markUsed, tokenPlan } from './replace.js';
import { askUntapInstead, deferDraw, drawCount, drawsLater, gainLife, isReplaceTask, putCounters, runReplaceTask } from './replaceTasks.js';
import { riotAfterEntering, runDevour, runReadAhead, runRiot } from './keywordEnters.js';
import { chooseAfterEntering, runEnterChoice } from './enterChoice.js';
import { preparedAfterEntering } from './prepared.js';
import { askEnterCopy, entersAsCopy, madeTogether, runEnterCopy } from './enterCopy.js';
import { AT_ONCE, drawsWithout, runAtOnce, runAtOnceTask } from './atOnce.js';
import { ENTER_REVEAL, revealAfterEntering, runEnterReveal } from './enterReveal.js';
import { ENTERS_UNDER, entersUnderAfterEntering, runEntersUnder } from './control.js';
import { newId, shuffle } from './rng.js';
import { rememberCastMana } from './spent.js';
import { canSwarm, forEach, loosen, MAX_SWARM, MAX_SWARM_TRIGGERS, standForRest, withParts } from './swarm.js';
import { chooseProtector, PROTECTOR, runProtector } from './battles.js';
import type { CopiableValues, Derived, GameObject, GameState, Json, MoveRequest, ObjId, Seat, StackData, Task, TaskOf, TokenDef, ZoneName } from './state.js';
import type { AbilityIR, ReplacementIR, TokenSpec } from './ir.js';
import { dataSpan } from './ir.js';
import { effectText } from './text/explain.js';
import { statedToken } from './tokenDefs.js';
import {
  ANNOUNCED_X,
  HIDDEN_ZONES, cardOf, findObject, getObject, howMany, isPlaying, makeMoveRequest, makeObject, makeStackData, objectsIn,
  playerOf, stamp, task, zoneList,
  MAX_BATTLEFIELD,
  tally,
} from './state.js';
import type { CardLibrary } from './library.js';
import { libraryFacts, printedName, printedValues } from './library.js';
import { canSee } from './view.js';
import { afterMove } from './linked.js';
import { drawsAllowed, enterForbidden, keptFromOwnTriggers, lifeLocked } from './playerRules.js';
import { becomeDayNight, entersAtNight } from './dayNight.js';
import { PROTOTYPED } from './prototype.js';
import { enterPayers, enterPrice, exiledInstead, pricePrompt } from './enterInstead.js';
import { moreIsBetter } from './plainlyBetter.js';
import { MIRACLE, miracleDrawn, offerMiracle, runMiracle } from './miracle.js';

// ---------------------------------------------------------------------------------------------
// Ids
// ---------------------------------------------------------------------------------------------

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
interface MoveMemo { thenDraw: number; seat: Seat; plain?: number; /** The replacement effects the draws have had already (CR 614.5). */ used?: readonly string[]; /** The same of the plain ones, which are one draw made into several. */ plainUsed?: readonly string[] }

/**
 * The question about the order of the replacement effects on a move (CR 616.1), for the
 * controller of the object, and a 'move' task that waits for the answer (memo.q says which
 * question it was). Queued beneath the open prompts when there are any, as a commander's choice is.
 */
function deferForOrder(state: GameState, obj: GameObject, req: MoveRequest, q: { seat: Seat; options: string[] }, memo: MoveMemo | null, queueAt: { index: number } | null): void {
  const moveTask: TaskOf<'move'> = task({ k: 'move', req: clone(req) });
  moveTask.memo = { ...(memo ? { thenDraw: memo.thenDraw, seat: memo.seat, ...(memo.plain ? { plain: memo.plain } : {}), ...(memo.used?.length ? { used: [...memo.used] } : {}), ...(memo.plainUsed?.length ? { plainUsed: [...memo.plainUsed] } : {}) } : {}), q: 'order' };
  if (state.pending) {
    const index = queueAt ? queueAt.index : state.agenda.length - 1;
    state.agenda.splice(Math.max(0, index), 0, moveTask);
    if (queueAt) queueAt.index = index + 1;
    return;
  }
  moveTask.stage = 1;
  ask(state, orderPrompt(state, q, obj.id), moveTask);
}

/** The question what to give so that it may enter (enterInstead.ts), as the order of replacement effects is asked. */
function deferForPrice(state: GameState, lib: CardLibrary, obj: GameObject, req: MoveRequest, seat: Seat, price: NonNullable<ReturnType<typeof enterPrice>>, from: ObjId[], memo: MoveMemo | null, queueAt: { index: number } | null): void {
  const moveTask: TaskOf<'move'> = task({ k: 'move', req: clone(req) });
  if (state.pending) {
    // Asked when its turn comes: the move is simply made again then.
    if (memo) moveTask.memo = { thenDraw: memo.thenDraw, seat: memo.seat };
    const index = queueAt ? queueAt.index : state.agenda.length - 1;
    state.agenda.splice(Math.max(0, index), 0, moveTask);
    if (queueAt) queueAt.index = index + 1;
    return;
  }
  moveTask.memo = { ...(memo ? { thenDraw: memo.thenDraw, seat: memo.seat } : {}), q: 'price', payer: seat };
  moveTask.stage = 1;
  ask(state, pricePrompt(state, seat, printedName(state, lib, obj) ?? 'it', obj.id, price, from), moveTask);
}

/**
 * The answer: what was chosen is given up, and the object enters; or it goes to its owner's graveyard
 * (CR 614.12). Null when something is asked about what is given up: the object enters once that is settled.
 */
function takePrice(state: GameState, lib: CardLibrary, req: MoveRequest, seat: Seat, t: Task): MoveRequest | null {
  const answer = takeAnswer(state, 'chooseObjects');
  const obj = findObject(state, req.obj);
  // The price is that of the face it enters with, as when it was asked (moveOne).
  const turned = obj !== undefined && req.face === 'back' && obj.face !== 'back';
  if (turned) obj.face = 'back';
  const price = obj ? enterPrice(state, lib, obj, seat) : null;
  if (turned) obj.face = 'front';
  if (!obj || !price) return req;
  const from = enterPayers(state, lib, seat, price, obj.id);
  const given = [...new Set(answer.objs)].filter((id) => from.includes(id));
  if (given.length < price.n) return makeMoveRequest(req.obj, 'graveyard', req.cause);
  const depth = state.agenda.length;
  const moves = moveObjects(state, lib, given.slice(0, price.n).map((id) => makeMoveRequest(id, 'graveyard', price.act, { by: seat })));
  const paid: MoveRequest = { ...req, enterPaid: true };
  if (!moves.some((m) => m.k === 'deferred')) return paid;
  // Beneath the questions about those moves, so that it enters after them.
  const moveTask: TaskOf<'move'> = task({ k: 'move', req: clone(paid) });
  moveTask.memo = { ...t.memo, q: 'paid' };
  state.agenda.splice(depth, 0, moveTask);
  return null;
}

/**
 * The commander rule's choice (CR 903.9b). Answered at once when the owner said so in their
 * stops; otherwise a 'commanderToCommand' prompt is asked (default yes) and a 'move' task waits
 * for it. When other prompts are already waiting, the move task is queued beneath the task that
 * takes their answers and asks when it runs.
 */
function deferForCommander(state: GameState, obj: GameObject, req: MoveRequest, memo: MoveMemo | null, queueAt: { index: number } | null): void {
  const moveTask: TaskOf<'move'> = task({ k: 'move', req: clone(req) });
  if (memo) moveTask.memo = { thenDraw: memo.thenDraw, seat: memo.seat, ...(memo.plain ? { plain: memo.plain } : {}), ...(memo.used?.length ? { used: [...memo.used] } : {}), ...(memo.plainUsed?.length ? { plainUsed: [...memo.plainUsed] } : {}) };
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
    // Drawn, or found and not revealed, that it is the commander is the owner's to know until it goes there (CR 400.2).
    title: hiddenFrom && !canSee(state, obj, null) ? 'deciding where a card goes' : 'choosing whether their commander goes to the command zone',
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
function carryOut(state: GameState, lib: CardLibrary, req: MoveRequest, lki: Derived, batch: ReadonlySet<ObjId>, batchNo: number): MoveResult {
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
        unattach(other);
        held.push(other.id);
        emit(state, 'public', { k: 'attach', obj: other.id, to: null, from: old.id });
      }
    }
  }

  // Off its zone list.
  const fromList = zoneList(state, from, old.owner);
  const at = fromList.indexOf(old.id);
  if (at >= 0) fromList.splice(at, 1);
  if (from === 'stack') rememberSpell(state, lib, old);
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
    // CR 400.7a: what changed the color of a permanent spell goes on for the permanent it becomes.
    if (onBattlefield && from === 'stack') for (const e of state.effects) if (e.layer === '5' && 'locked' in e.affected && e.affected.locked.includes(old.id)) e.affected = { locked: [...e.affected.locked, created.id] };
    if (onBattlefield) {
      created.status.tapped = req.tapped;
      // A swarm that returns instead of dying comes back whole (swarm.ts).
      if (old.many !== undefined) created.many = old.many;
      if (req.face) created.face = req.face;
      if (req.door !== undefined) created.unlocked = [req.door];
      for (const effect of req.effect ? [req.effect, ...(req.alsoEffects ?? [])] : []) state.effects.push({ ...clone(effect), id: freshId(state), timestamp: stamp(state), affected: { locked: [created.id] } });
      created.counters = cleanCounters(req.counters);
      if (req.bestowed) created.designations = [BESTOWED];
      if (req.prototyped) created.designations = [PROTOTYPED];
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
    // "Exile it with a void counter on it" (CR 122.1: a card in exile can have counters).
    if (to === 'exile') created.counters = cleanCounters(req.counters);
    // "Counters remain on ~ as it moves ..." (CR 122.2): with those it gets there.
    if (to !== 'hand' && to !== 'library' && Object.keys(old.counters).length > 0 && lki.abilities.some(({ ir }) => ir.kind === 'static' && ir.conf === 'understood' && ir.mods.some((m) => 'rule' in m && m.rule.k === 'keepsCounters'))) {
      for (const [kind, n] of Object.entries(cleanCounters(old.counters))) created.counters[kind] = (created.counters[kind] ?? 0) + n;
    }
    // Face down is a status of permanents and spells, and the way of exiling face down (CR 406.3, 708).
    if (req.faceDown && (to === 'battlefield' || to === 'stack' || to === 'exile')) created.status.faceDown = true;
    if (req.faceDown && req.downAs && to === 'battlefield') created.downAs = clone(req.downAs);
    if (req.faceDown && req.onlyFor && to === 'exile') created.onlyFor = [...req.onlyFor];
    if (req.putBy !== undefined && to === 'battlefield') created.putBy = req.putBy;
    // What is done as it enters may ask for the X of the spell it was (CR 107.3m; enterDeed.ts).
    if (to === 'battlefield' && from === 'stack' && typeof old.stack?.x === 'number') created.announcedX = old.stack.x;
    // Casting fills the stack data (casting.ts); until then the object is a spell nobody has read.
    if (to === 'stack') created.stack = makeStackData({ kind: 'spell', text: '', confidence: 'none', castFrom: from });
    // What lasts until this card is cast from exile still pays for it: it ends as the spell becomes cast (casting.ts, CR 601.2i).
    if (to === 'stack' && req.cause === 'cast' && from === 'exile') for (const e of state.effects) if (e.untilCast === old.id) e.untilCast = created.id;
    state.objects[created.id] = created;
    // CR 400.3: a hand, library or graveyard is always the owner's.
    insert(zoneList(state, to, old.owner), created.id, to, req.pos);
  }
  if (card) card.obj = created ? created.id : null;

  emit(state, moveVisibility(state, old, created), {
    k: 'zone', from, to, old: old.id, new: created ? created.id : null, card: old.card, seat: old.owner, cause: req.cause, lki, batch: batchNo, ...(held.length > 0 ? { held } : {}), ...(req.x === undefined ? {} : { x: req.x }), ...(req.by === undefined || (from !== 'hand' && req.cause !== 'countered') ? {} : { by: req.by }), ...(req.asEnters === undefined ? {} : { asEnters: req.asEnters }), ...(req.part ? { part: true as const } : {}),
  });
  // CR 708.9: what was face down is shown to everyone as it leaves the battlefield or the stack, wherever it goes.
  if (old.status.faceDown && old.kind === 'card' && old.card !== null && (from === 'stack' ? to !== 'battlefield' : from === 'battlefield') && !(created && canSee(state, created, null))) {
    // Said once: the card itself is a new object now (CR 400.7), and hidden where it has gone.
    emit(state, 'public', { k: 'note', text: 'Seat ' + (old.controller + 1) + ' shows the card that was face down: ' + (printedName(state, lib, old) ?? 'a card') + '.' });
  }
  return { k: 'moved', old: old.id, obj: created ? created.id : null, to };
}

/** The most permanents that have left whose copiable values are kept (GameState.leftValues): the latest ones. */
const MAX_LEFT_VALUES = 24;

/**
 * A permanent is about to leave the battlefield: its copiable values are kept by the id it has
 * there, so that a copy of it made afterwards is of what it last was (CR 608.2h, 707.2).
 */
function rememberValues(state: GameState, lib: CardLibrary, obj: GameObject, values: CopiableValues): void {
  const left: Record<ObjId, TokenDef> = { ...(state.leftValues ?? {}) };
  left[obj.id] = { values: clone(values) as CopiableValues, def: obj.tokenDef ? obj.tokenDef.def : obj.card !== null ? state.cards[obj.card]?.def ?? null : null, ...otherFace(state, lib, obj) };
  const keys = Object.keys(left);
  // Not what an ability on the stack came from, which may still make a copy of it however many left with it.
  const sources = new Set(zoneList(state, 'stack').map((id) => findObject(state, id)?.stack?.source));
  for (const k of keys.slice(0, Math.max(0, keys.length - MAX_LEFT_VALUES))) if (!sources.has(k)) delete left[k];
  state.leftValues = left;
}

/**
 * A spell leaves the stack: when an ability there or about to go there is still to copy it ("whenever
 * you cast a spell, copy it", storm), it is kept as it last was (CR 608.2h, 707.10). Once nothing is
 * on the stack nothing is kept.
 */
function rememberSpell(state: GameState, lib: CardLibrary, old: GameObject): void {
  if (old.stack?.kind === 'spell' && old.stack.complete && (old.kind === 'card' || old.kind === 'spellCopy') && !old.status.faceDown) {
    const waiting = [...state.pendingTriggers, ...state.zones.stack.flatMap((id) => (id === old.id ? [] : findObject(state, id)?.stack ?? []))]
      .some((t) => (t.source === old.id || Object.values(t.bindings).some((b) => 'obj' in b && b.obj === old.id)) && JSON.stringify(t.ability).includes('"copySpell"'));
    const values = waiting ? printedValues(state, lib, old) : null;
    if (values) state.leftSpells = { ...(state.leftSpells ?? {}), [old.id]: { ...clone(old), copyOf: clone(values) as CopiableValues } };
  }
  if (state.zones.stack.length === 0 && state.pendingTriggers.length === 0) delete state.leftSpells;
}

/** The object's last known information (CR 603.10, 608.2h), taken before it moves. */
function lastKnown(state: GameState, lib: CardLibrary, id: ObjId): Derived {
  const lki = clone(chars(state, lib, id));
  const attack = state.turn.combat?.attackers.find((a) => a.id === id);
  if (attack) lki.leftAttacking = true;
  if (state.turn.combat?.blockers.some((b) => b.id === id)) lki.leftBlocking = true;
  if (attack?.target && 'player' in attack.target) lki.leftAttacked = attack.target.player;
  // The engine keeps no copiable values of an object that is gone; that they were another's is kept (CR 707.2).
  const obj = findObject(state, id);
  if (obj && isCopying(state, obj)) lki.copied = true;
  if (obj?.zone === 'battlefield') {
    const on = objectsIn(state, 'battlefield').filter((o) => o.attachedTo !== null && 'obj' in o.attachedTo && o.attachedTo.obj === id);
    if (on.length > 0) lki.wore = on.map((o) => { const d = chars(state, lib, o.id); return { id: o.id, controller: d.controller, subtypes: [...d.subtypes] }; });
  }
  return lki;
}

/**
 * Creates that many of a token for a player in the middle of a move or of damage, where nothing can be asked (CR 614.6, 615.5).
 * going: how many permanents are about to leave by the same move, whose places are free for them.
 */
export function tokensAtOnce(state: GameState, lib: CardLibrary, seat: Seat, spec: TokenSpec, n: number, going = 0): void {
  const defOf = (s: TokenSpec): TokenDef => statedToken(lib, s, { seats: [seat] }, (k) => (typeof k === 'number' ? { n: k, star: false } : null));
  // CR 614.1a: "twice that many" and the like meet it too; two or more apply in the order listed.
  const plan = tokenPlan(state, lib, seat, [{ def: defOf(spec), n }], { picks: Array<number>(16).fill(0), used: 0 }, (s, q) => (typeof q === 'number' && s.types.length > 0 ? { def: defOf(s), n: q } : null));
  for (const c of plan.applied) markUsed(state, c);
  const all: ObjId[] = [];
  for (const g of plan.groups) {
    // No more objects than the table has room for, and no more tokens than can be counted.
    const made = createToken(state, lib, g.def, seat, { n: Math.max(0, Math.min(g.n, 100, MAX_BATTLEFIELD + going - state.zones.battlefield.length, MAX_SWARM - tally(objectsIn(state, 'battlefield')))), tapped: false, attacking: null, beside: all });
    all.push(...made);
    if (made.length === 0 && g.n > 0) emit(state, 'public', { k: 'note', text: 'The table is full: ' + g.n + ' tokens were not created.' });
    // Of more than that one stands for the rest (swarm.ts).
    const last = findObject(state, made.at(-1) ?? '');
    if (last && g.n > made.length && canSwarm(last)) standForRest(state, last, g.n - made.length + 1);
  }
  for (const text of plan.byHand) emit(state, 'public', { k: 'note', text });
}

function moveOne(
  state: GameState, lib: CardLibrary, req: MoveRequest, lki: Derived | null, batch: ReadonlySet<ObjId>,
  memo: MoveMemo | null, queueAt: { index: number } | null, batchNo: number = state.eventSeq,
): MoveResult {
  const obj = findObject(state, req.obj);
  if (!obj || req.to !== 'battlefield' || obj.face === 'back' || obj.zone === 'battlefield') return moveAsItIs(state, lib, req, lki, batch, memo, queueAt, batchNo);
  // A card that enters with its back face up: everything about how it enters is asked of that face (CR 614.12, 712.14a). Where it was it is its front face (CR 712.8a).
  const last = req.face === 'back' ? lki ?? lastKnown(state, lib, obj.id) : lki;
  if (req.face === 'back') obj.face = 'back';
  const moved = moveAsItIs(state, lib, req, last, batch, memo, queueAt, batchNo);
  // One that did not enter after all, or not yet, shows its front face still: also one that night turned over on its way (CR 702.145b).
  const stayed = findObject(state, req.obj);
  if (stayed && stayed.zone !== 'battlefield') stayed.face = 'front';
  return moved;
}

function moveAsItIs(
  state: GameState, lib: CardLibrary, req: MoveRequest, lki: Derived | null, batch: ReadonlySet<ObjId>,
  memo: MoveMemo | null, queueAt: { index: number } | null, batchNo: number,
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
  // CR 702.145b: at night a card with daybound enters with its back face up, and everything about how it enters is asked of that face.
  if (req.to === 'battlefield' && obj.zone !== 'battlefield' && req.cause !== 'fix' && !req.faceDown && entersAtNight(state, lib, obj)) {
    lki ??= lastKnown(state, lib, obj.id);   // (Where it was it is its front face: moveOne.)
    obj.face = 'back';
    req = { ...req, face: 'back' };
  }
  if (req.to === 'battlefield' && obj.zone !== 'battlefield' && req.cause !== 'fix') {
    const seat = req.controller ?? obj.owner;
    // "If a nontoken creature would enter and it wasn't cast, exile it instead": a card already in exile stays there (CR 614.12).
    const by = exiledInstead(state, lib, obj, seat, req.faceDown ? req.downAs ?? true : false);
    if (by !== null) {
      emit(state, 'public', { k: 'note', text: by + ': ' + (obj.zone === 'exile' ? 'a card stays in exile' : 'a card is exiled') + ' instead of entering.' });
      return obj.zone === 'exile' ? { k: 'gone' } : moveOne(state, lib, makeMoveRequest(obj.id, 'exile', 'effect'), lki, batch, memo, queueAt, batchNo);
    }
    const price = req.enterPaid || req.faceDown ? null : enterPrice(state, lib, obj, seat);
    if (price) {
      const from = enterPayers(state, lib, seat, price, obj.id);
      if (from.length < price.n && (price.act === 'sacrifice' || from.length === 0)) req = makeMoveRequest(obj.id, 'graveyard', req.cause);
      else { deferForPrice(state, lib, obj, req, seat, price, from, memo, queueAt); return { k: 'deferred' }; }
    }
  }
  // CR 614: where it goes instead, and how it enters. Two or more effects on where it goes: its controller says which first (CR 616.1).
  const leaving = replaceLeaving(state, lib, obj, req);
  if ('ask' in leaving) {
    deferForOrder(state, obj, req, leaving.ask, memo, queueAt);
    return { k: 'deferred' };
  }
  // CR 616.1f, 903.9b: a commander now going to a library may go to the command zone instead.
  if (leaving.req.shuffle && !req.shuffle && needsCommanderChoice(state, obj, leaving.req)) return moveOne(state, lib, leaving.req, lki, batch, memo, queueAt, batchNo);
  // "You may have ~ enter as a copy of ...": nothing about how it enters is applied before that is settled (enterCopy.ts).
  const copier = leaving.req.to === 'battlefield' && leaving.req.cause !== 'fix' && !leaving.req.faceDown && (obj.zone !== 'battlefield' || leaving.returned)
    && entersAsCopy(state, lib, obj, leaving.req.controller ?? obj.owner);
  const enters = leaving.req.to === 'battlefield' && (obj.zone !== 'battlefield' || leaving.returned);
  // CR 306.5b: a planeswalker enters with loyalty counters equal to its printed loyalty. This is
  // what a planeswalker is, not an effect a fix would be overriding, so a fix move gets it too.
  // CR 310.4b: a battle likewise enters with defense counters, from the number the file gives as loyalty.
  // They are among the counters that "twice that many" and its kind change (CR 122.6a, 614.1a).
  let loyalty: number | 'ask' | null = null;
  // A card that enters face down is a creature and nothing else (CR 708.2a).
  const before = enters && !leaving.req.faceDown && !copier ? chars(state, lib, obj.id) : null;
  const kind = before ? startingCounter(before.types) : null;
  if (kind) {
    loyalty = enteringLoyalty(printedValues(state, lib, obj)?.loyalty ?? null, obj.stack?.x ?? null);
    // CR 702.150a compleated: two fewer for each Phyrexian mana symbol its caster paid life for.
    const byLife = obj.zone === 'stack' ? obj.stack?.paid.phyrexian ?? 0 : 0;
    if (kind === 'loyalty' && typeof loyalty === 'number' && byLife > 0 && before?.keywords.includes('compleated')) loyalty = Math.max(0, loyalty - 2 * byLife);
    if (typeof loyalty === 'number' && loyalty > 0) leaving.req = { ...leaving.req, counters: { ...leaving.req.counters, [kind]: (leaving.req.counters[kind] ?? 0) + loyalty } };   // Besides any an effect adds.
  }
  const entering = copier ? { req: leaving.req, later: [], reveal: [] } : replaceEntering(state, lib, obj, leaving.req, leaving.returned, enteredTogether(state, batchNo));
  // "... exile that card and create a token": the token comes with the replaced move (CR 614.6).
  if (leaving.life && !lifeLocked(state, lib, leaving.life.seat, 'gain')) {
    // Once for each of a swarm (damage.ts).
    const times = howMany(obj);
    if (times > MAX_BATTLEFIELD) gainLife(state, lib, leaving.life.seat, leaving.life.n, times);
    else for (let k = 0; k < times; k++) gainLife(state, lib, leaving.life.seat, leaving.life.n);
  }
  const instead = leaving.token;
  if (instead) tokensAtOnce(state, lib, instead.seat, instead.spec, howMany(obj), obj.zone === 'battlefield' && entering.req.to !== 'battlefield' ? 1 : 0);
  req = entering.req;
  const battleTypes = before?.types.includes('battle') ? [...before.subtypes] : null;
  const spell = obj.zone === 'stack' ? obj.stack : null;
  const was = obj.zone === 'battlefield' && req.to !== 'battlefield' ? copiableValuesOf(state, lib, obj) : null;
  if (was !== null) rememberValues(state, lib, obj, was);
  const last = lki ?? lastKnown(state, lib, obj.id);
  // CR 608.2h: an ability whose source leaves remembers it as it was then, not as it was when activated.
  if (obj.zone === 'battlefield' && req.to !== 'battlefield') {
    for (const id of state.zones.stack) {
      const waiting = findObject(state, id)?.stack;
      if (waiting && waiting.kind !== 'spell' && waiting.source === obj.id) waiting.sourceLki = clone(last);
    }
  }
  const shuffled = req.shuffle === true && req.to === 'library';
  if ((shuffled || req.reveal) && !canSee(state, obj, null)) {
    // Shown as what it is, so that the event can say which card it was (events.ts): the object it becomes in the library is hidden again.
    obj.revealedTo = 'all';
    emit(state, 'public', { k: 'reveal', to: 'all', objs: [obj.id] });
  }
  const result: MoveResult = carryOut(state, lib, req, last, batch, batchNo);
  // Not at once: shuffling makes every card of the library a new object, and what moved this one may still be counting them (a mill).
  if (shuffled) shuffleLater(state, obj.owner);
  if (leaving.madness && result.k === 'moved' && result.obj !== null && result.to === 'exile') emit(state, 'public', { k: 'madness', obj: result.obj });
  // CR 712.21: the other cards a melded permanent stood for go where it goes, back to the battlefield too when it
  // returns instead of dying. Each is a move of its own, so an owner may send a commander to the command zone.
  if ((obj.melded || obj.pile) && obj.zone === 'battlefield' && result.k === 'moved' && (result.to !== 'battlefield' || leaving.returned)) {
    // CR 731.3: so do the cards that lay under a merged one. Those that were face down are shown (CR 708.9).
    const under = obj.pile ? comeApart(state, obj) : [];
    for (const part of obj.pile ?? []) {
      if (part.faceDown) emit(state, 'public', { k: 'note', text: 'Seat ' + (obj.controller + 1) + ' shows a card that was face down: ' + (printedName(state, lib, partAlone(obj, part)) ?? 'a card') + '.' });
    }
    const to = req.asked ?? result.to;
    const cause = req.cause === 'commander' ? 'effect' : req.cause;
    const also: ObjId[] = [];
    const asked: ObjId[] = [];
    for (const id of [...obj.melded ?? [], ...under]) {
      if (findObject(state, id)?.zone !== 'exile') continue;
      const part = moveOne(state, lib, makeMoveRequest(id, to, cause, { pos: req.pos, faceDown: req.faceDown, tapped: req.tapped, controller: req.controller, ...(obj.pile ? { part: true as const } : {}) }), null, batch, null, queueAt, batchNo);
      if (part.k === 'moved' && part.obj !== null) also.push(part.obj);
      else if (part.k === 'deferred') asked.push(id);
    }
    // CR 731.3c, 731.2d: a token on top is no more, but the cards under it are what the permanent became.
    if (obj.pile && result.obj === null && also[0] !== undefined) {
      result.obj = also.shift() as ObjId;
      const left = [...state.events].reverse().find(({ e }) => e.k === 'zone' && e.old === obj.id);
      if (left?.e.k === 'zone') left.e.new = result.obj;
    }
    // CR 731.3a: their owner says in which order they lie there; in a library that is about to be shuffled there is no order.
    if (obj.pile && !shuffled && result.obj !== null) orderPile(state, obj.owner, to, [result.obj, ...also, ...asked]);
    if (also.length > 0) result.also = also;
    // CR 731.3c: what finds the card that was on top finds the others too.
    const first = result.obj === null ? undefined : findObject(state, result.obj);
    if (obj.pile && first && first.zone !== 'battlefield' && also.length > 0) first.together = [...also];
  }
  // What the object had exiled comes back when it leaves the battlefield, and its links are remembered (CR 610.3, 607.2; linked.ts).
  if (obj.linked !== undefined || req.linkTo !== undefined) afterMove(state, lib, obj, req, result, moveObjects);
  // "The amount of mana spent to cast it": the permanent remembers what its spell was paid with (spent.ts).
  if (spell && result.k === 'moved' && result.to === 'battlefield') rememberCastMana(state, lib, spell, result.obj);
  if (loyalty === 'ask' && result.k === 'moved' && result.obj !== null && result.to === 'battlefield') askLoyalty(state, result.obj, 1);
  // CR 310.9a: a battle gets its protector as it enters, by a fix too.
  if (battleTypes && result.k === 'moved' && result.obj !== null && result.to === 'battlefield') chooseProtector(state, lib, result.obj, battleTypes);
  if (copier && result.k === 'moved' && result.obj !== null) { askEnterCopy(state, result.obj, spell, batchNo); return result; }
  // "If it's neither day nor night, it becomes day as ~ enters" (CR 732.1).
  if (result.k === 'moved' && result.obj !== null && result.to === 'battlefield' && enters && req.cause !== 'fix' && state.dayNight === undefined
    && chars(state, lib, result.obj).abilities.some(({ ir }) => ir.kind === 'static' && ir.mods.some((m) => 'rule' in m && m.rule.k === 'dayAsEnters'))) becomeDayNight(state, lib, 'day');
  // CR 702.136a: riot's choice, for a permanent that entered by the rules (a fix places it as the players say).
  if (result.k === 'moved' && result.obj !== null && result.to === 'battlefield' && enters && req.cause !== 'fix') riotAfterEntering(state, lib, result.obj);
  // "As ~ enters, choose an opponent. ~ enters under their control" (control.ts), the same way.
  if (result.k === 'moved' && result.obj !== null && result.to === 'battlefield' && enters && req.cause !== 'fix') entersUnderAfterEntering(state, lib, result.obj);
  // "As ~ enters, you may reveal a Dragon card from your hand. ~ enters tapped unless ..." (enterReveal.ts), likewise.
  if (result.k === 'moved' && result.obj !== null && result.to === 'battlefield' && enters && req.cause !== 'fix') revealAfterEntering(state, lib, result.obj, entering.reveal);
  // CR 614.12: "As ~ enters, choose ..." (enterChoice.ts), likewise.
  if (result.k === 'moved' && result.obj !== null && result.to === 'battlefield' && enters && req.cause !== 'fix') { chooseAfterEntering(state, lib, result.obj, enteredTogether(state, batchNo)); preparedAfterEntering(state, lib, result.obj); }
  // Counters it entered with whose number two or more effects change: its controller is asked about their order now.
  if (result.k === 'moved' && result.obj !== null && result.to === 'battlefield') isAlso(state, result.obj, entering.also);
  if (result.k === 'moved' && result.obj !== null && result.to === 'battlefield') for (const l of entering.later) putCounters(state, lib, result.obj, l.kind, l.n, undefined, l.put, undefined, false, true);
  // "... exile it instead. Return it to the battlefield ... at the beginning of the next end step" (CR 603.7c): that card, as it is in exile.
  const back = leaving.back;
  if (back && result.k === 'moved' && result.to === 'exile' && result.obj !== null) state.delayed.push({
    id: newId(state, 'd', (id) => state.delayed.some((d) => d.id === id)), created: state.eventSeq, controller: back.controller, source: back.source,
    when: { ev: 'step', step: 'end', whose: 'each' }, effect: { steps: [{ op: 'move', what: { t: 'it' }, to: 'battlefield', under: 'owner' }] },
    bindings: { it: { obj: result.obj } }, once: true, duration: 'permanent', confidence: 'understood', text: 'Return ' + chars(state, lib, result.obj).name + " to the battlefield under its owner's control.",
  });
  // "... exile it instead. When you do, create a token" (CR 603.12): each effect's controller has that ability waiting now.
  if (result.k === 'moved') for (const { by, effect } of leaving.then ?? []) {
    state.pendingTriggers.push({
      id: newId(state, 't', (id) => state.pendingTriggers.some((t) => t.id === id)), controller: by.controller, source: by.source, sourceLki: by.src ? clone(by.src) : null, abilityIndex: null, delayed: null, builtin: null, event: state.eventSeq, bindings: {}, confidence: 'understood', text: 'When you do, ' + effectText(effect),
      ability: { kind: 'triggered', conf: 'understood', span: dataSpan('When you do, ' + effectText(effect)), when: { ev: 'step' }, optional: false, effect: clone(effect) },
    });
  }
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

/** What a permanent is besides, because another had it enter so (ReplacementOutcome entersAlso): for as long as it stays. */
function isAlso(state: GameState, id: ObjId, also: readonly AlsoIs[] | undefined): void {
  for (const a of also ?? []) {
    if (a.pt) state.effects.push({ id: freshId(state), layer: '7b', timestamp: stamp(state), source: a.source, controller: a.controller, affected: { locked: [id] }, modify: { k: 'setPT', power: a.pt[0], toughness: a.pt[1] }, cda: false, duration: 'permanent', createdTurn: state.turn.number, origin: 'resolved' });
    state.effects.push({ id: freshId(state), layer: '4', timestamp: stamp(state), source: a.source, controller: a.controller, affected: { locked: [id] }, modify: clone(a.modify), cda: false, duration: 'permanent', createdTurn: state.turn.number, origin: 'resolved' });
  }
}

/** All that is said about how a permanent enters, for one that has settled what it is a copy of (enterCopy.ts, CR 614.12). */
function enterAsItIs(state: GameState, lib: CardLibrary, obj: GameObject, stack: StackData | null, more: readonly ReplacementIR[], beside: readonly ObjId[]): void {
  const d = chars(state, lib, obj.id);
  const own: AbilityIR[] = d.abilities.map((a) => a.ir);
  for (const rep of more) own.push({ kind: 'replacement', rep, id: '', conf: 'understood', span: { line: 0, start: 0, end: 0, text: '' } } as unknown as AbilityIR);
  // CR 306.5b: its printed loyalty, besides any counters another effect adds, and changed as they are (CR 122.6a).
  const kind = startingCounter(d.types);
  const loyalty = kind ? enteringLoyalty(printedValues(state, lib, obj)?.loyalty ?? null, stack?.x ?? null) : null;
  const put = kind && typeof loyalty === 'number' && loyalty > 0 ? { ...obj.counters, [kind]: (obj.counters[kind] ?? 0) + loyalty } : obj.counters;
  const changes = enteringChanges(state, lib, d, own, d.controller, { ...obj, stack }, undefined, beside, put);
  if (changes.strip) stripCounters(state, d.controller, [obj.id, ...beside]);
  if (changes.tapped) obj.status.tapped = true;
  if (changes.untapped) obj.status.tapped = false;
  obj.counters = changes.counters;
  isAlso(state, obj.id, changes.also);
  if (loyalty === 'ask') askLoyalty(state, obj.id, 1);
  if (d.types.includes('battle')) chooseProtector(state, lib, obj.id, [...d.subtypes]);
  riotAfterEntering(state, lib, obj.id);
  entersUnderAfterEntering(state, lib, obj.id);
  revealAfterEntering(state, lib, obj.id, changes.reveal);
  chooseAfterEntering(state, lib, obj.id, beside);
  preparedAfterEntering(state, lib, obj.id);
  for (const l of changes.later) putCounters(state, lib, obj.id, l.kind, l.n, undefined, l.put, undefined, false, true);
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

/** "Triggered abilities you control can't cause you to ... exile creature tokens you control" (CR 101.2): it stays. */
const staysPut = (state: GameState, lib: CardLibrary, r: MoveRequest): boolean => r.to === 'exile' && r.cause === 'effect' && keptFromOwnTriggers(state, lib, r.obj);

export const moveObject: ZonesModule['moveObject'] = (state, lib, request) =>
  (staysPut(state, lib, request) ? { k: 'gone' } : moveOne(state, lib, request, null, new Set([request.obj]), null, null));

/**
 * "Once each turn, if a creature you control would die, ... instead" saves one of a swarm, not all of it (swarm.ts): as many
 * as it may still save leave one by one, and none of the rest is saved. Returns the moves of those taken out, by the move they belong to.
 */
function apartForLimits(state: GameState, lib: CardLibrary, requests: readonly MoveRequest[]): { of: number; req: MoveRequest }[] {
  if (!requests.some((r) => r.to !== 'battlefield' && howMany(findObject(state, r.obj)) > 1)) return [];
  const allowed = limitedLeaving(state, lib);
  const uses = Math.min(allowed, MAX_SWARM_TRIGGERS);
  if (uses <= 0) return [];
  if (allowed > uses && requests.some((r) => r.to !== 'battlefield' && howMany(findObject(state, r.obj)) > uses)) emit(state, 'public', { k: 'note', text: 'What happens "once each turn" instead was done for ' + uses + ' of a stack of tokens at most. If that is not enough, set the rest with a fix.' });
  return requests.flatMap((req, of) => (howMany(findObject(state, req.obj)) < 2 ? [] : withParts(state, [req.obj], () => { loosen(state, [req.obj], uses); }).slice(1).map((obj) => ({ of, req: { ...req, obj, ...(howMany(findObject(state, obj)) > 1 ? { pastLimits: true as const } : {}) } }))));
}

export const moveObjects: ZonesModule['moveObjects'] = (state, lib, asked, moment) => {
  const more = apartForLimits(state, lib, asked);
  const requests = more.length === 0 ? asked : [...asked, ...more.map((m) => m.req)];
  // CR 704.3, 800.4a: simultaneous moves see every object as it was before any of them moved.
  const lkis = requests.map((r) => (findObject(state, r.obj) ? lastKnown(state, lib, r.obj) : null));
  const stay = requests.map((r) => staysPut(state, lib, r));
  const batch = new Set(requests.flatMap((r, i) => (stay[i] ? [] : [r.obj])));
  const queueAt = { index: -1 };
  // What leaves together is replaced together (CR 614.4): "exile it instead" of one of them still speaks of the others.
  const there = requests.length > 1 ? leavingEffects(state, lib, batch) : [];
  // One batch number for the whole call (events.ts): the seq its first event gets.
  const batchNo = moment ?? state.eventSeq;
  const results: MoveResult[] = [];
  // What a card in a graveyard says of others that enter still holds for those that enter together with it (CR 614.4): it is moved after them.
  const last = (id: ObjId): boolean => libraryFacts(lib).inYard  && findObject(state, id)?.zone === 'graveyard' && chars(state, lib, id).abilities.some((a) => a.ir.kind === 'replacement' && a.ir.inYard );
  const order = requests.map((_, i) => i);
  if (requests.length > 1 && requests.some((r) => r.to === 'battlefield' && last(r.obj))) order.sort((i, j) => Number(last(requests[i]?.obj ?? '')) - Number(last(requests[j]?.obj ?? '')));
  for (const i of order) {
    const req = requests[i] as MoveRequest;
    if (stay[i]) { results[i] = { k: 'gone' }; continue; }
    // Deferred commanders queue in request order beneath whatever waits for answers.
    if (queueAt.index < 0 && state.pending) queueAt.index = state.agenda.length - 1;
    const result = moveOne(state, lib, there.length > 0 && req.to !== 'battlefield' ? { ...req, wereThere: there } : req, lkis[i] ?? null, batch, null, state.pending ? queueAt : null, batchNo);
    results[i] = result;
  }
  more.forEach(({ of }, k) => {
    const [into, made] = [results[of], results[asked.length + k]];
    if (into?.k !== 'moved' || made?.k !== 'moved') return;
    const part = (i: number, r: Extract<MoveResult, { k: 'moved' }>): NonNullable<typeof into.parts> => { const lki = lkis[i]; return lki ? [{ was: lki.id, lki, obj: r.obj, to: r.to }] : []; };
    into.parts = [...(into.parts ?? part(of, into)), ...part(asked.length + k, made)];
    if (made.obj !== null) into.also = [...(into.also ?? []), made.obj];
  });
  return results.slice(0, asked.length);
};

// ---------------------------------------------------------------------------------------------
// Tokens and stack abilities
// ---------------------------------------------------------------------------------------------

/** "That enters with N +1/+1 counters on it", said by the instruction that makes a token: read as an ability of its own would be (CR 614.1c). */
const entersWithCounters = (c: { kind: string; n: number }): AbilityIR =>
  ({ kind: 'replacement', rep: { event: 'enter', match: { what: 'self' }, apply: { k: 'entersWithCounters', kind: c.kind, n: c.n } }, conf: 'understood', span: { line: 0, from: 0, to: 0, text: '' } });

/** The event of the first of these tokens that was created; undefined when that is not known any more. */
function createdWith(state: GameState, ids: readonly ObjId[]): number | undefined {
  for (let i = state.events.length - 1; i >= 0; i--) {
    const ev = state.events[i];
    if (ev?.e.k === 'created' && ids.includes(ev.e.obj)) return ev.e.with ?? ev.seq;
  }
  return undefined;
}

export const createToken: ZonesModule['createToken'] = (state, lib, def, controller, opts) => {
  const ids: ObjId[] = [];
  const taken = idTaken(state);
  // CR 614.12: replacement effects on how it enters, its own and other permanents'.
  const v = def.values;
  const own = opts.counters ? [...v.abilities, entersWithCounters(opts.counters)] : v.abilities;
  // CR 306.5b: a planeswalker token enters with its loyalty too, unless what makes it says how much.
  const kind = startingCounter(v.types);
  const loyalty = kind && opts.counters?.kind !== kind ? enteringLoyalty(v.loyalty, opts.spell?.stack?.x ?? null) : null;
  const entering = enteringChanges(state, lib, { id: '', types: v.types, subtypes: v.subtypes, supertypes: v.supertypes, colors: v.colors, name: v.name, abilities: [], kind: 'token', owner: controller }, own, controller, opts.spell ?? null,
    { ...makeObject({ id: 'entering', kind: 'token', owner: controller, controller, zone: 'battlefield', timestamp: state.nextTimestamp, tokenDef: def }),
      // The copy of a spell cast bestowed enters as an Aura too (CR 702.103b).
      ...(opts.spell && isBestowed(opts.spell) ? { designations: [BESTOWED], attachedTo: opts.spell.stack?.targets[0]?.[0] ?? null } : {}) }, opts.beside, kind && typeof loyalty === 'number' && loyalty > 0 ? { [kind]: loyalty } : {});
  // The copy of a spell has the choices made for the spell, and so has the token it becomes (CR 707.10, 107.3m, 702.33d).
  const cast = opts.spell?.stack ?? null;
  // What the same instruction made enters at the same time (CR 603.6a): told by the first of them (events.ts).
  let together = opts.beside === undefined || opts.beside.length === 0 ? undefined : createdWith(state, opts.beside);
  for (let i = 0; i < opts.n; i++) {
    // CR 111.2: the player who creates a token is its owner; it enters under their control.
    const obj = makeObject({
      id: freshId(state, taken), kind: 'token', owner: controller, controller, zone: 'battlefield',
      timestamp: stamp(state), tokenDef: clone(def), controlSinceTurn: state.turn.number,
    });
    if (def.up) obj.face = def.up;   // CR 707.8a
    if (opts.door !== undefined) obj.unlocked = [opts.door];
    if (cast?.times !== undefined && cast.times > 0) obj.paidTimes = cast.times;
    if (cast?.timesEach !== undefined) obj.paidEach = clone(cast.timesEach);
    if (typeof cast?.x === 'number') obj.announcedX = cast.x;
    // A token that "may enter as a copy" settles that first, like a card (enterCopy.ts).
    state.objects[obj.id] = obj;
    // "If a creature would enter and it wasn't cast, exile it instead": the token is never on the battlefield, and a token elsewhere ceases to exist (CR 111.7, 614.12).
    const kept = exiledInstead(state, lib, obj, controller);
    if (kept !== null) {
      emit(state, 'public', { k: 'note', text: kept + ': a token does not enter.' });
      delete state.objects[obj.id];
      continue;
    }
    const copier = entersAsCopy(state, lib, obj, controller);
    if (!copier && entering.strip && i === 0) stripCounters(state, controller, opts.beside ?? []);
    obj.status.tapped = copier ? opts.tapped : !entering.untapped && (opts.tapped || entering.tapped);
    if (!copier) obj.counters = { ...entering.counters };
    state.zones.battlefield.push(obj.id);
    if (copier) askEnterCopy(state, obj.id, cast === null ? null : clone(cast), null);
    else {
      if (loyalty === 'ask') askLoyalty(state, obj.id, 1);
      isAlso(state, obj.id, entering.also);
      for (const l of entering.later) putCounters(state, lib, obj.id, l.kind, l.n, undefined, l.put, undefined, false, true);
      if (v.types.includes('battle')) chooseProtector(state, lib, obj.id);
      riotAfterEntering(state, lib, obj.id);
      revealAfterEntering(state, lib, obj.id, entering.reveal);
      entersUnderAfterEntering(state, lib, obj.id);
      chooseAfterEntering(state, lib, obj.id, opts.beside ?? []);
      preparedAfterEntering(state, lib, obj.id);
    }
    // CR 508.4: put onto the battlefield attacking; it was never declared, so no 'attack' event.
    if (opts.attacking && state.turn.combat) {
      const defender = defenderFor(state, lib, opts.attacking);
      if (defender !== null) state.turn.combat.attackers.push({ id: obj.id, target: clone(opts.attacking), defender, blockedBy: [], blocked: false });
    }
    const made = emit(state, 'public', { k: 'created', obj: obj.id, zone: 'battlefield', controller, ...(opts.copied ? { copied: true as const } : {}), ...(together === undefined ? {} : { with: together }) });
    together ??= made.seq;
    ids.push(obj.id);
  }
  madeTogether(state, [...opts.beside ?? [], ...ids]);
  return ids;
};

export const createStackAbility: ZonesModule['createStackAbility'] = (state, lib, init: StackAbilityInit) => {
  const source = init.source === null ? undefined : findObject(state, init.source);
  const obj = makeObject({
    id: freshId(state), kind: 'ability', owner: init.controller, controller: init.controller, zone: 'stack', timestamp: stamp(state),
  });
  // The X of the spell a "when you cast ~" or "when ~ enters" speaks of (CR 107.3k, 107.3m).
  const announced = init.bindings[ANNOUNCED_X];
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
    ...(announced && 'n' in announced ? { x: announced.n } : {}),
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
export function createSpellCopy(state: GameState, init: { values: CopiableValues; back?: CopiableValues; face: 'front' | 'back'; controller: Seat; stack: StackData }): ObjId {
  const obj = makeObject({
    id: freshId(state), kind: 'spellCopy', owner: init.controller, controller: init.controller, zone: 'stack',
    timestamp: stamp(state), controlSinceTurn: state.turn.number,
  });
  obj.copyOf = clone(init.values);
  if (init.back) obj.copyBack = clone(init.back);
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
 * used: the replacement effects these draws have had already, also when they were another player's
 * (CR 614.5, 616.1f): "instead that player skips that draw and you draw a card" hands a draw on, and
 * two of those under different controllers must not hand it back and forth. plainUsed: the same of
 * the plain ones: what made one draw into them counts for them, not for the draws after them.
 */
/** Whether a draw may be something else instead, so that the player is asked first. */
const offersInstead = (state: GameState, lib: CardLibrary, seat: Seat): boolean => revealsInstead(state, lib, seat) || untapInstead(state, lib, seat).length > 0 || dredgeable(state, lib, seat).length > 0;

function drawCards(state: GameState, lib: CardLibrary, seat: Seat, n: number, picks: readonly number[] = [], plain = 0, sure = false, used: readonly string[] = [], plainUsed: readonly string[] = used): ObjId[] {
  const drawn: ObjId[] = [];
  const player = playerOf(state, seat);
  let owed = Math.max(0, plain);
  let own = plainUsed;
  // One draw made into several: each of those may still be a permanent untapped instead (CR 616.1f).
  let several = owed > 0;
  let settled = sure;
  for (let i = 0; i < n || owed > 0;) {
    if (owed === 0) {
      if (!settled && offersInstead(state, lib, seat)) {
        askUntapInstead(state, lib, seat, n - i, 0, resumeDraw, used);
        break;
      }
      const count = drawCount(state, lib, seat, i === 0 ? picks : [], used);
      if ('ask' in count) {
        deferDraw(state, lib, seat, n - i, resumeDraw, used);
        break;
      }
      i += 1;
      if (count.by !== undefined) {
        settled = false;
        if (drawnInstead(state, lib, count.by, count.n, count.used, drawsLater(seat, n - i, 0, used), seat)) break;
        continue;
      }
      owed = count.n;
      own = count.used;
      several = owed > 1;
      if (several) settled = false;
      if (owed === 0) { settled = false; continue; }
    }
    // The first draw of the draw step made into two: the second is no longer the first one (CR 504.1).
    const taker = several ? drawEffects(state, lib, seat, own).find(takesDraw) : undefined;
    if (taker) {
      owed -= 1;
      markUsed(state, taker);
      if (drawnInstead(state, lib, taker, 1, [...own, taker.key], drawsLater(seat, n - i, owed, used, own), seat)) break;
      continue;
    }
    if (several && !settled && offersInstead(state, lib, seat)) {
      askUntapInstead(state, lib, seat, n - i, owed, resumeDraw, used, own);
      break;
    }
    settled = false;
    const library = zoneList(state, 'library', seat);
    const top = library[library.length - 1];
    if (top === undefined) {
      // CR 121.4, 704.5b: the attempt is what counts; nothing is drawn.
      // "You win the game instead" is asked now: what comes or goes later has no say in it (CR 614.4).
      if (winsOnEmptyDraw(state, lib, seat)) player.wonByDraw = true; else player.drewFromEmpty = true;
      break;
    }
    owed -= 1;
    if (state.turn.step === 'draw' && state.turn.active === seat) state.turn.drewInStep = true;
    const result = moveOne(state, lib, makeMoveRequest(top, 'hand', 'draw'), null, new Set([top]), { thenDraw: n - i, seat, plain: owed, used, ...(own.length > used.length ? { plainUsed: own } : {}) }, null);
    if (result.k === 'deferred') break;
    if (result.k === 'moved' && result.obj !== null && result.to === 'hand') {
      drawn.push(result.obj);
      // CR 702.94a: asked as it is drawn; the rest of the draw goes on once that is answered.
      if (miracleDrawn(state, lib, seat, result.obj, drawn.length - 1)) {
        offerMiracle(state, lib, seat, result.obj, n - i + owed > 0 ? drawsLater(seat, n - i, owed, used, own) : null);
        break;
      }
    }
  }
  return drawn;
}

/**
 * Another player draws in the place of the one who would have (CR 614.11), as far as they can. When
 * that stops at a question, what the first player still draws (rest) waits beneath it: true then.
 */
function drawnInstead(state: GameState, lib: CardLibrary, by: Applicable, n: number, used: readonly string[], rest: Task, whose: Seat): boolean {
  const seat = by.controller;
  const apply = by.rep.apply;
  const depth = state.agenda.length;
  const waiting = state.pending !== null;
  // Something else happens in the place of each of these draws (CR 614.6): what it draws itself is a draw this effect has had (CR 614.5).
  if (apply.k === 'instead') for (let k = 0; k < n; k++) runAtOnce(state, lib, { by: seat, source: by.source, src: by.src, steps: apply.effect.steps, bindings: { player: { player: whose } }, without: used, text: by.name + ': ' + effectText(apply.effect) });
  else if (isPlaying(state, seat)) resumeDraw(state, lib, seat, drawsAllowed(state, lib, seat, n), [], false, 0, used);
  if (state.agenda.length <= depth) return false;
  if (Number(rest.memo.left) + Number(rest.memo.plain) > 0) state.agenda.splice(waiting ? Math.max(0, depth - 1) : depth, 0, rest);
  return true;
}

/** The rest of a draw that waited for the order of the effects on it (replaceTasks.ts), with one public event for what was drawn. */
function resumeDraw(state: GameState, lib: CardLibrary, seat: Seat, n: number, picks: number[], sure = false, plain = 0, used: readonly string[] = [], plainUsed: readonly string[] = used): void {
  const more = drawCards(state, lib, seat, n, picks, plain, sure, used, plainUsed).length;
  if (more > 0) emit(state, 'public', { k: 'draw', seat, n: more });
}

export const draw: ZonesModule['draw'] = (state, lib, seat, n) => drawTogether(state, lib, seat, Math.max(0, Math.floor(n)), drawsWithout(state), []);

/** The custom task that asks which effect on all the cards an instruction has a player draw applies first, and then draws them. */
const DRAWING = 'drawing';

/**
 * All the cards one instruction has a player draw, after the effects on them as one event (CR 614.11): "that many
 * cards plus one", "instead you and that player each draw a card". Two of those in either order may give a different
 * number, or give a card to another player: the player who would draw says which comes first (CR 616.1), but is not asked
 * where more cards are plainly better for them (the owners' ruling 9b, plainlyBetter.ts). used: the effects this draw has
 * had already, also as another player's: what one of them has a player draw is not changed by the same one again
 * (CR 614.5), so two players' effects cannot hand draws to each other without end.
 */
function drawTogether(state: GameState, lib: CardLibrary, seat: Seat, n: number, used: readonly string[], picks: readonly number[]): ObjId[] {
  let count = n;
  let asked = 0;
  let left = count > 0 ? drawingEffects(state, lib, seat, used).filter((c) => c.rep.apply.k === 'eachDrawsOne' || (c.rep.apply.k === 'change' && typeof c.rep.apply.by === 'number')) : [];
  // The most cards this can take from the library: as many as all of them together make, and what each single card may become after that.
  const most = (): number => left.reduce((sum, c) => sum + (c.rep.apply.k === 'change' ? Math.max(0, Number(c.rep.apply.by)) : 0), count) * mostOfOneDraw(state, lib, seat, used);
  const applied: Applicable[] = [];
  const others: Seat[] = [];
  while (left.length > 0) {
    const shares = count > 1 ? left.filter((c) => c.rep.apply.k === 'eachDrawsOne') : [];
    const more = left.filter((c) => c.rep.apply.k === 'change');
    // Sharing first and adding then gives the most cards.
    let next = shares[0] ?? more[0];
    if (!next) break;
    if (shares.length > 1 || (shares.length > 0 && more.length > 0 && !(zoneList(state, 'library', seat).length >= most() && moreIsBetter(state, lib, seat, { k: 'draw' })))) {
      const offered = [...shares, ...more];
      const pick = picks[asked];
      if (pick === undefined) {
        const t: Task = { k: 'custom', module: 'zones', name: DRAWING, stage: 0, memo: { seat, n, used: [...used], picks: [...picks] } };
        // Beneath the task that waits for the open prompts (agenda.ts): that one must stay on top.
        if (state.pending) state.agenda.splice(Math.max(0, state.agenda.length - 1), 0, t);
        else ask(state, orderPrompt(state, { seat, options: offered.map((c) => describeEffect(c) + ' (' + count + ' cards you would draw)') }), { ...t, stage: 1 });
        return [];
      }
      asked += 1;
      next = offered[pick] ?? next;
    }
    applied.push(next);
    left = left.filter((c) => c !== next);
    if (next.rep.apply.k === 'change') count += Number(next.rep.apply.by);
    else { count = 1; others.push(next.controller); }
  }
  for (const c of applied) markUsed(state, c);
  // CR 614.5: what one of these draws becomes instead is not changed by them again.
  const had = [...used, ...applied.map((c) => c.key)];
  const drawn = drawCards(state, lib, seat, count, [], 0, false, had);
  // One public event: everyone knows how many cards were drawn, only the owner which (CR 121.1).
  emit(state, 'public', { k: 'draw', seat, n: drawn.length });
  for (const other of others) if (isPlaying(state, other)) drawTogether(state, lib, other, 1, had, []);
  return drawn;
}

function runDrawing(state: GameState, lib: CardLibrary, t: Task): void {
  const picks = Array.isArray(t.memo.picks) ? (t.memo.picks as Json[]).filter((x): x is number => typeof x === 'number') : [];
  const answer = t.stage >= 1 && state.pending ? takeAnswers(state).answers[0] : undefined;
  if (answer?.k === 'replacement') picks.push(answer.choice);
  const seat = Number(t.memo.seat);
  if (isPlaying(state, seat)) drawTogether(state, lib, seat, Number(t.memo.n), keysOf(t.memo.used), picks);
}

/** The custom task that shuffles the library of memo.seat, once a move into it is settled (CR 701.24a). */
export const SHUFFLE = 'shuffle';

/** Shuffles a library as soon as what is being done now is done, once however many cards went into it (CR 701.24e). */
function shuffleLater(state: GameState, seat: Seat): void {
  if (state.agenda.some((t) => t.k === 'custom' && t.module === 'zones' && t.name === SHUFFLE && t.memo.seat === seat)) return;
  const t: Task = { k: 'custom', module: 'zones', name: SHUFFLE, stage: 0, memo: { seat } };
  // Beneath the task that waits for the open prompts (agenda.ts): that one must stay on top.
  if (state.pending) state.agenda.splice(Math.max(0, state.agenda.length - 1), 0, t);
  else state.agenda.push(t);
}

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

const keysOf = (x: Json | undefined): string[] => (Array.isArray(x) ? (x as Json[]).filter((k): k is string => typeof k === 'string') : []);

function memoOf(t: Task): MoveMemo | null {
  const n: Json | undefined = t.memo.thenDraw;
  const seat: Json | undefined = t.memo.seat;
  const plain: Json | undefined = t.memo.plain;
  const used = keysOf(t.memo.used);
  const plainUsed = t.memo.plainUsed === undefined ? used : keysOf(t.memo.plainUsed);
  return typeof n === 'number' && typeof seat === 'number' ? { thenDraw: n, seat, ...(typeof plain === 'number' ? { plain } : {}), ...(used.length > 0 ? { used } : {}), ...(plainUsed.length > used.length ? { plainUsed } : {}) } : null;
}

/**
 * Runs a deferred move (CR 903.9b). Stage 0: it was queued while other prompts waited, so ask
 * now (or move, if the choice no longer applies). Stage 1: take the answer and move, to the
 * command zone if the owner said yes. Draws the move interrupted then go on.
 */
export const runTask: ZonesModule['runTask'] = (state, lib, t) => {
  if (isReplaceTask(t as Task)) return runReplaceTask(state, lib, t as Task, resumeDraw);
  if ((t as Task).k === 'custom' && (t as Task & { name?: string }).name === 'enterCopy') return runEnterCopy(state, lib, t as Task, (obj, stack, more, beside) => enterAsItIs(state, lib, obj, stack, more, beside));
  if ((t as Task).k === 'custom' && (t as Task & { name?: string }).name === 'enterChoice') return runEnterChoice(state, lib, t as Task);
  if ((t as Task).k === 'custom' && (t as Task & { name?: string }).name === AT_ONCE) return runAtOnceTask(state, lib, t as Task);
  if ((t as Task).k === 'custom' && (t as Task & { name?: string }).name === ENTER_REVEAL) return runEnterReveal(state, lib, t as Task);
  if ((t as Task).k === 'custom' && (t as Task & { name?: string }).name === ENTERS_UNDER) return runEntersUnder(state, lib, t as Task);
  if ((t as Task).k === 'custom' && (t as Task & { name?: string }).name === PROTECTOR) return runProtector(state, lib, t as Task);
  if ((t as Task).k === 'custom') {
    const name = (t as Task & { name?: string }).name;
    if (name === DRAWING) return runDrawing(state, lib, t as Task);
    if (name === ARRANGE) return runArrange(state, t as Task);
    if (name === PILE_ORDER) return runPileOrder(state, lib, t as Task);
    if (name === TRIBUTE) return runTribute(state, lib, t as Task);
    if (name === MIRACLE) return runMiracle(state, lib, t as Task);
    if (name === SHUFFLE) { if (typeof t.memo.seat === 'number') shuffleLibrary(state, lib, t.memo.seat); return; }
    return name === 'riot' ? runRiot(state, lib, t as Task) : name === 'readAhead' ? runReadAhead(state, lib, t as Task) : name === 'devour' ? runDevour(state, lib, t as Task) : runLoyalty(state, lib, t as Task);
  }
  const memo = memoOf(t);
  let req = t.req;
  if (t.stage >= 1 && t.memo.q === 'order') {
    // CR 616.1: the controller's answer about which replacement effect applies first.
    const answer = takeAnswer(state, 'replacement');
    req = { ...req, replPicks: [...(req.replPicks ?? []), answer.choice] };
  } else if (t.stage >= 1 && t.memo.q === 'price') {
    const paid = takePrice(state, lib, req, typeof t.memo.payer === 'number' ? t.memo.payer : 0, t as Task);
    if (paid === null) return;
    req = paid;
  } else if (t.stage >= 1) {
    const answer = takeAnswer(state, 'commanderToCommand');
    req = answer.move
      ? { ...req, asked: req.to, to: 'command', cause: 'commander', commanderChoiceMade: true }
      : { ...req, commanderChoiceMade: true };
  }
  const result = moveOne(state, lib, req, null, new Set([req.obj]), memo, null);
  // A land that was played and had to be paid for first (casting.ts putPlayedLand).
  if (((t.stage >= 1 && t.memo.q === 'price') || t.memo.q === 'paid') && req.cause === 'play' && result.k === 'moved' && result.obj !== null) emit(state, 'public', { k: 'landPlayed', obj: result.obj, seat: typeof t.memo.payer === 'number' ? t.memo.payer : 0 });
  // Only a move that interrupted a draw has more to do (its memo says whose draw it was).
  if (result.k === 'deferred' || !memo) return;
  const seat = memo.seat;
  // The rest of an interrupted draw (CR 121.2), and one public event for what was drawn.
  const drewThis = result.k === 'moved' && result.to === 'hand' && req.cause === 'draw' ? 1 : 0;
  if (drewThis > 0 && result.k === 'moved' && result.obj !== null && miracleDrawn(state, lib, seat, result.obj, 0)) {
    const plain = memo.plain ?? 0;
    offerMiracle(state, lib, seat, result.obj, memo.thenDraw + plain > 0 ? drawsLater(seat, memo.thenDraw, plain, memo.used ?? [], memo.plainUsed ?? memo.used ?? []) : null);
    emit(state, 'public', { k: 'draw', seat, n: 1 });
    return;
  }
  // A player who left meanwhile draws nothing more (CR 800.4a).
  const more = playerOf(state, seat).status === 'playing' ? drawCards(state, lib, seat, memo.thenDraw, [], memo.plain ?? 0, false, memo.used ?? [], memo.plainUsed ?? memo.used ?? []).length : 0;
  if (drewThis + more > 0) emit(state, 'public', { k: 'draw', seat, n: drewThis + more });
};
