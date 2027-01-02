// What the instructions of a resolving effect really did, for text that says "this way" (CR 608.2c,
// 609.3): "for each creature sacrificed this way", "if an artifact was destroyed this way", "life
// equal to the life gained this way". Executors write here what happened, never what was asked:
// an indestructible permanent was not destroyed (CR 702.12b), a spell that can't be countered was
// not countered (CR 101.2), a commander its owner put into the command zone was not returned to a
// hand (CR 903.9b), a token that left the battlefield was sacrificed but is no card anywhere
// (CR 111.8). The record is plain JSON in the resolution's memo (Memo.res).
import { withOthers } from '../merged.js';
import { wholeHand } from '../ir.js';
import { goesTo } from '../castWays.js';
import { chars } from '../characteristics.js';
import { clone } from '../clone.js';
import type { ObjectFilter, ResultAmount, ResultOf, StepIR } from '../ir.js';
import { matchBody } from '../layers.js';
import type { CardKey, Derived, MoveRequest, ObjId, Seat, Target, ZoneName } from '../state.js';
import { findObject, getObject, makeMoveRequest, tally, turnLog } from '../state.js';
import { forEach } from '../swarm.js';
import * as zones from '../zones.js';
import type { Run } from './context.js';
import { THOSE, asItEnters, filterEnv, momentOf, players, spokenOf } from './context.js';
import { syncTurnLog } from '../triggers.js';

/** The kinds an executor records; 'died' is worked out from them (CR 700.4). */
export type Recorded = Exclude<ResultOf, 'died'>;

const DONE_AS: Partial<Record<StepIR['op'], ResultOf>> = { discard: 'discarded', sacrifice: 'sacrificed', playerSacrifices: 'sacrificed', behold: 'beheld' };
/** What an optional instruction must really have done to something for "if you do" to hold (CR 118.12, 608.2c); nothing for one that is done once it is chosen. */
export const doneAs = (s: StepIR | undefined): ResultOf | undefined => (s === undefined || wholeHand(s) ? undefined
  // "You may put a land card from your hand onto the battlefield. If you do, draw a card": nothing when there was none to put.
  : s.op === 'move' ? (s.to === 'battlefield' ? 'entered' : undefined) : DONE_AS[s.op]);

/** One object an instruction did something to. */
export interface ResultItem {
  of: Recorded;
  /** The id it had before, and what it was then (CR 608.2h, 608.2i). */
  was: ObjId;
  lki: Derived;
  /** The object it became (CR 400.7), null when it stopped existing; and the zone it really went to. */
  now: ObjId | null;
  to: ZoneName | null;
  /** A commander whose owner is still choosing where it goes (CR 903.9b): its card, looked up when asked. */
  card?: CardKey | null;
  /** Which instruction did it (ResultLog.ran). */
  at: number;
}

export interface ResultLog {
  /**
   * "This way" speaks of the latest instruction of its kind (CR 608.2c): each instruction that
   * does such a thing takes the next number, and ran has the number of the latest for each kind,
   * also when it did the thing to nothing.
   */
  seq: number;
  ran: Record<string, number>;
  objs: ResultItem[];
  lifeGained: number;
  lifeLost: number;
  countersRemoved: number;
  countersPut?: number;
  /** How many cards each player had drawn this turn as the instruction to draw began. */
  drawnBefore?: number[];
  /** Damage really dealt (CR 120.3), with the part beyond lethal damage or loyalty (CR 120.10). */
  damage: { to: Target; n: number; excess: number; creature?: true; /** How many the permanent stood for (swarm.ts): each was dealt that much. */ many?: number }[];
}

export function resultLog(run: Run): ResultLog {
  return (run.memo.res ??= { seq: 0, ran: {}, objs: [], lifeGained: 0, lifeLost: 0, countersRemoved: 0, damage: [] });
}

/**
 * An instruction that does things of these kinds starts doing them now: what an earlier one did
 * is no longer "this way" (amounts start again at nothing).
 */
