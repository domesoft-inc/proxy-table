// Replacement effects the engine applies by itself (CR 614): how a permanent enters the
// battlefield (tapped, with counters), and "if it would die, exile it instead".
//
// They are read from the abilities of the object the event is about (CR 614.12: its own
// abilities count as it enters) and from the static and replacement abilities of permanents on
// the battlefield, and from the effects resolved spells and abilities made for a while
// (state.replacements).
//
// The order (CR 616.1). When two or more replacement effects could apply to one event, the
// affected player, or the controller of the affected object, says which applies first: the engine
// never picks. A self-replacement effect goes before the others (CR 614.15, 616.1a), each effect
// applies to an event once (CR 614.5), and after each one the event is looked at again (CR
// 616.1e). The answers are a list of picks that every planner here replays, so the same list
// gives the same outcome when the event is carried out. Only "enters tapped" and "enters with
// counters" are still applied together without a question: they change different things about the
// permanent, so every order gives the same permanent.
import { allChars, chars } from './characteristics.js';
import { makePrompt } from './agenda.js';
import type { AbilityIR, ObjectFilter, Quantity, ReplacedEvent, ReplacementIR, TokenSpec } from './ir.js';
import type { Prompt } from './prompts.js';
import { applyFaceDown, matchBody } from './layers.js';
import type { CardLibrary } from './library.js';
import type { Derived, GameObject, GameState, MoveRequest, ObjId, Seat, StatValue, Target, TokenDef } from './state.js';
import { findObject } from './state.js';
import { removeFromCombat } from './combat.js';
import { emit } from './events.js';
import { condition } from './triggers.js';
import { vanishingCounters } from './keywordEnters.js';
import { quantityAsEntering } from './statics.js';

function amount(state: GameState, lib: CardLibrary, q: Quantity, obj: GameObject | null, you: Seat, self: ObjId): number {
  if (typeof q === 'number') return Math.max(0, Math.floor(q));
  if ('artifactManaSpent' in q) return obj?.stack?.paid.mana.filter((u) => u.artifact).length ?? 0;
  if ('timesPaid' in q) return obj?.stack?.times ?? 0;
  // CR 107.3m: X is the value chosen as the spell was cast.
  if ('x' in q) return obj?.stack?.x ?? 0;
  // Counted as the permanent is about to enter, so without it (CR 614.12).
  return Math.max(0, quantityAsEntering(state, lib, q, you, self) ?? 0);
}

/** Whether "unless ..." lets the replacement off (CR 614.1c). Unknown: it applies, and the table corrects. */
function excused(state: GameState, lib: CardLibrary, rep: ReplacementIR, controller: Seat, source: ObjId | null): boolean {
  return rep.unless !== undefined && condition(state, lib, rep.unless, { controller, source }) === true;
}

// ---------------------------------------------------------------------------------------------
// The effects that could apply, and their order (CR 616.1)
// ---------------------------------------------------------------------------------------------

/** One replacement effect that could apply to an event. */
export interface Applicable {
  /** The source and the ability's place on it, or the id of a stored effect: what "once" is counted by (CR 614.5). */
  key: string;
  source: ObjId | null;
  /** The source as it is, for filters said from where it stands; null when it is gone. */
  src: Derived | null;
  controller: Seat;
  name: string;
  rep: ReplacementIR;
  /** A self-replacement effect: before the others (CR 614.15, 616.1a). */
  self: boolean;
  /** A stored effect's objects and sources, fixed as it began (CR 611.2c). */
  objs?: ObjId[];
  sources?: ObjId[];
}

/** The answers so far about the order, and how many of them a plan has used. */
export interface Picker { picks: readonly number[]; used: number }
/** A decision the picks do not answer yet: who decides, between what. */
export interface OrderAsk { seat: Seat; options: string[] }

const usedThisTurn = (state: GameState, key: string): boolean => state.usedReplacements?.turn === state.turn.number && state.usedReplacements.keys.includes(key);

/** Notes that a "once each turn" effect applied (ReplacementIR limit). */
export function markUsed(state: GameState, c: Applicable): void {
  if (c.rep.limit !== 'oncePerTurn') return;
  const keys = state.usedReplacements?.turn === state.turn.number ? state.usedReplacements.keys : [];
  state.usedReplacements = { turn: state.turn.number, keys: [...keys, c.key] };
}

/**
 * Every replacement effect in force that watches this kind of event: the replacement abilities of
 * permanents (CR 614.1, 113.6) and the effects resolved spells and abilities made (CR 611.2).
 * Whether one applies to a given event is the caller's to say.
 */
