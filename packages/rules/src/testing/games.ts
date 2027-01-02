// Whole random games for the property tests: one seeded table played by testing/player.ts
// through the public API, with every per-action property checked as it goes.
import type { Action } from '../actions.js';
import { validateAnswer } from '../answers.js';
import { hashState } from '../clone.js';
import { apply, defaultAnswer, waitingOn } from '../engine.js';
import type { GameEvent } from '../events.js';
import { describe as logLine } from '../log.js';
import { isAnswerShape } from '../prompts.js';
import type { GameObject, GameState, Seat } from '../state.js';
import { halfCast, invariants } from '../state.js';
import { eventsFor, viewFor } from '../view.js';
import type { Table } from './harness.js';
import { Dice, randomMove } from './player.js';
import type { PlayerOptions } from './player.js';
import type { CardSpec } from './scenario.js';
import { newTable, playDecks, SECRET_NAME, secretDecks } from './table.js';

export interface Step { seat: Seat; action: Action; ok: boolean }
export type Property = 'invariants' | 'defaults' | 'control' | 'offered' | 'seqs' | 'hidden';

export interface Game {
  seed: number;
  players: number;
  secret: boolean;
  /** The decks the game started from: a replay starts from the same. */
  decks: CardSpec[][];
  table: Table;
  /** Every action tried, accepted or not, in order. */
  steps: Step[];
  /** The state hash after every HASH_EVERY-th accepted action, and after the last. */
  hashes: string[];
  events: GameEvent[];
  /** What went wrong, by property; all empty when nothing did. */
  broken: Record<Property, string[]>;
  /** With rawEvents: where the raw events of apply would have given a hidden id away. */
  raw: string[];
  /** How many moves of each kind were made, and how many were refused. */
  kinds: Record<string, number>;
  /** The slowest single apply, in ms (0 without a clock). */
  slowest: number;
}

export const HASH_EVERY = 8;

export interface PlayOptions {
  seed: number;
  /** 2 to 4; by default it follows the seed. */
  players?: number;
  actions: number;
  player: PlayerOptions;
  /** Use decks of uniquely named cards and check every view, event and log line against the oracle. */
  secret: boolean;
  /** Scan the raw events of apply for hidden ids too, besides what eventsFor gives a seat (Game.raw): shows that the scan can fail. */
  rawEvents?: boolean;
  /** The decks to play instead of the stock ones for this kind of game (one list per seat; sets players). */
  decks?: CardSpec[][];
  /** A clock in ms, to time each apply; the package itself has none. */
  now?: () => number;
}

/** Who may know which card an object is, from the internal state alone (CR 400.2, 401.2, 402.3, 708.5); never view.ts. */
export function oracleSees(obj: GameObject, viewer: Seat | null): boolean {
  if (obj.revealedTo === 'all') return true;
  if (viewer !== null && obj.revealedTo.includes(viewer)) return true;
  switch (obj.zone) {
    case 'library': return false;
    case 'hand': return viewer === obj.owner;
    default: return !obj.status.faceDown || (viewer !== null && viewer === obj.controller);
  }
}

const namesIn = (text: string): string[] => (text.match(SECRET_NAME) ?? []).map((n) => n.toUpperCase());

/** The decks a game of this kind starts from. */
export function decksFor(players: number, secret: boolean) {
  return secret ? secretDecks(players) : playDecks(players);
}