export function began(run: Run, ...kinds: (Recorded | ResultAmount)[]): void {
  const log = resultLog(run);
  log.seq += 1;
  for (const k of kinds) {
    // Each of several players in their turn (inTurn.ts): one drawing after the other is one "this way".
    const sameTurns = run.memo.turnsFrom !== undefined && (log.ran[k] ?? -1) > run.memo.turnsFrom;
    log.ran[k] = log.seq;
    if (k === 'destroyed' || k === 'sacrificed') log.ran.died = log.seq;
    if (k === 'lifeGained') log.lifeGained = 0;
    if (k === 'lifeLost') log.lifeLost = 0;
    if (k === 'countersRemoved') log.countersRemoved = 0;
    if (k === 'countersPut') log.countersPut = 0;
    if (k === 'drew') syncTurnLog(run.state, run.lib);
    if (k === 'drew' && !sameTurns) log.drawnBefore = [...(turnLog(run.state).cardsDrawn ?? [])];
    if (k === 'damage') log.damage = [];
  }
}

/** Notes something done to an object that stays where it is (tapped, untapped); began comes first. */
export function noteHere(run: Run, of: Recorded, id: ObjId): void {
  const log = resultLog(run);
  if (of === 'cast') { log.objs.push({ of, was: id, lki: clone(chars(run.state, run.lib, id)), now: id, to: 'stack', at: log.seq }); return; }
  log.objs.push({ of, was: id, lki: clone(chars(run.state, run.lib, id)), now: id, to: of === 'beheld' || of === 'revealed' ? getObject(run.state, id).zone : 'battlefield', at: log.seq });
}

/** Notes an object taken off the stack by a counterspell (CR 701.6a); now: the card it became, if it is one. */
export function noteCountered(run: Run, was: ObjId, lki: Derived, card: CardKey | null): void {
  const now = card === null ? null : run.state.cards[card]?.obj ?? null;
  const o = now === null ? undefined : findObject(run.state, now);
  const log = resultLog(run);
  log.objs.push({ of: 'countered', was, lki, now: o ? o.id : null, to: o ? o.zone : null, at: log.seq });
}

/**
 * Moves objects at the same time (CR 608.2c) like moveAll, and notes each one that really moved
 * as of. Returns the new ids of those that arrived somewhere.
 */
export function moveNoted(run: Run, of: Recorded, ids: readonly ObjId[], to: ZoneName, cause: MoveRequest['cause'], over: Partial<MoveRequest> = {}, own: (id: ObjId) => Partial<MoveRequest> = () => ({})): ObjId[] {
  const { state, lib } = run;
  // Whose spell or ability caused it is known to all (CR 701.9a).
  if (cause === 'discard') over = { by: run.you, ...over };
  began(run, of);
  const there = ids.filter((id) => findObject(state, id) !== undefined);
  if (there.length === 0) return [];
  const before = there.map((id) => ({ lki: clone(chars(state, lib, id)), card: findObject(state, id)?.card ?? null }));
  // "Put your commander into your hand from the command zone": to have it stay there is no choice worth asking about, and its owner's standing "yes" must not undo the effect (CR 903.9b).
  const home = (id: ObjId): Partial<MoveRequest> => (findObject(state, id)?.zone === 'command' ? { commanderChoiceMade: true } : {});
  const results = zones.moveObjects(state, lib, there.map((id) => { const goes = goesTo(state, lib, id, to); return makeMoveRequest(id, goes, cause, { ...home(id), ...(goes === to ? { ...over, ...own(id) } : {}), ...asItEnters(run) }); }), momentOf(run, of + to));
  const log = resultLog(run);
  const arrived: ObjId[] = [];
  results.forEach((r, i) => {
    const b = before[i];
    const was = there[i];
    if (!b || was === undefined) return;
    if (r.k === 'moved') {
      for (const p of r.parts ?? [{ was, lki: b.lki, obj: r.obj, to: r.to }]) log.objs.push({ of, was: p.was, lki: p.lki, now: p.obj, to: p.to, at: log.seq });
      if (r.obj !== null) arrived.push(r.obj, ...(r.also ?? []));
    } else if (r.k === 'deferred') log.objs.push({ of, was, lki: b.lki, now: null, to: null, card: b.card, at: log.seq });
  });
  return arrived;
}

/**
 * The tokens the latest instruction moved, by the ids they had: they exist no more (CR 111.7), but
 * "its controller" and "its power" still speak of them, as they last were (CR 608.2h).
 */