export function effectsOn(state: GameState, lib: CardLibrary, event: ReplacedEvent, board: readonly Derived[] = allChars(state, lib, 'battlefield')): Applicable[] {
  const out: Applicable[] = [];
  for (const src of board) {
    src.abilities.forEach((entry, i) => {
      const ir = entry.ir;
      if (ir.kind !== 'replacement' || ir.rep.event !== event || ir.conf !== 'understood') return;
      const key = src.id + '#' + i;
      if (ir.rep.limit === 'oncePerTurn' && usedThisTurn(state, key)) return;
      if (excused(state, lib, ir.rep, src.controller, src.id)) return;
      out.push({ key, source: src.id, src, controller: src.controller, name: src.name, rep: ir.rep, self: false });
    });
  }
  for (const e of state.replacements) {
    if (e.event !== event) continue;
    out.push({
      key: e.id, source: e.source, src: board.find((d) => d.id === e.source) ?? null, controller: e.controller, name: e.sourceName ?? 'an effect',
      rep: { event: e.event, match: e.match, apply: e.apply }, self: e.self, ...(e.objs ? { objs: e.objs } : {}), ...(e.sources ? { sources: e.sources } : {}),
    });
  }
  return out;
}

/** What a replacement effect does, in a few words, for the question about the order. */
function outcomeWords(rep: ReplacementIR): string {
  const a = rep.apply;
  switch (a.k) {
    case 'moveInstead': return a.to === 'exile' ? 'it is exiled instead' : 'it goes to the ' + a.to + ' instead';
    case 'returnInstead': return 'it returns to the battlefield' + (a.tapped ? ' tapped' : '') + (a.counters ? ' with ' + a.counters.n + ' ' + a.counters.kind + ' counter' + (a.counters.n === 1 ? '' : 's') : '') + ' instead';
    case 'change': {
      const times = a.times ?? 1;
      const by = typeof a.by === 'number' ? a.by : 0;
      if (rep.event === 'triggerFires') return 'it triggers an additional time';
      return (times === 2 ? 'twice that' : times !== 1 ? times + ' times that' : 'that') + (rep.event === 'damage' || rep.event === 'life' ? ' much' : ' many') + (by > 0 ? ' plus ' + by : '') + ' instead';
    }
    case 'otherTokens': return a.tokens.map((t) => t.name ?? (t.subtypes.join(' ') || 'token')).join(', ') + ' tokens are created instead';
    case 'also': return 'an additional ' + (a.token.name ?? (a.token.subtypes.join(' ') || 'token')) + ' token as well';
    case 'prevent': return 'damage is prevented';
    case 'instead': return 'something else happens instead';
    default: return 'a replacement effect';
  }
}

export const describeEffect = (c: Applicable): string => c.name + ': ' + outcomeWords(c.rep);

/**
 * Which of the effects that could apply is applied next (CR 616.1): the only one, a
 * self-replacement effect before the rest (616.1a), or the one the affected player picked. ask:
 * the picks do not say yet. null: none is left. A pick that names no option (the game was fixed
 * between the question and the answer) counts as the last option.
 */
export function chooseNext<T extends Applicable>(cands: readonly T[], p: Picker): { one: T } | { ask: string[] } | null {
  if (cands.length === 0) return null;
  const selfs = cands.filter((c) => c.self);
  const pool = selfs.length > 0 ? selfs : cands;
  if (pool.length === 1) return { one: pool[0] as T };
  const pick = p.picks[p.used];
  if (pick === undefined || !Number.isInteger(pick) || pick < 0) return { ask: pool.map(describeEffect) };
  p.used += 1;
  return { one: pool[Math.min(pick, pool.length - 1)] as T };
}

/** The question about the order, for the affected player (CR 616.1). */
export function orderPrompt(state: GameState, ask: OrderAsk, about: ObjId | null = null): Prompt {
  return makePrompt(state, {
    seat: ask.seat, for: about, title: 'choosing which replacement effect applies first',
    body: { k: 'replacement', options: ask.options }, default: { k: 'replacement', choice: 0 },
  });
}

/** Whether the effect speaks of this player: "you", "an opponent", "enchanted creature's controller". */
function seatFits(state: GameState, lib: CardLibrary, c: Applicable, seat: Seat): boolean {
  const m = c.rep.match;
  if (m.attachedController) {
    const to = c.src?.attachedTo;
    return to !== null && to !== undefined && 'obj' in to && findObject(state, to.obj) !== undefined && chars(state, lib, to.obj).controller === seat;
  }
  switch (m.player) {
    case 'you': return seat === c.controller;
    case 'eachOpponent': return seat !== c.controller;
    case 'eachPlayer': return true;
    default: return false;
  }
}

// ---------------------------------------------------------------------------------------------
// Amounts: counters, life, cards drawn (CR 614.1a "that much plus 1", "twice that many")
// ---------------------------------------------------------------------------------------------

const changed = (n: number, rep: ReplacementIR): number => {
  if (rep.apply.k !== 'change') return n;
  const by = typeof rep.apply.by === 'number' ? rep.apply.by : 0;
  return Math.max(0, Math.floor(n * (rep.apply.times ?? 1)) + by);
};

/**
 * An amount after the effects that change it, each once (CR 614.5), in the order the affected
 * player chose (CR 616.1). ask: the picks do not settle it; n is then as far as they go.
 */