/** Plays one random game, checking after every action. A broken property is recorded, not thrown. */
export function play(o: PlayOptions): Game {
  const { seed, secret } = o;
  const players = o.decks?.length ?? o.players ?? 2 + (seed % 3);
  const decks = o.decks ?? decksFor(players, secret);
  const table = newTable(decks, seed);
  const { lib } = table;
  const dice = new Dice(seed, 104729);
  const now = o.now ?? ((): number => 0);
  const g: Game = {
    seed, players, secret, decks, table, steps: [], hashes: [], events: [],
    broken: { invariants: [], defaults: [], control: [], offered: [], seqs: [], hidden: [] }, raw: [],
    kinds: { default: 0, answer: 0, hint: 0, fix: 0, other: 0, refused: 0, fixRefused: 0 }, slowest: 0,
  };
  const fail = (p: Property, what: string): void => {
    if (g.broken[p].length < 3) g.broken[p].push('seed ' + seed + ', action ' + g.steps.length + ' (' + JSON.stringify(g.steps.at(-1)?.action).slice(0, 160) + '): ' + what);
  };
  const viewers: (Seat | null)[] = [...Array.from({ length: players }, (_, i) => i), null];
  const seen = new Map<Seat | null, Set<string>>(viewers.map((v) => [v, new Set<string>()]));
  const learn = (state: GameState): void => {
    for (const obj of Object.values(state.objects)) {
      if (obj.card === null) continue;
      const name = lib.defs[state.cards[obj.card]?.def ?? '']?.name;
      if (name === undefined) continue;
      for (const v of viewers) if (oracleSees(obj, v)) seen.get(v)?.add(name.toUpperCase());
    }
  };
  const names = Array.from({ length: players }, (_, i) => 'P' + i);
  let lastSeq = table.state.eventSeq - 1;
  let accepted = 0;
  if (secret) learn(table.state);

  for (let i = 0; i < o.actions; i++) {
    const move = randomMove(table, dice, o.player);
    if (move === null) break;
    const before = table.state;
    const t0 = now();
    const r = apply(before, lib, move.seat, move.action, before.v);
    g.slowest = Math.max(g.slowest, now() - t0);
    g.steps.push({ seat: move.seat, action: move.action, ok: r.ok });
    g.kinds[move.kind] = (g.kinds[move.kind] ?? 0) + 1;
    if (!r.ok) {
      const kind = move.kind === 'fix' ? 'fixRefused' : 'refused';
      g.kinds[kind] = (g.kinds[kind] ?? 0) + 1;
      // What the view offered, and every default, must be accepted.
      if (move.kind === 'hint' || move.kind === 'default') fail('offered', 'a ' + move.kind + ' was refused: ' + r.reason);
      if (r.reason.includes('could not be applied')) fail('control', 'an exception inside apply: ' + r.reason);
      continue;
    }
    const state = r.state;
    table.state = state;
    g.events.push(...r.events);
    accepted += 1;
    if (accepted % HASH_EVERY === 0) g.hashes.push(hashState(state));

    // And nothing on the stack is half cast, besides what is being cast (state.halfCast).
    const bad = [...invariants(state, lib), ...halfCast(state).map((id) => 'stack object ' + id + ' is half cast, but it is not being cast')];
    if (bad.length > 0) fail('invariants', bad.slice(0, 3).join('; '));

    for (const [k, p] of (state.pending?.prompts ?? []).entries()) {
      if (state.pending?.answers[k] !== null) continue;
      if (!isAnswerShape(p.body, p.default)) fail('defaults', 'the default of a ' + p.body.k + ' prompt has the wrong shape');
      else {
        const why = validateAnswer(state, lib, p, p.default);
        if (why !== null) fail('defaults', 'the default of a ' + p.body.k + ' prompt is illegal: ' + why);
      }
    }

    // Control always comes back to somebody, unless the game is over.
    const waiting = waitingOn(state);
    if ((state.stage === 'over') !== (waiting.length === 0)) fail('control', 'stage ' + state.stage + ' but waiting on ' + JSON.stringify(waiting));
    for (const w of waiting) if (defaultAnswer(state, lib, w.seat) === null) fail('control', 'seat ' + w.seat + ' is waited for (' + w.what + ') and has no default');
    if (state.v !== before.v + 1) fail('control', 'v went from ' + before.v + ' to ' + state.v);

    for (const ev of r.events) {
      if (ev.seq <= lastSeq) fail('seqs', 'event seq ' + ev.seq + ' after ' + lastSeq);
      lastSeq = ev.seq;
    }
    if (state.eventSeq !== lastSeq + 1) fail('seqs', 'eventSeq is ' + state.eventSeq + ' but the last event returned was ' + lastSeq);

    if (secret) {
      learn(state);
      // A card of a hand is shown for a moment only (CR 701.20a): what it was, the event of it says.
      for (const ev of r.events) if (ev.e.k === 'reveal' && ev.e.to === 'all') for (const def of ev.was?.shown ?? []) for (const v of viewers) if (def !== null) seen.get(v)?.add((lib.defs[def]?.name ?? '').toUpperCase());
      const texts = r.events.map((ev) => JSON.stringify(ev));
      for (const [n, v] of viewers.entries()) {
        const known = seen.get(v) as Set<string>;
        const who = v === null ? 'a spectator' : 'seat ' + v;
        const leak = (where: string, text: string): void => {
          const strange = namesIn(text).find((name) => !known.has(name));
          if (strange !== undefined) fail('hidden', who + ' was shown ' + strange + ' in ' + where);
        };
        for (const [nth, ev] of r.events.entries()) {
          if (ev.vis !== 'public' && (v === null || !ev.vis.includes(v))) continue;
          leak('a ' + ev.e.k + ' event', texts[nth] as string);
          if (v === null) leak('the log line of a ' + ev.e.k + ' event', logLine(state, lib, ev, names) ?? '');
        }
        // No handle on a hidden card in what the seat is sent of the events either (view.eventsFor).
        const sent = JSON.stringify(eventsFor(state, lib, v, r.events));
        leak('the events it is sent', sent);
        // (Every quoted word of the text, found in one pass: an id stands in quotes wherever it is.)
        const hiddenIn = (text: string): GameObject[] => {
          const words = new Set(Array.from(text.matchAll(/"(\w+)"/g), (m) => m[1]));
          return Object.values(state.objects).filter((obj) => words.has(obj.id) && !oracleSees(obj, v));
        };
        for (const obj of hiddenIn(sent)) fail('hidden', who + ' is sent an event holding the id of a hidden card in a ' + obj.zone);
        if (o.rawEvents) {
          const raw = JSON.stringify(r.events.filter((ev) => ev.vis === 'public' || (v !== null && ev.vis.includes(v))));
          for (const obj of hiddenIn(raw)) g.raw.push('seed ' + seed + ', action ' + g.steps.length + ': ' + who + ' would be sent the id of a hidden card in a ' + obj.zone);
        }
        // One viewer's whole view per action, in turn, and everyone's every tenth: a view
        // that leaks goes on leaking until the card moves.
        if (i % viewers.length !== n && i % 10 !== 0) continue;
        const view = JSON.stringify(viewFor(state, lib, v));
        leak('its view', view);
        // No handle on a card it may not see either: the ids of hidden objects stay out of the view.
        for (const obj of hiddenIn(view)) {
          if (obj.zone === 'library' || obj.zone === 'hand') fail('hidden', who + "'s view holds the id of a hidden card in a " + obj.zone);
        }
      }
    }
  }
  g.hashes.push(hashState(table.state));
  return g;
}

