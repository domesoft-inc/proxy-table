// Shared helpers for the engine's tests: driving a game through the public API, and small
// builders that put a state into a shape a unit test needs. Everything here runs against the
// real modules; there are no stand-ins.
import { parseManaCost } from '@proxytable/shared';
import type { Action } from '../actions.js';
import { validateAnswer } from '../answers.js';
import { chars } from '../characteristics.js';
import { clone } from '../clone.js';
import type { ApplyResult } from '../contracts.js';
import { apply, defaultAnswer, waitingOn } from '../engine.js';
import type { GameEvent } from '../events.js';
import type { AbilityIR, CostIR, KeywordId } from '../ir.js';
import { keywordAbility } from '../ir.js';
import type { CardLibrary } from '../library.js';
import { getDef } from '../library.js';
import { isAnswerShape } from '../prompts.js';
import { newId, newObjId } from '../rng.js';
import type { GameState, ObjId, Seat, StackData, StopPrefs } from '../state.js';
import { defaultStops, getObject, halfCast, invariants, makeObject, makeStackData, stamp, STEPS, zoneList } from '../state.js';
import type { Scenario, ScenarioOptions } from './scenario.js';
import { scenario } from './scenario.js';

export interface Table { state: GameState; lib: CardLibrary }
export type Applied = Extract<ApplyResult, { ok: true }>;

/** Applies actions to table.state through engine.apply, checking the invariants after every one. */
export function driver(table: Table) {
  const check = (state: GameState): void => {
    // After an action nothing on the stack is half cast, besides what is being cast (state.halfCast).
    const bad = [...invariants(state, table.lib), ...halfCast(state).map((id) => 'stack object ' + id + ' is half cast, but it is not being cast')];
    if (bad.length > 0) throw new Error('state invariants broken:\n  ' + bad.join('\n  '));
  };
  const d = {
    /** Applies an action that must be accepted; table.state becomes the new state. */
    act(seat: Seat, action: Action): Applied {
      const r = apply(table.state, table.lib, seat, action, table.state.v);
      if (!r.ok) throw new Error('seat ' + seat + ' ' + action.t + ' was refused: ' + r.reason);
      check(r.state);
      table.state = r.state;
      return r;
    },
    /** Applies an action that must be refused, and returns the reason. */
    refuse(seat: Seat, action: Action): string {
      const r = apply(table.state, table.lib, seat, action, table.state.v);
      if (r.ok) throw new Error('seat ' + seat + ' ' + action.t + ' was accepted');
      return r.reason;
    },
    pass(seat: Seat): Applied {
      return d.act(seat, { t: 'pass' });
    },
    /** Answers the seat's open prompt with its default. */
    answerDefault(seat: Seat): Applied {
      const action = defaultAnswer(table.state, table.lib, seat);
      if (!action || action.t !== 'answer') throw new Error('seat ' + seat + ' has no prompt to answer');
      return d.act(seat, action);
    },
    /** Whoever holds priority passes, until nobody holds it or done() holds. Prompts stop it. */
    passAll(done: (state: GameState) => boolean = () => false, max = 200): GameEvent[] {
      const events: GameEvent[] = [];
      for (let i = 0; i < max && !done(table.state); i++) {
        const holder = table.state.turn.priority;
        if (holder === null || table.state.pending !== null || table.state.stage !== 'playing') break;
        events.push(...d.pass(holder).events);
      }
      return events;
    },
    /**
     * The "all defaults" policy: whoever the game waits for takes their default, until done()
     * holds or max actions were taken. Returns the events of every action.
     */
    run(done: (state: GameState) => boolean, max = 2000): GameEvent[] {
      const events: GameEvent[] = [];
      for (let i = 0; i < max && !done(table.state); i++) {
        const waiting = waitingOn(table.state)[0];
        if (!waiting) break;
        const action = defaultAnswer(table.state, table.lib, waiting.seat);
        if (!action) throw new Error('the game waits for seat ' + waiting.seat + ' (' + waiting.what + ') but has no default for it');
        events.push(...d.act(waiting.seat, action).events);
      }
      return events;
    },
  };
  return d;
}

/** The object a card or token became, by following 'zone' events from its old id. */
export function follow(events: readonly GameEvent[], id: ObjId): ObjId | null {
  let now: ObjId | null = id;
  for (const ev of events) {
    if (ev.e.k === 'zone' && ev.e.old === now) now = ev.e.new;
  }
  return now;
}

/** Stops in every step of every turn, so that a test passes priority by hand, one pass at a time. */
export function stopEverywhere(): StopPrefs {
  return { ...defaultStops(), own: [...STEPS], opponents: [...STEPS] };
}

/** Gives every seat stopEverywhere() directly in the state (a scenario state is the test's to edit). */
export function everyoneStopsEverywhere(state: GameState): void {
  for (const p of state.players) p.stops = stopEverywhere();
}

/** Never stops anywhere: the seat passes whenever it may. */
export function stopNowhere(): StopPrefs {
  return { ...defaultStops(), own: [], opponents: [], onOpponentStack: false, whenAttacked: false };
}

/** The printed name of a card or token object, for assertions. */
export function nameOf(state: GameState, lib: CardLibrary, id: ObjId): string {
  const obj = getObject(state, id);
  return obj.card === null ? (obj.tokenDef?.values.name ?? '') : getDef(lib, (state.cards[obj.card] as { def: string }).def).name;
}

