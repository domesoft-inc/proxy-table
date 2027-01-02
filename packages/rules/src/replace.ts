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
// never picks, but where one order is plainly better for that player (the short list in plainlyBetter.ts, the owners'
// ruling 9b). A self-replacement effect goes before the others (CR 614.15, 616.1a), each effect
// applies to an event once (CR 614.5), and after each one the event is looked at again (CR
// 616.1e). The answers are a list of picks that every planner here replays, so the same list
// gives the same outcome when the event is carried out. Only "enters tapped" and "enters with
// counters" are still applied together without a question: they change different things about the
// permanent, so every order gives the same permanent.
import { effectText } from './text/explain.js';
import { wasKicked } from './kicker.js';
import { allChars, chars } from './characteristics.js';
import { makePrompt } from './agenda.js';
import { clone } from './clone.js';
import { emblemChars } from './emblems.js';
import type { AbilityIR, CauseEv, ConditionIR, EffectIR, ObjectFilter, Quantity, ReplacedEvent, ReplacementIR, TokenSpec } from './ir.js';
import type { Prompt } from './prompts.js';
import { applyFaceDown, matchBody } from './layers.js';
import { countersOf, type FilterEnv } from './filterMore.js';
import { enchantedPlayer } from './enchantPlayer.js';
import type { CardLibrary } from './library.js';
import { libraryFacts, mayReplace } from './library.js';
import type { Derived, GameObject, GameState, Modification, MoveRequest, ObjId, Seat, StatValue, Target, TokenDef } from './state.js';
import { findObject, howMany, partOf, tally, zoneList } from './state.js';
import { removeFromCombat } from './combat.js';
import { emit } from './events.js';
import { seatWord } from './turnOrder.js';
import { condition, quantity } from './triggers.js';
import { BESTOWED, isBestowed } from './bestow.js';
import { colorsAmong, impendingCounters, sunburstCounters, vanishingCounters } from './keywordEnters.js';
import { countFrom } from './spent.js';
import { counterRoom, enteringCountersForbidden } from './playerRules.js';
import { quantityAsEntering } from './statics.js';
import { TIMES_PAID } from './copyKeywords.js';
import type { EnterAsk } from './enterReveal.js';
import { entersUntapped, largerFirst, moreIsBetter } from './plainlyBetter.js';
import { IMPENDING_TAG } from './keywordAbilities.js';
import type { Share } from './swarm.js';
import { evenly, forEach, sumOf } from './swarm.js';
import { chosenFor, pinChosen } from './chosen.js';
import type { Chosen } from './chosen.js';
import { PROTOTYPED, isPrototyped } from './prototype.js';

function amount(state: GameState, lib: CardLibrary, q: Quantity, obj: GameObject | null, you: Seat, self: ObjId): number {
  return Math.max(0, Math.floor(anyAmount(state, lib, q, obj, you, self)));
}

/** The same before it is held to a count: "twice X", "half X" and "X minus one" are worked out from what the X in them is (CR 107.3m). */
function anyAmount(state: GameState, lib: CardLibrary, q: Quantity, obj: GameObject | null, you: Seat, self: ObjId): number {
  if (typeof q === 'number') return q;
  if ('times' in q) return q.times * anyAmount(state, lib, q.of, obj, you, self);
  if ('half' in q) return partOf(q, anyAmount(state, lib, q.half, obj, you, self));
  if ('minus' in q) { const [a, b] = [anyAmount(state, lib, q.minus[0], obj, you, self), anyAmount(state, lib, q.minus[1], obj, you, self)]; return q.greater ? Math.max(a, b) : q.abs ? Math.abs(a - b) : a - b; }
  if ('convokers' in q) return obj?.stack?.convoked?.length ?? 0;
  if ('artifactManaSpent' in q) return obj?.stack?.paid.mana.filter((u) => u.artifact).length ?? 0;
  // The mana the spell that is entering was cast with (CR 601.2h); none for one that was not cast.
  // "For each mana from a Treasure spent to cast it" (CR 106.4).
  if ('spent' in q && q.from) return obj?.stack?.kind !== 'spell' ? 0 : obj.stack.paid.mana.filter((u) => u.treasure).length;
  if ('spent' in q) return obj?.stack?.kind !== 'spell' ? 0 : q.spent === 'colors' ? colorsAmong(obj.stack.paid.mana) : obj.stack.paid.mana.filter((u) => q.spent === 'any' || (q.spent === 'snow' ? u.snow : u.type === q.spent)).length;
  // "for each time it was kicked" (CR 702.33c-e): asked of the spell it was.
  if ('bound' in q && q.bound === TIMES_PAID) return obj?.stack?.times ?? 0;
  // CR 107.3m: X is the value chosen as the spell was cast.
  if ('x' in q) return obj?.stack?.x ?? 0;
  if ('total' in q && q.also) {
    const { also, ...one } = q;
    const [a, b] = [one, { ...one, of: also }].map((part) => anyAmount(state, lib, part, obj, you, self)) as [number, number];
    return q.greatest ? Math.max(a, b) : a + b;
  }
  // "The total toughness of other creatures you control": as big as they really are now, counters and all (CR 614.12, 208.3).
  if ('total' in q && q.total !== 'counters' && (q.of.zone ?? 'battlefield') === 'battlefield') {
    const total = q.total;
    const each = allChars(state, lib, 'battlefield').filter((d) => d.id !== self && matchBody(state, q.of, d, you, self));
    return Math.max(0, q.greatest ? Math.max(0, ...each.map((d) => d[total] ?? 0)) : each.reduce((n, d) => n + forEach(d[total] ?? 0, d), 0));
  }
  // "For each other creature you control with a +1/+1 counter on it": looked at as they are, counters and all.
  if ('count' in q && !q.distinct && q.count.counters !== undefined && (q.count.zone ?? 'battlefield') === 'battlefield')
    return tally(allChars(state, lib, 'battlefield').filter((d) => d.id !== self && matchBody(state, q.count, d, you, self)));
  // Counted as the permanent is about to enter, so without it (CR 614.12).
  return quantityAsEntering(state, lib, q, you, self) ?? 0;
}

/** Whether "unless ..." lets the replacement off (CR 614.1c). Unknown: it applies, and the table corrects. */
export function excused(state: GameState, lib: CardLibrary, rep: ReplacementIR, controller: Seat, source: ObjId | null, lki: Derived | null = null): boolean {
  return rep.unless !== undefined && condition(state, lib, rep.unless, { controller, source, ...(lki ? { lki } : {}) }) === true;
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
  /** The effect as one of a swarm has it, where rep is what all of them make of it (byAll). */
  raw?: ReplacementIR;
  /** A self-replacement effect: before the others (CR 614.15, 616.1a). */
  self: boolean;
  /** The first ability of madness (CR 702.35a): only this one lets the card be cast. */
  madness?: true;
  /** A stored effect's objects and sources, fixed as it began (CR 611.2c). */
  objs?: ObjId[];
  sources?: ObjId[];
}

/** The answers so far about the order, and how many of them a plan has used. */
export interface Picker { picks: readonly number[]; used: number }
/** A decision the picks do not answer yet: who decides, between what. */
export interface OrderAsk { seat: Seat; options: string[]; title?: string }

/** many: each of a swarm has the effect, and may use it (swarm.ts). */
const usedThisTurn = (state: GameState, key: string, many: number): boolean => state.usedReplacements?.turn === state.turn.number && state.usedReplacements.keys.filter((k) => k === key).length >= many;

/** Notes that a "once each turn" effect applied (ReplacementIR limit), and ends one that was for the next time only. */
export function markUsed(state: GameState, c: Applicable): void {
  if (state.replacements.some((e) => e.once && e.id === c.key)) state.replacements = state.replacements.filter((e) => e.id !== c.key);
  if (c.rep.limit !== 'oncePerTurn') return;
  const keys = state.usedReplacements?.turn === state.turn.number ? state.usedReplacements.keys : [];
  state.usedReplacements = { turn: state.turn.number, keys: [...keys, c.key] };
}

/**
 * What a replacement effect comes to when each of a swarm (swarm.ts) has it: each applies once (CR 614.5), which is one change of
 * the amount as large as all of them one after the other. One about the permanent itself is its own only.
 */
function byAll(rep: ReplacementIR, src: Derived, many = howMany(src)): ReplacementIR {
  const a = rep.apply;
  if (many === 1 || rep.match.what === 'self' || rep.match.source === 'self') return rep;
  if (a.k === 'also' && typeof a.n === 'number') return { ...rep, apply: { ...a, n: a.n * many } };
  if (a.k !== 'change' || (a.by !== undefined && typeof a.by !== 'number')) return rep;
  const most = (n: number): number => Math.min(Number.MAX_SAFE_INTEGER, n);
  const times = a.times ?? 1;
  const all = most(times ** many);
  return { ...rep, apply: { ...a, times: all, by: most((a.by ?? 0) * (times === 1 ? many : (all - 1) / (times - 1))) } };
}

/**
 * The effect as those of a swarm beside one of it have it, for what happens to that one (of: or is done by it): "another creature you control"
 * is any of the others. null where the swarm is not what it is about, or the effect does not say "another".
 */
function ofTheOthers(c: Applicable, id: ObjId, of: 'what' | 'source'): Applicable | null {
  const f = c.raw?.match[of];
  if (!c.raw || !c.src || c.source !== id || typeof f !== 'object' || f.other !== true) return null;
  const { other: _other, ...any } = f;
  return { ...c, rep: byAll({ ...c.raw, match: { ...c.raw.match, [of]: any } }, c.src, howMany(c.src) - 1) };
}
/** Those that apply, also of a swarm's own to one of it. */
const withOthers = (all: readonly Applicable[], ids: { what?: ObjId | undefined; source?: ObjId }, fits: (c: Applicable) => boolean): Applicable[] => all.flatMap((c) => {
  if (fits(c)) return [c];
  for (const of of ['what', 'source'] as const) {
    const less = ids[of] === undefined ? null : ofTheOthers(c, ids[of], of);
    if (less && fits(less)) return [less];
  }
  return [];
});

/**
 * Every replacement effect in force that watches this kind of event: the replacement abilities of
 * permanents (CR 614.1, 113.6) and the effects resolved spells and abilities made (CR 611.2).
 * Whether one applies to a given event is the caller's to say. evenExcused: also those whose condition does not hold now.
 */