/**
 * Applies recorded steps to a table, returning the same hashes play() records. Throws if an action is accepted that was refused, or the other way round.
 * after: called after each accepted action, with the state before it, the events of it and the number of steps done.
 */
export function replay(table: Table, steps: readonly Step[], from = 0, to = steps.length, acceptedBefore = 0, after?: (before: GameState, events: readonly GameEvent[], done: number) => void): { hashes: string[]; accepted: number } {
  const hashes: string[] = [];
  let accepted = acceptedBefore;
  for (const [i, step] of steps.slice(from, to).entries()) {
    const before = table.state;
    const r = apply(table.state, table.lib, step.seat, step.action, table.state.v);
    if (r.ok !== step.ok) throw new Error('a replayed ' + step.action.t + ' was ' + (r.ok ? 'accepted' : 'refused') + ' this time');
    if (!r.ok) continue;
    table.state = r.state;
    accepted += 1;
    if (accepted % HASH_EVERY === 0) hashes.push(hashState(r.state));
    after?.(before, r.events, from + i + 1);
  }
  if (to === steps.length) hashes.push(hashState(table.state));
  return { hashes, accepted };
}

/** Whoever the game waits for takes their default, until done() or the game ends. Returns the number of actions; throws on a stall or a refused default. */
export function playDefaults(table: Table, done: (s: GameState) => boolean, max: number, label = ''): number {
  let n = 0;
  for (; !done(table.state) && table.state.stage !== 'over'; n++) {
    const w = waitingOn(table.state)[0];
    const action = w ? defaultAnswer(table.state, table.lib, w.seat) : null;
    if (!w || !action) throw new Error(label + 'nobody to wait for after ' + n + ' default actions');
    if (n >= max) throw new Error(label + 'no progress in ' + max + ' default actions: turn ' + table.state.turn.number + ', ' + table.state.turn.step + ', waiting on ' + JSON.stringify(w));
    const r = apply(table.state, table.lib, w.seat, action, table.state.v);
    if (!r.ok) throw new Error(label + 'a default was refused: ' + r.reason);
    table.state = r.state;
  }
  return n;
}