export function vanished(run: Run): ObjId[] {
  const log = resultLog(run);
  return log.objs.filter((x) => x.at === log.seq && x.now === null && x.card === undefined).map((x) => x.was);
}

/**
 * "Discard a card or sacrifice a permanent", done by several players at once: one instruction, and what
 * "put into a graveyard this way" says of cards is said of all of it but the tokens (CR 111.8, 608.2c).
 */
export function moveGivenUp(run: Run, discarded: readonly ObjId[], sacrificed: readonly ObjId[]): ObjId[] {
  const { state, lib } = run;
  began(run, 'discarded', 'sacrificed');
  const all = [...discarded, ...sacrificed];
  const before = all.map((id) => ({ lki: clone(chars(state, lib, id)), card: findObject(state, id)?.card ?? null }));
  const log = resultLog(run);
  const arrived: ObjId[] = [];
  zones.moveObjects(state, lib, all.map((id, i) => makeMoveRequest(id, 'graveyard', i < discarded.length ? 'discard' : 'sacrifice', i < discarded.length ? { by: run.you } : {}))).forEach((r, i) => {
    const b = before[i];
    if (!b) return;
    const item = { of: i < discarded.length ? 'discarded' as const : 'sacrificed' as const, was: all[i] as ObjId, lki: b.lki, at: log.seq };
    if (r.k === 'moved') {
      log.objs.push({ ...item, now: r.obj, to: b.lki.kind === 'token' ? null : r.to });
      if (r.obj !== null) arrived.push(r.obj);
    } else if (r.k === 'deferred') log.objs.push({ ...item, now: null, to: null, card: b.card });
  });
  return arrived;
}

/** Where an instruction of each kind must have put the object for the word to be true; null: anywhere (a replaced move still was one, CR 614.6). */
const MUST_ARRIVE: Readonly<Record<Recorded, ZoneName | null>> = {
  destroyed: null, sacrificed: null, discarded: null, countered: null, milled: null, exiled: 'exile', returned: 'hand', tapped: null, untapped: null, goaded: null, cast: null, beheld: null, revealed: null, gotCounter: null, becameCreature: null, tucked: null, buried: 'graveyard', entered: 'battlefield',
};

/** An item as it is now: a commander that was waiting for its owner is where its card is. */
function settled(run: Run, item: ResultItem): ResultItem {
  if (item.to !== null || item.card === undefined || item.card === null) return item;
  const id = run.state.cards[item.card]?.obj ?? null;
  const o = id === null ? undefined : findObject(run.state, id);
  return o ? { ...item, now: o.id, to: o.zone } : item;
}

/**
 * The objects an earlier instruction did of to, that fit filter as they were (CR 608.2i). null
 * when the game cannot tell: a cost paid too long ago for the log to remember. was: only what it was
 * is asked ("if it was an artifact"), so a commander that went to the command zone instead counts (CR 903.9b).
 */
