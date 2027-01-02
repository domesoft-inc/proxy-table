// Playing invented cards through engine.apply in tests: cards written as rules text and compiled
// (the same path a player's deck takes), and a table that carries a spell or ability from its
// announcement to the end of its resolution, answering what is asked on the way.
import type { Card } from '@proxytable/shared';
import { defaultAnswer, waitingOn } from '../engine.js';
import type { GameEvent } from '../events.js';
import type { AbilityIR, Confidence, StepIR } from '../ir.js';
import { extendLibrary, makeDef, printedName } from '../library.js';
import { dataSpan } from '../ir.js';
import type { Answer, Prompt } from '../prompts.js';
import type { DefKey, WireCard } from '../library.js';
import type { ObjId, Seat } from '../state.js';
import { stackTop } from '../state.js';
import { isAutomatic } from '../effects/automatic.js';
import { compileCard } from '../text/compile.js';
import { explainAbility } from '../text/explain.js';
import { driver, everyoneStopsEverywhere } from './harness.js';
import type { CardSpec, Scenario, ScenarioOptions } from './scenario.js';
import { scenario } from './scenario.js';

export * from './cards.js';
export * from './choosers.js';
export * from './look.js';

/**
 * An invented card given as its rules text and compiled by the text compiler: what the type
 * line says ('Creature — Soldier', 'Instant', 'Artifact — Equipment'), its cost and its text.
 */
export function written(name: string, typeLine: string, manaCost: string, text: string, more: { pt?: string; loyalty?: string; back?: CardSpec; layout?: 'flip' | 'room' | 'split' | 'aftermath' | 'adventure' | 'prepare' } = {}): CardSpec {
  const mainType = (typeLine.split(' \u{2014} ')[0] ?? typeLine).split(' ').pop() ?? typeLine;
  const card: WireCard = {
    name, text, typeLine, mainType, manaCost, colors: [], colorIdentity: [], layout: more.layout ?? (more.back ? 'transform' : 'normal'), side: 'front',
    isToken: false, related: [], ...(more.pt !== undefined ? { pt: more.pt } : {}), ...(more.loyalty !== undefined ? { loyalty: more.loyalty } : {}),
  };
  const compiled = compileCard({ ...card, cmc: 0, printings: [] } as unknown as Card);
  const spec: CardSpec = { card, extra: compiled.faces[0]?.abilities ?? [], commander: false, ...(!more.back && compiled.faces[1] ? { extraBack: compiled.faces[1].abilities } : {}) };
  if (more.back) spec.back = { ...more.back, card: { ...more.back.card, side: 'back', layout: 'transform' } };
  return spec;
}

/** How well the compiler read each ability of a written card, for assertions that the pipeline is real. */
export const readings = (card: CardSpec): Confidence[] => card.extra.map((a) => a.conf);

/**
 * The card, checked: every ability of it was read, the engine carries all of it out by itself, and
 * it can be explained. Throws and says which ability is not.
 */