export function amountPlan(cands: readonly Applicable[], n: number, p: Picker): { n: number; applied: Applicable[]; ask: string[] | null } {
  let left = [...cands];
  const applied: Applicable[] = [];
  // An event of nothing is no event: nothing applies to it (CR 614.7).
  while (n > 0 && left.length > 0) {
    const next = chooseNext(left, p);
    if (!next) break;
    if ('ask' in next) return { n, applied, ask: next.ask };
    n = changed(n, next.one.rep);
    applied.push(next.one);
    left = left.filter((c) => c !== next.one);
  }
  return { n, applied, ask: null };
}

/** The effects on counters of this kind about to be put on this permanent (CR 122.6, 614.1a). */
export function counterEffects(state: GameState, lib: CardLibrary, on: Derived, kind: string, board?: readonly Derived[], by?: Seat): Applicable[] {
  return effectsOn(state, lib, 'counters', board).filter((c) => {
    const m = c.rep.match;
    if (c.rep.apply.k !== 'change' || (m.counter !== undefined && m.counter !== kind)) return false;
    // Counters a permanent enters with are its controller's doing (CR 122.6a).
    if (m.by !== undefined && (m.by === 'you') !== ((by ?? on.controller) === c.controller)) return false;
    if (m.what === undefined) return m.by !== undefined;
    return m.what === 'self' ? c.source === on.id : matchBody(state, m.what, on, c.controller, c.source);
  });
}

/** How many counters a player gets when one would be given this many ("... on a permanent or player"). */
export function playerCounterAmount(state: GameState, lib: CardLibrary, kind: string, n: number, by: Seat): number {
  const cands = effectsOn(state, lib, 'counters').filter((c) => c.rep.apply.k === 'change' && c.rep.match.by !== undefined && c.rep.match.what === undefined
    && (c.rep.match.counter === undefined || c.rep.match.counter === kind) && (c.rep.match.by === 'you') === (by === c.controller));
  // The order the affected player would take (CR 616.1): for poison and rad, halving first; else doubling first.
  const times = (c: Applicable): number => (c.rep.apply.k === 'change' ? c.rep.apply.times ?? 1 : 1);
  const sign = kind === 'poison' || kind === 'rad' ? 1 : -1;
  const order = [...cands].sort((a, b) => sign * (times(a) - times(b)));
  return order.reduce((total, c) => (c.rep.apply.k === 'change' ? Math.floor(total * (c.rep.apply.times ?? 1)) : total), n);
}

/** How often a player proliferates when told to once. */
export function proliferateTimes(state: GameState, lib: CardLibrary, seat: Seat): number {
  return effectsOn(state, lib, 'proliferate').filter((c) => c.controller === seat && c.rep.apply.k === 'change').reduce((n, c) => (c.rep.apply.k === 'change' ? n * (c.rep.apply.times ?? 1) : n), 1);
}

/** The effects on life this player would gain (CR 119.9, 614.1a). */
export function lifeGainEffects(state: GameState, lib: CardLibrary, seat: Seat): Applicable[] {
  return effectsOn(state, lib, 'life').filter((c) => c.rep.apply.k === 'change' && c.rep.match.life === 'gain' && seatFits(state, lib, c, seat));
}

/**
 * Whether life this player would gain is lost instead. Applied before any doubling: the affected player
 * picks the order (CR 616.1), and taking this one first is never worse for them.
 */
export function gainTurnedToLoss(state: GameState, lib: CardLibrary, seat: Seat): boolean {
  return effectsOn(state, lib, 'life').some((c) => c.rep.apply.k === 'loseInstead' && seatFits(state, lib, c, seat));
}

/** How many cards this player mills when told to mill n (CR 701.13, 614.1a: "they mill twice that many cards instead"). */
export function millCount(state: GameState, lib: CardLibrary, seat: Seat, n: number): number {
  if (n <= 0) return n;
  return effectsOn(state, lib, 'mill').filter((c) => seatFits(state, lib, c, seat))
    .reduce((total, c) => (c.rep.apply.k === 'change' ? total * (c.rep.apply.times ?? 1) + (typeof c.rep.apply.by === 'number' ? c.rep.apply.by : 0) : total), n);
}

/** The effects on one card this player would draw (CR 121.6, 614.11). */
export function drawCandidates(state: GameState, lib: CardLibrary, seat: Seat): Applicable[] {
  const first = state.turn.step === 'draw' && state.turn.active === seat && state.players[seat]?.drawStepDraw === undefined;
  return drawEffects(state, lib, seat).filter((c) => !(first && c.rep.match.notFirstOfDrawStep));
}

/** Every counter leaves every permanent, for what takes them as it enters. */
export function stripCounters(state: GameState): void {
  for (const id of state.zones.battlefield) {
    const o = state.objects[id];
    if (!o) continue;
    for (const [kind, n] of Object.entries(o.counters)) {
      if (n <= 0) continue;
      delete o.counters[kind];
      emit(state, 'public', { k: 'counters', on: { obj: id }, kind, delta: -n });
    }
  }
}

export function drawEffects(state: GameState, lib: CardLibrary, seat: Seat): Applicable[] {
  return effectsOn(state, lib, 'draw').filter((c) => c.rep.apply.k === 'change' && seatFits(state, lib, c, seat));
}