export function effectsOn(state: GameState, lib: CardLibrary, event: ReplacedEvent, given?: readonly Derived[], evenExcused = false): Applicable[] {
  const out: Applicable[] = [];
  // (Asked for each of many that leave or enter one after another: the battlefield is only worked out when a permanent may have such an ability, or to find what made an effect.)
  const board = given ?? (mayReplace(state, lib, event) || state.replacements.some((e) => e.event === event) ? allChars(state, lib, 'battlefield') : []);
  // (And of emblems, whose abilities work from the command zone, CR 114.4.)
  for (const src of [...board, ...emblemChars(state, lib)]) {
    src.abilities.forEach((entry, i) => {
      const ir = entry.ir;
      if (ir.kind !== 'replacement' || ir.rep.event !== event || ir.conf !== 'understood') return;
      const key = src.id + '#' + i;
      if (ir.rep.limit === 'oncePerTurn' && usedThisTurn(state, key, howMany(src))) return;
      // One that has just left is asked as it last was (CR 608.2h).
      if (!evenExcused && excused(state, lib, ir.rep, src.controller, src.id, findObject(state, src.id) ? null : src)) return;
      out.push({ key, source: src.id, src, controller: src.controller, name: src.name, rep: event === 'triggerFires' ? ir.rep : byAll(ir.rep, src), self: false, ...(howMany(src) > 1 ? { raw: ir.rep } : {}) });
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

/**
 * The zone-change effects of permanents that are about to leave together, and of what is attached to one of them, for the
 * moves of the others (MoveRequest wereThere). on, onPlayer: what the effect's source was attached to before the event (CR 614.4).
 */
export function leavingEffects(state: GameState, lib: CardLibrary, ids: ReadonlySet<ObjId>): NonNullable<MoveRequest['wereThere']> {
  return effectsOn(state, lib, 'zoneChange').flatMap((c) => {
    if (c.src === null || c.source === null || c.src.zone !== 'battlefield') return [];
    const on = c.src.attachedTo !== null && 'obj' in c.src.attachedTo ? c.src.attachedTo.obj : null;
    const onPlayer = enchantedPlayer(state, c.source);
    return ids.has(c.source) || (on !== null && ids.has(on)) ? [{ key: c.key, source: c.source, controller: c.controller, name: c.name, rep: c.rep, ...(on !== null ? { on } : {}), ...(onPlayer !== null ? { onPlayer } : {}) }] : [];
  });
}

/** How often effects that apply only once each turn may still change where something goes: so many of a swarm are moved by themselves (zones.ts). */
export const limitedLeaving = (state: GameState, lib: CardLibrary): number => effectsOn(state, lib, 'zoneChange')
  .reduce((n, c) => n + (c.rep.limit === 'oncePerTurn' ? howMany(c.src ?? {}) - (state.usedReplacements?.turn === state.turn.number ? state.usedReplacements.keys.filter((k) => k === c.key).length : 0) : 0), 0);

/** What a replacement effect does, in a few words, for the question about the order. */
function outcomeWords(rep: ReplacementIR): string {
  const a = rep.apply;
  switch (a.k) {
    case 'moveInstead': return a.to === 'exile' ? 'it is exiled instead' : a.shuffle ? "it is shuffled into its owner's library instead" : 'it goes to the ' + a.to + ' instead';
    case 'returnInstead': return 'it returns to the battlefield' + (a.tapped ? ' tapped' : '') + (a.counters ? ' with ' + a.counters.n + ' ' + a.counters.kind + ' counter' + (a.counters.n === 1 ? '' : 's') : '') + ' instead';
    case 'change': {
      const times = a.times ?? 1;
      const by = typeof a.by === 'number' ? a.by : 0;
      if (rep.event === 'explore') return 'it explores, then it explores again';
      if (rep.event === 'triggerFires') return 'it triggers an additional time';
      if (times === 0.5) return 'half that much instead';
      return (times === 2 ? 'twice that' : times !== 1 ? times + ' times that' : 'that') + (rep.event === 'damage' || rep.event === 'life' ? ' much' : ' many') + (by > 0 ? ' plus ' + by : by < 0 ? ' minus ' + -by : '') + ' instead';
    }
    case 'otherTokens': return a.tokens.map((t) => t.name ?? (t.subtypes.join(' ') || 'token')).join(', ') + ' tokens are created instead';
    case 'also': return 'an additional ' + (a.token.name ?? (a.token.subtypes.join(' ') || 'token')) + ' token as well';
    case 'prevent': return 'damage is prevented';
    case 'eachDrawsOne': return 'you and the player who controls it each draw one card instead';
    case 'loseInstead': return a.draws ? 'that many cards are drawn instead' : 'that much life is lost instead';
    case 'instead':
      if (rep.event === 'explore') return 'scry 1, then it explores';
      if (rep.event === 'scry' && a.effect.steps[0]?.op === 'draw') return 'draw that many cards instead';
      return a.effect.steps.length === 0 ? 'skips it instead' : 'instead, ' + effectText(a.effect);
    default: return 'a replacement effect';
  }
}

export const describeEffect = (c: Applicable): string => c.name + ': ' + (c.rep.apply.k === 'drawInstead' ? seatWord(c.controller) + ' draws instead' : outcomeWords(c.rep));

/** Two effects that send an object to the same place in the same way, or do the same in place of a scry or an exploring, of two copies of one permanent say: whichever comes first, the result is one, and nobody is asked. */
function sameOutcome(a: Applicable, b: Applicable): boolean {
  if (a === b) return true;
  if (a.madness !== b.madness) return false;
  if (a.controller !== b.controller || a.rep.limit !== undefined || b.rep.limit !== undefined) return false;
  const x = a.rep.apply;
  const plain = (x.k === 'moveInstead' && !x.linked && !x.token && !x.then) || (x.k === 'instead' && (a.rep.event === 'scry' || a.rep.event === 'explore'));
  return plain && JSON.stringify(x) === JSON.stringify(b.rep.apply);
}

/** Effects that all only add to an amount, or all only multiply it by a whole number: in any order the amount is the same, and nobody is asked. */
export function anyOrder(pool: readonly Applicable[]): boolean {
  const alone = pool.every((c) => c.rep.limit === undefined && c.rep.optional === undefined && c.rep.unless === undefined);
  const sum = (c: Applicable): boolean => c.rep.apply.k === 'change' && (c.rep.apply.times ?? 1) === 1 && typeof c.rep.apply.by === 'number' && c.rep.apply.by >= 0;
  const product = (c: Applicable): boolean => c.rep.apply.k === 'change' && Number.isInteger(c.rep.apply.times ?? 1) && (c.rep.apply.times ?? 1) >= 1 && c.rep.apply.by === 0;
  return alone && (pool.every(sum) || pool.every(product));
}

/**
 * Which of the effects that could apply is applied next (CR 616.1): the only one, a
 * self-replacement effect before the rest (616.1a), or the one the affected player picked. ask:
 * the picks do not say yet. null: none is left. A pick that names no option (the game was fixed
 * between the question and the answer) counts as the last option. more: whether a larger amount is plainly better for that
 * player, who is then not asked about effects that only raise it (the owners' ruling 9b, plainlyBetter.ts).
 */
export function chooseNext<T extends Applicable>(cands: readonly T[], p: Picker, more?: () => boolean): { one: T } | { ask: string[] } | null {
  if (cands.length === 0) return null;
  const selfs = cands.filter((c) => c.self);
  const pool = selfs.length > 0 ? selfs : cands;
  if (pool.length === 1 || pool.every((c) => sameOutcome(c, pool[0] as T)) || anyOrder(pool)) return { one: pool[0] as T };
  const larger = more ? largerFirst(pool) : null;
  if (larger && more?.()) return { one: larger };
  const pick = p.picks[p.used];
  if (pick === undefined || !Number.isInteger(pick) || pick < 0) return { ask: pool.map(describeEffect) };
  p.used += 1;
  return { one: pool[Math.min(pick, pool.length - 1)] as T };
}

/** The question about the order, for the affected player (CR 616.1). */
export function orderPrompt(state: GameState, ask: OrderAsk, about: ObjId | null = null): Prompt {
  return makePrompt(state, {
    seat: ask.seat, for: about, title: ask.title ?? 'choosing which replacement effect applies first',
    body: { k: 'replacement', options: ask.options }, default: { k: 'replacement', choice: 0 },
  });
}

/** Whether the effect speaks of this player: "you", "an opponent", "enchanted creature's controller". */
function seatFits(state: GameState, lib: CardLibrary, c: Applicable, seat: Seat): boolean {
  const m = c.rep.match;
  if (m.drawer !== undefined) return seat === m.drawer;
  if (m.attachedController) {
    const to = c.src?.attachedTo;
    return to !== null && to !== undefined && 'obj' in to && findObject(state, to.obj) !== undefined && chars(state, lib, to.obj).controller === seat;
  }
  switch (m.player) {
    case 'you': return seat === c.controller;
    case 'eachOpponent': return seat !== c.controller;
    case 'eachPlayer': return true;
    // CR 303.4: the player the Aura is attached to.
    case 'enchantedPlayer': { const on = c.src?.attachedTo; return on !== null && on !== undefined && 'player' in on && on.player === seat; }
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
 * player chose (CR 616.1). ask: the picks do not settle it; n is then as far as they go. more: as for chooseNext.
 */
export function amountPlan(cands: readonly Applicable[], n: number, p: Picker, more?: () => boolean): { n: number; applied: Applicable[]; ask: string[] | null } {
  let left = [...cands];
  const applied: Applicable[] = [];
  // An event of nothing is no event: nothing applies to it (CR 614.7).
  while (n > 0 && left.length > 0) {
    const next = chooseNext(left, p, more);
    if (!next) break;
    if ('ask' in next) return { n, applied, ask: next.ask };
    n = changed(n, next.one.rep);
    applied.push(next.one);
    left = left.filter((c) => c !== next.one);
  }
  return { n, applied, ask: null };
}

/** The effects on counters of this kind about to be put on this permanent (CR 122.6, 614.1a). noEffect: a cost, a turn-based action or damage puts them (EventFilter.effect). */
export function counterEffects(state: GameState, lib: CardLibrary, on: Derived, kind: string, board?: readonly Derived[], by?: Seat, noEffect = false): Applicable[] {
  return withOthers(effectsOn(state, lib, 'counters', board), { what: on.id }, (c) => {
    const m = c.rep.match;
    if (m.effect && noEffect) return false;
    if (c.rep.apply.k !== 'change' || (m.counter !== undefined && m.counter !== kind)) return false;
    // Counters a permanent enters with are its controller's doing (CR 122.6a).
    if (m.by !== undefined && (m.by === 'you') !== ((by ?? on.controller) === c.controller)) return false;
    if (m.what === undefined) return m.by !== undefined;
    return m.what === 'self' ? c.source === on.id : matchBody(state, m.what, on, c.controller, c.source, { lib });
  });
}

/** What changes how many counters a player gets when some would be given to them ("... on a permanent or player", "if you would get one or more counters"). */
export const playerCounterEffects = (state: GameState, lib: CardLibrary, kind: string, by: Seat, on: Seat): Applicable[] =>
  effectsOn(state, lib, 'counters').filter((c) => c.rep.apply.k === 'change' && c.rep.match.what === undefined
    && (c.rep.match.by !== undefined || c.rep.match.player === 'you') && (c.rep.match.player !== 'you' || on === c.controller)
    && (c.rep.match.counter === undefined || c.rep.match.counter === kind) && (c.rep.match.by === undefined || (c.rep.match.by === 'you') === (by === c.controller)));
/** The effects on life this player would gain (CR 119.9, 614.1a). */
export function lifeGainEffects(state: GameState, lib: CardLibrary, seat: Seat): Applicable[] {
  return effectsOn(state, lib, 'life').filter((c) => c.rep.apply.k === 'change' && c.rep.match.life === 'gain' && seatFits(state, lib, c, seat));
}

/** The effects that have life this player would gain lost instead ("that player loses that much life instead"). */
const turnedToLoss = (state: GameState, lib: CardLibrary, seat: Seat): Applicable[] => effectsOn(state, lib, 'life').filter((c) => c.rep.apply.k === 'loseInstead' && seatFits(state, lib, c, seat));

/**
 * What becomes of n life this player would gain, in the order they chose (CR 616.1): amountPlan with the effects that
 * turn it into a loss beside those that change how much it is. lost: it is a loss of that much, which nothing about gaining life applies to any more (CR 616.1f).
 */
export function lifeGainPlan(state: GameState, lib: CardLibrary, seat: Seat, n: number, p: Picker): ReturnType<typeof amountPlan> & { lost: boolean; draws?: true } {
  // (Two that turn it into a loss do the same: one of them is asked about.)
  const turned = turnedToLoss(state, lib, seat);
  const draws = (c: Applicable): boolean => c.rep.apply.k === 'loseInstead' && c.rep.apply.draws === true;
  let left = [...lifeGainEffects(state, lib, seat), ...turned.filter((c) => !draws(c)).slice(0, 1), ...turned.filter(draws).slice(0, 1)];
  const applied: Applicable[] = [];
  while (n > 0 && left.length > 0) {
    const next = chooseNext(left, p, () => moreIsBetter(state, lib, seat, { k: 'life' }));
    if (!next) break;
    if ('ask' in next) return { n, applied, ask: next.ask, lost: false };
    applied.push(next.one);
    if (draws(next.one)) return { n, applied, ask: null, lost: false, draws: true };
    if (next.one.rep.apply.k === 'loseInstead') return { n, applied, ask: null, lost: true };
    n = changed(n, next.one.rep);
    left = left.filter((c) => c !== next.one);
  }
  return { n, applied, ask: null, lost: false };
}

/** The effects on how many cards this player mills (CR 701.13, 614.1a: "they mill twice that many cards instead"). */
export const millEffects = (state: GameState, lib: CardLibrary, seat: Seat): Applicable[] => effectsOn(state, lib, 'mill').filter((c) => seatFits(state, lib, c, seat));
/** The effects on all the cards an instruction has this player draw, as one event (CR 614.11): "one or more cards", "two or more cards". */
export const drawingEffects = (state: GameState, lib: CardLibrary, seat: Seat, used: readonly string[]): Applicable[] =>
  effectsOn(state, lib, 'drawing').filter((c) => !used.includes(c.key) && seatFits(state, lib, c, seat));
/** The effects on one card this player would draw (CR 121.6, 614.11). */
/** Whether the next card this player draws is the first of their own draw step (CR 504.1). */
const firstOfStep = (state: GameState, seat: Seat): boolean => state.turn.step === 'draw' && state.turn.active === seat && !state.turn.drewInStep;
/** Whether the effect puts something else, or another player's draw, in the place of a draw. */
export const takesDraw = (c: Applicable): boolean => c.rep.apply.k === 'drawInstead' || c.rep.apply.k === 'instead';
/** used: the effects that already applied to this draw, also while it was another player's (CR 614.5). */
export function drawEffects(state: GameState, lib: CardLibrary, seat: Seat, used: readonly string[] = []): Applicable[] {
  return effectsOn(state, lib, 'draw').filter((c) => (c.rep.apply.k === 'change' || takesDraw(c)) && !used.includes(c.key) && seatFits(state, lib, c, seat) && !(c.rep.match.notStepDraw && firstOfStep(state, seat)));
}

/** Whether more cards are plainly better for this player: not where the most of them would take more than the library has (CR 704.5b). */
export function moreCardsBetter(state: GameState, lib: CardLibrary, seat: Seat, cands: readonly Applicable[]): boolean {
  const most = [...cands].sort((a, b) => timesOf(a) - timesOf(b)).reduce((n, c) => changed(n, c.rep), 1);
  return zoneList(state, 'library', seat).length >= most && moreIsBetter(state, lib, seat, { k: 'draw' });
}
/**
 * The most cards that one of several draws of this player can become by the effects on a single card, in whatever order.
 * Those that do not apply yet count too, for each card is drawn by itself (CR 121.2) and the ones before it may turn them on:
 * an effect with a condition, one that leaves the first draw of a draw step alone. Infinity where something else, or another
 * player's draw, may take the place of a draw: how many cards that takes, and whether more of it is better, is not known here.
 */
export function mostOfOneDraw(state: GameState, lib: CardLibrary, seat: Seat, used: readonly string[]): number {
  let n = 1;
  let times = 1;
  for (const c of [...effectsOn(state, lib, 'draw', undefined, true), ...givenLater(state, lib)]) {
    if (used.includes(c.key) || !seatFits(state, lib, c, seat)) continue;
    if (takesDraw(c)) return Infinity;
    if (c.rep.apply.k !== 'change') continue;
    n += typeof c.rep.apply.by === 'number' ? Math.max(0, c.rep.apply.by) : 0;
    times *= Math.max(1, c.rep.apply.times ?? 1);
  }
  return n * times;
}
/** The effects on one draw that a static ability would give some permanent under a condition that does not hold yet (CR 613.1f): counted for every player, whose permanents it may be given to. */
function givenLater(state: GameState, lib: CardLibrary): Applicable[] {
  return allChars(state, lib, 'battlefield').flatMap((src) => src.abilities.flatMap(({ ir }, i) => {
    if (ir.kind !== 'static' || ir.conf !== 'understood' || !ir.cond || condition(state, lib, ir.cond, { controller: src.controller, source: src.id }) === true) return [];
    const reps = ir.mods.flatMap((m) => ('rule' in m || m.modify.k !== 'addAbilities' ? [] : m.modify.abilities.flatMap((a) => (a.kind === 'replacement' && a.rep.event === 'draw' ? [a.rep] : []))));
    return reps.flatMap((rep, k) => state.players.map((p) => ({ key: src.id + '#' + i + '+' + k + '/' + p.seat, source: src.id, src, controller: p.seat, name: src.name, rep, self: false })));
  }));
}
const timesOf = (c: Applicable): number => (c.rep.apply.k === 'change' ? c.rep.apply.times ?? 1 : 1);

/** What one draw becomes: n cards, drawn by the controller of by when an effect handed the draw to them; the effects on it that are left are then asked of that player's draws (CR 616.1f). */
export interface DrawPlan { n: number; applied: Applicable[]; ask: string[] | null; by: Applicable | null }
export function drawPlan(cands: readonly Applicable[], p: Picker, more?: () => boolean): DrawPlan {
  let left = [...cands];
  let n = 1;
  const applied: Applicable[] = [];
  while (n > 0 && left.length > 0) {
    const next = chooseNext(left, p, more);
    if (!next) break;
    if ('ask' in next) return { n, applied, ask: next.ask, by: null };
    applied.push(next.one);
    if (takesDraw(next.one)) return { n, applied, ask: null, by: next.one };
    n = changed(n, next.one.rep);
    left = left.filter((c) => c !== next.one);
  }
  return { n, applied, ask: null, by: null };
}

/** The tapped permanents this player may untap instead of drawing a card (CR 121.6, 614.1a); only a tapped one can be untapped (CR 701.26b). */
export function untapInstead(state: GameState, lib: CardLibrary, seat: Seat): ObjId[] {
  const offers = effectsOn(state, lib, 'draw').filter((c) => c.rep.apply.k === 'untapInstead' && seatFits(state, lib, c, seat));
  if (offers.length === 0) return [];
  return allChars(state, lib, 'battlefield')
    .filter((d) => d.tapped && offers.some((c) => c.rep.apply.k === 'untapInstead' && matchBody(state, c.rep.apply.filter, d, c.controller, c.source))).map((d) => d.id);
}

/**
 * The cards in this player's graveyard they may return to their hand by milling instead of drawing
 * (CR 702.52a), with how many: only while the library has that many cards (CR 702.52b).
 */
export function dredgeable(state: GameState, lib: CardLibrary, seat: Seat): { id: ObjId; n: number }[] {
  const there = zoneList(state, 'library', seat).length;
  return zoneList(state, 'graveyard', seat).flatMap((id) => {
    if (findObject(state, id)?.kind !== 'card') return [];
    const n = Math.min(...chars(state, lib, id).abilities.flatMap((a) => (a.ir.kind === 'keyword' && a.ir.kw === 'dredge' && a.ir.n !== undefined ? [a.ir.n] : [])));
    return n <= there ? [{ id, n }] : [];
  });
}

/** Whether this player may reveal for a land or a nonland card instead of drawing (CR 614.11). */
export function revealsInstead(state: GameState, lib: CardLibrary, seat: Seat): boolean {
  return effectsOn(state, lib, 'draw').some((c) => c.rep.apply.k === 'revealKindInstead' && seatFits(state, lib, c, seat));
}

/** Whether the cards revealed on the way go to the bottom in a random order (the effect says so). */
export function revealsAtRandom(state: GameState, lib: CardLibrary, seat: Seat): boolean {
  return effectsOn(state, lib, 'draw').some((c) => c.rep.apply.k === 'revealKindInstead' && c.rep.apply.random === true && seatFits(state, lib, c, seat));
}

/** The effects that put something in the place of this player losing the game (CR 104.3, 614.1a). board: the permanents as they were before the loss. */
export const lossEffects = (state: GameState, lib: CardLibrary, seat: Seat, board?: readonly Derived[]): Applicable[] =>
  effectsOn(state, lib, 'lose', board).filter((c) => c.rep.apply.k === 'instead' && seatFits(state, lib, c, seat));

/** The effects on this player's scry (CR 701.22, 614.1a): more cards looked at, or something else in its place. */
export const scryEffects = (state: GameState, lib: CardLibrary, seat: Seat): Applicable[] => effectsOn(state, lib, 'scry').filter((c) => (c.rep.apply.k === 'instead' || c.rep.apply.k === 'change') && seatFits(state, lib, c, seat));

/** How many more cards this player may look at as they surveil (CR 614.1a), for each effect that lets them: every one adds its own, so their order does not matter. */
export function surveilsMore(state: GameState, lib: CardLibrary, seat: Seat): { by: number; name: string; key: string }[] {
  return effectsOn(state, lib, 'surveil').flatMap((c) => (c.rep.apply.k === 'change' && typeof c.rep.apply.by === 'number' && seatFits(state, lib, c, seat) ? [{ by: c.rep.apply.by, name: c.name, key: c.key }] : []));
}

/** Whether a permanent counts the cards somebody looks at ("lose 1 life for each card looked at"), so that looking at more is not for nothing. */
export const looksAreCounted = (state: GameState, lib: CardLibrary): boolean => allChars(state, lib, 'battlefield').some((d) => JSON.stringify(d.abilities).includes('"lookedAt"'));

/** The effects on this permanent's exploring that have not applied to it yet (CR 614.1a, 614.5, 701.44). */
export const exploreEffects = (state: GameState, lib: CardLibrary, it: Derived, used: readonly string[]): Applicable[] =>
  effectsOn(state, lib, 'explore').filter((c) => {
    const what = c.rep.match.what;
    return !used.includes(c.key) && what !== undefined && what !== 'self' && matchBody(state, what, it, c.controller, c.source);
  });

/** How many times this player proliferates for each time they would (CR 701.34, 614.1a): each such effect doubles what the others made of it. */
export function proliferations(state: GameState, lib: CardLibrary, seat: Seat): number {
  return effectsOn(state, lib, 'proliferate').filter((c) => seatFits(state, lib, c, seat)).reduce((n, c) => n * (c.rep.apply.k === 'change' ? c.rep.apply.times ?? 1 : 1), 1);
}

/**
 * How many more times a triggered ability of this source triggers (CR 603.2d): one for each
 * "triggers an additional time" whose description fits the source. They add up in any order, so
 * nothing is asked.
 */
export function extraTriggers(state: GameState, lib: CardLibrary, source: Derived, board?: readonly Derived[], drawn = false, causes?: (ev: CauseEv, you: Seat) => readonly Derived[]): number {
  return effectsOn(state, lib, 'triggerFires', board).filter((c) => {
    if (c.rep.match.drawn && !drawn) return false;
    const cause = c.rep.match.cause;
    if (cause && ![cause.ev, ...(cause.orEv ? [cause.orEv] : [])].some((ev) => causes?.(ev, c.controller).some((d) => matchBody(state, cause.what, d, c.controller, c.source)))) return false;
    const s = c.rep.match.source;
    const host = c.rep.match.sourceHost === true;
    if (c.rep.apply.k !== 'change' || c.rep.apply.times === 0 || (s === undefined && !host)) return false;
    // "When you cast this spell, ..." is an ability of a spell (CR 603.8a, 112.1); an emblem is no permanent (CR 114.5).
    if (source.kind === 'emblem') return c.rep.match.sourceEmblem === true && source.controller === c.controller;
    if (source.zone === 'stack') return c.rep.match.sourceSpell !== undefined && matchBody(state, c.rep.match.sourceSpell, source, c.controller, c.source);
    // An ability of the equipped creature, not one of the Equipment (CR 301.5, 603.2d).
    // One that has just died is looked at as it was, with what it wore (CR 603.10a).
    if (host) return (c.src?.attachedTo != null && 'obj' in c.src.attachedTo && c.src.attachedTo.obj === source.id) || (source.wore ?? []).some((w) => w.id === c.source);
    return s === 'self' ? c.source === source.id : s !== undefined && matchBody(state, s, source, c.controller, c.source);
  }).reduce((n, c) => n + (c.rep.match.source === 'self' ? 1 : howMany(c.src ?? {})), 0);
}

/** "Room abilities of dungeons you own trigger an additional time" (CR 309.4c, 603.2d): how many times more those of this player do. */
export const roomsAgain = (state: GameState, lib: CardLibrary, seat: Seat): number =>
  effectsOn(state, lib, 'triggerFires').filter((c) => c.rep.match.rooms === true && c.controller === seat).length;

/** "Creatures entering don't cause abilities to trigger": the ability of source does not trigger at all (CR 603.2g, 101.2). */
export function triggerStopped(state: GameState, lib: CardLibrary, source: Derived | null, board: readonly Derived[] | undefined, causes: (ev: CauseEv, you: Seat) => readonly Derived[], ward = false): boolean {
  return effectsOn(state, lib, 'triggerFires', board).some((c) => {
    if (c.rep.apply.k !== 'change' || c.rep.apply.times !== 0 || (c.rep.match.ward && !ward)) return false;
    const cause = c.rep.match.cause;
    if (cause && ![cause.ev, ...(cause.orEv ? [cause.orEv] : [])].some((ev) => causes(ev, c.controller).some((d) => matchBody(state, cause.what, d, c.controller, c.source)))) return false;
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
  /** "Instead create that many tokens that are copies of ...", taken up by the player: each is one more effect with a place in the order. */
  swaps: readonly { as: Applicable; def: TokenDef }[] = [],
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
  const [only] = swaps;
  if (only) {
    // Next to effects that only change how many of any token there are its place makes no difference, and nobody is asked.
    if (swaps.length === 1 && all.every((c) => c.rep.apply.k === 'change' && c.rep.match.what === undefined)) groups = groups.map((g) => ({ ...g, def: only.def }));
    else all.push(...swaps.map((s) => s.as));
  }
  for (;;) {
    const cands = all.filter((c) => !done.has(c.key) && groups.some((g) => fits(c, g)));
    const next = chooseNext(cands, p, () => moreIsBetter(state, lib, seat, { k: 'token', lands: groups.some((g) => g.def.values.types.includes('land')) || cands.some((c) => JSON.stringify(c.rep.apply).includes('"land"')),
      own: [...groups.flatMap((g) => g.def.values.abilities), ...cands.flatMap((c) => (c.rep.apply.k === 'also' ? c.rep.apply.token.abilities : []))] }));
    if (!next) break;
    if ('ask' in next) return { groups, ask: next.ask, byHand, applied };
    const c = next.one;
    done.add(c.key);
    applied.push(c);
    const a = c.rep.apply;
    const swap = swaps.find((s) => s.as === c);
    if (swap) groups = groups.map((g) => ({ ...g, def: swap.def }));
    else if (a.k === 'change') groups = groups.map((g) => (fits(c, g) ? { ...g, n: changed(g.n, c.rep) } : g));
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
      const thatMany = typeof a.n === 'object' && 'bound' in a.n && a.n.bound === 'amount';
      const many = thatMany ? groups.reduce((sum, g) => sum + (fits(c, g) ? g.n : 0), 0) : a.n;
      let more = make(a.token, many);
      // Each of a swarm has it: one after the other, and where "that many" are added and are such tokens too the next adds as many for them.
      const each = howMany(c.src ?? {});
      if (more && typeof a.n !== 'number' && each > 1) more = { ...more, n: Math.min(Number.MAX_SAFE_INTEGER, thatMany && fits(c, more) ? more.n * (2 ** each - 1) : more.n * each) };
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
export interface ReplHit { src: Derived; to: Target; n: number; unpreventable?: true; /** How many alike sources deal n between them (damage.ts Hit), and each of them where not the same. */ sources?: number; shares?: Share[]; /** The changes made to it already, by their keys: each applies once (CR 614.5). */ changed?: string[] }
/** A change to what is left of a hit after prevention. */
export interface DamageChange { times: number; by: number; /** Only when that much or more is left. */ least?: number; /** The effect that puts something else in the place of the damage (ReplacementOutcome change with then). */ turned?: Applicable }

export interface DamagePlan {
  /** Each hit's amount after the changes its affected player put before prevention. */
  n: number[];
  /** Of several alike sources, what each deals of that. */
  shares: (Share[] | undefined)[];
  /** The changes that player put after prevention: applied to what prevention leaves, if anything. */
  after: DamageChange[][];
  /** The hits something else happens instead of, and how much each was then. */
  turned: { hit: number; by: Applicable; n: number }[];
  /** How many picks the plan used; the shields have the rest (shields.ts). */
  used: number;
  ask: OrderAsk | null;
}

/** Whether this is a source of damage such as f says; "a spell" is one on the stack only (CR 112.1). */
export const sourceFits = (state: GameState, f: ObjectFilter, src: Derived, you: Seat, by: ObjId | null, env?: FilterEnv): boolean => (f.zone !== 'stack' || src.zone === 'stack') && matchBody(state, f, src, you, by, env);

function damageFits(state: GameState, lib: CardLibrary, c: Applicable, hit: ReplHit, target: Derived | null, combat: boolean): boolean {
  const m = c.rep.match;
  if (c.rep.apply.k !== 'change') return false;
  if (m.combat !== undefined && m.combat !== combat) return false;
  if (c.sources) { if (!c.sources.includes(hit.src.id)) return false; }
  else if (m.source !== undefined && (m.source === 'self' ? c.source !== hit.src.id : !sourceFits(state, m.source, hit.src, c.controller, c.source, { lib }))) return false;
  if (m.recipient !== undefined && (m.recipient === 'player') !== ('player' in hit.to)) return false;
  if (m.player !== undefined || m.attachedController) {
    if (!('player' in hit.to) || !seatFits(state, lib, c, hit.to.player)) return false;
  }
  if (m.theirSide && !('player' in hit.to ? hit.to.player !== c.controller : target !== null && target.controller !== c.controller)) return false;
  if (m.sideOf !== undefined && ('player' in hit.to ? hit.to.player : target?.controller) !== m.sideOf) return false;
  if (m.chosenSide) {
    const seat = chosenFor(state, c.source, c.src).player;
    if (seat === undefined || ('player' in hit.to ? hit.to.player : target?.controller) !== seat) return false;
  }
  if (m.toAttached || m.byAttached) {
    const on = c.source === null ? null : findObject(state, c.source)?.attachedTo;
    if (!on || !('obj' in on) || (m.toAttached && on.obj !== target?.id) || (m.byAttached && on.obj !== hit.src.id)) return false;
  }
  if (c.objs) { if (!target || !c.objs.includes(target.id)) return false; }
  else if (m.orYou && 'player' in hit.to) { if (hit.to.player !== c.controller) return false; }
  else if (m.orThem && 'player' in hit.to) { if (hit.to.player === c.controller) return false; }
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
/** Where such an effect sends damage that would be dealt there: to the enchanted creature or to its own permanent, while that can be dealt damage (CR 614.9, 120.1). */
export function redirectAim(state: GameState, byId: ReadonlyMap<ObjId, Derived>, c: Applicable, to: Target): Target | null {
  const target = 'obj' in to ? byId.get(to.obj) : undefined;
  // "Dealt to enchanted creature": to who controls it.
  if (c.rep.apply.k === 'redirect' && c.rep.apply.to === 'itsController') {
    const at = c.source === null ? null : findObject(state, c.source)?.attachedTo;
    return target && at && 'obj' in at && at.obj === target.id ? { player: target.controller } : null;
  }
  const mine = 'player' in to ? to.player === c.controller : c.rep.match.orYou === true && target?.controller === c.controller;
  if (!mine || c.source === null) return null;
  if (c.rep.apply.k === 'redirect' && c.rep.apply.to === 'self') {
    const d = byId.get(c.source);
    return d && target?.id !== c.source && ['creature', 'planeswalker', 'battle'].some((t) => d.types.includes(t as 'creature')) ? { obj: c.source } : null;
  }
  const on = findObject(state, c.source)?.attachedTo;
  return on && 'obj' in on && on.obj !== target?.id && byId.get(on.obj)?.types.includes('creature') ? { obj: on.obj } : null;
}

/** Whether such an effect speaks of this damage: "all combat damage that would be dealt to you by unblocked creatures". */
export const redirectsFrom = (state: GameState, c: Applicable, hit: { src: Derived }, combat: boolean): boolean => (c.rep.match.combat ?? combat) === combat
  && (c.rep.match.source === undefined || (c.rep.match.source === 'self' ? c.source === hit.src.id : sourceFits(state, c.rep.match.source, hit.src, c.controller, c.source)));

/** The abilities of permanents that have damage dealt to one creature or to themselves instead (CR 614.9). */
export const redirectEffects = (state: GameState, lib: CardLibrary, board: readonly Derived[]): Applicable[] =>
  effectsOn(state, lib, 'damage', board).filter((c) => c.rep.apply.k === 'redirect');

/** The effects that change damage, each with "that much damage plus X, where X is ~'s power" as it is now. */
const damageChanges = (state: GameState, lib: CardLibrary, board: readonly Derived[]): Applicable[] => effectsOn(state, lib, 'damage', board).flatMap((c): Applicable[] => {
  const a = c.rep.apply;
  if (a.k !== 'change' || typeof a.by === 'number') return a.k === 'change' ? [c] : [];
  const by = quantity(state, lib, a.by, { controller: c.controller, source: c.source });
  if (by === null) return [];
  const one = { ...(c.raw ?? c.rep), apply: { ...a, by: Math.max(0, by) } };
  return [{ ...c, rep: c.src ? byAll(one, c.src) : one, ...(c.raw ? { raw: one } : {}) }];
});

const changesOf = (state: GameState, lib: CardLibrary, all: readonly Applicable[], hit: ReplHit, target: Derived | null, combat: boolean): Applicable[] =>
  withOthers(all, { what: target?.id, source: hit.src.id }, (c) => !hit.changed?.includes(c.key) && damageFits(state, lib, c, hit, target, combat));

/** What each of a stack of sources deals of a hit. */
const apieceOf = (hit: ReplHit): Share[] => hit.shares ?? evenly(hit.n, hit.sources as number);
/** The most one source deals: what "4 or more damage" is asked of (CR 616.1f). */
const mostOfOne = (hit: ReplHit): number => ((hit.sources ?? 1) > 1 ? Math.max(...apieceOf(hit).map(([n]) => n)) : hit.n);

/** A hit as the effect changes it: each of a stack of sources by itself. */
export function changeHit<T extends ReplHit>(hit: T, c: Applicable): T {
  const keys = [...(hit.changed ?? []), c.key];
  if ((hit.sources ?? 1) === 1) return { ...hit, n: changed(hit.n, c.rep), changed: keys };
  const shares = apieceOf(hit).map(([n, k]): Share => [n <= 0 ? 0 : n >= (c.rep.match.least ?? 0) ? changed(n, c.rep) : n, k]);
  return { ...hit, n: sumOf(shares), shares, changed: keys };
}

/**
 * The effects that change a hit which could come before one that has it dealt elsewhere (CR 616.1, damage.ts movedElsewhere).
 * Not one that puts something else in the place of the damage: that is left to damagePlan, after the others.
 */
export function changesBefore(state: GameState, lib: CardLibrary, board: readonly Derived[]): (hit: ReplHit, target: Derived | null, combat: boolean) => Applicable[] {
  const all = damageChanges(state, lib, board).filter((c) => c.rep.apply.k === 'change' && !c.rep.apply.then);
  return all.length === 0 ? () => [] : (hit, target, combat) => changesOf(state, lib, all, hit, target, combat).filter((c) => mostOfOne(hit) >= (c.rep.match.least ?? 0));
}

export function damagePlan(
  state: GameState, lib: CardLibrary, board: readonly Derived[], byId: ReadonlyMap<ObjId, Derived>, hits: readonly ReplHit[], combat: boolean,
  picks: readonly number[], partial: (i: number) => boolean,
): DamagePlan {
  const plan: DamagePlan = { n: hits.map((h) => h.n), shares: hits.map((h) => h.shares), after: hits.map(() => []), turned: [], used: 0, ask: null };
  const all = damageChanges(state, lib, board);
  if (all.length === 0) return plan;
  const p: Picker = { picks, used: 0 };
  hits.forEach((hit, i) => {
    const target = 'obj' in hit.to ? byId.get(hit.to.obj) ?? null : null;
    if (hit.n <= 0 || ('obj' in hit.to && !target)) return;
    let left = changesOf(state, lib, all, hit, target, combat);
    if (left.length === 0) return;
    const seat = 'player' in hit.to ? hit.to.player : (target as Derived).controller;
    const whom = 'player' in hit.to ? 'you' : (target as Derived).name;
    let prevention = !hit.unpreventable && partial(i);
    let late = false;
    /** The hit as it is by now. */
    let by: ReplHit = hit;
    for (;;) {
      // "4 or more damage" is asked of what the damage is by then (CR 616.1f), of each source by itself.
      const now = left.filter((c) => late || mostOfOne(by) >= (c.rep.match.least ?? 0));
      if (now.length === 0) break;
      const selfs = now.filter((c) => c.self);
      const pool: (Applicable | null)[] = selfs.length > 0 ? selfs : [...now, ...(prevention ? [null] : [])];
      let k = 0;
      if (pool.length > 1 && !(pool.every((c): c is Applicable => c !== null) && anyOrder(pool))) {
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
      if (late) (plan.after[i] as DamageChange[]).push({ ...(c.rep.match.least !== undefined ? { least: c.rep.match.least } : {}), times: c.rep.apply.k === 'change' ? c.rep.apply.times ?? 1 : 1, by: c.rep.apply.k === 'change' && typeof c.rep.apply.by === 'number' ? c.rep.apply.by : 0, ...(c.rep.apply.k === 'change' && c.rep.apply.then ? { turned: c } : {}) });
      else {
        const was = plan.n[i] as number;
        by = changeHit(by, c);
        plan.n[i] = by.n;
        plan.shares[i] = by.shares;
        if (c.rep.apply.k === 'change' && c.rep.apply.then && was > 0) plan.turned.push({ hit: i, by: c, n: was });
      }
      // Nothing is left for the other effects to change (CR 614.6).
      if (!late && plan.n[i] === 0) break;
    }
  });
  plan.used = p.used;
  return plan;
}

// ---------------------------------------------------------------------------------------------
// Entering the battlefield (CR 614.1c-d, 614.12)
// ---------------------------------------------------------------------------------------------

/** A type a permanent has from its entering on, and whose effect says so. */
export interface AlsoIs { modify: Modification; pt?: [number, number]; source: ObjId | null; controller: Seat }
interface Entering { tapped: boolean; also?: AlsoIs[]; /** "Enters untapped", also when it is put there tapped. */ untapped?: true; counters: Record<string, number>;
  /** "Enters tapped unless you revealed a ... card this way": the cards its controller may reveal to have it enter untapped (enterReveal.ts). */
  reveal: EnterAsk[];
  /** Every counter on every permanent is taken off as it enters (its own counters are counted in already). */
  strip?: true;
  /** Counters whose number two or more effects change: put as they are, and their controller is asked about the order next (replaceTasks.ts). n: how many before those effects; put: how many of them it was put there with, fewer where it can't have more. */
  later: { kind: string; n: number; put: number }[] }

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

/** Every counter leaves every permanent, for what takes them as it enters under the control of by, but for what enters with it: the same ones enteringChanges counts (CR 614.12). */
export function stripCounters(state: GameState, by: Seat, beside: readonly ObjId[]): void {
  for (const id of state.zones.battlefield) {
    const o = state.objects[id];
    if (!o || beside.includes(id)) continue;
    for (const [kind, n] of Object.entries(o.counters)) {
      if (n <= 0) continue;
      delete o.counters[kind];
      emit(state, 'public', { k: 'counters', on: { obj: id }, kind, delta: -n, by });
    }
  }
}

/** The state with the object taken out of the zone it is in and on the battlefield under that player: only to look at. */
function thereAlready(state: GameState, obj: GameObject, controller: Seat): GameState {
  const zones = clone(state.zones);
  if (obj.zone !== 'battlefield' && zoneList({ ...state, zones }, obj.zone, obj.owner).includes(obj.id)) {
    const list = zoneList({ ...state, zones }, obj.zone, obj.owner);
    list.splice(list.indexOf(obj.id), 1);
  }
  if (!zones.battlefield.includes(obj.id)) zones.battlefield.push(obj.id);
  // CR 702.103b: a spell cast bestowed enters as the Aura it is, on what it enchants.
  const aura = obj.zone === 'stack' && isBestowed(obj) ? { designations: [BESTOWED], attachedTo: obj.stack?.targets[0]?.[0] ?? null } : isPrototyped(obj) ? { designations: [PROTOTYPED] } : {};
  return { ...state, zones, objects: { ...state.objects, [obj.id]: { ...obj, zone: 'battlefield', controller, stack: null, ...aura } } };
}

/**
 * What an object about to enter would be on the battlefield (CR 614.12): with what the permanents there make
 * of it ("each creature you control is an Elf in addition to its other types") and with its own static
 * abilities. By this, and not by what it is in a graveyard or on the stack, an effect on how permanents
 * enter tells whether it is about this one.
 */
export const asEntering = (state: GameState, lib: CardLibrary, obj: GameObject, controller: Seat): Derived => chars(thereAlready(state, obj, controller), lib, obj.id);

/** Whether a permanent's ability says how others enter: only then is it worth working out what this one will be. */
const saysHowOthersEnter = (ir: AbilityIR): boolean => ir.kind === 'replacement' && ir.rep.event === 'enter' && ir.rep.match.what !== undefined && ir.rep.match.what !== 'self';

/** Whether a static ability gives others an ability about how they enter: "~ enters with ...", read ahead. */
const givesHowItEnters = (ir: AbilityIR): boolean => ir.kind === 'static' && ir.mods.some((m) => 'modify' in m && m.modify.k === 'addAbilities'
  && m.modify.abilities.some((a) => (a.kind === 'replacement' && a.rep.event === 'enter') || (a.kind === 'keyword' && a.kw === 'readAhead')));

/** "Equal to ~'s power", "the number of +1/+1 counters on ~", said by a permanent of others that enter: its own, as it is (CR 614.12). */
function ofSource(state: GameState, lib: CardLibrary, q: Quantity, src: ObjId): Quantity {
  if (typeof q === 'number') return q;
  if ('times' in q) return { ...q, of: ofSource(state, lib, q.of, src) };
  if ('minus' in q) return { ...q, minus: [ofSource(state, lib, q.minus[0], src), ofSource(state, lib, q.minus[1], src)] };
  if ('playersWho' in q) return quantity(state, lib, q, { controller: chars(state, lib, src).controller, source: src }) ?? 0;
  if ('stat' in q && q.of.t === 'self') return Math.max(0, chars(state, lib, src)[q.stat] ?? 0);
  if ('countersOn' in q && q.countersOn.t === 'self') return countersOf(state.objects[src]?.counters ?? {}, q.kind);
  return q;
}

/** "Nonbasic lands are Mountains" (CR 305.7). */
const makesLands = (ir: AbilityIR): boolean => ir.kind === 'static' && ir.mods.some((m) => 'modify' in m && m.modify.k === 'setTypes' && m.modify.landTypes === true);

/**
 * The state without these among the permanents on the battlefield, only to look at: one that enters as a copy
 * has been put there already (enterCopy.ts), and does not count itself; and what enters at the same moment is
 * put there one after the other, and does not see the rest as there (CR 614.12, 603.6a).
 */
export const without = (state: GameState, ids: readonly ObjId[]): GameState => (state.zones.battlefield.some((x) => ids.includes(x)) ? { ...state, zones: { ...state.zones, battlefield: state.zones.battlefield.filter((x) => !ids.includes(x)) } } : state);

/** What entered in the moves of that number (events.ts), those of one moment. */
export const enteredTogether = (state: GameState, batch: number): ObjId[] => state.events.flatMap(({ e }) => (e.k === 'zone' && e.to === 'battlefield' && e.batch === batch && e.new !== null ? [e.new] : []));

/** What entered at the same moment as this permanent, itself among them: cards moved together, or tokens made together. */
export function arrivedWith(state: GameState, id: ObjId): ObjId[] {
  for (const { e, seq } of state.events) {
    if (e.k === 'zone' && e.to === 'battlefield' && e.new === id) return enteredTogether(state, e.batch);
    if (e.k !== 'created' || e.obj !== id) continue;
    const first = e.with ?? seq;
    return state.events.flatMap((x) => (x.e.k === 'created' && (x.e.with ?? x.seq) === first ? [x.e.obj] : []));
  }
  return [id];
}

/** "If at least three blue mana was spent to cast it", of a spell that is entering: with the amounts it was paid with (CR 106.4, 601.2h). A copy, or what was not cast, was paid with none. */
function paidAs(state: GameState, lib: CardLibrary, cond: ConditionIR, from: GameObject | null, controller: Seat): ConditionIR {
  const inner = (c: ConditionIR): ConditionIR => paidAs(state, lib, c, from, controller);
  if (cond.c === 'not') return { ...cond, cond: inner(cond.cond) };
  if (cond.c === 'all' || cond.c === 'any') return { ...cond, conds: cond.conds.map(inner) };
  if (cond.c !== 'compare' || typeof cond.a !== 'object' || !('spent' in cond.a)) return cond;
  const { spent, from: made } = cond.a;
  const mana = from?.kind === 'card' && from.stack?.kind === 'spell' ? from.stack.paid.mana : [];
  // {S} is mana of a snow source, whatever its type (CR 107.4h).
  const units = mana.filter((u) => spent === 'any' || spent === 'colors' || (spent === 'snow' ? u.snow : u.type === spent));
  // "Mana from Treasures": what each unit came from (spent.ts).
  return { ...cond, a: spent === 'colors' ? colorsAmong(units) : made === undefined ? units.length : countFrom(state, lib, units, made, controller) ?? 0 };
}

/** Whether the condition of an effect on how something enters keeps it from applying. from: the spell it is or was, null when it was none; src: the permanent that says it, null for the one that enters. */
export function entryExcused(state: GameState, lib: CardLibrary, rep: ReplacementIR, from: GameObject | null, controller: Seat, src: ObjId | null): boolean {
  if (rep.unless === undefined) return false;
  const cast = from?.stack?.kind === 'spell' && from.kind === 'card' && from.controller === controller;
  // "... if you cast it from your hand": asked of the spell it is (a copy of a spell was not cast, CR 707.10).
  if (rep.unless.c === 'not' && rep.unless.cond.c === 'youCast') return !cast || (rep.unless.cond.fromHand === true && from?.stack?.castFrom !== 'hand');
  // "... if you didn't cast it from your hand": it does not when they did.
  if (rep.unless.c === 'youCast') return cast && (!rep.unless.fromHand || from?.stack?.castFrom === 'hand');
  return excused(state, lib, { ...rep, unless: paidAs(state, lib, rep.unless, from, controller) }, controller, src);
}

/**
 * What the replacement effects make of a permanent entering the battlefield (CR 614.1c-d,
 * 614.12). d: the object as it is before it enters (on the stack, in a graveyard) or the
 * token's values; controller: who it enters under. beside: what enters at the same moment and has
 * been put there before it. put: the counters it is put there with; the counters of the answer include them.
 */
export function enteringChanges(
  now: GameState, lib: CardLibrary, d: Pick<Derived, 'id' | 'types' | 'subtypes' | 'supertypes' | 'colors' | 'name' | 'abilities'> & Partial<Derived>,
  own: readonly AbilityIR[], controller: Seat, from: GameObject | null, entering?: GameObject, beside: readonly ObjId[] = [], put: Readonly<Record<string, number>> = {},
): Entering {
  const state = without(now, [d.id, ...beside]);
  // What puts it there may have it enter with counters: they are among those the effects below change (CR 122.6).
  const out: Entering = { tapped: false, counters: { ...put }, later: [], reveal: [] };
  let untapped = false;
  const applyOne = (said: ReplacementIR, src: ObjId | null, srcController: Seat): void => {
    const rep = src !== null && said.apply.k === 'entersWithCounters' ? { ...said, apply: { ...said.apply, n: ofSource(state, lib, said.apply.n, src) } } : said;
    if (entryExcused(state, lib, rep, from, srcController, src)) return;
    if (rep.kicked !== undefined && !wasKicked(from ?? undefined, rep.kicked === '' ? undefined : rep.kicked)) return;
    if (rep.escaped && (from?.stack?.way?.tag !== 'escape' || from.kind !== 'card')) return;   // a copy was not cast (CR 702.138b)
    if (rep.apply.k === 'entersTapped' && rep.unlessReveal !== undefined) out.reveal.push(rep.unlessReveal);
    else if (rep.apply.k === 'entersTapped' && rep.unlessPayLife !== undefined) out.reveal.push({ payLife: rep.unlessPayLife });
    else if (rep.apply.k === 'entersTapped') out.tapped = true;
    else if (rep.apply.k === 'entersUntapped') untapped = true;
    else if (rep.apply.k === 'entersAlso') (out.also ??= []).push({ modify: rep.apply.modify, ...(rep.apply.pt ? { pt: rep.apply.pt } : {}), source: src, controller: srcController });
    else if (rep.apply.k === 'takesCounters') {
      out.strip = true;
      const n = state.zones.battlefield.reduce((sum, id) => sum + forEach(Object.values(state.objects[id]?.counters ?? {}).reduce((m, x) => m + Math.max(0, x), 0), state.objects[id] ?? {}), 0);
      if (n > 0) out.counters[rep.apply.kind] = (out.counters[rep.apply.kind] ?? 0) + n;
    }
    else if (rep.apply.k === 'entersWithCounters' && rep.apply.choice) out.reveal.push({ choice: rep.apply.choice, n: typeof rep.apply.n === 'number' ? rep.apply.n : 1 });
    else if (rep.apply.k === 'entersWithCounters' && rep.apply.revealed) out.reveal.push({ shown: rep.apply.revealed, kind: rep.apply.kind, n: typeof rep.apply.n === 'number' ? rep.apply.n : 1 });
    else if (rep.apply.k === 'entersWithCounters' && rep.optional) out.reveal.push({ counter: rep.apply.kind, n: amount(state, lib, rep.apply.n, from, controller, d.id) });
    else if (rep.apply.k === 'entersWithCounters' && byChoice(rep.apply.n)) return;   // Counted once the choice is made (enteringAfterChoice).
    else if (rep.apply.k === 'entersWithCounters') {
      // Each of a swarm (swarm.ts) adds its own.
      const n = amount(state, lib, rep.apply.n, from, controller, d.id) * (src === null ? 1 : howMany(findObject(state, src)));
      if (n > 0) out.counters[rep.apply.kind] = (out.counters[rep.apply.kind] ?? 0) + n;
    }
  };
  // Other permanents': "creatures your opponents control enter tapped".
  const board = allChars(state, lib, 'battlefield');
  // What a static ability there gives it as it enters counts as its own ("other artifact creatures you control have modular 1", CR 614.12).
  const given = entering !== undefined && board.some((src) => src.abilities.some((a) => givesHowItEnters(a.ir)))
    ? asEntering(state, lib, entering, controller).abilities.filter((a) => a.origin.k !== 'printed' && !own.includes(a.ir)).map((a) => a.ir) : [];
  // CR 715.3a: a Saga enters with a lore counter.
  // CR 702.155b: with read ahead the chapter is chosen as it enters, and the counters follow (keywordEnters.ts).
  if (d.subtypes.includes('Saga') && ![...own, ...given].some((a) => a.kind === 'keyword' && a.kw === 'readAhead')) out.counters.lore = (out.counters.lore ?? 0) + 1;
  // CR 702.63a: vanishing N is, among other things, "enters with N time counters".
  // CR 702.176a: so is impending N, for a spell cast for that cost.
  const time = vanishingCounters(own) + (from?.stack?.way?.tag === IMPENDING_TAG ? impendingCounters(own) : 0);
  if (time > 0) out.counters.time = (out.counters.time ?? 0) + time;
  // CR 702.44a: which counters, by what it is on the battlefield.
  const burst = sunburstCounters(own, from, false) && sunburstCounters(own, from, (entering ? asEntering(state, lib, entering, controller) : d).types.includes('creature'));
  if (burst) out.counters[burst.kind] = (out.counters[burst.kind] ?? 0) + burst.n;
  // Its own "enters tapped", "enters with N counters"; none for a land that will be a Mountain there and nothing else (CR 305.7, 614.12).
  const bare = entering !== undefined && d.types.includes('land') && board.some((src) => src.abilities.some((a) => makesLands(a.ir))) && !asEntering(state, lib, entering, controller).abilities.some((a) => own.includes(a.ir) || a.origin.k === 'printed');
  for (const a of [...(bare ? [] : own), ...given]) {
    if (a.kind !== 'replacement' || a.rep.event !== 'enter') continue;
    if (a.rep.match.what !== undefined && a.rep.match.what !== 'self') continue;
    applyOne(a.rep, null, controller);
  }
  // "As long as ~ is in your graveyard, each Human creature you control enters with ..." (CR 113.6b).
  const yard = libraryFacts(lib).inYard ? allChars(state, lib, 'graveyard').filter((src) => src.abilities.some((a) => a.ir.kind === 'replacement' && a.ir.inYard)) : [];
  const as = entering && [...board, ...yard].some((src) => src.abilities.some((a) => saysHowOthersEnter(a.ir))) ? asEntering(state, lib, entering, controller) : { ...(d as Derived), controller, zone: 'battlefield' as const };
  for (const src of [...board, ...yard]) {
    for (const entry of src.abilities) {
      const ir = entry.ir;
      if (ir.kind !== 'replacement' || ir.rep.event !== 'enter' || (ir.inYard === true) !== (src.zone === 'graveyard')) continue;
      const what = ir.rep.match.what;
      if (what === undefined || what === 'self') continue;
      if (!matchBody(state, what, as, src.controller, src.id, { lib })) continue;
      applyOne(ir.rep, src.id, src.controller);
    }
  }
  // "Lands you control enter tapped this turn", made by a spell or ability (effects/replace.ts).
  for (const e of state.replacements) {
    if (e.event === 'enter' && (e.apply.k === 'entersTapped' || e.apply.k === 'entersWithCounters') && typeof e.match.what === 'object' && matchBody(state, e.match.what, as, e.controller, null, { lib })) applyOne({ event: 'enter', match: e.match, apply: e.apply }, null, e.controller);
  }
  // "If one or more +1/+1 counters would be put on a creature you control, twice that many ...":
  // the counters it enters with are put on it too (CR 122.6a). One such effect is applied here;
  // with two or more their order is its controller's to say, and is asked once it is there.
  for (const [kind, n] of Object.entries(out.counters)) {
    const plan = amountPlan(counterEffects(state, lib, as, kind, board), n, { picks: [], used: 0 }, () => moreIsBetter(state, lib, controller, { k: 'counters', kind, on: 'permanent' }));
    const put = Math.min(plan.ask ? n : plan.n, counterRoom(as, kind, 0));
    if (plan.ask) out.later.push({ kind, n, put });
    out.counters[kind] = put;
  }
  // What a rule says can't be put on it, it enters without (CR 614.17, 122.6).
  if (Object.keys(out.counters).length > 0) {
    const never = neverWith(state, lib, as, own, entering, controller);
    for (const kind of Object.keys(out.counters)) if (never(kind)) delete out.counters[kind];
    out.later = out.later.filter((l) => out.counters[l.kind] !== undefined);
  }
  // "Lands you control enter untapped" beside an effect that has it enter tapped: the one applied last says how it enters (CR 616.1).
  // That is untapped, and nobody is asked (ruling 9b, plainlyBetter.ts), unless something waits for it to enter tapped: its controller then says (enterReveal.ts, once it is there).
  if (untapped) {
    const about = (a: EnterAsk): boolean => !('counter' in a) && !('choice' in a) && !('shown' in a);
    const others = out.reveal.filter(about);
    out.reveal = out.reveal.filter((a) => !about(a));
    if ((out.tapped || others.length > 0) && !entersUntapped(board, own)) out.reveal.push({ untapped: true, others: out.tapped ? [] : others });
    out.tapped = false;
    out.untapped = true;
  }
  return out;
}

/** Whether an amount counts things of the type that is chosen as the permanent enters. */
const byChoice = (n: Quantity): boolean => typeof n === 'object' && 'count' in n && n.count.chosenType === true;

/** Which counters a permanent can't enter with. */
const neverWith = (state: GameState, lib: CardLibrary, d: Derived, own: readonly AbilityIR[], entering: GameObject | undefined, controller: Seat): ((kind: string) => boolean) =>
  enteringCountersForbidden(state, lib, () => (entering ? asEntering(state, lib, entering, controller) : d), own);

/**
 * What another permanent's "enters tapped" and "enters with counters" make of a permanent once it has
 * made the choice it makes as it enters (CR 614.12, 616.1f): only the effects that apply to it as it is
 * now and did not as it was before. beside: what entered together with it, whose effects do not apply.
 */
export function enteringAfterChoice(state: GameState, lib: CardLibrary, before: Derived, beside: readonly ObjId[]): { tapped: boolean; untapped: boolean; counters: { kind: string; n: number }[] } {
  const now = chars(state, lib, before.id);
  const out: ReturnType<typeof enteringAfterChoice> = { tapped: false, untapped: false, counters: [] };
  let stays = false;
  for (const src of allChars(state, lib, 'battlefield')) {
    if (src.id === now.id || beside.includes(src.id)) continue;
    for (const { ir } of src.abilities) {
      if (ir.kind !== 'replacement' || ir.inYard || ir.rep.event !== 'enter' || ir.rep.escaped) continue;
      const { match: { what }, apply } = ir.rep;
      if (what === undefined || what === 'self') continue;
      if (!matchBody(state, what, now, src.controller, src.id, { lib }) || excused(state, lib, ir.rep, src.controller, src.id)) continue;
      if (apply.k === 'entersUntapped') stays = true;
      if (matchBody(state, what, before, src.controller, src.id, { lib })) continue;
      if (apply.k === 'entersUntapped') out.untapped = true;
      if (apply.k === 'entersTapped' && ir.rep.unlessReveal === undefined && ir.rep.unlessPayLife === undefined) out.tapped = true;
      else if (apply.k === 'entersWithCounters') out.counters.push({ kind: apply.kind, n: amount(without(state, [now.id, ...beside]), lib, ofSource(state, lib, apply.n, src.id), null, now.controller, now.id) * howMany(src) });
    }
  }
  // Its own counters that are counted by what was chosen (none fitted while nothing was).
  if (before.chosen?.types === undefined && now.chosen?.types !== undefined) {
    for (const { ir } of now.abilities) {
      if (ir.kind !== 'replacement' || ir.rep.event !== 'enter' || ir.rep.match.what !== 'self' || ir.rep.apply.k !== 'entersWithCounters' || !byChoice(ir.rep.apply.n)) continue;
      out.counters.push({ kind: ir.rep.apply.kind, n: amount(without(state, [now.id, ...beside]), lib, pinChosen(ir.rep.apply.n, now.chosen as Chosen), null, now.controller, now.id) });
    }
  }
  // "Enters untapped" is applied last, as in enteringChanges (CR 616.1).
  if (stays) out.tapped = false;
  return out;
}

/**
 * The move request of a permanent about to enter, after the replacement effects (CR 614.12).
 * returning: it comes back to the battlefield from the battlefield as a new object ("instead
 * return it to the battlefield"), which is entering too. later: see Entering.
 */
export function replaceEntering(state: GameState, lib: CardLibrary, obj: GameObject, req: MoveRequest, returning = false, beside: readonly ObjId[] = []): { req: MoveRequest; later: Entering['later']; reveal: EnterAsk[]; also?: AlsoIs[] } {
  if (req.to !== 'battlefield' || (obj.zone === 'battlefield' && !returning) || req.cause === 'fix') return { req, later: [], reveal: [] };
  // What the instruction makes of it is so as it enters (CR 614.12): looked at with that effect in force.
  if (req.effect) {
    const { effect, alsoEffects, ...plain } = req;
    const seen = { ...state, effects: [...state.effects, ...[effect, ...(alsoEffects ?? [])].map((e, i) => ({ ...e, id: 'entering' + (i || ''), timestamp: state.nextTimestamp + i, affected: { locked: [obj.id] } }))] };
    const out = replaceEntering(seen, lib, obj, plain, returning, beside);
    return { ...out, req: { ...out.req, effect, ...(alsoEffects ? { alsoEffects } : {}) } };
  }
  const d = chars(state, lib, obj.id);
  if (req.faceDown) applyFaceDown(d);   // CR 708.2a: its own abilities don't say how it enters
  const controller = req.controller ?? obj.owner;
  const changes = enteringChanges(state, lib, d, d.abilities.map((a) => a.ir), controller, obj, req.faceDown ? { ...obj, status: { ...obj.status, faceDown: true } } : obj, beside, req.counters);
  if (changes.untapped && req.tapped) req = { ...req, tapped: false };
  if (changes.strip) stripCounters(state, controller, beside);
  return { req: { ...req, tapped: req.tapped || changes.tapped, counters: changes.counters }, later: changes.later, reveal: changes.reveal, ...(changes.also ? { also: changes.also } : {}) };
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
export function replaceLeaving(state: GameState, lib: CardLibrary, obj: GameObject, req: MoveRequest): { req: MoveRequest; returned: boolean; madness?: true; token?: { spec: TokenSpec; seat: Seat }; life?: { n: number; seat: Seat }; back?: { controller: Seat; source: ObjId | null }; then?: { by: Applicable; effect: EffectIR }[] } | { ask: OrderAsk } {
  // Away from the battlefield only an effect that says "from anywhere" is about the move.
  const elsewhere = obj.zone !== 'battlefield';
  if ((elsewhere && req.to !== 'graveyard') || req.to === 'battlefield' || req.cause === 'fix' || req.cause === 'left') return { req, returned: false };
  const inForce = effectsOn(state, lib, 'zoneChange');
  const wasOn = new Map((req.wereThere ?? []).flatMap((w) => (w.on === undefined ? [] : [[w.key, w.on] as const])));
  const wasOnPlayer = new Map((req.wereThere ?? []).flatMap((w) => (w.onPlayer === undefined ? [] : [[w.key, w.onPlayer] as const])));
  // Of what leaves in the same event and was moved before this one: as it was before the event, it was there (CR 614.4).
  for (const w of req.wereThere ?? []) if (!inForce.some((c) => c.key === w.key)) inForce.push({ ...w, src: null, self: false });
  // "If ~ would be put into a graveyard from anywhere": of the card alone, wherever it is (CR 113.6); on the battlefield it is in force already.
  if (elsewhere && obj.kind === 'card') {
    const own = chars(state, lib, obj.id);
    own.abilities.forEach(({ ir }, i) => {
      if (ir.kind === 'replacement' && ir.conf === 'understood' && ir.rep.match.anywhere === 'self' && !excused(state, lib, ir.rep, obj.owner, own.id)) inForce.push({ key: own.id + '#' + i, source: own.id, src: own, controller: obj.owner, name: own.name, rep: ir.rep, self: false });
    });
  }
  // CR 702.35a: a card with madness that is discarded is exiled instead; its owner may choose another effect over it (CR 616.1).
  if (obj.zone === 'hand' && obj.kind === 'card' && (req.cause === 'discard' || req.cause === 'cycle') && chars(state, lib, obj.id).keywords.includes('madness')) {
    const own = chars(state, lib, obj.id);
    inForce.push({
      key: own.id + '#madness', source: own.id, src: own, controller: obj.owner, name: 'Madness, to cast it or put it into the graveyard', self: false, madness: true,
      rep: { event: 'zoneChange', match: { anywhere: 'self', to: ['graveyard'] }, apply: { k: 'moveInstead', to: 'exile' } },
    });
  }
  const effects = inForce.filter((c) => !elsewhere || c.rep.match.anywhere !== undefined);
  const doomed = !elsewhere && (obj.counters.finality ?? 0) > 0;
  if (effects.length === 0 && !doomed) return { req, returned: false };
  const me = findObject(state, obj.id) ? chars(state, lib, obj.id) : null;
  if (!me) return { req, returned: false };
  // CR 122.1h: finality counters, however many, are one replacement effect of the permanent they are on.
  if (doomed) {
    effects.push({
      key: me.id + '#finality', source: me.id, src: me, controller: me.controller, name: 'Finality counter', self: false,
      rep: { event: 'zoneChange', match: { what: 'self', to: ['graveyard'] }, apply: { k: 'moveInstead', to: 'exile' } },
    });
  }
  const all = withOthers(effects, { what: me.id }, (c) => {
    const m = c.rep.match;
    // A copy of a spell and a token are no cards.
    if (m.anywhere === 'any') return (obj.kind === 'card' || (obj.kind === 'token' && m.what === undefined)) && (m.what === undefined || (m.what !== 'self' && matchBody(state, m.what, me, c.controller ?? obj.owner, c.source)));
    if (m.discardedBy && (obj.zone !== 'hand' || req.cause !== 'discard' || req.by === undefined || (req.by === obj.owner && m.discardedBy !== 'effect'))) return false;
    if (m.anywhere === 'self') return c.source === me.id;
    if (m.anywhere === 'yours' || m.anywhere === 'yoursAll') return (obj.kind === 'card' || (m.anywhere === 'yoursAll' && obj.kind === 'token')) && c.controller !== null && obj.owner === c.controller;
    if (m.anywhere === 'enchanted') return obj.kind === 'card' && obj.owner === (wasOnPlayer.get(c.key) ?? enchantedPlayer(state, c.source));
    if (m.anywhere !== undefined) return obj.kind === 'card' && c.controller !== null && obj.owner !== c.controller && (m.what === undefined || (m.what !== 'self' && matchBody(state, m.what, me, c.controller, c.source, { lib })));
    if (c.rep.apply.k !== 'moveInstead' && c.rep.apply.k !== 'returnInstead') return false;
    if (m.card !== undefined) return false;   // the commander rule has its own path (zones.ts)
    if (c.objs) return c.objs.includes(me.id);
    if (m.what === undefined) return false;
    return m.what === 'self' ? c.source === me.id : matchBody(state, m.what, me, c.controller, c.source, { lib, ...(wasOn.has(c.key) ? { host: wasOn.get(c.key) as ObjId } : {}), ...(wasOnPlayer.has(c.key) ? { enchanted: wasOnPlayer.get(c.key) as Seat } : {}) });
  });
  if (all.length === 0) return { req, returned: false };
  const p: Picker = { picks: req.replPicks ?? [], used: 0 };
  const done: Applicable[] = [];
  let cur = req;
  let returned = false;
  let token: { spec: TokenSpec; seat: Seat } | undefined;
  let life: { n: number; seat: Seat } | undefined;
  let back: { controller: Seat; source: ObjId | null } | undefined;
  const then: { by: Applicable; effect: EffectIR }[] = [];
  while (!returned) {
    const cands = all.filter((c) => {
      const m = c.rep.match;
      if (done.includes(c)) return false;   // CR 614.5
      if (cur.pastLimits && c.rep.limit === 'oncePerTurn') return false;
      if (m.to && !m.to.includes(cur.to)) return false;
      if (m.from && !m.from.includes(obj.zone)) return false;
      return !(c.rep.apply.k === 'moveInstead' && c.rep.apply.to === cur.to);
    });
    // Outside the battlefield those that do nothing but send it to the same place come to the same, whoever controls them, so there
    // is no order to choose; its owner chooses between any others (CR 616.1): exile, a library, a card that enters, madness.
    const alike = (c: Applicable): string => (c.rep.apply.k === 'moveInstead' && !c.rep.apply.linked && !c.rep.apply.token && !c.rep.apply.then && !c.rep.apply.life && !c.rep.match.discardedBy && !c.madness && c.rep.limit === undefined ? JSON.stringify(c.rep.apply) : c.key);
    // "... but you may put it on top of your library instead": its owner may also leave it as it is, which is asked with the order.
    if (cands.some((c) => c.rep.optional)) {
      const how = cands.find((c) => c.rep.optional) as Applicable;
      const pick = p.picks[p.used];
      if (pick === undefined || !Number.isInteger(pick) || pick < 0) return { ask: { seat: me.controller, options: [describeEffect(how), 'Nothing: it goes to the graveyard' + (cands.length > 1 ? ', or where another effect sends it' : '')] } };
      p.used += 1;
      done.push(how);
      if (pick === 0 && how.rep.apply.k === 'moveInstead') cur = { ...cur, to: how.rep.apply.to, ...(how.rep.apply.pos ? { pos: how.rep.apply.pos } : {}), ...(how.rep.apply.reveal ? { reveal: true as const } : {}) };
      continue;
    }
    const next = chooseNext(elsewhere && cands.every((c) => alike(c) === alike(cands[0] as Applicable)) ? cands.slice(0, 1) : cands, p);
    if (!next) break;
    if ('ask' in next) return { ask: { seat: me.controller, options: next.ask } };
    const a = next.one.rep.apply;
    done.push(next.one);
    if (a.k === 'moveInstead' && a.token) token = { spec: a.token, seat: next.one.controller };
    if (a.k === 'moveInstead' && a.then) then.push({ by: next.one, effect: a.then });
    if (a.k === 'moveInstead' && a.back) back = { controller: next.one.controller, source: next.one.source };
    if (a.k === 'moveInstead' && a.life) life = { n: a.life, seat: next.one.controller };
    if (a.k === 'moveInstead') cur = { ...cur, to: a.to, ...(a.pos ? { pos: a.pos } : {}), ...(a.shuffle ? { shuffle: true as const } : {}), ...(a.reveal ? { reveal: true as const } : {}), ...(a.counters ? { counters: { ...cur.counters, [a.counters.kind]: (cur.counters[a.counters.kind] ?? 0) + a.counters.n } } : {}), ...(a.linked && a.to === 'exile' && next.one.source !== null ? { linkTo: next.one.source } : {}) };
    else if (a.k === 'returnInstead') {
      // CR 110.2a: it comes back under its owner's control.
      // It was not destroyed or sacrificed after all: the move is this effect's.
      cur = { ...cur, to: 'battlefield', cause: 'effect', controller: null, tapped: a.tapped === true, counters: a.counters ? { [a.counters.kind]: a.counters.n } : {}, attachTo: null };
      returned = true;
    }
  }
  for (const c of done) markUsed(state, c);
  return { req: cur, returned, ...(done.some((c) => c.madness) ? { madness: true as const } : {}), ...(token ? { token } : {}), ...(life ? { life } : {}), ...(back && cur.to === 'exile' ? { back } : {}), ...(then.length > 0 ? { then } : {}) };
}

// ---------------------------------------------------------------------------------------------
// Regeneration (CR 701.19): a shield against the next destruction of a permanent this turn.
// ---------------------------------------------------------------------------------------------

/** Takes a shield counter off the permanent, if it has one: instead of being destroyed by an effect, or with damage it would be dealt (CR 122.1c). */
export function useShieldCounter(state: GameState, id: ObjId): boolean {
  const obj = findObject(state, id);
  const n = obj?.counters.shield ?? 0;
  if (!obj || n < 1) return false;
  if (n === 1) delete obj.counters.shield;
  else obj.counters.shield = n - 1;
  emit(state, 'public', { k: 'counters', on: { obj: id }, kind: 'shield', delta: -1 });
  return true;
}

/** Uses up one shield of the permanent, if it has one this turn: tapped, out of combat and healed instead of destroyed (CR 701.19a). named: the one a delayed trigger waits on; else one of the others. */
export function useRegeneration(state: GameState, id: ObjId, named?: string): boolean {
  const obj = findObject(state, id);
  const shield = obj?.regeneration;
  if (!obj || !shield || shield.turn !== state.turn.number || shield.n < 1 || shield.cant) return false;
  if (named === undefined && shield.n <= (shield.told?.length ?? 0)) return false;
  const told = named === undefined ? undefined : shield.told?.find((x) => x.id === named)?.id;
  if (told !== undefined) shield.told = shield.told?.filter((x) => x.id !== told);
  if (shield.n === 1) delete obj.regeneration;
  else shield.n -= 1;
  const did = regenerateNow(state, id);
  if (told !== undefined) emit(state, 'public', { k: 'regenerated', shield: told, obj: id });
  return did;
}

/** Tapped, out of combat and healed instead of destroyed (CR 701.19a-b). */
export function regenerateNow(state: GameState, id: ObjId): boolean {
  const obj = findObject(state, id);
  if (!obj) return false;
  if (!obj.status.tapped) {
    obj.status.tapped = true;
    emit(state, 'public', { k: 'tap', obj: id });
  }
  obj.damage = 0;
  obj.deathtouched = false;
  removeFromCombat(state, id);
  return true;
}
