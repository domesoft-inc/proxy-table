// The loop shortcut (CR 733.2, taking shortcuts; docs/RULES-ENGINE.md section 2.7).
//
// Three rounds of the same loop played by hand are noticed; the player whose loop it is may then say
// how many times to repeat it. Every other player lets it run, or says after how many of them (none, or
// some) they want to respond: the fewest anyone said are played, and then that player can. The repeating plays the recorded actions again through the ordinary rules, and
// ends at the first thing that is not as it was: it never answers a question nobody has seen.
//
// Past COUNT_PAST repeats nobody wants to wait for each round: a loop that only moves numbers (life, counters,
// damage) then has most of its rounds counted instead of played (leap), with rounds played before and
// after to see that they still come out the same.
//
// A loop that only makes tokens or mana has them all made in one step. Past a hundred tokens most of them
// become a swarm, one token that stands for many (swarm.ts).
//
// A loop of nothing but triggers, that brings no one closer to losing, makes the game a draw unless a
// player stops it (CR 104.4b, 733.4): everyone is asked, since only they know what they could do. One who
// can stop it may say how often it runs first. When they then let three more rounds go by, everyone is asked again.
//
// Object ids are new each round, so an action is remembered by what its objects are (role), and the
// table by counts of what is on it (board).
import { chars } from './characteristics.js';
import { ask, isWaiting, makePrompt, openPrompts, pushTask, takeAnswers } from './agenda.js';
import type { Action, ActionOf } from './actions.js';
import { clone, hashString } from './clone.js';
import type { Outcome } from './contracts.js';
import type { GameEvent } from './events.js';
import { emit, eventsSince } from './events.js';
import type { CardLibrary } from './library.js';
import { printedName } from './library.js';
import { describe } from './log.js';
import { amounts, fold, MAX_APPLIED, MAX_PILED, piled, shapeOf } from './folding.js';
import type { Answer, Prompt } from './prompts.js';
import type { Derived, GameObject, GameState, Json, LoopEntry, LoopRun, LoopTrack, ManaUnit, ObjId, Seat, TaskOf } from './state.js';
import { howMany, isPlaying, livingSeats, MAX_BATTLEFIELD, MAX_POOL, tally, stackTop, stamp, task, yieldKey } from './state.js';
import { finishGame } from './ending.js';
import { freshId, idTaken } from './freshIds.js';
import { canSwarm, countedOf, LOOSE, MAX_SWARM, setMany, speakAlso, spokenOf } from './swarm.js';
import { canSee } from './view.js';

/** Rounds played by hand before the shortcut is offered, and the most actions one round may take. */
const ROUNDS = 3;
const MAX_PERIOD = 40;
/** The most abilities one round of a loop may resolve that nobody touches. */
const MAX_QUIET = 8;
/** The most passes to resolve all of them, with what they trigger. */
const MAX_SETTLE = 1000;
/** The most triggers a loop may have left waiting on the stack and still be tried out: that is done after each action. */
const MAX_PILE = 60;
/** The most actions of a round that is tried out, passes and all: with four players each trigger takes four passes. */
const MAX_TRIED = 400;
/** How many ways to cut the rounds are tried out after one action. */
const MAX_TRIALS = 3;
/** Life everyone is given in a trial that would kill somebody, to see the whole round all the same. */
const SPARE_LIFE = 1_000_000;
/** The most rounds that are played one by one, where nothing of them can be counted. In parts (WORK_AT_ONCE), between which a fix, an undo or somebody leaving ends it. */
export const MAX_PLAYED = 10_000;
/** Of more repeats than this the engine counts what it can instead of playing it. */
const COUNT_PAST = 500;
/** The most repeats of a loop that only moves numbers: the last whole number that is exact here and in JSON (2^53 - 1). */
export const MAX_LOOP_TIMES = Number.MAX_SAFE_INTEGER;
/** Rounds played after a leap to see that nothing changed on the way, and the fewest rounds worth a leap. */
const LANDING = 2;
/** How many places are tried out on the way of a leap; it ends before the next. */
const MAX_TRIES = 60;
const MIN_LEAP = 100;
/** The same for rounds that make things, which get slower to play with every thing made. */
const MIN_MAKING = 10;
/** How much is played in one go, so that a server is never held up for long: actions, weighed by the size of the battlefield and by all that applies to it. */
export const WORK_AT_ONCE = 5000;

/** About how many rounds it takes to find that a loop cannot be counted. */
const TRIED = 3;

/** What the player whose loop it is may be offered. */
export interface LoopOffer {
  /** The same for the same loop, whatever its round: a client can remember that it was turned down. */
  id: string;
  /** Public log lines of one round, with players as "Seat 1", and what one round changes. */
  steps: string[];
  changes: string[];
  /** MAX_LOOP_TIMES; until there are MAX_SWARM tokens or a full pool when it makes those; as often as a library has the cards when it moves those. */
  max: number;
}

// ---------------------------------------------------------------------------------------------
// What things are, rather than which they are
// ---------------------------------------------------------------------------------------------

function role(state: GameState, obj: GameObject): string {
  if (obj.kind === 'ability') return ['ability', obj.controller, yieldKey(obj.stack?.sourceLki ?? null, obj.stack?.abilityIndex ?? null, obj.stack?.text ?? '')].join('|');
  const what = obj.card !== null ? state.cards[obj.card]?.def ?? '?' : obj.tokenDef?.values.name ?? '?';
  return [obj.zone, obj.kind, obj.controller, obj.owner, what, obj.copyOf ? hashString(JSON.stringify(obj.copyOf)) : '', obj.status.tapped ? 'tapped' : '', obj.status.faceDown ? 'down' : ''].join('|');
}

/** Between the things on the stack, from the bottom up. */
const SEP = ' / ';
const stackRoles = (state: GameState): string => state.zones.stack.map((id) => role(state, state.objects[id] as GameObject)).join(SEP);

/** An object id in a remembered action: the id it had, what it was, which of those that look alike, and the time stamp then. */
interface Ref { $id: ObjId; $role: string; $n: number; $look: string; $at: number }
const isRef = (v: unknown): v is Ref => typeof v === 'object' && v !== null && Object.hasOwn(v, '$role');

/** What looks like what on a table, which stays as it is meanwhile: each is worked out once, however many objects an action names. */
interface Likes { alike: (r: string) => readonly ObjId[]; look: (id: ObjId) => string; /** Which of those that look alike it is. */ place: (id: ObjId, r: string) => number }

function likesOf(state: GameState): Likes {
  const roles = new Map<string, ObjId[]>();
  const attached = new Map<ObjId, number>();
  const looks = new Map<ObjId, string>();
  const places = new Map<ObjId, number>();
  const placed = new Set<string>();
  const alike = (r: string): readonly ObjId[] => {
    if (roles.size === 0) for (const o of Object.values(state.objects)) { const its = role(state, o); const list = roles.get(its); if (list) list.push(o.id); else roles.set(its, [o.id]); }
    return roles.get(r) ?? [];
  };
  let counted = false;
  /** What tells two objects of one role apart: how big a token was made, and what has happened to it. */
  const look = (id: ObjId): string => {
    const known = looks.get(id);
    if (known !== undefined) return known;
    if (!counted) for (const x of state.zones.battlefield) { const to = state.objects[x]?.attachedTo; if (to && 'obj' in to) attached.set(to.obj, (attached.get(to.obj) ?? 0) + 1); }
    counted = true;
    const o = state.objects[id] as GameObject;
    const its = o.zone !== 'battlefield' ? ''
      : hashString(JSON.stringify([o.tokenDef?.values ?? null, Object.entries(o.counters).filter(([, n]) => n !== 0).sort(), o.damage, attached.get(id) ?? 0, spokenOf(state, id)]));
    looks.set(id, its);
    return its;
  };
  const place = (id: ObjId, r: string): number => {
    if (!placed.has(r)) {
      placed.add(r);
      const next = new Map<string, number>();
      for (const x of alike(r)) { const n = next.get(look(x)) ?? 0; places.set(x, n); next.set(look(x), n + 1); }
    }
    return places.get(id) ?? -1;
  };
  return { alike, look, place };
}

export function toRefs(state: GameState, v: unknown, likes = likesOf(state)): Json {
  if (typeof v === 'string') {
    const obj = Object.hasOwn(state.objects, v) ? state.objects[v] : undefined;
    if (!obj) return v;
    const r = role(state, obj);
    return { $id: v, $role: r, $n: likes.place(v, r), $look: likes.look(v), $at: state.nextTimestamp };
  }
  if (Array.isArray(v)) return v.map((x) => toRefs(state, x, likes));
  if (typeof v === 'object' && v !== null) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toRefs(state, x, likes)]));
  return v as Json;
}

/**
 * The action with the objects of now: the very one if it is still what it was, else one just like it, else
 * one the loop itself made since. Never another that only has the same name: a creature with counters on it is
 * not fodder because the last plain one is gone. Then the id stays as it was, and the action is refused.
 */
export function fromRefs(state: GameState, v: Json, used: Set<ObjId>, likes = likesOf(state)): unknown {
  if (isRef(v)) {
    const same = Object.hasOwn(state.objects, v.$id) ? state.objects[v.$id] : undefined;
    let id = same && role(state, same) === v.$role ? same.id : undefined;
    if (id === undefined) {
      const free = likes.alike(v.$role).filter((x) => !used.has(x));
      const same = free.filter((x) => likes.look(x) === v.$look);
      const all = same.length > 0 ? same : free.filter((x) => (state.objects[x] as GameObject).timestamp >= v.$at);
      id = all[Math.min(v.$n, all.length - 1)] ?? v.$id;
    }
    used.add(id);
    return id;
  }
  if (Array.isArray(v)) return v.map((x) => fromRefs(state, x, used, likes));
  if (typeof v === 'object' && v !== null) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fromRefs(state, x as Json, used, likes)]));
  return v;
}

const keyOf = (v: Json): string => JSON.stringify(v, (_k, x: unknown) => (isRef(x) ? x.$role : x));

/** Which question it is, whatever its id. */
export function questionOf(state: GameState, p: Prompt): string {
  const about = p.for !== null ? state.objects[p.for] : undefined;
  const b = p.body;
  return [p.seat, b.k, p.title, 'text' in b ? b.text : '', about ? role(state, about) : '', b.k === 'orderTriggers' ? b.items.map((i) => i.text).join('/') : ''].join('|');
}

// ---------------------------------------------------------------------------------------------
// The table as numbers
// ---------------------------------------------------------------------------------------------