/** The tapped permanents this player may untap instead of drawing a card (CR 121.6, 614.1a); only a tapped one can be untapped (CR 701.26b). */
export function untapInstead(state: GameState, lib: CardLibrary, seat: Seat): ObjId[] {
  const offers = effectsOn(state, lib, 'draw').filter((c) => c.rep.apply.k === 'untapInstead' && seatFits(state, lib, c, seat));
  if (offers.length === 0) return [];
  return allChars(state, lib, 'battlefield')
    .filter((d) => d.tapped && offers.some((c) => c.rep.apply.k === 'untapInstead' && matchBody(state, c.rep.apply.filter, d, c.controller, c.source))).map((d) => d.id);
}

/** Whether this player may reveal for a land or a nonland card instead of drawing (CR 614.11). */
export function revealsInstead(state: GameState, lib: CardLibrary, seat: Seat): boolean {
  return effectsOn(state, lib, 'draw').some((c) => c.rep.apply.k === 'revealKindInstead' && seatFits(state, lib, c, seat));
}

/** The effects that replace this player's scry with something else (CR 701.22, 614.1a). */
export function scryEffects(state: GameState, lib: CardLibrary, seat: Seat): Applicable[] {
  return effectsOn(state, lib, 'scry').filter((c) => c.rep.apply.k === 'instead' && seatFits(state, lib, c, seat));
}

/**
 * How many more times a triggered ability of this source triggers (CR 603.2d): one for each
 * "triggers an additional time" whose description fits the source. They add up in any order, so
 * nothing is asked.
 */
export function extraTriggers(state: GameState, lib: CardLibrary, source: Derived, board?: readonly Derived[], drawn = false, cause?: TriggerCause): number {
  return effectsOn(state, lib, 'triggerFires', board).filter((c) => {
    if (c.rep.match.drawn && !drawn) return false;
    const s = c.rep.match.source;
    if (c.rep.apply.k !== 'change' || c.rep.apply.times === 0 || s === undefined || !causedBy(state, c, cause)) return false;
    return s === 'self' ? c.source === source.id : matchBody(state, s, source, c.controller, c.source);
  }).length;
}

/** What made an ability trigger, as far as an effect about triggering may ask: something entering or dying. */
export interface TriggerCause { ev: 'enters' | 'dies'; object: Derived }

function causedBy(state: GameState, c: { rep: ReplacementIR; controller: Seat; source: ObjId | null }, cause: TriggerCause | undefined): boolean {
  const asked = c.rep.match.cause;
  return asked === undefined || (cause !== undefined && asked.evs.includes(cause.ev) && matchBody(state, asked.filter, cause.object, c.controller, c.source));
}

/** "Creatures entering don't cause abilities to trigger": the ability of source does not trigger at all (CR 603.2g, 101.2). */
export function triggerStopped(state: GameState, lib: CardLibrary, source: Derived | null, board: readonly Derived[] | undefined, cause: TriggerCause): boolean {
  return effectsOn(state, lib, 'triggerFires', board).some((c) => {
    if (c.rep.apply.k !== 'change' || c.rep.apply.times !== 0 || !causedBy(state, c, cause)) return false;
    const s = c.rep.match.source;
    return s === undefined || (source !== null && source.zone === 'battlefield' && s !== 'self' && matchBody(state, s, source, c.controller, c.source));
  });
}

// ---------------------------------------------------------------------------------------------
// Tokens (CR 111.1, 614.1a)
// ---------------------------------------------------------------------------------------------

/** Tokens of one kind about to be created. */
export interface TokenGroup { def: TokenDef; n: number;
  /** A token a replacement effect added ("plus an additional ..."), not one the instruction asked for. */
  added?: true }

/** A token about to be created, as a filter sees it. */
function tokenAs(def: TokenDef, seat: Seat): Derived {
  const v = def.values;
  return {
    id: '', kind: 'token', card: null, def: def.def, face: 'front', zone: 'battlefield', owner: seat, controller: seat, commander: false, name: v.name,
    manaCost: [], manaValue: 0, colors: v.colors, supertypes: v.supertypes, types: v.types, subtypes: v.subtypes,
    power: v.power ? v.power.n : null, toughness: v.toughness ? v.toughness.n : null, basePower: v.power ? v.power.n : null, baseToughness: v.toughness ? v.toughness.n : null,
    loyalty: null, abilities: [], keywords: [], tapped: false, faceDown: false, counters: {}, damage: 0, attachedTo: null, partial: false,
  };
}

/**
 * The tokens a player really creates, after "twice that many" and "plus an additional ..." in the
 * order that player chose (CR 616.1); each effect once (CR 614.5), and looked at again after each
 * (CR 616.1e): a doubling that speaks of creature tokens doubles the creature token another
 * effect just added. make turns the token an effect adds into what it is, null when the engine
 * cannot tell (byHand then says what is left to do).
 */
