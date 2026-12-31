// The loop shortcut (CR 733.2, taking shortcuts; docs/RULES-ENGINE.md section 2.7).
//
// Three rounds of the same loop played by hand are noticed; the player whose loop it is may then say
// how many times to repeat it. Every other player lets it run or asks to respond first, which stops it
// so that they can. The repeating plays the recorded actions again through the ordinary rules, and
// ends at the first thing that is not as it was: it never answers a question nobody has seen.
//
// Past MAX_PLAYED repeats nobody could play each round: a loop that only moves numbers (life, counters,
// damage) then has most of its rounds counted instead of played (leap), with rounds played before and
// after to see that they still come out the same.
//
// Object ids are new each round, so an action is remembered by what its objects are (role), and the
// table by counts of what is on it (board).
import { ask, isWaiting, makePrompt, openPrompts, pushTask, takeAnswers } from './agenda.js';
import type { Action, ActionOf } from './actions.js';
import { clone, hashString } from './clone.js';
import type { Outcome } from './contracts.js';
import type { GameEvent } from './events.js';
import { emit, eventsSince } from './events.js';
import type { CardLibrary } from './library.js';
import { printedName } from './library.js';
import { describe } from './log.js';
import type { Answer, Prompt } from './prompts.js';
import type { GameObject, GameState, Json, LoopEntry, LoopRun, LoopTrack, ObjId, Seat, TaskOf } from './state.js';
import { isPlaying, livingSeats, stackTop, task, yieldKey } from './state.js';
import { canSee } from './view.js';

/** Rounds played by hand before the shortcut is offered, and the most actions one round may take. */
const ROUNDS = 3;
const MAX_PERIOD = 40;
/** The most rounds that are played one by one: all a loop may have that makes things (tokens, mana, cards in hand). */
export const MAX_PLAYED = 500;
/** The most repeats of a loop that only moves numbers: the last whole number that is exact here and in JSON (2^53 - 1). */
export const MAX_LOOP_TIMES = Number.MAX_SAFE_INTEGER;
/** Rounds played after a leap to see that nothing changed on the way, and the fewest rounds worth a leap. */
const LANDING = 2;
const MIN_LEAP = 100;
/** How much is played in one go, so that a server is never held up for long: actions, weighed by the size of the battlefield. */
const WORK_AT_ONCE = 5000;

/** What the player whose loop it is may be offered. */
export interface LoopOffer {
  /** The same for the same loop, whatever its round: a client can remember that it was turned down. */
  id: string;
  /** Public log lines of one round, with players as "Seat 1", and what one round changes. */
  steps: string[];
  changes: string[];
  /** MAX_LOOP_TIMES, or MAX_PLAYED when every round has to be played. */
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

const stackRoles = (state: GameState): string => state.zones.stack.map((id) => role(state, state.objects[id] as GameObject)).join(' / ');

/** An object id in a remembered action: the id it had, what it was, and which of those alike. */
interface Ref { $id: ObjId; $role: string; $n: number }
const isRef = (v: unknown): v is Ref => typeof v === 'object' && v !== null && Object.hasOwn(v, '$role');

const alike = (state: GameState, r: string): ObjId[] => Object.values(state.objects).filter((o) => role(state, o) === r).map((o) => o.id);

function toRefs(state: GameState, v: unknown): Json {
  if (typeof v === 'string') {
    const obj = Object.hasOwn(state.objects, v) ? state.objects[v] : undefined;
    if (!obj) return v;
    const r = role(state, obj);
    return { $id: v, $role: r, $n: alike(state, r).indexOf(v) };
  }
  if (Array.isArray(v)) return v.map((x) => toRefs(state, x));
  if (typeof v === 'object' && v !== null) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toRefs(state, x)]));
  return v as Json;
}