/**
 * How each number may move from round to round: '=' not at all, '+' never down (what a loop used up
 * would run out, so it is no loop), '-' never up, '~' either way.
 */
export type Board = { fixed: string; stack: string; n: Record<string, number> };

const tokenKey = (state: GameState, obj: GameObject, name: string, exact = false): string =>
  '+token|' + obj.controller + '|' + name + '|' + role(state, obj) + (exact ? '|' + hashString(JSON.stringify(obj.tokenDef ?? null)) : '');
const manaKey = (seat: Seat, u: ManaUnit, exact = false): string => '+mana|' + seat + '|' + u.type + (exact ? '|' + JSON.stringify({ ...u, source: null }) : '');

/** exact: tokens of one name but not made alike, and mana that may not be spent alike, are counted apart. Needed where things are made without playing for them (leap). */
function boardOf(state: GameState, lib: CardLibrary, exact = false): string {
  const n: Record<string, number> = {};
  const add = (key: string, by = 1): void => void (n[key] = (n[key] ?? 0) + by);
  const t = state.turn;
  for (const p of state.players) {
    const s = p.seat;
    add('~life|' + s, p.life);
    add('+poison|' + s, p.poison);
    for (const [kind, k] of Object.entries(p.counters)) add('+pcounter|' + s + '|' + kind, k);
    for (const u of p.pool) add(manaKey(s, u, exact));
    add('+hand|' + s, (state.zones.hand[s] ?? []).length);
    add('-library|' + s, (state.zones.library[s] ?? []).length);
    add('+graveyard|' + s, (state.zones.graveyard[s] ?? []).length);
  }
  for (const id of state.zones.battlefield) {
    const obj = state.objects[id] as GameObject;
    // A name that can be shown: that of a token, or of a card everyone sees.
    const name = (obj.status.faceDown || !canSee(state, obj, null) ? null : printedName(state, lib, obj)) ?? 'a face-down card';
    add(obj.kind === 'token' ? tokenKey(state, obj, name, exact) : '=' + role(state, obj), howMany(obj));
    for (const [kind, k] of Object.entries(obj.counters)) add('+counter|' + obj.controller + '|' + kind + '|' + name, k);
    if (obj.damage > 0) add('+damage|' + obj.controller + '|' + name, obj.damage);
  }
  add('+exile', state.zones.exile.length);
  add('+effects', state.effects.length + state.delayed.length);
  const fixed = [t.number, t.step, t.priority, state.stage, state.players.map((p) => [p.status, p.landsPlayed, p.landDrops]), state.zones.command.length,
    openPrompts(state).map((p) => questionOf(state, p)), t.combat?.attackers.length ?? null, state.monarch ?? null, state.dayNight ?? null, state.initiative ?? null,
    state.players.map((p) => [p.dungeon ?? null, p.dungeonRuns ?? 0, p.speed ?? null, p.ring ?? 0, p.designations ?? []]),
    // Turns and phases still to come: a round that adds one is no round that can be counted.
    ...(t.extraTurns.length > 0 || t.extraPhases?.length || t.skips?.length ? [t.extraTurns, t.extraPhases ?? [], t.skips ?? []] : [])];
  return JSON.stringify({ fixed: JSON.stringify(fixed), stack: stackRoles(state), n } satisfies Board);
}

export const readBoard = (state: GameState, lib: CardLibrary): Board => JSON.parse(boardOf(state, lib)) as Board;

/** What changed from a to b, or null when more than numbers did, or one of them moved a way a loop may not. */
export function deltaOf(a: Board, b: Board): Record<string, number> | null {
  if (a.stack !== b.stack || a.fixed !== b.fixed) return null;
  const out: Record<string, number> = {};
  for (const key of new Set([...Object.keys(a.n), ...Object.keys(b.n)])) {
    const d = (b.n[key] ?? 0) - (a.n[key] ?? 0);
    if (d === 0) continue;
    if (key[0] === '=' || (key[0] === '+' && d < 0) || (key[0] === '-' && d > 0)) return null;
    out[key] = d;
  }
  return out;
}

const sameDelta = (a: Record<string, number>, b: Record<string, number> | null): boolean =>
  b !== null && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => a[k] === b[k]);

const MANA: Readonly<Record<string, string>> = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green', C: 'colorless' };