export function tokenPlan(
  state: GameState, lib: CardLibrary, seat: Seat, wanted: readonly TokenGroup[], p: Picker, make: (spec: TokenSpec, n: Quantity) => TokenGroup | null,
): { groups: TokenGroup[]; ask: string[] | null; byHand: string[]; applied: Applicable[] } {
  let groups = wanted.filter((g) => g.n > 0).map((g) => ({ ...g }));
  const byHand: string[] = [];
  const all = effectsOn(state, lib, 'token').filter((c) => (c.rep.apply.k === 'change' || c.rep.apply.k === 'also' || c.rep.apply.k === 'otherTokens') && seatFits(state, lib, c, seat));
  const fits = (c: Applicable, g: TokenGroup): boolean => {
    const what = c.rep.match.what;
    return what === undefined || (what !== 'self' && matchBody(state, what, tokenAs(g.def, seat), c.controller, c.source));
  };
  const done = new Set<string>();
  const applied: Applicable[] = [];
  for (;;) {
    const cands = all.filter((c) => !done.has(c.key) && groups.some((g) => fits(c, g)));
    const next = chooseNext(cands, p);
    if (!next) break;
    if ('ask' in next) return { groups, ask: next.ask, byHand, applied };
    const c = next.one;
    done.add(c.key);
    applied.push(c);
    const a = c.rep.apply;
    if (a.k === 'change') groups = groups.map((g) => (fits(c, g) ? { ...g, n: changed(g.n, c.rep) } : g));
    else if (a.k === 'otherTokens') {
      const other: TokenGroup[] = [];
      for (const g of groups) {
        if (!fits(c, g)) { other.push(g); continue; }
        for (const spec of a.tokens) {
          const made = make(spec, g.n);
          if (made) other.push({ ...made, ...(g.added ? { added: true } : {}) });
          else byHand.push('Create the token ' + c.name + ' makes instead: the engine could not work out what it is.');
        }
      }
      groups = other;
    } else if (a.k === 'also') {
      // "those tokens plus that many ...": as many as the tokens this effect applies to.
      const many = typeof a.n === 'object' && 'bound' in a.n && a.n.bound === 'amount' ? groups.reduce((sum, g) => sum + (fits(c, g) ? g.n : 0), 0) : a.n;
      const more = make(a.token, many);
      if (more && more.n > 0) groups.push({ ...more, added: true });
      else if (!more) byHand.push('Create the additional token ' + c.name + ' adds: the engine could not work out what it is.');
    }
  }
  return { groups, ask: null, byHand, applied };
}

// ---------------------------------------------------------------------------------------------
// Damage (CR 614.1a, 616.1: "that much damage plus 1", "double that damage")
// ---------------------------------------------------------------------------------------------

/** One hit as the planner needs it (damage.ts Hit). */
export interface ReplHit { src: Derived; to: Target; n: number; unpreventable?: true }
/** A change to what is left of a hit after prevention. */
export interface DamageChange { times: number; by: number }

export interface DamagePlan {
  /** Each hit's amount after the changes its affected player put before prevention. */
  n: number[];
  /** The changes that player put after prevention: applied to what prevention leaves, if anything. */
  after: DamageChange[][];
  /** How many picks the plan used; the shields have the rest (shields.ts). */
  used: number;
  ask: OrderAsk | null;
}

function damageFits(state: GameState, lib: CardLibrary, c: Applicable, hit: ReplHit, target: Derived | null, combat: boolean): boolean {
  const m = c.rep.match;
  if (c.rep.apply.k !== 'change') return false;
  if (m.combat !== undefined && m.combat !== combat) return false;
  if (c.sources) { if (!c.sources.includes(hit.src.id)) return false; }
  else if (m.source !== undefined && (m.source === 'self' ? c.source !== hit.src.id : !matchBody(state, m.source, hit.src, c.controller, c.source))) return false;
  if (m.recipient !== undefined && (m.recipient === 'player') !== ('player' in hit.to)) return false;
  if (m.player !== undefined || m.attachedController) {
    if (!('player' in hit.to) || !seatFits(state, lib, c, hit.to.player)) return false;
  }
  if (c.objs) { if (!target || !c.objs.includes(target.id)) return false; }
  else if (m.what !== undefined) {
    if (!target) return false;
    if (m.what === 'self' ? c.source !== target.id : !matchBody(state, m.what, target, c.controller, c.source)) return false;
  }
  return true;
}

/**
 * What the effects that change damage make of these hits. For each hit the player it would be
 * dealt to, or the controller of the permanent, orders the changes, and prevention among them
 * when some of the damage (not all of it) would be prevented: prevention is one choice together
 * (partial(i) says whether it is there). A missing pick is asked for; the plan then goes on with
 * the first choice so that it always has an answer.
 */
/**
 * Damage a player would take that is dealt to the creature an Aura of theirs enchants instead
 * (CR 614.9); with several, the earliest takes it. Nothing moves when that creature is gone.
 */