export function read(card: CardSpec): CardSpec {
  for (const a of [...card.extra, ...(card.extraBack ?? [])]) {
    if (a.conf !== 'understood' || !isAutomatic(a)) throw new Error(card.card.name + ': ' + (a.conf === 'understood' ? 'not carried out by itself' : 'read as "' + a.conf + '"') + ': ' + a.span.text);
    if (/undefined|\[object/.test(explainAbility(a))) throw new Error(card.card.name + ': explained as ' + explainAbility(a));
  }
  return card;
}

/** The same of a card written here; one with rules text must have an ability to show for it. */
export function readCard(name: string, typeLine: string, manaCost: string, text: string, pt?: string): CardSpec {
  const card = read(written(name, typeLine, manaCost, text, pt === undefined ? {} : { pt }));
  if (text !== '' && card.extra.length === 0) throw new Error(name + ': nothing was read of: ' + text);
  return card;
}

/** The body of an instant or sorcery, as data. */
export const spellOf = (text: string, steps: StepIR[], conf: Confidence = 'understood'): AbilityIR =>
  ({ kind: 'spell', conf, span: dataSpan(text), effect: { steps } });

/** What a test answers to a prompt; undefined takes the default. */
export type Chooser = (prompt: Prompt, t: PlayTable) => Answer | undefined;

export interface PlayTable {
  sc: Scenario;
  d: ReturnType<typeof driver>;
  /** Every prompt answered by settle(), in order. */
  asked: Prompt[];
  /**
   * Answers and passes until nothing is on the stack and nobody is asked anything: prompts by
   * choose (or their default), priority by passing. Returns every event on the way.
   */
  settle(choose?: Chooser, max?: number): GameEvent[];
  /** Casts a card from hand (or wherever it may be cast from) and carries it to the end. */
  cast(seat: Seat, name: string, choose?: Chooser, face?: 'front' | 'back'): GameEvent[];
  /** Activates an ability and carries it to the end. */
  activate(seat: Seat, name: string, ability: number, choose?: Chooser): GameEvent[];
  /** Casts without resolving: answers what casting asks, and stops with the spell on the stack. */
  put(seat: Seat, name: string, choose?: Chooser, face?: 'front' | 'back'): ObjId;
  life(seat: Seat): number;
  hand(seat: Seat): ObjId[];
  names(ids: readonly ObjId[]): string[];
}

/** Every seat stops everywhere and has mana of every colour floating, so that a cast is paid by the proposed plan. */
export function playTable(opts: ScenarioOptions = {}): PlayTable {
  const sc = scenario({ pools: Array.from({ length: opts.players ?? 2 }, () => 'WWWUUUBBBRRRGGG'), ...opts });
  everyoneStopsEverywhere(sc.state);
  const d = driver(sc);
  const asked: Prompt[] = [];
  const t: PlayTable = {
    sc, d,
    /** Every prompt answered by settle(), in order. */
    asked,
    /**
     * Answers and passes until nothing is on the stack and nobody is asked anything: prompts by
     * choose (or their default), priority by passing. Returns every event on the way.
     */
    settle(choose: Chooser = () => undefined, max = 200): GameEvent[] {
      const events: GameEvent[] = [];
      for (let i = 0; i < max; i++) {
        const state = sc.state;
        if (state.pending) {
          const seat = waitingOn(state)[0]?.seat;
          if (seat === undefined) throw new Error('a prompt waits for nobody');
          const fallback = defaultAnswer(state, sc.lib, seat);
          // A prompt with no default (which of several to sacrifice) is the chooser's to answer.
          const prompt = state.pending.prompts.find((p) => (fallback?.t === 'answer' ? p.id === fallback.prompt : p.seat === seat)) as Prompt;
          asked.push(prompt);
          const answer = choose(prompt, t) ?? (fallback?.t === 'answer' ? fallback.answer : undefined);
          if (!answer) throw new Error('no default for the prompt of seat ' + seat);
          events.push(...d.act(seat, { t: 'answer', prompt: prompt.id, answer }).events);
          continue;
        }
        if (state.zones.stack.length === 0 || state.turn.priority === null || state.stage !== 'playing') return events;
        events.push(...d.pass(state.turn.priority).events);
      }
      throw new Error('settle: still busy after ' + max + ' actions');
    },
    /** Casts a card from hand (or wherever it may be cast from) and carries it to the end. */
    cast(seat: Seat, name: string, choose?: Chooser, face: 'front' | 'back' = 'front'): GameEvent[] {
      const begun = d.act(seat, { t: 'cast', obj: sc.id(name), face }).events;
      return [...begun, ...t.settle(choose)];
    },
    /** Activates an ability and carries it to the end. */
    activate(seat: Seat, name: string, ability: number, choose?: Chooser): GameEvent[] {
      const begun = d.act(seat, { t: 'activate', obj: sc.id(name), ability }).events;
      return [...begun, ...t.settle(choose)];
    },
    /** Casts without resolving: answers what casting asks, and stops with the spell on the stack. */
    put(seat: Seat, name: string, choose: Chooser = () => undefined, face: 'front' | 'back' = 'front'): ObjId {
      d.act(seat, { t: 'cast', obj: sc.id(name), face });
      while (sc.state.pending && sc.state.casting) {
        const fallback = defaultAnswer(sc.state, sc.lib, seat);
        if (!fallback || fallback.t !== 'answer') throw new Error('no default while casting');
        const prompt = sc.state.pending.prompts.find((p) => p.id === fallback.prompt) as Prompt;
        d.act(seat, { t: 'answer', prompt: prompt.id, answer: choose(prompt, t) ?? fallback.answer });
      }
      const top = stackTop(sc.state);
      if (!top) throw new Error(name + ' is not on the stack');
      return top.id;
    },
    life: (seat: Seat): number => sc.state.players[seat]?.life ?? 0,
    hand: (seat: Seat): ObjId[] => [...(sc.state.zones.hand[seat] ?? [])],
    names: (ids: readonly ObjId[]): string[] => ids.map((id) => nameOfObj(sc, id)),
  };
  return t;
}

function nameOfObj(sc: PlayTable['sc'], id: ObjId): string {
  const o = sc.state.objects[id];
  return o ? printedName(sc.state, sc.lib, o) ?? '(ability)' : '(gone)';
}

/**
 * One combat on the active player's turn: these creatures attack these players, these blockers
 * block these attackers, and everything else takes its default until the second main phase.
 * Returns every event.
 */
export function fight(t: PlayTable, attacks: [string, Seat][], blocks: [string, string][] = [], choose: Chooser = () => undefined): GameEvent[] {
  const events: GameEvent[] = [];
  const active = t.sc.state.turn.active;
  for (let i = 0; i < 400; i++) {
    const state = t.sc.state;
    if (state.turn.step === 'main2' && state.zones.stack.length === 0 && !state.pending) return events;
    if (state.turn.active !== active || state.stage !== 'playing') return events;
    const waiting = waitingOn(state)[0];
    if (!waiting) return events;
    const fallback = defaultAnswer(state, t.sc.lib, waiting.seat);
    if (!fallback) throw new Error('fight: no default for seat ' + waiting.seat);
    if (fallback.t !== 'answer') {
      events.push(...t.d.act(waiting.seat, fallback).events);
      continue;
    }
    const prompt = state.pending?.prompts.find((p) => p.id === fallback.prompt) as Prompt;
    t.asked.push(prompt);
    let answer: Answer = fallback.answer;
    if (prompt.body.k === 'attackers') answer = { k: 'attackers', attacks: attacks.map(([name, seat]) => ({ id: t.sc.id(name), target: { player: seat } })) };
    else if (prompt.body.k === 'blockers') {
      const mine = blocks.filter(([blocker]) => t.sc.find(blocker).controller === prompt.seat);
      answer = { k: 'blockers', blocks: mine.map(([blocker, attacker]) => ({ id: t.sc.id(blocker), attackers: [t.sc.id(attacker)] })) };
    } else answer = choose(prompt, t) ?? answer;
    events.push(...t.d.act(waiting.seat, { t: 'answer', prompt: prompt.id, answer }).events);
  }
  throw new Error('fight: the combat did not end');
}

/** What a seat's blockers prompt offers: blocker name to the attackers it may block. */
export function blockChoices(t: PlayTable, attacks: [string, Seat][]): Record<string, string[]> {
  for (let i = 0; i < 200; i++) {
    const state = t.sc.state;
    const prompt = state.pending?.prompts[0];
    if (prompt?.body.k === 'blockers') {
      return Object.fromEntries(prompt.body.options.map((o) => [t.names([o.id])[0] as string, t.names(o.canBlock)]));
    }
    if (state.turn.step === 'combatDamage' || state.turn.step === 'main2') return {};
    const waiting = waitingOn(state)[0];
    if (!waiting) return {};
    const fallback = defaultAnswer(state, t.sc.lib, waiting.seat);
    if (!fallback) return {};
    if (fallback.t === 'answer' && prompt?.body.k === 'attackers') {
      t.d.act(waiting.seat, { t: 'answer', prompt: prompt.id, answer: { k: 'attackers', attacks: attacks.map(([name, seat]) => ({ id: t.sc.id(name), target: { player: seat } })) } });
    } else t.d.act(waiting.seat, fallback);
  }
  return {};
}

/** How many counters of a kind the object of that name has. */
export const countersOf = (t: PlayTable, name: string, kind = '+1/+1'): number => t.sc.find(name).counters[kind] ?? 0;

/** How many permanents of that name are on the battlefield. */
export const countNamed = (t: PlayTable, name: string): number => t.sc.state.zones.battlefield.filter((id) => t.names([id])[0] === name).length;

/** Chooses these targets (by card name or player seat) for the targets prompt, in order of the requirements. */
export function aimAt(...groups: (string | Seat)[][]): Chooser {
  return (prompt, t) => {
    if (prompt.body.k !== 'targets') return undefined;
    return { k: 'targets', chosen: groups.map((g) => g.map((x) => (typeof x === 'number' ? { player: x } : { obj: t.sc.id(x) }))) };
  };
}

/** Chooses objects by name in a chooseObjects prompt. */
export function pick(...names: string[]): Chooser {
  return (prompt, t) => {
    if (prompt.body.k !== 'chooseObjects') return undefined;
    const from = prompt.body.from;
    const objs: ObjId[] = [];
    for (const name of names) {
      const id = from.find((x) => !objs.includes(x) && t.names([x])[0] === name);
      if (id === undefined) throw new Error(name + ' is not offered: ' + t.names(from).join(', '));
      objs.push(id);
    }
    return { k: 'chooseObjects', objs };
  };
}

/** Takes the option at that place wherever one of several is to be chosen ('modes'). */
export const option = (i: number): Chooser => (prompt) => (prompt.body.k === 'modes' ? { k: 'modes', modes: [i] } : undefined);
/** Says yes (or no) to every yes/no question. */
export const say = (yes: boolean): Chooser => (prompt) => (prompt.body.k === 'yesNo' ? { k: 'yesNo', yes } : undefined);

/** The first chooser that has an answer. */
export const both = (...choosers: Chooser[]): Chooser => (prompt, t) => {
  for (const c of choosers) {
    const a = c(prompt, t);
    if (a !== undefined) return a;
  }
  return undefined;
};

/** The card as the host of a game hands it to the engine for a player who owns it outside the game: added to the library, and named by its key. */
export function supply(t: PlayTable, seat: Seat, ...cards: CardSpec[]): DefKey[] {
  const defs = cards.map((c) => makeDef({ owner: seat, card: c.card, extra: c.extra, ...(c.back ? { back: c.back.card, extraBack: c.back.extra } : c.extraBack ? { extraBack: c.extraBack } : {}) }));
  t.sc.lib = extendLibrary(t.sc.lib, defs);
  return defs.map((d) => d.key);
}

/** Brings in these cards, which the player has outside the game, when the 'outside' question comes. */
export const bring = (...cards: CardSpec[]): Chooser => (prompt, t) =>
  (prompt.body.k === 'outside' ? { k: 'outside', defs: supply(t, prompt.seat, ...cards), objs: [] } : undefined);

/** A playTable that throws as soon as the engine leaves something to the players: for cards that are to be carried out whole. */
export function playedWhole(opts: ScenarioOptions = {}): PlayTable {
  const t = playTable(opts);
  t.asked.push = (...prompts: Prompt[]): number => {
    for (const p of prompts) if (p.body.k === 'resolveByHand') throw new Error('left to the players: ' + JSON.stringify(p.body));
    return Array.prototype.push.apply(t.asked, prompts);
  };
  return t;
}