/** Throws unless every waiting prompt's default answer is well formed and legal (answers.validateAnswer). */
export function expectDefaultsValid(state: GameState, lib: CardLibrary): void {
  const group = state.pending;
  if (!group) throw new Error('no prompts are waiting');
  for (const p of group.prompts) {
    if (!isAnswerShape(p.body, p.default)) throw new Error('default of ' + p.body.k + ' has the wrong shape');
    const why = validateAnswer(state, lib, p, p.default);
    if (why !== null) throw new Error('default of ' + p.body.k + ' is illegal: ' + why);
  }
}

/** A cost from mana text: costOf('{1}{G}'); parts are added by the caller. */
export function costOf(mana: string, parts: CostIR['parts'] = [], flags: { tap?: true; untap?: true } = {}): CostIR {
  const symbols = parseManaCost(mana);
  if (symbols === null) throw new Error('costOf: cannot read ' + mana);
  return { mana: symbols, parts, ...flags };
}

/**
 * Puts a card on the stack as a spell by hand, the way casting.ts would at CR 601.2a, for unit
 * tests of payment that need a stack object to pay for without running a whole cast.
 */
export function putOnStack(state: GameState, id: ObjId, init: Partial<StackData> = {}): void {
  const obj = getObject(state, id);
  const list = zoneList(state, obj.zone, obj.owner);
  list.splice(list.indexOf(id), 1);
  obj.zone = 'stack';
  obj.timestamp = stamp(state);
  state.zones.stack.push(id);
  obj.stack = makeStackData({ kind: 'spell', text: '', confidence: 'understood', castFrom: 'hand', ...init });
}

/** An activated ability of source on the stack, as casting.ts would put it there (CR 602.2a). */
export function putAbilityOnStack(state: GameState, lib: CardLibrary, source: ObjId, ability: AbilityIR, init: Partial<StackData> = {}): ObjId {
  const id = newObjId(state);
  const src = getObject(state, source);
  const obj = makeObject({ id, kind: 'ability', owner: src.controller, zone: 'stack', timestamp: stamp(state) });
  obj.controller = src.controller;
  obj.stack = makeStackData({
    kind: 'activated', source, sourceLki: clone(chars(state, lib, source)), ability: clone(ability),
    abilityIndex: 0, text: 'ability', confidence: 'understood', ...init,
  });
  state.objects[id] = obj;
  state.zones.stack.push(id);
  return id;
}

/** Changes a permanent's keywords for the rest of the game with layer-6 effects, the way a resolved effect would. */
export function setKeywords(state: GameState, id: ObjId, keywords: readonly KeywordId[]): void {
  const effect = (modify: GameState['effects'][number]['modify']): void => {
    state.effects.push({
      id: newId(state, 'e', (x) => state.effects.some((e) => e.id === x)), layer: '6', timestamp: stamp(state), source: null,
      controller: getObject(state, id).controller, affected: { locked: [id] }, modify, cda: false, duration: 'permanent',
      createdTurn: state.turn.number, origin: 'resolved',
    });
  };
  effect({ k: 'removeAbilities', which: 'all' });
  effect({ k: 'addAbilities', abilities: keywords.map((kw) => keywordAbility(kw)) });
}

/** Sets a permanent's power and toughness for the rest of the game with a layer-7b effect. */
export function setPT(state: GameState, id: ObjId, power: number, toughness: number): void {
  state.effects.push({
    id: newId(state, 'e', (x) => state.effects.some((e) => e.id === x)), layer: '7b', timestamp: stamp(state), source: null,
    controller: getObject(state, id).controller, affected: { locked: [id] }, modify: { k: 'setPT', power, toughness }, cda: false,
    duration: 'permanent', createdTurn: state.turn.number, origin: 'resolved',
  });
}

/** A scenario and its driver, with no mana floating; every seat stops everywhere unless told not to. */
export function bareTable(opts: ScenarioOptions = {}, stopAll = true): { sc: Scenario; d: ReturnType<typeof driver> } {
  const sc = scenario(opts);
  if (stopAll) everyoneStopsEverywhere(sc.state);
  return { sc, d: driver(sc) };
}

/** Everybody passes once, in priority order; returns the events of the last pass. */
export function passAround(t: ReturnType<typeof bareTable>): GameEvent[] {
  let events: GameEvent[] = [];
  const n = t.sc.state.players.filter((p) => p.status === 'playing').length;
  for (let i = 0; i < n; i++) events = t.d.pass(t.sc.state.turn.priority as Seat).events;
  return events;
}

/** A player has lost, without anything of it being carried out. */
export const markLost = (state: GameState, seat: Seat): void => {
  Object.assign(state.players[seat] as object, { status: 'lost', lossReason: 'life' });
};

/** Where two lists of messages first differ, in a few words, or null when they are the same to the last byte. */
export function difference(a: readonly string[], b: readonly string[]): string | null {
  const n = a.length === b.length && a.every((x, i) => x === b[i]) ? -1 : Math.max(0, a.findIndex((x, i) => x !== b[i]));
  if (n < 0) return null;
  const [x, y] = [a[n] ?? '(nothing more)', b[n] ?? '(nothing more)'];
  let at = 0;
  while (at < x.length && x[at] === y[at]) at += 1;
  return 'message ' + n + ': ' + x.slice(Math.max(0, at - 40), at + 80) + ' | ' + y.slice(Math.max(0, at - 40), at + 80);
}

/** A small seeded [0, 1) source. */
export function dice(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a * 1664525 + 1013904223) >>> 0;
    return a / 2 ** 32;
  };
}