export function resultItems(run: Run, of: ResultOf, filter?: ObjectFilter, paid?: true, was?: true): ResultItem[] | null {
  let items: ResultItem[];
  if (paid && of === 'revealed') items = (run.st.paid.revealed ?? []).map((lki) => ({ of, was: lki.id, lki, now: lki.id, to: 'hand' as const, at: 0 }));
  else if (paid) {
    const ids = of === 'discarded' ? run.st.paid.discarded : of === 'sacrificed' ? run.st.paid.sacrificed : of === 'exiled' ? run.st.paid.exiled : of === 'beheld' ? run.st.paid.beheld ?? [] : of === 'tapped' ? run.st.paid.tapped : null;
    if (ids === null) return null;
    items = [];
    for (const id of ids) {
      // What was beheld has not moved for it: as it is, or as it last was (CR 608.2h).
      const still = of === 'beheld' || of === 'tapped' ? findObject(run.state, id) : undefined;
      if (still) { items.push({ of: of as Recorded, was: id, lki: clone(chars(run.state, run.lib, id)), now: id, to: still.zone, at: 0 }); continue; }
      // The zone change of the payment, with what the object was (CR 603.10): the events remember it.
      const ev = run.state.events.find((e) => e.e.k === 'zone' && e.e.old === id);
      if (!ev || ev.e.k !== 'zone') return null;
      items.push({ of: of as Recorded, was: id, lki: ev.e.lki, now: ev.e.new, to: ev.e.to, at: 0 });
    }
  } else {
    // Only what the latest instruction of that kind did.
    const latest = run.memo.res?.ran[of] ?? -1;
    const all = (run.memo.res?.objs ?? []).filter((x) => x.at === latest).map((x) => settled(run, x));
    // CR 700.4: died is "was put into a graveyard from the battlefield"; zone: not what was discarded by the same instruction.
    items = of === 'died' ? all.filter((x) => (x.of === 'destroyed' || x.of === 'sacrificed' || (x.of === 'discarded' && filter?.zone !== 'battlefield')) && x.to === 'graveyard')
      : all.filter((x) => x.of === of && (was === true || MUST_ARRIVE[x.of] === null || x.to === MUST_ARRIVE[x.of]));
    // A commander whose owner has not answered yet: nobody knows where it went.
    if (!was && all.some((x) => x.to === null && x.card !== undefined && x.card !== null && (of === 'died' || x.of === of) && (of === 'died' || MUST_ARRIVE[x.of] !== null))) return null;
  }
  if (!filter) return items;
  // "Creatures they controlled that were exiled this way": whose "they" are is known now.
  const seen = spokenOf(run, filter);
  if (seen === null) return null;
  const { zone: _z, ...f } = seen.filter;
  // "Another": the source may be among them and gone by now, so it is told by what it was (CR 608.2h).
  return items.filter((x) => (seen.seat === undefined || x.lki.controller === seen.seat) && matchBody(run.state, f, x.lki, run.you, run.self ?? run.st.source, filterEnv(run)));
}

/** A number an earlier instruction caused; null when the game cannot tell. */
export function resultAmount(run: Run, q: { result: ResultOf | ResultAmount; filter?: ObjectFilter; paid?: true; theirs?: true; by?: 'power' | 'toughness' | 'manaValue'; greatest?: true; inYard?: true | 'yours' | 'theirs'; types?: true; mostOfOne?: true }): number | null {
  const log = run.memo.res;
  switch (q.result) {
    case 'lifeGained': return log?.lifeGained ?? 0;
    case 'lifeLost': return log?.lifeLost ?? 0;
    case 'countersRemoved': return log?.countersRemoved ?? 0;
    case 'countersPut': return log?.countersPut ?? 0;
    // Who really drew (CR 121.1): a draw that was replaced by something else is none.
    case 'drew':
      // No instruction to draw was carried out: nobody drew this way, whatever they drew before.
      if (log?.ran.drew === undefined) return 0;
      syncTurnLog(run.state, run.lib);
      return run.state.players.filter((_p, s) => (q.filter?.controller !== 'opponent' || s !== run.you) && (q.filter?.controller !== 'you' || s === run.you) && (turnLog(run.state).cardsDrawn?.[s] ?? 0) > (log?.drawnBefore?.[s] ?? 0)).length;
    case 'drawn':
      if (log?.ran.drew === undefined) return 0;
      syncTurnLog(run.state, run.lib);
      return run.state.players.reduce((n, _p, s) => ((q.filter?.controller === 'thatPlayer' && !players(run, 'thatPlayer').includes(s)) || (q.filter?.controller === 'you' && s !== run.you) ? n : n + Math.max(0, (turnLog(run.state).cardsDrawn?.[s] ?? 0) - (log?.drawnBefore?.[s] ?? 0))), 0);
    case 'damage': return (log?.damage ?? []).reduce((a, d) => a + forEach(d.n, d), 0);
    case 'excess': return (log?.damage ?? []).filter((d) => !q.theirs || ('obj' in d.to && d.creature === true && findObject(run.state, d.to.obj) !== undefined && chars(run.state, run.lib, d.to.obj).controller !== run.you)).reduce((a, d) => a + forEach(d.excess, d), 0);
    // "For each creature dealt damage this way": what was a creature as it was dealt it (CR 608.2h).
    case 'damaged': return tally([...new Map((log?.damage ?? []).flatMap((d) => ('obj' in d.to && d.n > 0 && d.creature ? [[d.to.obj, d] as const] : []))).values()]);
    default: {
      const found = resultItems(run, q.result, q.filter, q.paid);
      const items = q.inYard ? found?.filter((x) => { const o = x.now === null ? undefined : findObject(run.state, x.now); return o?.zone === 'graveyard' && (q.inYard !== 'yours' || o.owner === run.you); }) ?? null : found;
      const { by: stat } = q;
      if (items !== null && q.types) return new Set(items.flatMap((x) => x.lki.types)).size;
      if (items !== null && q.mostOfOne) return Math.max(0, ...run.state.players.map((_p, s) => tally(items.filter((x) => x.lki.controller === s).map((x) => x.lki))));
      // One item may be a swarm: it was done to as many as that stood for (swarm.ts).
      if (items === null || stat === undefined) return items === null ? null : tally(items.map((x) => x.lki));
      return q.greatest ? Math.max(0, ...items.map((x) => x.lki[stat] ?? 0)) : items.reduce((a, x) => a + forEach(x.lki[stat] ?? 0, x.lki), 0);
    }
  }
}