function words(delta: Record<string, number>): string[] {
  const out: string[] = [];
  for (const [key, d] of Object.entries(delta)) {
    const [what, seat, a, b] = key.slice(1).split('|');
    const who = 'Seat ' + (Number(seat) + 1);
    const many = Math.abs(d);
    const s = many === 1 ? '' : 's';
    if (what === 'life') out.push(who + (d > 0 ? ' gains ' : ' loses ') + many + ' life');
    else if (what === 'poison') out.push(who + ' gets ' + many + ' poison counter' + s);
    else if (what === 'pcounter') out.push(who + ' gets ' + many + ' ' + a + ' counter' + s);
    else if (what === 'mana') out.push(who + ' adds ' + many + ' ' + (MANA[a ?? ''] ?? a) + ' mana');
    else if (what === 'hand') out.push(who + ' has ' + many + ' more card' + s + ' in hand');
    else if (what === 'library') out.push(who + "'s library is " + many + ' card' + s + ' smaller');
    else if (what === 'token') out.push(who + ' gets ' + many + ' ' + a + ' token' + s);
    else if (what === 'counter') out.push(b + ' gets ' + many + ' ' + a + ' counter' + s);
    else if (what === 'damage') out.push(a + ' is dealt ' + many + ' damage');
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Noticing
// ---------------------------------------------------------------------------------------------

const place = (state: GameState): string => state.turn.number + '/' + state.turn.step;
const SEATS = ['Seat 1', 'Seat 2', 'Seat 3', 'Seat 4'];
/** Nothing with chance or a hidden choice in it can be promised to come out the same (CR 733.2a). */
const CHANCE: readonly string[] = ['coin', 'roll', 'random', 'clash', 'shuffle', 'reveal', 'scried', 'mulligan'];
/** Whether the generator or hidden cards came into it: a round with that is not sure to come out the same again. */
const byChance = (ev: GameEvent): boolean => CHANCE.includes(ev.e.k) || ('chance' in ev.e && ev.e.chance === true);
const loopPrompt = (p: Prompt | undefined): boolean => p?.body.k === 'yesNo' && p.body.loop !== undefined;

/** What is remembered of an action, read off the table it is chosen on. null: it is no part of a loop, and breaks none. 'break': it breaks one. 'fixed': a correction by hand (corrected). */
export function beforeAction(state: GameState, seat: Seat, action: Action): Omit<LoopEntry, 'board' | 'said'> | null | 'break' | 'fixed' {
  // A cancelled cast goes back to the memory of before it, with the rest of the table (CR 734.1).
  if (action.t === 'setStops' || action.t === 'loop' || action.t === 'cancel') return null;
  if (state.stage !== 'playing' || action.t === 'concede') return 'break';
  if (action.t === 'fix') return 'fixed';
  let act: Json;
  if (action.t === 'answer') {
    const prompt = openPrompts(state).find((p) => p.id === action.prompt);
    if (!prompt) return 'break';
    if (loopPrompt(prompt)) return null;
    const items = prompt.body.k === 'orderTriggers' ? prompt.body.items.map((i) => i.id) : null;
    // The proposed payment is worked out afresh each time; any other choice is remembered as it was made.
    const answer: Json = prompt.body.k === 'pay' && JSON.stringify(action.answer) === JSON.stringify(prompt.default) ? 'default'
      : items && action.answer.k === 'orderTriggers' ? { k: 'orderTriggers', order: action.answer.order.map((id) => items.indexOf(id)) }
      : toRefs(state, action.answer);
    act = { t: 'answer', question: questionOf(state, prompt), answer };
  } else act = toRefs(state, action);
  const stack = stackRoles(state);
  return { seat, key: seat + ' ' + keyOf(act) + ' ' + stack, act, stack, top: stackTop(state)?.controller ?? null };
}

/** The public log lines of what was put on the stack, the first few. */
function saidIn(state: GameState, lib: CardLibrary, events: readonly GameEvent[]): string[] {
  const said: string[] = [];
  for (const ev of events) {
    if (ev.vis !== 'public' || (ev.e.k !== 'cast' && ev.e.k !== 'activate' && ev.e.k !== 'trigger')) continue;
    const line = describe(state, lib, ev, SEATS);
    if (line !== null && said.length < 8) said.push(line);
  }
  return said;
}

/** Adds an accepted action to the memory of this step, once the table has settled after it. */
export function remember(state: GameState, lib: CardLibrary, entry: ReturnType<typeof beforeAction>, events: readonly GameEvent[], perform: Perform | null, most = ROUNDS * MAX_PERIOD): void {
  if (entry === null) return;
  const old = state.loops;
  const here = place(state);
  const waiting = old?.place === here ? (old.ask ?? []).filter((s) => typeof entry === 'string' || entry.seat !== s) : [];
  // (With nothing left on the stack the loop was stopped.)
  const stops = old?.place === here && state.zones.stack.length > 0 ? (old.stops ?? []).filter((s) => isPlaying(state, s)) : [];
  const keep = { ...(waiting.length > 0 ? { ask: waiting } : {}), ...(old?.hold ? { hold: true as const } : {}), ...(stops.length > 0 ? { stops } : {}) };
  if (entry === 'fixed' && old?.place === here && state.stage === 'playing' && !events.some(byChance) && corrected(state, lib, old.entries)) {
    state.loops = { place: here, entries: old.entries, ...keep };
    return;
  }
  if (entry === 'break' || entry === 'fixed' || state.stage !== 'playing' || events.some(byChance)) {
    delete state.loops;
    if ('ask' in keep || 'stops' in keep) state.loops = { place: here, entries: [], ...keep };
    return;
  }
  const said = saidIn(state, lib, events);
  const entries = old && old.place === here ? old.entries : [];
  entries.push({ ...entry, board: boardOf(state, lib), said });
  // Old passes go first: with many triggers and players they would push out what was done.
  while (entries.length > most) entries.splice(Math.max(0, entries.slice(0, -MAX_PERIOD).findIndex(isPass)), 1);
  state.loops = { place: here, entries, ...keep };
  if (!perform) return;
  // A pass only lets resolve what a trial lets resolve too: what one said still holds.
  if (old && old.place === here && isPass(entry) && (old.found?.round || old.tried) && !events.some((ev) => ev.e.k === 'lost' || ev.e.k === 'left')) {
    state.loops = { ...state.loops, ...(old.found?.round ? { found: old.found } : { tried: true }) };
    if (old.found?.round) return;
  }
  notice(state, lib, perform);
}

/**
 * After a correction by hand: the tables remembered, as they would be had it been made before all of them, so that the rounds
 * around it still compare. The last of them is the table it was made on. false: it changed more than numbers of things, and the rounds are forgotten.
 */
function corrected(state: GameState, lib: CardLibrary, entries: LoopEntry[]): boolean {
  const last = entries.at(-1);
  if (!last) return false;
  const [was, is] = [JSON.parse(last.board) as Board, readBoard(state, lib)];
  if (was.stack !== is.stack || was.fixed !== is.fixed) return false;
  const moved = [...new Set([...Object.keys(was.n), ...Object.keys(is.n)])].map((k) => [k, (is.n[k] ?? 0) - (was.n[k] ?? 0)] as const).filter(([, d]) => d !== 0);
  for (const e of entries) {
    const board = JSON.parse(e.board) as Board;
    for (const [k, d] of moved) board.n[k] = (board.n[k] ?? 0) + d;
    e.board = JSON.stringify(board);
    e.before = true;
  }
  return true;
}

/** Whether none of these actions was done before the table was last corrected by hand: what was done since is known to work as it now is. */
const sinceFixed = (e: readonly LoopEntry[]): boolean => e.every((x) => !x.before);

const isPass = (e: Pick<LoopEntry, 'act'>): boolean => (e.act as { t: string }).t === 'pass';
const isAnswer = (e: Pick<LoopEntry, 'act'>): boolean => (e.act as { t: string }).t === 'answer';

function notice(state: GameState, lib: CardLibrary, perform: Perform): void {
  const track = state.loops;
  if (!track) return;
  delete track.found;
  const boards = new Map<number, Board>();
  const at = (i: number): Board => {
    const board = boards.get(i) ?? (JSON.parse((track.entries[i] as LoopEntry).board) as Board);
    boards.set(i, board);
    return board;
  };
  const exact = sameRounds(state, lib, track.entries, at);
  // The same actions in any order may show a shorter round than the very same ones do.
  const found = exact?.endless ? exact : alikeRounds(state, lib, track.entries, at) ?? exact ?? triedRound(state, lib, perform, track);
  if (found) track.found = found;
}

type Found = NonNullable<LoopTrack['found']>;

/** The last three rounds were the same action for action, passes and all. */
function sameRounds(state: GameState, lib: CardLibrary, e: readonly LoopEntry[], at: (i: number) => Board): Found | null {
  const n = e.length;
  for (let p = 1; p <= MAX_PERIOD && p * ROUNDS <= n; p++) {
    let same = true;
    for (let i = n - 1; same && i >= n - (ROUNDS - 1) * p; i--) same = (e[i] as LoopEntry).key === (e[i - p] as LoopEntry).key;
    if (!same) continue;
    const delta = deltaOf(at(n - 1 - p), at(n - 1));
    if (!delta || !sameDelta(delta, deltaOf(at(n - 1 - 2 * p), at(n - 1 - p)))) continue;
    if (!sinceFixed(e.slice(n - p))) continue;
    const found = foundIn(state, lib, e.slice(n - p), delta);
    // Whether the game is a draw is asked only after three rounds that nobody touched (CR 104.4b).
    if (found && (!found.endless || sinceFixed(e.slice(n - ROUNDS * p)))) return found;
  }
  return null;
}

/** What a player chose to do, whatever was on the stack then. null: a pass, a payment or an order of triggers, which show in what the round changes. */
function deed(e: LoopEntry): string | null {
  const act = e.act as { t: string; answer?: Json };
  if (act.t === 'pass' || (act.t === 'answer' && act.answer === 'default')) return null;
  const k = act.t === 'answer' && typeof act.answer === 'object' && act.answer !== null && 'k' in act.answer ? act.answer.k : null;
  return k === 'pay' || k === 'orderTriggers' ? null : e.seat + ' ' + keyOf(e.act);
}

/**
 * The last three rounds did the same things and changed the same, though not in the same order or with
 * the same passes: two creatures sacrificed at once, then one after the other. The last one is repeated.
 */
function alikeRounds(state: GameState, lib: CardLibrary, e: readonly LoopEntry[], at: (i: number) => Board): Found | null {
  return eachAlike(e, (first, mid) => {
    const delta = deltaOf(at(mid), at(e.length - 1));
    if (!delta || !sinceFixed(e.slice(mid + 1)) || !sameDelta(delta, deltaOf(at(first), at(mid)))) return null;
    const found = foundIn(state, lib, e.slice(mid + 1), delta);
    return found?.endless && !sinceFixed(e) ? null : found;
  });
}

/** Tries each way to cut the last three rounds of the same deeds: first and mid are the last actions of the first two. */
function eachAlike(e: readonly LoopEntry[], look: (first: number, mid: number) => Found | null): Found | null {
  const n = e.length;
  const deeds = e.flatMap((x, i) => {
    const key = deed(x);
    return key === null ? [] : [{ i, key }];
  });
  const m = deeds.length;
  const bag = (from: number, to: number): string => deeds.slice(from, to).map((d) => d.key).sort().join('\n');
  for (let k = 1; k <= MAX_PERIOD && k * ROUNDS <= m; k++) {
    const last = bag(m - k, m);
    if (last !== bag(m - 2 * k, m - k) || last !== bag(m - 3 * k, m - 2 * k)) continue;
    /** Where a round may have ended: from its last deed to just before the next one. */
    const ends = (d: number): number[] => {
      const [from, to] = [(deeds[d - 1] as { i: number }).i, (deeds[d] as { i: number }).i];
      return Array.from({ length: to - from }, (_, j) => from + j);
    };
    for (const mid of ends(m - k)) {
      if (n - 1 - mid > MAX_PERIOD) continue;
      for (const first of ends(m - 2 * k)) {
        const found = look(first, mid);
        if (found) return found;
      }
    }
  }
  return null;
}

/**
 * The same things were done three times, but the rounds do not compare: other triggers were left waiting
 * each time, or there are too many passes in one. So one round is tried on a copy where all that waits
 * has resolved, and everything it does resolves before the next thing is done. If it can be played and
 * uses nothing up, that is the round to repeat, and what it changes is what one round is worth.
 */
function triedRound(state: GameState, lib: CardLibrary, perform: Perform, track: LoopTrack): Found | null {
  const waiting = state.zones.stack.map((id) => state.objects[id] as GameObject);
  if (track.tried || isWaiting(state) || state.agenda.length > 0 || waiting.length > MAX_PILE || waiting.some((o) => o.stack?.kind !== 'triggered')) return null;
  const e = track.entries;
  const deeds = e.flatMap((x, i) => {
    const key = deed(x);
    return key === null ? [] : [{ i, key }];
  });
  const names = new Set<string>();
  const scripts: LoopEntry[][] = [];
  for (let w = ROUNDS; w <= deeds.length && scripts.length < MAX_TRIALS; w++) {
    const unit = roundOf(deeds.slice(-w));
    if (unit === null || unit.length > MAX_PERIOD) continue;
    const name = unit.map((d) => d.key).sort().join('\n');
    if (names.has(name)) continue;
    names.add(name);
    // With the payments and orders of triggers in between, which are no deeds.
    const mine = new Set(unit.map((d) => d.i));
    const from = (unit[0] as { i: number }).i;
    const script = e.filter((x, i) => i >= from && (mine.has(i) || (isAnswer(x) && deed(x) === null)));
    // Mana alone is no loop, and tapping lands one by one is the most usual thing to do three times.
    if (!script.some((x) => !isAnswer(x) && (x.act as { t: string }).t !== 'manaAbility')) continue;
    const owner = ownerOf(state, script);
    if (owner !== null && owner === state.turn.priority) scripts.push(script);
  }
  if (scripts.length === 0) return null;
  // The drains that wait may already be enough to kill: it is a loop nonetheless, and carrying it out ends there.
  for (const spare of [0, SPARE_LIFE]) {
    let died = false;
    const settled = copyOf(state);
    for (const p of settled.players) p.life += spare;
    const failed = (s: GameState): void => void (died ||= s.stage === 'over' || livingSeats(s).length < livingSeats(state).length);
    if (settle(settled, lib, perform, null)) failed(settled);
    else for (const script of scripts) {
      const trial = copyOf(settled);
      trial.loops = { place: place(trial), entries: [] };
      const before = JSON.parse(boardOf(trial, lib)) as Board;
      if (!playScript(trial, lib, perform, script, e)) {
        failed(trial);
        continue;
      }
      const change = deltaOf(before, JSON.parse(boardOf(trial, lib)) as Board);
      // Nobody is told what a card not drawn yet would do.
      if (!change || Object.keys(change).some((x) => /^.(hand|library)\|/.test(x))) continue;
      // The tables after each action are only for noticing.
      const round = trial.loops.entries.map((x) => ({ ...x, board: '' }));
      const found = foundIn(trial, lib, round, change);
      if (found?.seat === state.turn.priority) return { ...found, round };
    }
    if (!died) break;
  }
  track.tried = true;
  return null;
}

/**
 * The things of one round, when these are three or more rounds of the same, however they are mixed: one
 * token maker used and four tokens sacrificed, then two and eight. The latest of each kind; null when they are not.
 */
function roundOf(deeds: readonly { i: number; key: string }[]): { i: number; key: string }[] | null {
  const counts = new Map<string, number>();
  for (const { key } of deeds) counts.set(key, (counts.get(key) ?? 0) + 1);
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  const rounds = [...counts.values()].reduce(gcd, 0);
  if (rounds < ROUNDS) return null;
  const left = new Map([...counts].map(([key, n]) => [key, n / rounds]));
  return [...deeds].reverse().filter(({ key }) => {
    const n = left.get(key) as number;
    left.set(key, n - 1);
    return n > 0;
  }).reverse();
}

/**
 * Does what a round did, in its order, letting the stack resolve after each thing. Questions get the answer
 * they had in the round, else the latest one remembered. False when it does not come to its end.
 */
function playScript(state: GameState, lib: CardLibrary, perform: Perform, script: readonly LoopEntry[], all: readonly LoopEntry[]): boolean {
  const todo = [...script];
  for (let i = 0; i < MAX_TRIED; i++) {
    let seat: Seat;
    let action: Action;
    const next = todo.findIndex((x) => !isAnswer(x));
    if (isWaiting(state)) {
      const prompts = openPrompts(state);
      if (next === 0 && madeWhilePaying(prompts, todo[0] as LoopEntry)) {
        const e = todo.shift() as LoopEntry;
        [seat, action] = [e.seat, fromRefs(state, e.act, new Set()) as Action];
      } else {
        const fits = (x: LoopEntry): boolean => isAnswer(x) && prompts.some((p) => p.seat === x.seat && questionOf(state, p) === (x.act as { question: string }).question);
        const at = todo.findIndex(fits);
        const e = at >= 0 ? todo.splice(at, 1)[0] : [...all].reverse().find(fits);
        if (!e) return false;
        const prompt = prompts.find((p) => p.seat === e.seat && questionOf(state, p) === (e.act as { question: string }).question) as Prompt;
        [seat, action] = [e.seat, { t: 'answer', prompt: prompt.id, answer: answerNow(state, prompt, (e.act as { answer: Json }).answer) }];
      }
    } else if (state.zones.stack.length > 0) {
      if (state.turn.priority === null) return false;
      [seat, action] = [state.turn.priority, { t: 'pass' }];
    } else {
      // Answers left over belong to what resolved then and not now.
      if (next < 0) return true;
      const e = todo.splice(0, next + 1)[next] as LoopEntry;
      if (state.turn.priority !== e.seat) return false;
      [seat, action] = [e.seat, fromRefs(state, e.act, new Set()) as Action];
    }
    if (playOne(state, lib, perform, seat, action, MAX_TRIED)) return false;
  }
  return false;
}

/** Whether it is a mana ability used while its player is asked to pay (CR 601.2g). */
const madeWhilePaying = (prompts: readonly Prompt[], e: LoopEntry): boolean =>
  (e.act as { t: string }).t === 'manaAbility' && prompts.some((p) => p.seat === e.seat && p.body.k === 'pay');

/** The loop that is this round, or null when it is none to offer. */
function foundIn(state: GameState, lib: CardLibrary, round: readonly LoopEntry[], delta: Record<string, number>): Found | null {
  const endless = state.zones.stack.length > 0 && round.every(forced) && goesNowhere(delta) && !onItsWay(state, lib, delta);
  if (Object.keys(delta).length === 0 && !endless) return null;
  const seat = ownerOf(state, round);
  // Somebody else drawing cards may come to have an answer: their turn to speak comes each round.
  if (seat === null || Object.keys(delta).some((k) => k.startsWith('+hand|') && k !== '+hand|' + seat)) return null;
  // The same id wherever the round is cut, and in whatever order its things were done.
  const deeds = round.flatMap((x) => deed(x) ?? []).sort();
  const keys = round.map((x) => x.key);
  const turns = keys.map((_, i) => [...keys.slice(i), ...keys.slice(0, i)].join('\n')).sort();
  return { id: hashString(deeds.length > 0 ? deeds.join('\n') : turns[0] as string), seat, period: round.length, delta, ...(endless ? { endless: true as const } : {}) };
}

/** Whether the action is one a player had no say in: passing, or a choice an ability makes them take (CR 733.5). */
function forced(e: LoopEntry): boolean {
  const act = e.act as { t: string; answer?: Json };
  if (act.t === 'pass') return true;
  const k = act.t === 'answer' && typeof act.answer === 'object' && act.answer !== null && 'k' in act.answer ? act.answer.k : null;
  return k === 'orderTriggers' || k === 'targets' || k === 'replacement';
}

/** Whether rounds that change this could go on for ever: nobody comes closer to losing, no library runs out, nothing is worn down. */
const goesNowhere = (delta: Record<string, number>): boolean =>
  !Object.entries(delta).some(([k, d]) => (k.startsWith('~life|') && d < 0) || /^(\+poison|-library|\+damage|\+pcounter)\|/.test(k) || /^\+counter\|\d+\|-\d/.test(k));

/** A number an amount is compared with: of: what is counted (as in a board's keys, null: not told apart); seat: whose, null: anybody's. */
interface Turning { at: number; of: 'life' | 'poison' | 'counter' | 'token' | null; seat: Seat | null }

/**
 * The numbers that something on the table compares an amount with ("if you have 50 or less life", "ten or more
 * counters"): where a loop passes one of them, a round may come out differently. Read off the abilities, whatever they count.
 */
function turningPoints(state: GameState, lib: CardLibrary): Turning[] {
  const out = new Map<string, Turning>();
  /** Who "you" is for the ability that is read. */
  let you: Seat = 0;
  const add = (at: number, of: Turning['of'], seat: Seat | null): void => void out.set([at, of, seat].join('|'), { at, of, seat });
  const plain = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
  /** What the other side of a comparison reads: a player's life, or something not told apart here. */
  const side = (v: unknown, other?: unknown): void => {
    const at = typeof v === 'number' ? v : plain(v) && typeof v.startingLife === 'number' ? state.settings.startingLife + v.startingLife : null;
    if (at === null) return;
    if (plain(other) && 'lifeOf' in other) add(at, 'life', other.lifeOf === 'you' ? you : null);
    else add(at, null, null);
  };
  const walk = (v: unknown, key = '', owner: Record<string, unknown> = {}): void => {
    if (Array.isArray(v)) {
      if (v.length === 2 && typeof v[0] === 'string' && /^(<|<=|=|>=|>|!=)$/.test(v[0]) && typeof v[1] === 'number') {
        // (A mana value or a number of colors is nothing a round moves.)
        if (key === 'n' && owner.c === 'controls') add(v[1], 'token', plain(owner.filter) && (owner.filter.controller ?? 'you') !== 'you' ? null : you);
        else if (key === 'power' || key === 'toughness' || (key === 'n' && typeof owner.kind === 'string')) add(v[1], 'counter', null);
        else if (key !== 'manaValue' && key !== 'colorCount') add(v[1], null, null);
      }
      for (const x of v) walk(x);
    } else if (plain(v)) {
      if ('cmp' in v) { side(v.a, v.b); side(v.b, v.a); }
      if (typeof v.reaches === 'number') add(v.reaches, null, null);
      if (typeof v.poison === 'number') add(v.poison, 'poison', null);
      for (const [k, x] of Object.entries(v)) walk(x, k, v);
    }
  };
  for (const id of [...state.zones.battlefield, ...state.zones.command, ...state.zones.graveyard.flat()]) {
    const d = chars(state, lib, id);
    you = d.controller;
    walk(d.abilities.map((a) => a.ir));
  }
  for (const id of state.zones.stack) {
    you = state.objects[id]?.controller ?? 0;
    walk(state.objects[id]?.stack);
  }
  for (const d of state.delayed) {
    you = d.controller;
    walk(d);
  }
  return [...out.values()];
}

/** Whether rounds that change this still come to a number that something asks for: then they may end by themselves (CR 104.4b speaks of loops that cannot). */
function onItsWay(state: GameState, lib: CardLibrary, delta: Record<string, number>): boolean {
  if (Object.keys(delta).length === 0) return false;
  const now = (JSON.parse(boardOf(state, lib)) as Board).n;
  const points = turningPoints(state, lib);
  return Object.entries(delta).some(([k, d]) => {
    const [what, seat] = k.slice(1).split('|');
    return points.some((p) => (p.of === null || p.of === what || (p.of === 'counter' && what === 'pcounter')) && (p.seat === null || p.seat === Number(seat)) && (p.at - (now[k] ?? 0)) * d >= 0);
  });
}

/** The table at one moment of a chain of automatic passes, and the next event then. */
export interface QuietRound { board: string; seq: number; stack: string; top: Seat | null; holder: Seat }
/** One round of a loop that goes on by itself: what it changes, what is done in it, and what it is called. */
export interface EndlessRound { delta: Record<string, number>; round: LoopEntry[]; steps: string[] }

/**
 * Adds the table as it is now, and gives the round when the last three of automatic play were the same
 * and lead nowhere, else null. The stack is part of the table, so many alike triggers waiting there are no loop.
 */
export function quietlyEndless(state: GameState, lib: CardLibrary, seen: QuietRound[]): EndlessRound | null {
  seen.push({ board: boardOf(state, lib), seq: state.eventSeq, stack: stackRoles(state), top: stackTop(state)?.controller ?? null, holder: state.turn.priority ?? 0 });
  if (seen.length > ROUNDS * MAX_QUIET + 1) seen.shift();
  const n = seen.length;
  const at = (i: number): Board => JSON.parse((seen[i] as QuietRound).board) as Board;
  for (let p = 1; p <= MAX_QUIET && p * ROUNDS < n; p++) {
    const delta = deltaOf(at(n - 1 - p), at(n - 1));
    if (!delta || !goesNowhere(delta) || onItsWay(state, lib, delta)) continue;
    let same = true;
    for (let r = 1; same && r < ROUNDS; r++) same = sameDelta(delta, deltaOf(at(n - 1 - (r + 1) * p), at(n - 1 - r * p)));
    const from = (seen[n - 1 - ROUNDS * p] as QuietRound).seq;
    if (!same || eventsSince(state, from).some(byChance)) continue;
    // Everybody passes once for each thing that resolves.
    const seats = livingSeats(state);
    const pass = toRefs(state, { t: 'pass' });
    const round = seen.slice(n - 1 - p, n - 1).flatMap((q) => [...seats.filter((s) => s >= q.holder), ...seats.filter((s) => s < q.holder)]
      .map((seat): LoopEntry => ({ seat, key: seat + ' ' + keyOf(pass) + ' ' + q.stack, act: pass, stack: q.stack, top: q.top, board: q.board, said: [] })));
    return { delta, round, steps: [...new Set(saidIn(state, lib, eventsSince(state, (seen[n - 1 - p] as QuietRound).seq)))] };
  }
  return null;
}

/** Whose loop it is: who does something in it, else who controls what keeps triggering. */
function ownerOf(state: GameState, round: readonly LoopEntry[]): Seat | null {
  const acts = round.filter((e) => (e.act as { t: string }).t !== 'pass' && (e.act as { t: string }).t !== 'answer').map((e) => e.seat);
  const from = acts.length > 0 ? acts : round.flatMap((e) => (e.top === null ? [] : [e.top]));
  let best: Seat | null = null;
  for (const s of livingSeats(state)) {
    const n = from.filter((x) => x === s).length;
    if (n > 0 && (best === null || n > from.filter((x) => x === best).length)) best = s;
  }
  return best;
}

/** The offer to the seat, while its loop has just come round and it has priority; null otherwise. */
export function loopOffer(state: GameState, seat: Seat): LoopOffer | null {
  const track = state.loops;
  const found = track?.found;
  if (!track || !found || track.place !== place(state) || found.seat !== seat || state.turn.priority !== seat || state.pending !== null || state.agenda.length > 0 || state.stage !== 'playing') return null;
  const round = found.round ?? track.entries.slice(-found.period);
  const max = mostTimes(state, found.delta);
  // A full table: one more round would not come out like the ones before.
  if (max < 1) return null;
  return { id: found.id, steps: [...(found.round && state.zones.stack.length > 0 ? ['First, everything waiting on the stack resolves.'] : []), ...new Set(round.flatMap((e) => e.said))], changes: words(found.delta), max };
}

/** A player who wanted to respond to a loop does something: they had their chance, and the next one gets theirs. */
export function acted(state: GameState, seat: Seat, action: Action): void {
  if (!state.loops?.ask || action.t === 'setStops' || action.t === 'loop' || action.t === 'cancel') return;
  const rest = state.loops.ask.filter((s) => s !== seat);
  if (rest.length > 0) state.loops.ask = rest; else delete state.loops.ask;
}

/** Whether the seat asked to respond to a loop and has not had its chance yet, or is one who can stop it: no setting passes for it. Those who said the lowest number come first. */
export const mustBeAsked = (state: GameState, seat: Seat): boolean => (state.loops?.ask ?? state.loops?.stops ?? []).includes(seat) && state.loops?.place === place(state) && state.zones.stack.length > 0;

// ---------------------------------------------------------------------------------------------
// Agreeing (CR 733.2a, 732.2b)
// ---------------------------------------------------------------------------------------------

/** 1234567 as 1,234,567. */
export const digits = (n: number): string => String(n).replace(/\B(?=(\d{3})+$)/g, ',');
const times = (n: number): string => (n === 1 ? 'once' : digits(n) + ' times');

export function propose(state: GameState, seat: Seat, action: ActionOf<'loop'>): Outcome {
  const offer = loopOffer(state, seat);
  if (!offer || offer.id !== action.id) return { ok: false, reason: 'There is no loop of yours to repeat right now.', fix: null };
  if (!Number.isInteger(action.times) || action.times < 1 || action.times > offer.max) return { ok: false, reason: 'Repeat it 1 to ' + digits(offer.max) + ' times.', fix: null };
  const changes = offer.changes.join(', ');
  emit(state, 'public', { k: 'note', text: 'Seat ' + (seat + 1) + ' wants to repeat a loop ' + times(action.times) + (changes ? '. Each time: ' + changes : '') + '.' });
  const text = 'A loop, to be repeated ' + times(action.times) + ': ' + offer.steps.join(' ') + (changes ? ' Each time: ' + changes + '.' : '') + ' Yes lets it run. No stops it so that you can respond, at once or after as many times as you say.';
  const asked = livingSeats(state).filter((s) => s !== seat).map((s) => makePrompt(state, {
    seat: s, title: 'agreeing to a loop', default: { k: 'yesNo', yes: true },
    body: { k: 'yesNo', text, pick: true, loop: { by: seat, times: action.times, steps: offer.steps, changes: offer.changes } },
  }));
  (state.loops as LoopTrack).proposal = { seat, times: action.times };
  ask(state, asked, { ...task({ k: 'custom', module: 'loops', name: 'agree' }), stage: 1 }, 'parallel');
  return { ok: true };
}

/** Asks everyone still in the game whether a loop that never ends makes it a draw (CR 104.4b). Any one of them may say they can stop it, at once or after so many more rounds. */
export function askDraw(state: GameState, holder: Seat, { delta, round, steps }: EndlessRound): void {
  const changes = words(delta);
  const most = mostTimes(state, delta);
  // Somebody said they could stop it, and had their chances.
  const again = (state.loops?.stops?.length ?? 0) > 0;
  emit(state, 'public', { k: 'note', text: again ? 'Nobody stopped the loop for ' + ROUNDS + ' rounds: everyone is asked again. The game is a draw unless somebody stops it.' : 'A loop that never ends: the game is a draw unless somebody stops it.' });
  const text = (again ? 'Nobody stopped this loop for ' + ROUNDS + ' rounds, and it never ends. ' : 'This loop never ends. ') + steps.join(' ') + ' Yes agrees that the game is a draw. No says that you can stop it, at once or after as many times as you say.';
  const asked = livingSeats(state).map((s) => makePrompt(state, {
    seat: s, title: 'a loop that never ends', default: { k: 'yesNo', yes: true },
    body: { k: 'yesNo', text, pick: true, loop: { by: holder, times: most, steps, changes, draw: true, ...(again ? { again: true as const } : {}) } },
  }));
  // Shown anew three times before anyone is asked again.
  state.loops = { place: place(state), entries: [], proposal: { seat: holder, times: most, endless: { delta, round } } };
  ask(state, asked, { ...task({ k: 'custom', module: 'loops', name: 'draw' }), stage: 1 }, 'parallel');
}

/**
 * After an action: asks about a draw when it was the third round of a loop that never ends. Whether it did. The rounds are
 * counted from the last answer, and nothing passes for those who said they can stop it: they had a chance in each.
 */
export function offerDraw(state: GameState): boolean {
  const track = state.loops;
  const holder = state.turn.priority;
  if (!track?.found?.endless || track.ask !== undefined || holder === null || state.pending !== null || state.agenda.length > 0 || state.stage !== 'playing') return false;
  const round = track.entries.slice(-track.found.period);
  askDraw(state, holder, { delta: track.found.delta, round, steps: [...new Set(round.flatMap((e) => e.said))] });
  return true;
}

/** One player who wants to respond at once is enough: the others are not kept waiting for. Nobody can stop it sooner. */
export function answered(state: GameState, seat: Seat, promptId: string, answer: Answer): void {
  const group = state.pending;
  const body = group?.prompts.find((p) => p.id === promptId)?.body;
  if (!group || answer.k !== 'yesNo' || body?.k !== 'yesNo' || !body.loop) return;
  const said = body.loop.draw ? (answer.yes ? ' agrees to a draw.' : answer.after ? ' can stop the loop, and lets it run ' + times(answer.after) + ' first.' : ' wants to stop the loop.') : answer.yes ? ' lets the loop run.'
    : answer.after ? ' lets the loop run ' + times(answer.after) + ', then wants to respond.' : ' wants to respond to the loop.';
  emit(state, 'public', { k: 'note', text: 'Seat ' + (seat + 1) + said });
  if (!answer.yes && !answer.after) group.answers = group.answers.map((a) => a ?? { k: 'yesNo', yes: true });
}

export function runTask(state: GameState, _lib: CardLibrary, t: TaskOf<'custom'>): void {
  // Asked again by a fix: the table is not the one the loop was shown on.
  if (t.stage === 0) return void delete state.loops;
  const { prompts, answers } = takeAnswers(state);
  // CR 733.2b: whoever wants to act soonest decides how far it goes.
  const limits = answers.map((a) => (a.k === 'yesNo' && !a.yes ? a.after ?? 0 : Infinity));
  const least = Math.min(...limits);
  // Several who said the same number each get their chance.
  const no = least === Infinity ? [] : limits.flatMap((x, i) => (x === least ? [i] : []));
  const track = state.loops;
  const proposal = track?.proposal;
  if (track) delete track.proposal;
  if (t.name === 'draw') {
    // Fixed by hand meanwhile: play goes on, and it is noticed again if it still never ends.
    if (!track || !proposal) return;
    const stops = prompts[no[0] ?? -1]?.seat;
    // Somebody left meanwhile, and what they had with them: whether it still goes on for ever is another question (CR 800.4a).
    if (stops === undefined && prompts.some((p) => !isPlaying(state, p.seat))) return void delete state.loops;
    if (stops === undefined) {
      // CR 104.4b: a draw for everyone still in the game.
      finishGame(state, []);
      return;
    }
    // They have every chance once the first had theirs; when three rounds go by all the same, everyone is asked again (offerDraw).
    track.stops = limits.flatMap((x, i) => (x < Infinity ? [(prompts[i] as Prompt).seat] : []));
    if (least > 0 && proposal.endless && prompts.every((p) => isPlaying(state, p.seat))) {
      // So many rounds first (CR 733.2b), then their chance.
      const { delta, round } = proposal.endless;
      track.run = { times: Math.min(least, mostTimes(state, delta)), done: 0, owner: proposal.seat, delta, round, respond: no.map((i) => (prompts[i] as Prompt).seat), hold: true };
      return;
    }
    // Play goes on to their next chance to act, where nothing passes for them.
    if (isPlaying(state, stops)) track.ask = [stops];
    return;
  }
  if (!track || !proposal || !track.found || !isPlaying(state, proposal.seat) || state.turn.priority !== proposal.seat || prompts.some((p, i) => !no.includes(i) && !isPlaying(state, p.seat))) {
    emit(state, 'public', { k: 'note', text: 'The table changed, so the loop is not repeated.' });
    return;
  }
  // Carried out by the engine once this task is done (engine.apply): it plays actions, which a task cannot.
  const { seat: owner, period, delta, round, endless } = track.found;
  track.run = { times: Math.min(proposal.times, least), done: 0, owner, delta, round: round ?? track.entries.slice(-period), ...(round ? { settle: true as const } : {}), ...(endless ? { hold: true as const } : {}), ...(no.length === 0 ? {} : { respond: no.map((i) => (prompts[i] as Prompt).seat) }) };
}

/** An agreed loop is being played: nobody may act until it is done, or a fix ends it. */
export const readyToRun = (state: GameState): boolean => state.loops?.run !== undefined || state.pileRun === true;

/** From the proposal until the loop is done: a player's undo takes all of it back at once. */
export const loopUnderWay = (state: GameState): boolean => readyToRun(state) || (state.pending?.prompts.some(loopPrompt) ?? false);

// ---------------------------------------------------------------------------------------------
// Counting rounds instead of playing them
// ---------------------------------------------------------------------------------------------

/** Whether a round changes only numbers, tokens and mana that can be made many at once, and effects that may be the same each time (folding.ts): rounds need not be played then. */
export const canLeap = (delta: Record<string, number>): boolean => Object.keys(delta).every((k) => k === '+effects' || /^.(life|poison|pcounter|counter|damage|token|mana)\|/.test(k));
const makes = (delta: Record<string, number>): boolean => Object.keys(delta).some((k) => /^.(token|mana)\|/.test(k));

/** Whether all a round does with the library of this player is to put its cards into their graveyard (CR 701.17). */
const onlyMills = (delta: Record<string, number>, seat: number): boolean =>
  (delta['-library|' + seat] ?? 0) < 0 && delta['+graveyard|' + seat] === -(delta['-library|' + seat] ?? 0) && !('+hand|' + seat in delta);

/**
 * What the rounds change from here on, when this one differed only in that a library had too few cards left to mill (CR 701.17b);
 * null when it differed in anything else, or when nothing would be left to do.
 */
function ranOut(state: GameState, delta: Record<string, number>, got: Record<string, number> | null): Record<string, number> | null {
  if (!got) return null;
  const rest = { ...delta };
  const now = { ...got };
  for (const { seat } of state.players) {
    if (!onlyMills(delta, seat) || (state.zones.library[seat] ?? []).length > 0) continue;
    const milled = -(got['-library|' + seat] ?? 0);
    if (milled !== (got['+graveyard|' + seat] ?? 0)) return null;
    for (const d of [rest, now]) { delete d['-library|' + seat]; delete d['+graveyard|' + seat]; }
  }
  return Object.keys(rest).length > 0 && sameDelta(rest, now) ? rest : null;
}

/** How often a loop may be repeated from here; pile: or the triggers of a pile (piles.ts). */
export function mostTimes(state: GameState, delta: Record<string, number>, pile = false): number {
  let most = canLeap(delta) ? MAX_LOOP_TIMES : MAX_PLAYED;
  // A round that moves cards takes them out of a library, and does so for as long as there are any.
  // One who only mills holds nobody up: the others go on once that library is empty (ranOut).
  let milled = 0;
  for (const p of state.players) {
    const cards = -(delta['-library|' + p.seat] ?? 0);
    if (cards <= 0) continue;
    const rounds = (state.zones.library[p.seat] ?? []).length / cards;
    if (onlyMills(delta, p.seat)) milled = Math.max(milled, Math.ceil(rounds));
    else most = Math.min(most, Math.max(1, Math.floor(rounds)));
  }
  if (Object.keys(delta).some((k) => k.startsWith('-library|') && onlyMills(delta, Number(k.split('|')[1])))) most = Math.min(most, Math.max(1, milled));
  // Effects that do not become one pile up, unless they are of the tokens a round makes: those are made with them (makeMore).
  const left = delta['+effects'] ?? 0;
  // (Of a pile of triggers no rounds were played by hand that would show it: leap finds out.)
  if (left > 0 && !pile && !Object.keys(delta).some((k) => k.startsWith('+token|'))) {
    const folded = copyOf(state);
    fold(folded);
    // (Three rounds were played by hand: two of them are in the third.)
    if (piled(state) - piled(folded) < (ROUNDS - 1) * left) most = Math.min(most, Math.max(1, Math.floor((MAX_PILED - piled(state)) / left)));
  }
  const sum = (what: RegExp): number => Object.entries(delta).reduce((n, [k, d]) => n + (what.test(k) ? d : 0), 0);
  const tokens = sum(/^.token\|/);
  if (tokens > 0) most = Math.min(most, Math.floor((MAX_SWARM - tally(state.zones.battlefield.map((id) => state.objects[id] as GameObject))) / tokens));
  for (const p of state.players) {
    const mana = sum(new RegExp('^.mana\\|' + p.seat + '\\|'));
    if (mana > 0) most = Math.min(most, Math.floor((MAX_POOL - p.pool.length) / mana));
  }
  return Math.max(0, most);
}

/**
 * Makes the tokens and mana of so many rounds (delta: of two exact boards), each like the newest of its kind, which the last round
 * made. More than MIN_LEAP tokens become a swarm, with a few left on their own beside it. False when a token
 * cannot simply be made again: it is attached to or paired with something, or there is no room.
 */
function makeMore(state: GameState, lib: CardLibrary, delta: Record<string, number>, rounds: number): boolean {
  const log = state.turn.log;
  for (const [key, d] of Object.entries(delta)) {
    const [what, seat] = key.slice(1).split('|');
    if (what === 'mana') {
      const pool = state.players[Number(seat)]?.pool ?? [];
      // The last d of that kind are what one round made.
      const units = pool.filter((u) => manaKey(Number(seat), u, true) === key).slice(-d);
      for (let i = 0; i < rounds; i++) pool.push(...clone(units));
    } else if (what === 'token') {
      const like = state.zones.battlefield.map((id) => state.objects[id] as GameObject).reverse()
        .find((o) => o.kind === 'token' && o.many === undefined && tokenKey(state, o, (o.status.faceDown || !canSee(state, o, null) ? null : printedName(state, lib, o)) ?? 'a face-down card', true) === key);
      if (!like || like.attachedTo !== null || like.paired || like.linked) return false;
      // Those of a kind that did different things this turn ("triggers only twice each turn") are not alike: what a new one would have done is not known.
      const counted = countedOf(state);
      const kin = state.zones.battlefield.map((id) => state.objects[id] as GameObject).filter((o) => o.kind === 'token' && o.controller === like.controller && JSON.stringify(o.tokenDef) === JSON.stringify(like.tokenDef));
      const did = (o: GameObject): string => (counted.get(o.id) ?? '') + JSON.stringify(o.usedAbilities);
      if (kin.some((o) => did(o) !== did(like))) return false;
      const own = Object.entries(log?.counts ?? {}).filter(([k]) => k.startsWith(like.id + ':'));
      const wanted = rounds * d;
      const swarms = wanted > MIN_LEAP && canSwarm(like);
      const alone = swarms ? LOOSE : wanted;
      if (state.zones.battlefield.length + alone + 1 > MAX_BATTLEFIELD) return false;
      const taken = idTaken(state);
      const entered = log?.entered?.includes(like.id) ? log.entered : null;
      const asEntered = log?.asEntered?.find((x) => x.id === like.id);
      const add = (many: number): void => {
        const id = freshId(state, taken);
        const one = { ...clone(like), id, timestamp: stamp(state) };
        setMany(one, many);
        state.objects[id] = one;
        state.zones.battlefield.push(id);
        entered?.push(id);
        if (log?.gotCounters?.includes(like.id)) log.gotCounters.push(id);
        // (Who put them there. How many is added up in growPast.)
        const put = (log?.plusPut ?? []).filter((x) => x.at === like.id);
        for (const by of new Set(put.map((x) => x.by))) log?.plusPut?.push({ ...(put.find((x) => x.by === by) as (typeof put)[number]), n: 0, at: id });
        if (asEntered) {
          const was = { ...clone(asEntered), id };
          setMany(was, many);
          log?.asEntered?.push(was);
        }
        if (log?.counts) for (const [k, n] of own) log.counts[id + k.slice(like.id.length)] = n;
        speakAlso(state, like.id, id);
      };
      for (let i = 0; i < alone; i++) add(1);
      if (!swarms) continue;
      // One swarm of a kind is enough, unless something speaks of one of the two only.
      const same = (o: GameObject): string => JSON.stringify({ ...o, id: '', timestamp: 0, many: 0 });
      const old = spokenOf(state, like.id) ? undefined : state.zones.battlefield.map((id) => state.objects[id] as GameObject)
        .find((o) => o.many !== undefined && same(o) === same(like) && !spokenOf(state, o.id));
      if (old) {
        setMany(old, howMany(old) + wanted - alone);
        const was = log?.asEntered?.find((x) => x.id === old.id);
        if (was) setMany(was, howMany(was) + wanted - alone);
      } else add(wanted - alone);
    }
  }
  return true;
}

/** A number of the state that moves by the same amount each round. */
interface Climb { on: Record<string, unknown>; key: string; from: number; by: number; life: boolean }

/** Finds the numbers that moved equally from a to b and from b to c. on: the same place in the copy they are to be changed in. */
function climbs(a: unknown, b: unknown, c: unknown, on: unknown, out: Climb[]): void {
  const plain = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
  if (!plain(a) || !plain(b) || !plain(c) || !plain(on)) return;
  // A list that grows is a list of what happened, not a count for each seat.
  if (Array.isArray(c) && (!Array.isArray(a) || !Array.isArray(b) || a.length !== c.length || b.length !== c.length)) return;
  for (const key of Object.keys(c)) {
    const [x, y, z] = [a[key], b[key], c[key]];
    if (typeof z !== 'number') climbs(x, y, z, on[key], out);
    else if (typeof x === 'number' && typeof y === 'number' && z !== y && z - y === y - x) out.push({ on, key, from: z, by: z - y, life: false });
  }
}

/** Every number of the table that a round moves: on players and permanents, and what the turn has counted (life gained this turn). */
function climbsOf(a: GameState, b: GameState, c: GameState, on: GameState): Climb[] {
  const out: Climb[] = [];
  for (const [i, p] of on.players.entries()) {
    const [x, y, z] = [a.players[i], b.players[i], c.players[i]];
    if (!x || !y || !z) continue;
    if (z.life !== y.life && z.life - y.life === y.life - x.life) out.push({ on: p as unknown as Record<string, unknown>, key: 'life', from: z.life, by: z.life - y.life, life: true });
    climbs({ poison: x.poison }, { poison: y.poison }, { poison: z.poison }, p, out);
    climbs(x.counters, y.counters, z.counters, p.counters, out);
    climbs(x.castNames, y.castNames, z.castNames, p.castNames, out);
  }
  for (const id of on.zones.battlefield) {
    const [x, y, z, o] = [a.objects[id], b.objects[id], c.objects[id], on.objects[id]];
    if (!x || !y || !z || !o) continue;
    climbs(x.counters, y.counters, z.counters, o.counters, out);
    climbs({ damage: x.damage }, { damage: y.damage }, { damage: z.damage }, o, out);
  }
  // Bonuses, shields and the like that are one each (leap folds them).
  const [was, then, is] = [amounts(a), amounts(b), amounts(c)];
  for (const [key, { on: place, keys }] of amounts(on)) for (const k of keys) {
    const [x, y, z] = [was, then, is].map((m) => m.get(key)?.on[k]);
    if (typeof x === 'number' && typeof y === 'number' && typeof z === 'number' && z !== y && z - y === y - x) out.push({ on: place, key: k, from: z, by: z - y, life: false });
  }
  // turn and noted are places in the game, not amounts; the lists of what happened stay as they are.
  const log = Object.fromEntries(Object.entries(c.turn.log ?? {}).filter(([k]) => k !== 'turn' && k !== 'noted'));
  climbs(a.turn.log, b.turn.log, log, on.turn.log, out);
  return out;
}

/** What the turn remembers of each thing that died, entered or was cast, as it then was (turnFacts.ts). */
const HISTORY = ['asDied', 'asEntered', 'asCast', 'asAttacked'] as const;
/** And what it remembers with an amount to each. */
const SUMS = ['plusPut', 'noncombatBy'] as const;
const sumIn = (s: GameState, key: (typeof SUMS)[number]): number => (s.turn.log?.[key] ?? []).reduce((n, x) => n + x.n, 0);
const goneIn = (s: GameState): Derived[] => (s.turn.log?.asGone ?? []).map((x) => x.d);
/** How much longer each of those lists got from b to c, and how long it is. */
const pastOf = (b: GameState, c: GameState): { from: number; by: number }[] => [
  ...HISTORY.map((key) => [tally(b.turn.log?.[key] ?? []), tally(c.turn.log?.[key] ?? [])]),
  [tally(goneIn(b)), tally(goneIn(c))], ...SUMS.map((key) => [sumIn(b, key), sumIn(c, key)]),
].flatMap(([was = 0, is = 0]) => (is > was ? [{ from: is, by: is - was }] : []));
/** Of a list that is only asked whether there is one, or how many cards: so many of each round are remembered. */
const KEPT = 1000;

/** Has far remember so many rounds more, each like the one from b to c: what that round added stands for as many. false: which of them to count is not known. */
function growPast(b: GameState, c: GameState, far: GameState, rounds: number): boolean {
  for (const key of HISTORY) {
    const [was, is, on] = [b.turn.log?.[key] ?? [], c.turn.log?.[key] ?? [], far.turn.log?.[key] ?? []];
    const each = tally(is) - tally(was);
    if (each <= 0) continue;
    // (Without many, not with 0 in its place: where a number stands in the record would tell a stack from one.)
    const look = ({ id: _id, many: _many, ...x }: Derived): string => JSON.stringify({ ...x, timestamp: 0 });
    // What is still to be remembered of each kind: what the round added, so many times, less the tokens that makeMore has remembered already.
    const short = new Map<string, { like: Derived; many: number }>();
    for (const x of is.slice(was.length)) {
      const kind = short.get(look(x));
      const many = howMany(x) * rounds;
      if (kind) kind.many += many; else short.set(look(x), { like: x, many });
    }
    for (const [i, x] of on.entries()) {
      const made = howMany(x) - (i < is.length ? howMany(is[i]) : 0);
      if (made === 0) continue;
      const kind = short.get(look(x));
      if (!kind || kind.many < made) return false;
      kind.many -= made;
    }
    // (Beside what there was, under ids of their own: "other" creatures leave out one of them, not all.)
    for (const { like, many } of short.values()) {
      if (many === 0) continue;
      const others = { ...clone(like), id: freshId(far) };
      setMany(others, many);
      on.push(others);
    }
  }
  const [was, is, on] = [b.turn.log, c.turn.log, far.turn.log];
  if (!is || !on) return true;
  for (const { to, d } of (is.asGone ?? []).slice(was?.asGone?.length ?? 0)) {
    const many = { ...clone(d), id: freshId(far) };
    setMany(many, howMany(d) * rounds);
    on.asGone?.push({ to, d: many });
  }
  on.plusPut?.push(...(is.plusPut ?? []).slice(was?.plusPut?.length ?? 0).map((x) => ({ ...x, n: x.n * rounds })));
  on.noncombatBy?.push(...(is.noncombatBy ?? []).slice(was?.noncombatBy?.length ?? 0).map((x) => ({ ...clone(x), n: x.n * rounds })));
  const buried = (is.intoGraveyard ?? []).slice(was?.intoGraveyard?.length ?? 0).filter((x) => !x.token);
  for (let i = 0; i < Math.min(rounds, KEPT); i++) on.intoGraveyard?.push(...clone(buried));
  return true;
}

/** Rounds that are the triggers of a pile (piles.ts). round: plays one; skip: takes so many off the pile, when there are more. */
interface Pile { round: (s: GameState) => GameState | null; skip: (s: GameState, rounds: number) => boolean }

/**
 * The tables remembered of earlier actions, as they would be had the rounds just counted come before them: else those rounds
 * would look like one that did all of it, and that would be offered as the loop (notice).
 */
function catchUp(state: GameState, delta: Record<string, number>, rounds: number): void {
  for (const e of state.loops?.entries ?? []) {
    if (e.board === '') continue;
    const board = JSON.parse(e.board) as Board;
    for (const [key, d] of Object.entries(delta)) board.n[key] = (board.n[key] ?? 0) + d * rounds;
    e.board = JSON.stringify(board);
  }
}

/**
 * Takes up to want rounds at once: plays two to see what moves, adds or makes the rest, and plays two more.
 * Those not coming out the same (something on the table asks for 50 life, say) means it went too far,
 * and it tries fewer. full: a number got as high as it can be exact, so no more rounds can follow. null: it cannot be done here, or not enough is left to do; nothing was changed.
 */
export function leap(start: GameState, lib: CardLibrary, perform: Perform, run: LoopRun, want: number, pile?: Pile): { state: GameState; rounds: number; full: boolean } | null {
  const making = makes(run.delta);
  const least = making || '+effects' in run.delta ? MIN_MAKING : MIN_LEAP;
  if (!canLeap(run.delta) || want < least) return null;
  const board = (s: GameState, exact = false): Board => JSON.parse(boardOf(s, lib, exact)) as Board;
  /** What each round changes, told apart exactly: known after the first. A loop whose tokens grow has a different one each round, and is played. */
  let exactly: Record<string, number> | null = null;
  /** The table one ordinary round later, or null when the round was not like the ones before. */
  const next = (s: GameState): GameState | null => {
    let after = copyOf(s);
    if (pile) {
      const played = pile.round(after);
      if (!played) return null;
      after = played;
    } else if (playRound(after, lib, perform, run, null) !== null) return null;
    if (!sameDelta(run.delta, deltaOf(board(s), board(after)))) return null;
    fold(after);
    if (shapeOf(s, !making) !== shapeOf(after, !making)) return null;
    const change = deltaOf(board(s, true), board(after, true));
    exactly ??= change;
    return change !== null && sameDelta(change, exactly) ? after : null;
  };
  const first = copyOf(start);
  fold(first);
  const b = next(first);
  const c = b && next(b);
  if (!b || !c || !exactly) return null;
  // Effects that are more each round all the same: they pile up, and are played.
  if (!making && '+effects' in exactly) return null;
  // Each amount has to move alike, or adding it up would come to something else ("double its power").
  const [then, is] = [amounts(b), amounts(c)];
  for (const [key, { on, keys }] of amounts(first)) for (const k of keys) {
    const [x, y, z] = [on[k], then.get(key)?.on[k], is.get(key)?.on[k]] as (number | undefined)[];
    if (x !== undefined && y !== undefined && z !== undefined && z - y !== y - x) return null;
  }
  const made: Record<string, number> = exactly;
  /** The table so many rounds after c. */
  const goTo = (rounds: number): GameState | null => {
    const far = copyOf(c);
    for (const m of climbsOf(first, b, c, far)) m.on[m.key] = m.from + m.by * rounds;
    return (making && !makeMore(far, lib, made, rounds)) || !growPast(b, c, far, rounds) || (pile && !pile.skip(far, rounds)) ? null : far;
  };
  // All that a round changes has to be among what was found, or counting would leave it out.
  const one = goTo(1);
  if (!one || !sameDelta(made, deltaOf(board(c, true), board(one, true)))) return null;
  let most = want - 2 - LANDING;
  let exact = Infinity;
  /** Power and toughness that a bonus moves: something may ask for them, and a creature with no toughness left dies. */
  const sizes = !('+effects' in run.delta) ? [] : c.zones.battlefield.flatMap((id) => {
    if (!b.objects[id]) return [];
    const [y, z] = [chars(b, lib, id), chars(c, lib, id)];
    return ([[y.power, z.power], [y.toughness, z.toughness]] as const).flatMap(([p, q]) => (p !== null && q !== null && p !== q ? [{ from: q, by: q - p }] : []));
  });
  for (const m of [...climbsOf(first, b, c, copyOf(c)), ...sizes]) {
    // Exact numbers only, and nobody's life is counted past zero: the round that ends it is played (CR 704.5a).
    exact = Math.min(exact, Math.floor((Number.MAX_SAFE_INTEGER - Math.abs(m.from)) / Math.abs(m.by)) - LANDING);
    // (Counters too: one permanent may lose what another of its name gets, which the counts of the table do not show.)
    if (m.by < 0 && m.from > 0) most = Math.min(most, Math.floor((m.from - 1) / -m.by) - LANDING);
  }
  for (const { from, by } of pastOf(b, c)) exact = Math.min(exact, Math.floor((Number.MAX_SAFE_INTEGER - from) / by) - LANDING);
  const full = exact < most;
  most = Math.min(most, exact);
  // Something may happen only while a number is between two others: a landing past both would not show it. So the rounds
  // where a number passes one that the table asks for are tried out, and the counting ends before one that is different.
  const moving = climbsOf(first, b, c, copyOf(c)).map(({ from, by }) => ({ from, by })).concat(pastOf(b, c), sizes);
  if (making) {
    for (const seat of new Set(Object.keys(made).filter((k) => k.startsWith('+token|')).map((k) => Number(k.split('|')[1])))) {
      const by = Object.entries(made).reduce((n, [k, d]) => n + (k.startsWith('+token|' + seat + '|') ? d : 0), 0);
      const theirs = c.zones.battlefield.map((id) => c.objects[id] as GameObject).filter((o) => o.controller === seat);
      const of = [theirs, theirs.filter((o) => chars(c, lib, o.id).types.includes('creature')), theirs.filter((o) => o.kind === 'token')];
      for (const from of new Set(of.map(tally))) moving.push({ from, by });
    }
  }
  const tries = new Set<number>();
  for (const { at } of turningPoints(c, lib)) for (const m of moving) {
    const r = Math.floor((at - m.from) / m.by);
    if (r >= -1 && r <= most) tries.add(Math.max(0, r - 1));
  }
  for (const [i, r] of [...tries].sort((x, y) => x - y).entries()) {
    let there = i < MAX_TRIES ? goTo(r) : null;
    for (let k = 0; there && k < LANDING + 2; k++) there = next(there);
    if (there) continue;
    most = Math.min(most, r - LANDING);
    break;
  }
  for (let rounds = most; rounds >= least - 2 - LANDING; rounds = Math.floor(rounds / 4)) {
    let end = goTo(rounds);
    if (end) catchUp(end, run.delta, rounds);
    for (let i = 0; end && i < LANDING; i++) end = next(end);
    if (end) return { state: end, rounds: 2 + rounds + LANDING, full: full && rounds === most };
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Carrying it out (CR 733.2c)
// ---------------------------------------------------------------------------------------------

/** Plays one action on the state itself and lets the game settle; a refusal may leave it half done. */
export type Perform = (state: GameState, seat: Seat, action: Action) => Outcome;

/** Events told of a whole shortcut: the lines a table needs, not each round again. */
const TOLD: readonly string[] = ['lost', 'left', 'gameOver', 'note'];

/** The states of a loop being played on which something happened that cannot be taken back: a trial that is thrown away takes that with it. */
const SHOWN = new WeakSet<GameState>();
export const markShown = (state: GameState): void => void SHOWN.add(state);
export const wasShown = (state: GameState): boolean => SHOWN.has(state);

export const copyOf = (state: GameState): GameState => {
  const { events, ...rest } = state;
  const copy = { ...clone(rest), events: events.slice() } as GameState;
  if (SHOWN.has(state)) SHOWN.add(copy);
  return copy;
};

/**
 * Plays the next part of an agreed shortcut: whole rounds, until enough work was done for one go
 * (readyToRun still holds then, and engine.goOn plays the next part), it is finished, or it is cut short.
 */
export function run(start: GameState, lib: CardLibrary, perform: Perform): { state: GameState; events: GameEvent[] } {
  const going = (start.loops as LoopTrack).run as LoopRun;
  delete (start.loops as LoopTrack).run;
  if (going.hold) (start.loops as LoopTrack).hold = true;
  const told: GameEvent[] = [];
  let state = start;

  /** On to the next chance to act of the first player who wants to respond; nothing passes for any of them. */
  const letRespond = (wanting: readonly Seat[], play: boolean): void => {
    const seats = wanting.filter((s) => isPlaying(state, s));
    if (state.stage !== 'playing' || seats.length === 0) return;
    state.loops = { ...(state.loops ?? { place: place(state), entries: [] }), ask: seats };
    if (!play) return;
    const safe = copyOf(state);
    const r = going.settle ? settle(state, lib, perform, seats) : playRound(state, lib, perform, going, seats);
    if (r?.undone) state = safe;
    else told.push(...(r?.events ?? []));
  };
  /** Nothing of a loop that is over holds the players up any more; who may respond or can stop it is kept. */
  const letGo = (): void => {
    if (going.hold && state.loops) state.loops = { place: place(state), entries: [], ...(state.loops.ask ? { ask: state.loops.ask } : {}), ...(state.loops.stops ? { stops: state.loops.stops } : {}) };
  };
  if (going.respond !== undefined && going.times === 0) {
    letRespond(going.respond, true);
    letGo();
    return { state, events: told };
  }

  let why = '';
  if (going.settle) {
    delete going.settle;
    const safe = copyOf(state);
    const r = settle(state, lib, perform, null);
    if (r?.undone) state = safe;
    else told.push(...(r?.events ?? []));
    why = r?.why ?? '';
  }
  let done = going.done;
  /** Rounds played one by one since the last that were counted. */
  let played = going.played ?? 0;
  for (let work = 0; done < going.times && why === '' && work < WORK_AT_ONCE; work += going.round.length * weight(state)) {
    // Asked for more than are played one by one: count them as soon as that can be done, and look again now and then.
    if ((going.times > COUNT_PAST || makes(going.delta) || '+effects' in going.delta) && played % MIN_LEAP === 0) {
      const far = leap(state, lib, perform, going, going.times - done);
      if (far) {
        state = far.state;
        done += far.rounds;
        played = 0;
        if (far.full) why = 'a number is as high as the game can count';
        continue;
      }
      // Trying cost some rounds itself: the next is played in another part.
      played += 1;
      work += TRIED * going.round.length * weight(state);
      continue;
    }
    if (played >= MAX_PLAYED) {
      why = 'the rest cannot be counted, only played one by one';
      break;
    }
    played += 1;
    const pile = piled(state);
    const safe = copyOf(state);
    const before = JSON.parse(boardOf(state, lib)) as Board;
    const r = playRound(state, lib, perform, going, null);
    if (r?.undone) {
      state = safe;
      why = r.why;
    } else if (r) {
      told.push(...r.events);
      why = r.why;
      // A round cut short by its last action was still played.
      if (r.whole) done += 1;
    } else {
      done += 1;
      const got = done < going.times ? deltaOf(before, JSON.parse(boardOf(state, lib)) as Board) : going.delta;
      if (!sameDelta(going.delta, got)) {
        const rest = ranOut(state, going.delta, got);
        if (rest) going.delta = rest;
        else why = 'that round did not come out like the ones before';
      }
    }
    if (why === '' && done < going.times) {
      const now = piled(state);
      if (now > pile && (now >= MAX_PILED || now * state.zones.battlefield.length >= MAX_APPLIED)) why = 'each leaves an effect that counts by itself, and the table holds no more of them (' + digits(now) + ')';
      else if (state.effects.some((e) => e.modify.k === 'addPT' && [e.modify.power, e.modify.toughness].some((n) => typeof n === 'number' && Math.abs(n) > MAX_LOOP_TIMES / 4))) why = 'a number is as high as the game can count';
    }
  }
  if (why === '' && done < going.times) {
    state.loops = { ...(state.loops ?? { place: place(state), entries: [] }), run: { ...going, done, played } };
    return { state, events: told };
  }
  if (!going.hold) notice(state, lib, perform);
  const text = why === '' ? 'The loop was repeated ' + times(done) + '.' : 'The loop stopped after ' + digits(done) + ' of ' + digits(going.times) + ' repeats: ' + why + '.';
  told.push(emit(state, 'public', { k: 'note', text }));
  if (going.respond !== undefined) letRespond(going.respond, why === '');
  letGo();
  return { state, events: told };
}

/** What one action costs about: everything on the battlefield is looked at, with everything that applies to it. */
export const weight = (state: GameState): number => {
  const [things, effects] = [state.zones.battlefield.length, piled(state)];
  return 50 + things + 2 * effects + (things * effects) / 10;
};

interface Cut { why: string; events: GameEvent[]; undone?: true; whole?: boolean; chance?: true }

/** One round on the state itself; null when it was played to its end. undone: the state is to be thrown away. */
function playRound(state: GameState, lib: CardLibrary, perform: Perform, { round, owner, hold }: Pick<LoopRun, 'round' | 'owner' | 'hold'>, respond: readonly Seat[] | null): Cut | null {
  const cut = (why: string): Cut => ({ why, events: [] });
  for (const [i, e] of round.entries()) {
    const act = e.act as { t: string; question?: string; answer?: Json };
    for (let tries = 0; ; tries++) {
      if (tries > state.seats) return cut('the players did not pass as before');
      let action: Action;
      let seat = e.seat;
      if (isWaiting(state)) {
        const prompt = openPrompts(state).find((p) => p.seat === e.seat) ?? openPrompts(state)[0] as Prompt;
        if (madeWhilePaying([prompt], e)) action = fromRefs(state, e.act, new Set()) as Action;
        else if (act.t !== 'answer' || act.question !== questionOf(state, prompt)) return cut('there is a new decision to make');
        else action = { t: 'answer', prompt: prompt.id, answer: answerNow(state, prompt, act.answer as Json) };
      } else {
        const holder = state.turn.priority;
        if (respond !== null && holder !== null && respond.includes(holder) && state.zones.stack.length > 0) return cut('');
        const same = stackRoles(state) === e.stack;
        // Someone who passed by hand before may have a setting that does it now.
        if (act.t === 'pass' && !same && holder !== e.seat) break;
        if (act.t === 'answer' || holder === null || !same) return cut('something else is happening now');
        if (holder !== e.seat) {
          // Everyone else agreed to let it run, so a stop of theirs is passed; its owner's choices are their own.
          if (act.t !== 'pass' || (holder === owner && !hold)) return cut('the players did not pass as before');
          seat = holder;
          action = { t: 'pass' };
        } else action = fromRefs(state, e.act, new Set()) as Action;
      }
      const end = playOne(state, lib, perform, seat, action);
      if (end) return end.undone ? end : { ...end, whole: i === round.length - 1 && seat === e.seat };
      if (seat === e.seat) break;
    }
  }
  return null;
}

/** One action of a loop on the state itself; null when the loop can go on after it. */
export function playOne(state: GameState, lib: CardLibrary, perform: Perform, seat: Seat, action: Action, most?: number): Cut | null {
  const from = state.eventSeq;
  const note = beforeAction(state, seat, action);
  const r = perform(state, seat, action);
  if (!r.ok) return { why: 'it cannot be done again', events: [], undone: true };
  const events = eventsSince(state, from);
  remember(state, lib, note, events, null, most);
  const out = events.find((ev) => ev.e.k === 'lost' || ev.e.k === 'left');
  const told = events.filter((ev) => TOLD.includes(ev.e.k));
  if (state.stage === 'over' || state.result !== null) return { why: 'the game is over', events: told };
  if (out && (out.e.k === 'lost' || out.e.k === 'left')) return { why: 'Seat ' + (out.e.seat + 1) + ' is out of the game', events: told };
  if (events.some(byChance)) return { why: 'chance or hidden cards came into it', events: told, chance: true };
  return null;
}

/** Everyone passes until nothing is on the stack (null), or respond has priority, or something else comes up. */
function settle(state: GameState, lib: CardLibrary, perform: Perform, respond: readonly Seat[] | null): Cut | null {
  for (let i = 0; state.zones.stack.length > 0; i++) {
    const holder = state.turn.priority;
    if (isWaiting(state)) return { why: 'there is a new decision to make', events: [] };
    if (respond !== null && holder !== null && respond.includes(holder)) return { why: '', events: [] };
    if (holder === null || i >= MAX_SETTLE) return { why: 'the stack does not come to an end', events: [] };
    const end = playOne(state, lib, perform, holder, { t: 'pass' });
    if (end) return end;
  }
  return null;
}

export function answerNow(state: GameState, prompt: Prompt, answer: Json): Answer {
  if (answer === 'default') return prompt.default;
  if (prompt.body.k === 'orderTriggers') {
    const items = prompt.body.items;
    return { k: 'orderTriggers', order: (answer as { order: number[] }).order.map((i) => items[i]?.id ?? '') };
  }
  return fromRefs(state, answer, new Set()) as Answer;
}