export function redirected<T extends ReplHit>(state: GameState, lib: CardLibrary, board: readonly Derived[], byId: ReadonlyMap<ObjId, Derived>, hits: readonly T[]): readonly T[] {
  const all = effectsOn(state, lib, 'damage', board).filter((c) => c.rep.apply.k === 'redirect');
  if (all.length === 0) return hits;
  return hits.map((hit) => {
    if (!('player' in hit.to)) return hit;
    for (const c of all) {
      if (c.controller !== hit.to.player || c.source === null) continue;
      const on = findObject(state, c.source)?.attachedTo;
      if (on && 'obj' in on && byId.get(on.obj)?.types.includes('creature')) return { ...hit, to: { obj: on.obj } };
    }
    return hit;
  });
}

export function damagePlan(
  state: GameState, lib: CardLibrary, board: readonly Derived[], byId: ReadonlyMap<ObjId, Derived>, hits: readonly ReplHit[], combat: boolean,
  picks: readonly number[], partial: (i: number) => boolean,
): DamagePlan {
  const plan: DamagePlan = { n: hits.map((h) => h.n), after: hits.map(() => []), used: 0, ask: null };
  const all = effectsOn(state, lib, 'damage', board).filter((c) => c.rep.apply.k === 'change');
  if (all.length === 0) return plan;
  const p: Picker = { picks, used: 0 };
  hits.forEach((hit, i) => {
    const target = 'obj' in hit.to ? byId.get(hit.to.obj) ?? null : null;
    if (hit.n <= 0 || ('obj' in hit.to && !target)) return;
    let left = all.filter((c) => damageFits(state, lib, c, hit, target, combat));
    if (left.length === 0) return;
    const seat = 'player' in hit.to ? hit.to.player : (target as Derived).controller;
    const whom = 'player' in hit.to ? 'you' : (target as Derived).name;
    let prevention = !hit.unpreventable && partial(i);
    let late = false;
    while (left.length > 0) {
      const selfs = left.filter((c) => c.self);
      const pool: (Applicable | null)[] = selfs.length > 0 ? selfs : [...left, ...(prevention ? [null] : [])];
      let k = 0;
      if (pool.length > 1) {
        const pick = p.picks[p.used];
        if (pick === undefined || !Number.isInteger(pick) || pick < 0) {
          if (plan.ask === null) {
            const about = ' (' + plan.n[i] + ' damage from ' + hit.src.name + ' to ' + whom + ')';
            plan.ask = { seat, options: pool.map((c) => (c === null ? 'The prevention of damage first' : describeEffect(c)) + about) };
          }
        } else k = Math.min(pick, pool.length - 1);
        p.used += 1;
      }
      const c = pool[k] as Applicable | null;
      if (c === null) { prevention = false; late = true; continue; }
      left = left.filter((x) => x !== c);
      if (late) (plan.after[i] as DamageChange[]).push({ times: c.rep.apply.k === 'change' ? c.rep.apply.times ?? 1 : 1, by: c.rep.apply.k === 'change' && typeof c.rep.apply.by === 'number' ? c.rep.apply.by : 0 });
      else plan.n[i] = changed(plan.n[i] as number, c.rep);
    }
  });
  plan.used = p.used;
  return plan;
}

// ---------------------------------------------------------------------------------------------
// Entering the battlefield (CR 614.1c-d, 614.12)
// ---------------------------------------------------------------------------------------------

interface Entering { tapped: boolean; counters: Record<string, number>;
  /** "Enters tapped unless you revealed a ... card this way": the cards its controller may reveal to have it enter untapped (enterReveal.ts). */
  reveal: ObjectFilter[];
  prepared?: true;
  /** It enters untapped whatever else says. */
  untapped?: true;
  /** "You may pay N life. If you don't, it enters tapped" (enterReveal.ts). */
  payLife?: number;
  /** Every counter on every permanent is taken off as it enters (its own counters are counted in already). */
  strip?: true;
  /** Counters whose number two or more effects change: put as they are, and their controller is asked about the order next (replaceTasks.ts). */
  later: { kind: string; n: number }[] }

/**
 * The loyalty counters a planeswalker enters with (CR 306.5b): its printed loyalty. A printed X
 * is the X announced as the spell was cast (CR 107.3m). 'ask' when the engine cannot tell: no
 * loyalty is printed, it could not be read, or it has an X or a star nobody announced a value
 * for. The caller then asks its controller (zones.askLoyalty) instead of guessing.
 */
export function enteringLoyalty(printed: StatValue | null, x: number | null): number | 'ask' {
  if (printed === null) return 'ask';
  if (!printed.star) return Math.max(0, printed.n);
  return x === null ? 'ask' : Math.max(0, printed.n + x);
}

/**
 * What the replacement effects make of a permanent entering the battlefield (CR 614.1c-d,
 * 614.12). d: the object as it is before it enters (on the stack, in a graveyard) or the
 * token's values; controller: who it enters under.
 */