/** The action with the objects of now: the very one if it is still what it was, else one just like it. */
function fromRefs(state: GameState, v: Json, used: Set<ObjId>): unknown {
  if (isRef(v)) {
    const same = Object.hasOwn(state.objects, v.$id) ? state.objects[v.$id] : undefined;
    let id = same && role(state, same) === v.$role ? same.id : undefined;
    if (id === undefined) {
      const all = alike(state, v.$role).filter((x) => !used.has(x));
      id = all[Math.min(v.$n, all.length - 1)] ?? v.$id;
    }
    used.add(id);
    return id;
  }
  if (Array.isArray(v)) return v.map((x) => fromRefs(state, x, used));
  if (typeof v === 'object' && v !== null) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fromRefs(state, x as Json, used)]));
  return v;
}

const keyOf = (v: Json): string => JSON.stringify(v, (_k, x: unknown) => (isRef(x) ? x.$role : x));

/** Which question it is, whatever its id. */
function questionOf(state: GameState, p: Prompt): string {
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
type Board = { fixed: string; n: Record<string, number> };

function boardOf(state: GameState, lib: CardLibrary): string {
  const n: Record<string, number> = {};
  const add = (key: string, by = 1): void => void (n[key] = (n[key] ?? 0) + by);
  const t = state.turn;
  for (const p of state.players) {
    const s = p.seat;
    add('~life|' + s, p.life);
    add('+poison|' + s, p.poison);
    for (const [kind, k] of Object.entries(p.counters)) add('+pcounter|' + s + '|' + kind, k);
    for (const u of p.pool) add('+mana|' + s + '|' + u.type);
    add('+hand|' + s, (state.zones.hand[s] ?? []).length);
    add('-library|' + s, (state.zones.library[s] ?? []).length);
    add('+graveyard|' + s, (state.zones.graveyard[s] ?? []).length);
  }
  for (const id of state.zones.battlefield) {
    const obj = state.objects[id] as GameObject;
    // A name that can be shown: that of a token, or of a card everyone sees.
    const name = (obj.status.faceDown || !canSee(state, obj, null) ? null : printedName(state, lib, obj)) ?? 'a face-down card';
    add(obj.kind === 'token' ? '+token|' + obj.controller + '|' + name + '|' + role(state, obj) : '=' + role(state, obj));
    for (const [kind, k] of Object.entries(obj.counters)) add('+counter|' + obj.controller + '|' + kind + '|' + name, k);
    if (obj.damage > 0) add('+damage|' + obj.controller + '|' + name, obj.damage);
  }
  add('+exile', state.zones.exile.length);
  add('+effects', state.effects.length + state.delayed.length);
  const fixed = [t.number, t.step, t.priority, state.stage, state.players.map((p) => [p.status, p.landsPlayed, p.landDrops]), state.zones.command.length,
    stackRoles(state), openPrompts(state).map((p) => questionOf(state, p)), t.combat?.attackers.length ?? null, state.monarch ?? null];
  return JSON.stringify({ fixed: JSON.stringify(fixed), n } satisfies Board);
}

/** What changed from a to b, or null when more than numbers did, or one of them moved a way a loop may not. */
function deltaOf(a: Board, b: Board): Record<string, number> | null {
  if (a.fixed !== b.fixed) return null;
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
const loopPrompt = (p: Prompt | undefined): boolean => p?.body.k === 'yesNo' && p.body.loop !== undefined;

/** What is remembered of an action, read off the table it is chosen on. null: it is no part of a loop, and breaks none. 'break': it breaks one. */
export function beforeAction(state: GameState, seat: Seat, action: Action): Omit<LoopEntry, 'board' | 'said'> | null | 'break' {
  // A cancelled cast goes back to the memory of before it, with the rest of the table (CR 734.1).
  if (action.t === 'setStops' || action.t === 'loop' || action.t === 'cancel') return null;
  if (state.stage !== 'playing' || action.t === 'fix' || action.t === 'concede') return 'break';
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

/** Adds an accepted action to the memory of this step, once the table has settled after it. */
export function remember(state: GameState, lib: CardLibrary, entry: ReturnType<typeof beforeAction>, events: readonly GameEvent[], look = true): void {
  if (entry === null) return;
  const old = state.loops;
  const here = place(state);
  const keep = old && old.place === here && old.ask !== undefined && (entry === 'break' || entry.seat !== old.ask) ? { ask: old.ask } : {};
  if (entry === 'break' || state.stage !== 'playing' || events.some((ev) => CHANCE.includes(ev.e.k))) {
    delete state.loops;
    if ('ask' in keep) state.loops = { place: here, entries: [], ...keep };
    return;
  }
  const said: string[] = [];
  for (const ev of events) {
    if (ev.vis !== 'public' || (ev.e.k !== 'cast' && ev.e.k !== 'activate' && ev.e.k !== 'trigger')) continue;
    const line = describe(state, lib, ev, SEATS);
    if (line !== null && said.length < 8) said.push(line);
  }
  const entries = old && old.place === here ? old.entries : [];
  entries.push({ ...entry, board: boardOf(state, lib), said });
  if (entries.length > ROUNDS * MAX_PERIOD) entries.splice(0, entries.length - ROUNDS * MAX_PERIOD);
  state.loops = { place: here, entries, ...keep };
  if (look) notice(state);
}

function notice(state: GameState): void {
  const track = state.loops;
  if (!track) return;
  delete track.found;
  const e = track.entries;
  const n = e.length;
  for (let p = 1; p <= MAX_PERIOD && p * ROUNDS <= n; p++) {
    let same = true;
    for (let i = n - 1; same && i >= n - (ROUNDS - 1) * p; i--) same = (e[i] as LoopEntry).key === (e[i - p] as LoopEntry).key;
    if (!same) continue;
    const at = (back: number): Board => JSON.parse((e[n - 1 - back * p] as LoopEntry).board) as Board;
    const last = at(0);
    const mid = at(1);
    const delta = deltaOf(mid, last);
    if (!delta || Object.keys(delta).length === 0 || !sameDelta(delta, deltaOf(at(2), mid))) continue;
    const round = e.slice(n - p);
    const seat = ownerOf(state, round);
    // Somebody else drawing cards may come to have an answer: their turn to speak comes each round.
    if (seat === null || Object.keys(delta).some((k) => k.startsWith('+hand|') && k !== '+hand|' + seat)) continue;
    const keys = round.map((x) => x.key);
    const turns = keys.map((_, i) => [...keys.slice(i), ...keys.slice(0, i)].join('\n')).sort();
    track.found = { id: hashString(turns[0] as string), seat, period: p, delta };
    return;
  }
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
  const round = track.entries.slice(-found.period);
  return { id: found.id, steps: [...new Set(round.flatMap((e) => e.said))], changes: words(found.delta), max: onlyNumbers(found.delta) ? MAX_LOOP_TIMES : MAX_PLAYED };
}

/** Whether the seat asked to respond to a loop, and has not had its chance yet: no setting passes for it. */
export const mustBeAsked = (state: GameState, seat: Seat): boolean => state.loops?.ask === seat && state.loops.place === place(state) && state.zones.stack.length > 0;

// ---------------------------------------------------------------------------------------------
// Agreeing (CR 733.2a, 732.2b)
// ---------------------------------------------------------------------------------------------

/** 1234567 as 1,234,567. */
const digits = (n: number): string => String(n).replace(/\B(?=(\d{3})+$)/g, ',');
const times = (n: number): string => (n === 1 ? 'once' : digits(n) + ' times');

export function propose(state: GameState, seat: Seat, action: ActionOf<'loop'>): Outcome {
  const offer = loopOffer(state, seat);
  if (!offer || offer.id !== action.id) return { ok: false, reason: 'There is no loop of yours to repeat right now.', fix: null };
  if (!Number.isInteger(action.times) || action.times < 1 || action.times > offer.max) return { ok: false, reason: 'Repeat it 1 to ' + digits(offer.max) + ' times.', fix: null };
  const changes = offer.changes.join(', ');
  emit(state, 'public', { k: 'note', text: 'Seat ' + (seat + 1) + ' wants to repeat a loop ' + times(action.times) + (changes ? '. Each time: ' + changes : '') + '.' });
  const text = 'A loop, to be repeated ' + times(action.times) + ': ' + offer.steps.join(' ') + (changes ? ' Each time: ' + changes + '.' : '') + ' Yes lets it run. No stops it so that you can respond.';
  const asked = livingSeats(state).filter((s) => s !== seat).map((s) => makePrompt(state, {
    seat: s, title: 'agreeing to a loop', default: { k: 'yesNo', yes: true },
    body: { k: 'yesNo', text, pick: true, loop: { by: seat, times: action.times, steps: offer.steps, changes: offer.changes } },
  }));
  (state.loops as LoopTrack).proposal = { seat, times: action.times };
  ask(state, asked, { ...task({ k: 'custom', module: 'loops', name: 'agree' }), stage: 1 }, 'parallel');
  return { ok: true };
}

/** One player who wants to respond is enough: the others are not kept waiting for. */
export function answered(state: GameState, seat: Seat, promptId: string, answer: Answer): void {
  const group = state.pending;
  if (!group || answer.k !== 'yesNo' || !loopPrompt(group.prompts.find((p) => p.id === promptId))) return;
  emit(state, 'public', { k: 'note', text: 'Seat ' + (seat + 1) + (answer.yes ? ' lets the loop run.' : ' wants to respond to the loop.') });
  if (!answer.yes) group.answers = group.answers.map((a) => a ?? { k: 'yesNo', yes: true });
}

export function runTask(state: GameState, _lib: CardLibrary, t: TaskOf<'custom'>): void {
  // Asked again by a fix: the table is not the one the loop was shown on.
  if (t.stage === 0) return void delete state.loops;
  const { prompts, answers } = takeAnswers(state);
  const no = answers.findIndex((a) => a.k === 'yesNo' && !a.yes);
  const track = state.loops;
  const proposal = track?.proposal;
  if (track) delete track.proposal;
  if (!track || !proposal || !track.found || !isPlaying(state, proposal.seat) || state.turn.priority !== proposal.seat || prompts.some((p, i) => i !== no && !isPlaying(state, p.seat))) {
    emit(state, 'public', { k: 'note', text: 'The table changed, so the loop is not repeated.' });
    return;
  }
  // Carried out by the engine once this task is done (engine.apply): it plays actions, which a task cannot.
  const { seat: owner, period, delta } = track.found;
  track.run = { times: proposal.times, done: 0, owner, delta, round: track.entries.slice(-period), ...(no < 0 ? {} : { respond: (prompts[no] as Prompt).seat }) };
}

/** An agreed loop is being played: nobody may act until it is done, or a fix ends it. */
export const readyToRun = (state: GameState): boolean => state.loops?.run !== undefined;

/** From the proposal until the loop is done: a player's undo takes all of it back at once. */
export const loopUnderWay = (state: GameState): boolean => readyToRun(state) || (state.pending?.prompts.some(loopPrompt) ?? false);

// ---------------------------------------------------------------------------------------------
// Counting rounds instead of playing them
// ---------------------------------------------------------------------------------------------

/** Whether a round changes nothing but numbers kept on players and permanents, so that rounds can be counted. */
const onlyNumbers = (delta: Record<string, number>): boolean => Object.keys(delta).every((k) => /^.(life|poison|pcounter|counter|damage)\|/.test(k));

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
  }
  for (const id of on.zones.battlefield) {
    const [x, y, z, o] = [a.objects[id], b.objects[id], c.objects[id], on.objects[id]];
    if (!x || !y || !z || !o) continue;
    climbs(x.counters, y.counters, z.counters, o.counters, out);
    climbs({ damage: x.damage }, { damage: y.damage }, { damage: z.damage }, o, out);
  }
  // turn and noted are places in the game, not amounts; the lists of what happened stay as they are.
  const log = Object.fromEntries(Object.entries(c.turn.log ?? {}).filter(([k]) => k !== 'turn' && k !== 'noted'));
  climbs(a.turn.log, b.turn.log, log, on.turn.log, out);
  return out;
}

/**
 * Takes up to want rounds at once: plays two to see what moves, adds the rest up, and plays two more.
 * Those not coming out the same (something on the table asks for 50 life, say) means it went too far,
 * and it tries fewer. full: a number got as high as it can be exact, so no more rounds can follow. null: it cannot be done here, or not enough is left to do; nothing was changed.
 */
function leap(start: GameState, lib: CardLibrary, perform: Perform, run: LoopRun, want: number): { state: GameState; rounds: number; full: boolean } | null {
  if (!onlyNumbers(run.delta) || want < MIN_LEAP) return null;
  const board = (s: GameState): Board => JSON.parse(boardOf(s, lib)) as Board;
  /** The table one ordinary round later, or null when the round was not like the ones before. */
  const next = (s: GameState): GameState | null => {
    const after = copyOf(s);
    return playRound(after, lib, perform, run, null) === null && sameDelta(run.delta, deltaOf(board(s), board(after))) ? after : null;
  };
  const b = next(start);
  const c = b && next(b);
  if (!b || !c) return null;
  const far = copyOf(c);
  const moving = climbsOf(start, b, c, far);
  const goTo = (rounds: number): void => {
    for (const m of moving) m.on[m.key] = m.from + m.by * rounds;
  };
  // All that a round changes has to be among the numbers found, or counting would leave it out.
  goTo(1);
  if (!sameDelta(run.delta, deltaOf(board(c), board(far)))) return null;
  let most = want - 2 - LANDING;
  let exact = Infinity;
  for (const m of moving) {
    // Exact numbers only, and nobody's life is counted past zero: the round that ends it is played (CR 704.5a).
    exact = Math.min(exact, Math.floor((Number.MAX_SAFE_INTEGER - Math.abs(m.from)) / Math.abs(m.by)) - LANDING);
    if (m.life && m.by < 0 && m.from > 0) most = Math.min(most, Math.floor((m.from - 1) / -m.by) - LANDING);
  }
  const full = exact < most;
  most = Math.min(most, exact);
  for (let rounds = most; rounds >= MIN_LEAP; rounds = Math.floor(rounds / 4)) {
    goTo(rounds);
    let end: GameState | null = far;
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

const copyOf = (state: GameState): GameState => {
  const { events, ...rest } = state;
  return { ...clone(rest), events: events.slice() } as GameState;
};

/**
 * Plays the next part of an agreed shortcut: whole rounds, until enough work was done for one go
 * (readyToRun still holds then, and engine.goOn plays the next part), it is finished, or it is cut short.
 */
export function run(start: GameState, lib: CardLibrary, perform: Perform): { state: GameState; events: GameEvent[] } {
  const going = (start.loops as LoopTrack).run as LoopRun;
  delete (start.loops as LoopTrack).run;
  const told: GameEvent[] = [];
  let state = start;

  if (going.respond !== undefined) {
    (state.loops as LoopTrack).ask = going.respond;
    const safe = copyOf(state);
    const r = playRound(state, lib, perform, going, going.respond);
    if (r?.undone) state = safe;
    else told.push(...(r?.events ?? []));
    return { state, events: told };
  }

  let why = '';
  let done = going.done;
  /** Rounds played one by one since the last that were counted. */
  let played = going.played ?? 0;
  for (let work = 0; done < going.times && why === '' && work < WORK_AT_ONCE; work += going.round.length * (50 + state.zones.battlefield.length)) {
    // Asked for more than are played one by one: count them as soon as that can be done, and look again now and then.
    if (going.times > MAX_PLAYED && played % MIN_LEAP === 0) {
      const far = leap(state, lib, perform, going, going.times - done);
      if (far) {
        state = far.state;
        done += far.rounds;
        played = 0;
        if (far.full) why = 'a number is as high as the game can count';
        continue;
      }
    }
    if (played >= MAX_PLAYED) {
      why = 'the rest cannot be counted, only played one by one';
      break;
    }
    played += 1;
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
      if (done < going.times && !sameDelta(going.delta, deltaOf(before, JSON.parse(boardOf(state, lib)) as Board))) why = 'that round did not come out like the ones before';
    }
  }
  if (why === '' && done < going.times) {
    state.loops = { ...(state.loops ?? { place: place(state), entries: [] }), run: { ...going, done, played } };
    return { state, events: told };
  }
  notice(state);
  const text = why === '' ? 'The loop was repeated ' + times(done) + '.' : 'The loop stopped after ' + digits(done) + ' of ' + digits(going.times) + ' repeats: ' + why + '.';
  told.push(emit(state, 'public', { k: 'note', text }));
  return { state, events: told };
}

interface Cut { why: string; events: GameEvent[]; undone?: true; whole?: boolean }

/** One round on the state itself; null when it was played to its end. undone: the state is to be thrown away. */
function playRound(state: GameState, lib: CardLibrary, perform: Perform, { round, owner }: LoopRun, respond: Seat | null): Cut | null {
  const cut = (why: string): Cut => ({ why, events: [] });
  for (const [i, e] of round.entries()) {
    const act = e.act as { t: string; question?: string; answer?: Json };
    for (let tries = 0; ; tries++) {
      if (tries > state.seats) return cut('the players did not pass as before');
      let action: Action;
      let seat = e.seat;
      if (isWaiting(state)) {
        const prompt = openPrompts(state).find((p) => p.seat === e.seat) ?? openPrompts(state)[0] as Prompt;
        if (act.t !== 'answer' || act.question !== questionOf(state, prompt)) return cut('there is a new decision to make');
        action = { t: 'answer', prompt: prompt.id, answer: answerNow(state, prompt, act.answer as Json) };
      } else {
        const holder = state.turn.priority;
        if (respond !== null && holder === respond && state.zones.stack.length > 0) return cut('');
        const same = stackRoles(state) === e.stack;
        // Someone who passed by hand before may have a setting that does it now.
        if (act.t === 'pass' && !same && holder !== e.seat) break;
        if (act.t === 'answer' || holder === null || !same) return cut('something else is happening now');
        if (holder !== e.seat) {
          // Everyone else agreed to let it run, so a stop of theirs is passed; its owner's choices are their own.
          if (act.t !== 'pass' || holder === owner) return cut('the players did not pass as before');
          seat = holder;
          action = { t: 'pass' };
        } else action = fromRefs(state, e.act, new Set()) as Action;
      }
      const from = state.eventSeq;
      const note = beforeAction(state, seat, action);
      const r = perform(state, seat, action);
      if (!r.ok) return { why: 'it cannot be done again', events: [], undone: true };
      const events = eventsSince(state, from);
      remember(state, lib, note, events, false);
      const out = events.find((ev) => ev.e.k === 'lost' || ev.e.k === 'left');
      const told = events.filter((ev) => TOLD.includes(ev.e.k));
      const whole = i === round.length - 1 && seat === e.seat;
      if (state.stage === 'over' || state.result !== null) return { why: 'the game is over', events: told, whole };
      if (out && (out.e.k === 'lost' || out.e.k === 'left')) return { why: 'Seat ' + (out.e.seat + 1) + ' is out of the game', events: told, whole };
      if (events.some((ev) => CHANCE.includes(ev.e.k))) return { why: 'chance or hidden cards came into it', events: told, whole };
      if (seat === e.seat) break;
    }
  }
  return null;
}

function answerNow(state: GameState, prompt: Prompt, answer: Json): Answer {
  if (answer === 'default') return prompt.default;
  if (prompt.body.k === 'orderTriggers') {
    const items = prompt.body.items;
    return { k: 'orderTriggers', order: (answer as { order: number[] }).order.map((i) => items[i]?.id ?? '') };
  }
  return fromRefs(state, answer, new Set()) as Answer;
}