/** The most damage one of those players was dealt by the instruction before (CR 120.3). */
export function mostDealtTo(run: Run, seats: readonly Seat[]): number {
  const by = new Map<Seat, number>();
  for (const d of run.memo.res?.damage ?? []) if ('player' in d.to) by.set(d.to.player, (by.get(d.to.player) ?? 0) + d.n);
  return seats.reduce((a, s) => Math.max(a, by.get(s) ?? 0), 0);
}

/** The objects those things are now, still in the zone the instruction put them into (CR 400.7). */
export function resultObjects(run: Run, of: ResultOf, filter?: ObjectFilter, yours?: true | 'not', card?: true): ObjId[] {
  const out: ObjId[] = [];
  // A delayed trigger that was handed the cards its effect exiled (flow.ts delayed), and exiled none itself: those still there.
  if (of === 'exiled' && run.memo.res?.ran.exiled === undefined) {
    const handed = Object.entries(run.st.bindings).flatMap(([name, b]) => (THOSE.test(name) && 'obj' in b && findObject(run.state, b.obj)?.zone === 'exile' ? [b.obj] : []));
    if (handed.length > 0) return handed.filter((id) => (filter === undefined || matchBody(run.state, filter, chars(run.state, run.lib, id), run.you, run.self, filterEnv(run))) && (yours === undefined || (findObject(run.state, id)?.owner === run.you) === (yours === true)));
  }
  // "A creature card put into a graveyard this way": a land that was a creature for a while is none there.
  const items = resultItems(run, of, card ? undefined : filter) ?? [];
  for (const x of items) {
    for (const id of x.now === null ? [] : withOthers(run.state, [x.now])) {
      const o = findObject(run.state, id);
      // (Each card of a permanent that several stood for is judged by itself.)
      if (o && card && filter && !matchBody(run.state, filter, chars(run.state, run.lib, id), run.you, run.self, filterEnv(run))) continue;
      if (!o || o.zone !== x.to || (yours !== undefined && (o.owner === run.you) !== (yours === true))) continue;
      if (!out.includes(o.id)) out.push(o.id);
    }
  }
  return out;
}

/** The permanents the damage instruction really dealt damage to, by the ids they have on the battlefield. */
export function damagedObjects(run: Run, creature?: true): ObjId[] {
  return [...new Set((run.memo.res?.damage ?? []).flatMap((d) => ('obj' in d.to && d.n > 0 && (!creature || d.creature) ? [d.to.obj] : [])))];
}

/** "If a Dinosaur is dealt damage this way": whether one of those is such a permanent; it is still there, for nothing has been destroyed yet (CR 704.3). */
export function dealtLike(run: Run, filter?: ObjectFilter): boolean {
  return damagedObjects(run).some((id) => findObject(run.state, id) !== undefined && (filter === undefined || matchBody(run.state, filter, chars(run.state, run.lib, id), run.you, run.self, filterEnv(run))));
}

/** Notes the cards an instruction left for those that follow (Ref aside, effects/aside.ts); hits: the ones it was looking for. */
export function setAside(run: Run, ids: readonly ObjId[], hits: readonly ObjId[] = []): void {
  run.memo.aside = [...ids];
  run.memo.hits = [...hits];
}