export function enteringChanges(
  state: GameState, lib: CardLibrary, d: Pick<Derived, 'id' | 'types' | 'subtypes' | 'supertypes' | 'colors' | 'name' | 'abilities'> & Partial<Derived>,
  own: readonly AbilityIR[], controller: Seat, from: GameObject | null,
): Entering {
  const out: Entering = { tapped: false, counters: {}, later: [], reveal: [] };
  const applyOne = (rep: ReplacementIR, src: ObjId | null, srcController: Seat): void => {
    if (excused(state, lib, rep, srcController, src)) return;
    if (rep.escaped && from?.stack?.way?.tag !== 'escape') return;
    if (rep.apply.k === 'entersTapped' && rep.unlessReveal !== undefined) out.reveal.push(rep.unlessReveal);
    else if (rep.apply.k === 'entersTapped' && rep.unlessPayLife !== undefined) out.payLife = rep.unlessPayLife;
    else if (rep.apply.k === 'entersTapped') out.tapped = true;
    else if (rep.apply.k === 'entersUntapped') out.untapped = true;
    else if (rep.apply.k === 'entersPrepared') out.prepared = true;
    else if (rep.apply.k === 'takesCounters') {
      out.strip = true;
      const n = state.zones.battlefield.reduce((sum, id) => sum + Object.values(state.objects[id]?.counters ?? {}).reduce((m, x) => m + Math.max(0, x), 0), 0);
      if (n > 0) out.counters[rep.apply.kind] = (out.counters[rep.apply.kind] ?? 0) + n;
    }
    else if (rep.apply.k === 'entersWithCounters') {
      const n = amount(state, lib, rep.apply.n, from, controller, d.id);
      if (n > 0) out.counters[rep.apply.kind] = (out.counters[rep.apply.kind] ?? 0) + n;
    }
  };
  // CR 714.3a: a Saga enters with a lore counter.
  // CR 702.155b: with read ahead the chapter is chosen as it enters, and the counters follow (keywordEnters.ts).
  if (d.subtypes.includes('Saga') && !own.some((a) => a.kind === 'keyword' && a.kw === 'readAhead')) out.counters.lore = 1;
  // CR 702.63a: vanishing N is, among other things, "enters with N time counters".
  const time = vanishingCounters(own);
  if (time > 0) out.counters.time = (out.counters.time ?? 0) + time;
  // Its own "enters tapped", "enters with N counters".
  for (const a of own) {
    if (a.kind !== 'replacement' || a.rep.event !== 'enter') continue;
    if (a.rep.match.what !== undefined && a.rep.match.what !== 'self') continue;
    applyOne(a.rep, null, controller);
  }
  // Other permanents': "creatures your opponents control enter tapped".
  const board = allChars(state, lib, 'battlefield');
  const as = { ...(d as Derived), controller, zone: 'battlefield' as const };
  for (const src of board) {
    for (const entry of src.abilities) {
      const ir = entry.ir;
      if (ir.kind !== 'replacement' || ir.rep.event !== 'enter') continue;
      const what = ir.rep.match.what;
      if (what === undefined || what === 'self') continue;
      if (!matchBody(state, what, as, src.controller, src.id)) continue;
      applyOne(ir.rep, src.id, src.controller);
    }
  }
  if (out.untapped) { out.tapped = false; out.reveal = []; delete out.payLife; }
  // "If one or more +1/+1 counters would be put on a creature you control, twice that many ...":
  // the counters it enters with are put on it too (CR 122.6a). One such effect is applied here;
  // with two or more their order is its controller's to say, and is asked once it is there.
  for (const [kind, n] of Object.entries(out.counters)) {
    const plan = amountPlan(counterEffects(state, lib, as, kind, board), n, { picks: [], used: 0 });
    if (plan.ask) out.later.push({ kind, n });
    else out.counters[kind] = plan.n;
  }
  return out;
}

/**
 * The move request of a permanent about to enter, after the replacement effects (CR 614.12).
 * returning: it comes back to the battlefield from the battlefield as a new object ("instead
 * return it to the battlefield"), which is entering too. later: see Entering.
 */
export function replaceEntering(state: GameState, lib: CardLibrary, obj: GameObject, req: MoveRequest, returning = false): { req: MoveRequest; later: Entering['later']; reveal: ObjectFilter[]; payLife: number | undefined } {
  if (req.to !== 'battlefield' || (obj.zone === 'battlefield' && !returning) || req.cause === 'fix') return { req, later: [], reveal: [], payLife: undefined };
  const d = chars(state, lib, obj.id);
  if (req.faceDown) applyFaceDown(d);   // CR 708.2a: its own abilities don't say how it enters
  const controller = req.controller ?? obj.owner;
  const changes = enteringChanges(state, lib, d, d.abilities.map((a) => a.ir), controller, obj);
  if (changes.untapped) req = { ...req, tapped: false };
  if (changes.prepared) req = { ...req, prepared: true };
  if (changes.strip) stripCounters(state);
  if (!changes.tapped && Object.keys(changes.counters).length === 0) return { req, later: [], reveal: changes.reveal, payLife: changes.payLife };
  const counters = { ...req.counters };
  for (const [kind, n] of Object.entries(changes.counters)) counters[kind] = (counters[kind] ?? 0) + n;
  return { req: { ...req, tapped: req.tapped || changes.tapped, counters }, later: changes.later, reveal: changes.reveal, payLife: changes.payLife };
}

// ---------------------------------------------------------------------------------------------
// Leaving the battlefield (CR 614.1a, 614.6)
// ---------------------------------------------------------------------------------------------

/**
 * "If ~ would die, exile it instead", "if a creature you control would die, instead return it to
 * the battlefield tapped" (CR 614.1a, 614.6): where a permanent leaving the battlefield really
 * goes. With two or more such effects its controller says which applies first (CR 616.1), by the
 * picks in the request; ask when they do not say yet, and nothing has happened then. After each
 * effect the move is looked at again (CR 616.1e): once it is exiled it no longer dies, so an
 * effect about dying no longer applies. returned: it comes back to the battlefield instead, as a
 * new object that never was in a graveyard (CR 400.7, 614.6).
 */
export function replaceLeaving(state: GameState, lib: CardLibrary, obj: GameObject, req: MoveRequest): { req: MoveRequest; returned: boolean; token?: { spec: TokenSpec; seat: Seat }; life?: { n: number; seat: Seat } } | { ask: OrderAsk } {
  if (req.to === 'battlefield' || req.cause === 'fix' || req.cause === 'left') return { req, returned: false };
  // "From anywhere, exile it instead": it is exiled, so it never was in the graveyard and nothing else about going there applies.
  if (req.to === 'graveyard' && effectsOn(state, lib, 'zoneChange').some((c) => c.rep.match.anyZone === true)) return { req: { ...req, to: 'exile' }, returned: false };
  if (obj.zone !== 'battlefield') return { req, returned: false };
  const me = findObject(state, obj.id) ? chars(state, lib, obj.id) : null;
  if (!me) return { req, returned: false };
  const all = effectsOn(state, lib, 'zoneChange').filter((c) => {
    const m = c.rep.match;
    if (c.rep.apply.k !== 'moveInstead' && c.rep.apply.k !== 'returnInstead') return false;
    if (m.card !== undefined) return false;   // the commander rule has its own path (zones.ts)
    if (c.objs) return c.objs.includes(me.id);
    if (m.what === undefined) return false;
    return m.what === 'self' ? c.source === me.id : matchBody(state, m.what, me, c.controller, c.source);
  });
  if (all.length === 0) return { req, returned: false };
  const p: Picker = { picks: req.replPicks ?? [], used: 0 };
  const done: Applicable[] = [];
  let cur = req;
  let returned = false;
  let token: { spec: TokenSpec; seat: Seat } | undefined;
  let life: { n: number; seat: Seat } | undefined;
  while (!returned) {
    const cands = all.filter((c) => {
      const m = c.rep.match;
      if (done.includes(c)) return false;   // CR 614.5
      if (m.to && !m.to.includes(cur.to)) return false;
      if (m.from && !m.from.includes('battlefield')) return false;
      return !(c.rep.apply.k === 'moveInstead' && c.rep.apply.to === cur.to);
    });
    const next = chooseNext(cands, p);
    if (!next) break;
    if ('ask' in next) return { ask: { seat: me.controller, options: next.ask } };
    const a = next.one.rep.apply;
    done.push(next.one);
    if (a.k === 'moveInstead' && a.token) token = { spec: a.token, seat: next.one.controller };
    if (a.k === 'moveInstead' && a.life) life = { n: a.life, seat: next.one.controller };
    if (a.k === 'moveInstead') cur = { ...cur, to: a.to, ...(a.linked && a.to === 'exile' && next.one.source !== null ? { linkTo: next.one.source } : {}) };
    else if (a.k === 'returnInstead') {
      // CR 110.2a: it comes back under its owner's control.
      // It was not destroyed or sacrificed after all: the move is this effect's.
      cur = { ...cur, to: 'battlefield', cause: 'effect', controller: null, tapped: a.tapped === true, counters: a.counters ? { [a.counters.kind]: a.counters.n } : {}, attachTo: null };
      returned = true;
    }
  }
  for (const c of done) markUsed(state, c);
  return { req: cur, returned, ...(token ? { token } : {}), ...(life ? { life } : {}) };
}

// ---------------------------------------------------------------------------------------------
// Regeneration (CR 701.19): a shield against the next destruction of a permanent this turn.
// ---------------------------------------------------------------------------------------------

/** Uses up one shield of the permanent, if it has one this turn: tapped, out of combat and healed instead of destroyed (CR 701.19a). */
export function useRegeneration(state: GameState, id: ObjId): boolean {
  const obj = findObject(state, id);
  const shield = obj?.regeneration;
  if (!obj || !shield || shield.turn !== state.turn.number || shield.n < 1) return false;
  if (shield.n === 1) delete obj.regeneration;
  else shield.n -= 1;
  if (!obj.status.tapped) {
    obj.status.tapped = true;
    emit(state, 'public', { k: 'tap', obj: id });
  }
  obj.damage = 0;
  obj.deathtouched = false;
  removeFromCombat(state, id);
  return true;
}
