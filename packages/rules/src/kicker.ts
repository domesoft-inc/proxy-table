// Kicker (CR 702.33): an optional additional cost, said as the spell is cast (CR 601.2b), paid
// with the rest (CR 601.2f-h), and remembered for "if it was kicked".
//
// casting.ts calls in here: startCast queues the 'kicker' question before modes and targets,
// the total cost takes the kicker costs that were chosen (withKicker), and the spell's own
// instructions are read with the answer already in them (settleKicked), so that the targets of
// a part that needs the kick are chosen only when it was kicked (CR 702.33g, 601.2c). stack.ts
// marks the permanent a kicked spell becomes (wasKicked, markKicked).
import type { CostSymbol } from '@proxytable/shared';
import { ask, makePrompt, takeAnswers } from './agenda.js';
import { allChars, chars } from './characteristics.js';
import { clone } from './clone.js';
import type { AbilityIR, ConditionIR, CostIR, CostPart, EffectIR, StepIR } from './ir.js';
import { GIFTS, namesObjects } from './ir.js';
import type { PaidKeyword } from './copyKeywords.js';
import type { CardLibrary } from './library.js';
import type { Derived, GameObject, GameState, ObjId, Seat, StackData, Task } from './state.js';
import { findObject, opponentsOf } from './state.js';
import { canPay, costBarred, keywordCost, partsProblem } from './costs.js';
import { cannotPayPrompt } from './castWays.js';
import { costText } from './text/explain.js';
import { splicedCosts, splicedNotes } from './splice.js';

/** The kicker costs of a spell, in the order its abilities list them (CR 702.33b: each is a kicker cost of its own). */
export function kickerCosts(state: GameState, lib: CardLibrary, id: ObjId): CostIR[] {
  const out: CostIR[] = [];
  for (const a of chars(state, lib, id).abilities) if (a.ir.kind === 'keyword' && (a.ir.kw === 'kicker' || a.ir.kw === 'buyback') && a.ir.cost) out.push(a.ir.kw === 'buyback' ? keywordCost(state, lib, findObject(state, id)?.controller ?? 0, 'buyback', a.ir.cost).cost : a.ir.cost);
  return out;
}

/** "X can't be 0", said by a spell of itself (CR 107.3a). */
export function leastSpellX(state: GameState, lib: CardLibrary, obj: GameObject): number | undefined {
  return obj.stack?.kind !== 'spell' ? undefined : chars(state, lib, obj.id).abilities.flatMap((a) => (a.ir.kind === 'spell' && a.ir.xMin !== undefined ? [a.ir.xMin] : []))[0];
}

/** "Kicker {X}. X can't be 0": the least X of a spell that was kicked for it, and not only for another kicker cost it has (CR 702.33b). */
export function leastKickedX(state: GameState, lib: CardLibrary, obj: GameObject): number | undefined {
  const kicked = obj.stack?.kicked ?? [];
  if (kicked.length === 0) return undefined;
  // In the order of kickerCosts, which kicked counts in.
  const mins = chars(state, lib, obj.id).abilities.flatMap(({ ir }) => (ir.kind === 'keyword' && (ir.kw === 'kicker' || ir.kw === 'buyback') && ir.cost ? [ir.xMin] : []));
  return kicked.map((i) => mins[i]).find((n) => n !== undefined);
}

/** Whether a kicker cost can be asked for and paid by the engine: nothing in it was left unread. */
const readable = (c: CostIR): boolean => c.parts.every((part) => part.k !== 'unread');

/** The task that asks whether the spell is kicked, or null for a spell with no kicker the engine can pay. */
export function kickerTask(state: GameState, lib: CardLibrary, spell: ObjId): Task | null {
  const all = kickerCosts(state, lib, spell);
  return all.length > 0 && all.every(readable) ? { k: 'custom', module: 'casting', name: 'kicker', stage: 0, memo: { obj: spell } } : null;
}

/**
 * The 'kicker' task (CR 601.2b): one yes or no for a single kicker cost, a choice among them for
 * several. The answer no is always possible, and is the default.
 */
export function runKicker(state: GameState, lib: CardLibrary, t: Task): void {
  const id = typeof t.memo.obj === 'string' ? t.memo.obj : '';
  const obj = findObject(state, id);
  const st = obj?.stack;
  if (!obj || !st || state.casting?.obj !== id) {
    // The spell is gone (a fix took it, its controller left): nothing to ask, nothing to keep.
    if (state.pending !== null && t.stage > 0) state.pending = null;
    return;
  }
  const all = kickerCosts(state, lib, id);
  if (t.stage >= 1) {
    const answer = takeAnswers(state).answers[0];
    if (answer?.k === 'yesNo') st.kicked = answer.yes ? [0] : [];
    else if (answer?.k === 'modes') st.kicked = [...new Set(answer.modes)].filter((i) => i >= 0 && i < all.length).sort((a, b) => a - b);
    else st.kicked = [];
    const back = chars(state, lib, id).abilities.flatMap((a) => (a.ir.kind === 'keyword' && (a.ir.kw === 'kicker' || a.ir.kw === 'buyback') && a.ir.cost ? [a.ir.kw] : [])).indexOf('buyback');
    if (st.kicked.includes(back)) st.buybackAt = back;
    // CR 702.33d, 702.33f: with two kicker costs, how often it was kicked and with which (never for a spell that also counts another cost).
    const paid = st.kicked.filter((i) => i !== back);
    if (all.length - (back < 0 ? 0 : 1) > 1) {
      st.kickedBy = paid.map((i) => costText(all[i] as CostIR));
      if (repeatable(state, lib, id).length === 0) { if (paid.length > 0) st.times = paid.length; else delete st.times; }
    }
    return;
  }
  if (all.length === 0) return;
  const name = chars(state, lib, id).name;
  const first = all[0] as CostIR;
  // "Kicker—Sacrifice a creature" with none: there is nothing to say yes to (CR 118.3).
  const short = all.length === 1 ? cannotPayPrompt(state, lib, obj, ofParts(first), 'deciding whether to pay the kicker') : null;
  if (all.length === 1 && short === null && partsProblem(state, lib, obj.controller, first, id) !== null) return;
  const prompt = all.length === 1
    ? short ?? makePrompt(state, {
      seat: obj.controller, for: obj.id, title: 'deciding whether to pay the kicker',
      body: { k: 'yesNo', text: 'Kicker: pay an additional ' + costText(first) + ' to kick ' + name + '? It is added to what the spell costs.' },
      default: { k: 'yesNo', yes: false },
    })
    : makePrompt(state, {
      seat: obj.controller, for: obj.id, title: 'choosing which kicker costs to pay',
      body: { k: 'modes', min: 0, max: all.length, texts: all.map((c) => 'Kicker: pay an additional ' + costText(c)) },
      default: { k: 'modes', modes: [] },
    });
  ask(state, prompt, { ...t, stage: 1 });
}

/**
 * A cost without its mana, which can still be made (CR 601.2g): whether the question is asked never depends on the mana,
 * so that its absence does not tell the others which cards are in the hand (CR 400.2).
 */
const ofParts = (cost: CostIR): CostIR => ({ parts: cost.parts });

/** One of the costs below; once: it is paid once or not at all. */
interface Repeatable { cost: CostIR; kw: string; name: string; once?: true }

const CASUALTY_BY_X = 'Casualty X';

/** Casualty (CR 702.153a) and conspire (CR 702.78a): a cost that may be paid once, for a copy. */
function copyCosts(d: Derived, x: number): Repeatable[] {
  return d.abilities.flatMap(({ ir }): Repeatable[] => {
    if (ir.kind !== 'keyword') return [];
    // Casualty X: its caster says what X is before anything is sacrificed (CR 601.2b); until then any creature might do.
    if (ir.kw === 'casualty' && ir.arg === 'x') return [{ kw: 'casualty', name: CASUALTY_BY_X, once: true, cost: { parts: [{ k: 'sacrifice', what: { t: 'choose', filter: { types: ['creature'], power: ['>=', x] } }, n: 1 }] } }];
    if (ir.kw === 'casualty' && ir.n !== undefined) return [{ kw: 'casualty', name: 'Casualty ' + ir.n, once: true, cost: { parts: [{ k: 'sacrifice', what: { t: 'choose', filter: { types: ['creature'], power: ['>=', ir.n] } }, n: 1 }] } }];
    // A spell of no color shares none, so nothing can be tapped for it.
    if (ir.kw === 'conspire' && d.colors.length > 0) return [{ kw: 'conspire', name: 'Conspire', once: true, cost: { parts: [{ k: 'tapOther', what: { t: 'choose', filter: { types: ['creature'], colors: [...d.colors], tapped: false } }, n: 2 }] } }];
    return [];
  });
}

/** The costs of squad, replicate and multikicker, which may be paid any number of times: each instance is paid separately (CR 702.157a-b, 702.56a-b, 702.33c). */
function repeatable(state: GameState, lib: CardLibrary, id: ObjId): Repeatable[] {
  const given = chars(state, lib, id).abilities.flatMap((a) => (a.ir.kind === 'static' ? a.ir.mods : [])).flatMap((m): Repeatable[] => {
    if (!('rule' in m) || m.rule.k !== 'sacrificeForLess') return [];
    const part: CostPart = m.rule.part ?? { k: 'sacrifice', what: { t: 'choose', filter: { not: { types: ['land'] } } }, n: 1 };
    return [{ kw: FOR_LESS, name: GIVEN[part.k] ?? 'For less', cost: { parts: [clone(part)] } }];
  }).slice(0, 1);
  return given.concat(chars(state, lib, id).abilities.flatMap(({ ir }) => (ir.kind === 'keyword' && (ir.kw === 'squad' || ir.kw === 'replicate' || ir.kw === 'multikicker') && ir.cost && readable(ir.cost)
    ? [{ cost: ir.cost, kw: ir.kw, name: ir.kw === 'squad' ? 'Squad' : ir.kw === 'replicate' ? 'Replicate' : MULTIKICKER }] : [])), copyCosts(chars(state, lib, id), findObject(state, id)?.stack?.casualtyX ?? 0));
}

/** "You may sacrifice any number of ...; this spell costs {1} less for each", among the costs paid any number of times. */
const FOR_LESS = 'sacrificeForLess';
const GIVEN: Partial<Record<CostPart['k'], string>> = { sacrifice: 'Sacrifice', exile: 'Exile', tapOther: 'Tap', removeCounters: 'Remove counters' };

/** How many permanents the caster gives up to pay less, apart from what else is paid any number of times. */
export const givenForLess = (st: StackData | null | undefined): number => (st?.timesEach ? st.timesEach.filter((x) => x.kw === FOR_LESS).reduce((n, x) => n + x.n, 0) : st?.times ?? 0);

/** How often each of those costs was paid, in their order: kept one by one only for a spell with several. */
const timesOf = (st: StackData | null | undefined): number[] => (st?.timesEach ? st.timesEach.map((x) => x.n) : [st?.times ?? 0]);

/** How often the instance of squad or replicate an ability stands for was paid: the ability at this place among those the object has (CR 702.56b, 702.157b). */
export function paidForInstance(abilities: readonly { ir: AbilityIR }[], index: number, kw: PaidKeyword, each: readonly { kw: string; n: number }[]): number {
  const nth = abilities.slice(0, index).filter((a) => a.ir === abilities[index]?.ir).length;
  return each.filter((x) => x.kw === kw)[nth]?.n ?? 0;
}

const MULTIKICKER = 'Multikicker';
/** In StackData.kicked: kicked by multikicker, whose cost is not among those kickerCosts lists. */
const BY_TIMES = -1;

/** The most times offered; mana that is not there is refused when the cost is paid, since it can still be made (CR 601.2g). */
const MOST_TIMES = 20;

/** How often what is not mana in such a cost could be paid (CR 118.3, 601.2b), with what was already chosen: "exile four cards from your graveyard" twice takes eight. */
function timesPayable(state: GameState, lib: CardLibrary, seat: Seat, cost: CostIR, spell: ObjId, before: readonly CostIR[] = []): number {
  if (cost.parts.length === 0) return MOST_TIMES;
  const parts: CostPart[] = [];
  for (const c of before) for (const part of clone(c.parts)) addPart(parts, part);
  for (let n = 0; n < MOST_TIMES; n++) {
    for (const part of clone(cost.parts)) addPart(parts, part);
    if (partsProblem(state, lib, seat, { parts: [...parts] }, spell) !== null) return n;
  }
  return MOST_TIMES;
}

/** The task that asks how often squad or replicate is paid (CR 601.2b). */
export function timesTask(state: GameState, lib: CardLibrary, spell: ObjId): Task | null {
  return repeatable(state, lib, spell).length > 0 ? { k: 'custom', module: 'casting', name: 'times', stage: 0, memo: { obj: spell } } : null;
}

export function runTimes(state: GameState, lib: CardLibrary, t: Task): void {
  const id = typeof t.memo.obj === 'string' ? t.memo.obj : '';
  const obj = findObject(state, id);
  const st = obj?.stack;
  if (!obj || !st || state.casting?.obj !== id) {
    if (state.pending !== null && t.stage > 0) state.pending = null;
    return;
  }
  const ways = repeatable(state, lib, id);
  const paid = Array.isArray(t.memo.paid) ? t.memo.paid.filter((n): n is number => typeof n === 'number') : [];
  const most = (): number => { const way = ways[paid.length]; return way ? Math.min(way.once ? 1 : MOST_TIMES, timesPayable(state, lib, obj.controller, way.cost, id, paid.flatMap((n, i) => Array.from({ length: n }, () => (ways[i] as { cost: CostIR }).cost)))) : 0; };
  const askX = (): void => ask(state, makePrompt(state, {
    seat: obj.controller, for: obj.id, title: 'choosing X for a sacrifice',
    body: { k: 'chooseNumber', min: 0, max: mostPower(), text: 'Casualty X: what is X? You sacrifice a creature with power X or greater.' }, default: { k: 'chooseNumber', n: mostPower() },
  }), { ...t, stage: 1, memo: { ...t.memo, ...(paid.length > 0 ? { paid } : {}), x: true } });
  /** The most X can be: the greatest power among the creatures that could be sacrificed. */
  const mostPower = (): number => Math.max(0, ...allChars(state, lib, 'battlefield').filter((d) => d.controller === obj.controller && d.types.includes('creature')).map((d) => d.power ?? 0));
  if (t.memo.x === true) {
    if (t.stage === 0) { askX(); return; }
    const answer = takeAnswers(state).answers[0];
    st.casualtyX = Math.min(mostPower(), Math.max(0, answer?.k === 'chooseNumber' ? Math.trunc(answer.n) : 0));
    const { x: _x, ...rest } = t.memo;
    t = { ...t, memo: rest };
    paid.push(1);
  } else if (t.stage >= 1) {
    const answer = takeAnswers(state).answers[0];
    if (answer?.k === 'yesNo' && answer.yes && ways[paid.length]?.name === CASUALTY_BY_X) { askX(); return; }
    paid.push(answer?.k === 'yesNo' ? (answer.yes ? 1 : 0) : answer?.k === 'chooseNumber' ? Math.min(most(), Math.max(0, Math.trunc(answer.n))) : 0);
  }
  // One question for each instance; one that cannot be paid even once is not asked for.
  while (paid.length < ways.length && most() === 0) {
    const short = cannotPayPrompt(state, lib, obj, ofParts((ways[paid.length] as { cost: CostIR }).cost), 'choosing how often to pay a cost');
    if (short) { ask(state, short, { ...t, stage: 1, memo: { ...t.memo, ...(paid.length > 0 ? { paid } : {}) } }); return; }
    paid.push(0);
  }
  const way = ways[paid.length];
  if (way?.once) {
    ask(state, makePrompt(state, {
      seat: obj.controller, for: obj.id, title: 'choosing whether to pay for a copy',
      body: { k: 'yesNo', text: way.name + ': ' + costText(way.cost) + ' as you cast ' + chars(state, lib, id).name + '? If you do: copy that spell.' }, default: { k: 'yesNo', yes: false },
    }), { ...t, stage: 1, memo: { ...t.memo, ...(paid.length > 0 ? { paid } : {}) } });
    return;
  }
  if (way) {
    ask(state, makePrompt(state, {
      seat: obj.controller, for: obj.id, title: 'choosing how often to pay a cost',
      // The most there could be says how many cards of the hand fit (CR 400.2).
      ...(way.cost.parts.some((p) => p.k === 'exile' && p.what.t === 'choose' && p.what.filter.zone === 'hand') ? { private: true } : {}),
      body: { k: 'chooseNumber', min: 0, max: most(), text: way.name + ': how many times do you pay an additional ' + costText(way.cost) + ' for ' + chars(state, lib, id).name + '?' },
      default: { k: 'chooseNumber', n: 0 },
    }), { ...t, stage: 1, memo: { ...t.memo, ...(paid.length > 0 ? { paid } : {}) } });
    return;
  }
  if (t.stage === 0) return;
  const kicks = ways.flatMap((w, i) => (w.name === MULTIKICKER ? [paid[i] ?? 0] : []));
  // "The number of times it was kicked" speaks of multikicker alone (CR 702.33c).
  // What was sacrificed to pay less is no time another cost was paid.
  const others = ways.some((w) => w.kw !== FOR_LESS) ? paid.filter((_n, i) => ways[i]?.kw !== FOR_LESS) : paid;
  const n = (kicks.length > 0 ? kicks : others).reduce((a, b) => a + b, 0);
  if (n > 0) st.times = n;
  else delete st.times;
  if (ways.length > 1) st.timesEach = ways.map((w, i) => ({ kw: w.kw, n: paid[i] ?? 0 }));
  // CR 702.33c-d: a spell whose multikicker cost was paid at least once was kicked.
  // It is marked beside the costs chosen by runKicker, a buyback among them, which stand as they are.
  if (kicks.length > 0) st.kicked = [...(st.kicked ?? []).filter((i) => i !== BY_TIMES), ...(n > 0 ? [BY_TIMES] : [])];
}

/** What the promised opponent gets, by the words after "gift" (CR 702.174d-i). */
const token = (subtype: string, color: 'U', size: number, more: Record<string, unknown> = {}): StepIR =>
  ({ op: 'token', spec: { colors: [color], supertypes: [], types: ['creature'], subtypes: [subtype], power: size, toughness: size, abilities: [] }, n: 1, under: 'giftee', ...more }) as StepIR;
const made = (name: string): StepIR => ({ op: 'token', spec: { colors: [], supertypes: [], types: ['artifact'], subtypes: [name], abilities: [], predefined: name }, n: 1, under: 'giftee' }) as StepIR;
const GIFT_STEPS: Readonly<Record<keyof typeof GIFTS, StepIR>> = {
  'a food': made('Food'), 'a treasure': made('Treasure'), 'a tapped fish': token('Fish', 'U', 1, { tapped: true }), 'an octopus': token('Octopus', 'U', 8),
  'an extra turn': { op: 'extraTurn', who: 'giftee' },
};
/** What the gift of these abilities is: the words for the question, and what happens. */
export function giftOf(abilities: readonly AbilityIR[]): { words: string; steps: StepIR[] } {
  const arg = abilities.flatMap((a) => (a.kind === 'keyword' && a.kw === 'gift' ? [a.arg ?? ''] : []))[0] ?? '';
  const step = Object.hasOwn(GIFT_STEPS, arg) ? GIFT_STEPS[arg as keyof typeof GIFTS] : undefined;
  // CR 702.174c: a gift was given once that is done.
  const given: StepIR = { op: 'did', act: 'givesGift' };
  return step ? { words: GIFTS[arg as keyof typeof GIFTS], steps: [clone(step), given] } : { words: 'a card', steps: [{ op: 'draw', who: 'giftee', n: 1 }, given] };
}

/** The task that asks whether a gift is promised, and to whom (CR 702.174a). */
export function giftTask(state: GameState, lib: CardLibrary, spell: ObjId): Task | null {
  return chars(state, lib, spell).keywords.includes('gift') ? { k: 'custom', module: 'casting', name: 'gift', stage: 0, memo: { obj: spell } } : null;
}

export function runGift(state: GameState, lib: CardLibrary, t: Task): void {
  const id = typeof t.memo.obj === 'string' ? t.memo.obj : '';
  const obj = findObject(state, id);
  const st = obj?.stack;
  if (!obj || !st || state.casting?.obj !== id) {
    if (state.pending !== null && t.stage > 0) state.pending = null;
    return;
  }
  const others = opponentsOf(state, obj.controller);
  const name = chars(state, lib, id).name;
  if (t.stage === 1) {
    const answer = takeAnswers(state).answers[0];
    if (answer?.k !== 'yesNo' || !answer.yes || others.length === 0) { st.giftTo = null; return; }
    if (others.length === 1) { st.giftTo = others[0] as Seat; return; }
    ask(state, makePrompt(state, {
      seat: obj.controller, for: obj.id, title: 'choosing who gets the gift',
      body: { k: 'choosePlayer', options: others, text: 'Which opponent is promised the gift?' },
      default: { k: 'choosePlayer', seat: others[0] as Seat },
    }), { ...t, stage: 2 });
    return;
  }
  if (t.stage === 2) {
    const answer = takeAnswers(state).answers[0];
    st.giftTo = answer?.k === 'choosePlayer' && others.includes(answer.seat) ? answer.seat : null;
    return;
  }
  ask(state, makePrompt(state, {
    seat: obj.controller, for: obj.id, title: 'deciding whether to promise a gift',
    body: { k: 'yesNo', text: 'Gift: promise an opponent ' + giftOf(chars(state, lib, id).abilities.map((a) => a.ir)).words + ' as you cast ' + name + '?' },
    default: { k: 'yesNo', yes: false },
  }), { ...t, stage: 1 });
}

/** The costs of an "A or B" (or "A, B, or C") additional cost, the first such on the spell. */
const eitherCosts = (state: GameState, lib: CardLibrary, id: ObjId): CostIR[] | null => eitherOf(chars(state, lib, id));
export function eitherOf(d: Derived): CostIR[] | null {
  for (const a of d.abilities) {
    if (a.ir.kind !== 'static') continue;
    for (const m of a.ir.mods) if ('rule' in m && m.rule.k === 'additionalCost' && m.rule.or) return [m.rule.cost, m.rule.or, ...(m.rule.orToo ? [m.rule.orToo] : [])];
  }
  return null;
}

/** The task that asks which of them is paid (CR 601.2b). */
export function eitherTask(state: GameState, lib: CardLibrary, spell: ObjId): Task | null {
  return eitherCosts(state, lib, spell) ? { k: 'custom', module: 'casting', name: 'either', stage: 0, memo: { obj: spell } } : null;
}

export function runEither(state: GameState, lib: CardLibrary, t: Task): void {
  const id = typeof t.memo.obj === 'string' ? t.memo.obj : '';
  const obj = findObject(state, id);
  const st = obj?.stack;
  if (!obj || !st || state.casting?.obj !== id) {
    if (state.pending !== null && t.stage > 0) state.pending = null;
    return;
  }
  // "Players can't pay life ... to cast spells": a way that is barred is none (CR 101.2, 601.2b).
  const offered = (ways: readonly CostIR[]): { c: CostIR; i: number }[] => {
    const known = ways.map((c, i) => ({ c, i }));
    const open = known.filter((o) => !costBarred(state, lib, obj.controller, o.c, id));
    return open.length > 0 ? open : known;
  };
  if (t.stage >= 1) {
    const answer = takeAnswers(state).answers[0];
    const said = answer?.k === 'modes' ? answer.modes[0] ?? 0 : 0;
    st.either = offered(eitherCosts(state, lib, id) ?? [])[said]?.i ?? 0;
    return;
  }
  const all = eitherCosts(state, lib, id);
  if (!all) return;
  const both = offered(all).map((o) => o.c);
  if (both.length === 1) { st.either = offered(all)[0]?.i ?? 0; return; }
  ask(state, makePrompt(state, {
    seat: obj.controller, for: obj.id, title: 'choosing which additional cost to pay',
    body: { k: 'modes', min: 1, max: 1, texts: both.map((c) => 'Additional cost: ' + costText(c)) },
    default: { k: 'modes', modes: [Math.max(0, both.findIndex((c, i) => i === both.length - 1 || canPay(state, lib, obj.controller, c, id)))] },
  }), { ...t, stage: 1 });
}

const KICKED_BY = 'kicked:';

/** CR 702.33d: the spell on the stack was kicked, or the one this permanent was; by: with that kicker cost (CR 702.33f). */
export function wasKicked(obj: GameObject | undefined, by?: string): boolean {
  if (by !== undefined) return obj !== undefined && ((obj.stack?.kickedBy ?? []).includes(by) || (obj.designations ?? []).includes(KICKED_BY + by));
  return obj !== undefined && ((obj.stack?.kicked ?? []).some((i) => i !== obj.stack?.buybackAt) || (obj.designations ?? []).includes('kicked'));
}

/** How often the spell was kicked, or the one this permanent was: once for each kicker cost paid, or as often as multikicker was (CR 702.33c-d). Squad and replicate are counted in the same place. */
export function timesPaid(obj: GameObject): number {
  return obj.stack?.times ?? obj.paidTimes ?? Math.max(wasKicked(obj) ? 1 : 0, obj.stack ? (obj.stack.kickedBy ?? []).length : (obj.designations ?? []).filter((x) => x.startsWith(KICKED_BY)).length);
}

/** CR 601.2b: an optional additional cost of the spell was paid. */
export function paidExtra(obj: GameObject | undefined): boolean {
  return obj !== undefined && ((obj.stack?.extras?.length ?? 0) > 0 || (obj.designations ?? []).includes('paidExtra'));
}

export function markPaidExtra(perm: GameObject): void {
  if (!(perm.designations ?? []).includes('paidExtra')) perm.designations = [...(perm.designations ?? []), 'paidExtra'];
}

/** CR 702.174a: the gift was promised: by the spell on the stack, or by the spell this permanent was. A declined gift (null) is not one. */
export function wasGifted(obj: GameObject | undefined): boolean {
  return obj !== undefined && ((obj.stack?.giftTo ?? null) !== null || (obj.designations ?? []).includes('gifted'));
}

/** Marks the permanent a spell with a promised gift became, so that its own abilities can ask (CR 702.174, 607.2). */
export function markGifted(perm: GameObject): void {
  if (!(perm.designations ?? []).includes('gifted')) perm.designations = [...(perm.designations ?? []), 'gifted'];
}

/** Marks the permanent a kicked spell became, so that its own abilities can ask (CR 702.33e, 607.2). */
export function markKicked(perm: GameObject, by: readonly string[] = []): void {
  for (const c of by) if (!(perm.designations ?? []).includes(KICKED_BY + c)) perm.designations = [...(perm.designations ?? []), KICKED_BY + c];
  if (!(perm.designations ?? []).includes('kicked')) perm.designations = [...(perm.designations ?? []), 'kicked'];
}

/** CR 601.2b, 601.2f: the kicker costs chosen join the total cost, mana with mana. */
/**
 * A part that asks for objects joins an equal one already in the cost, so that paying twice asks
 * once for two different objects (CR 601.2h: each object pays once).
 */
function addPart(parts: CostPart[], part: CostPart): void {
  if (namesObjects(part) && part.what.t === 'choose' && typeof part.n === 'number') {
    const what = JSON.stringify(part.what);
    const at = parts.findIndex((p) => p.k === part.k && 'what' in p && JSON.stringify(p.what) === what && typeof p.n === 'number');
    const same = parts[at];
    if (same && 'what' in same && typeof same.n === 'number') {
      parts[at] = { ...same, n: same.n + part.n };
      return;
    }
  }
  parts.push(part);
}

export function withKicker<C extends CostIR>(state: GameState, lib: CardLibrary, obj: GameObject, cost: C): C {
  const all = kickerCosts(state, lib, obj.id);
  const chosen = (obj.stack?.kicked ?? []).flatMap((i) => (all[i] ? [all[i] as CostIR] : []));
  const times = timesOf(obj.stack);
  if (times.some((n) => n > 0)) repeatable(state, lib, obj.id).forEach((way, at) => { for (let i = 0; i < (times[at] ?? 0); i++) chosen.push(way.cost); });
  chosen.push(...splicedCosts(obj.stack));
  if (chosen.length === 0) return cost;
  const mana: CostSymbol[] = clone(cost.mana ?? []);
  const parts = [...cost.parts];
  for (const extra of chosen) {
    for (const s of extra.mana ?? []) {
      const generic = s.kind === 'generic' ? mana.find((m) => m.kind === 'generic') : undefined;
      if (s.kind === 'generic' && generic && generic.kind === 'generic') generic.n += s.n;
      else if (s.kind === 'generic') mana.unshift(clone(s));
      else mana.push(clone(s));
    }
    for (const part of clone(extra.parts)) addPart(parts, part);
  }
  return { ...cost, mana, parts };
}

/** What the pay prompt says of a kicked spell (PromptBody pay.changes), or nothing. */
export function kickerNotes(state: GameState, lib: CardLibrary, obj: GameObject | undefined): string[] {
  const chosen = obj?.stack?.kicked ?? [];
  if (!obj) return [];
  const all = chosen.length > 0 ? kickerCosts(state, lib, obj.id) : [];
  const times = timesOf(obj.stack);
  const ways = times.some((n) => n > 0) ? repeatable(state, lib, obj.id) : [];
  return [
    ...chosen.flatMap((i) => (all[i] ? ['kicked: ' + costText(all[i] as CostIR) + ' more'] : [])),
    ...ways.flatMap((way, i) => { const n = times[i] ?? 0; return n > 0 ? [way.name.toLowerCase() + ': ' + costText(way.cost) + ' more, ' + n + (n === 1 ? ' time' : ' times')] : []; }),
    ...splicedNotes(obj.stack),
  ];
}

/** What a condition asks about a decision made as the spell was cast, or null when it asks nothing of the kind. */
const isKicked = (c: ConditionIR): { what: 'kicked' | 'gifted' | 'extraPaid'; so: boolean; by?: string } | null => {
  const inner = c.c === 'not' ? c.cond : c;
  return inner.c === 'kicked' || inner.c === 'gifted' || inner.c === 'extraPaid' ? { what: inner.c, so: c.c !== 'not', ...(inner.c === 'kicked' && inner.by !== undefined ? { by: inner.by } : {}) } : null;
};

/**
 * A spell's instructions with "if it was kicked" already answered (CR 702.33d, 702.33g): the part
 * that applies stands in place of the question, so targets are asked for it alone. While the
 * question is still open (the cast is offered, not begun) the spell counts as not kicked.
 */
export function settleKicked(obj: GameObject, steps: StepIR[], given: StepIR[] = [{ op: 'draw', who: 'giftee', n: 1 }]): StepIR[] {
  // CR 702.174b, 702.174j: the promised card is drawn, or whatever else was promised given, before anything else the spell does.
  const promised = wasGifted(obj);
  const gift: StepIR[] = promised ? given : [];
  if (!steps.some(mentionsKicked)) return promised ? [...gift, ...steps] : steps;
  const eff = (e: EffectIR | undefined): EffectIR | undefined => (e === undefined ? undefined : { steps: fix(e.steps) });
  const fix = (list: readonly StepIR[]): StepIR[] => list.flatMap((s): StepIR[] => {
    if (s.op !== 'if') return [s];
    const asks = isKicked(s.cond);
    if (asks === null) return [{ ...s, then: eff(s.then) as EffectIR, ...(s.otherwise ? { otherwise: eff(s.otherwise) as EffectIR } : {}) }];
    return fix((asks.so === (asks.what === 'kicked' ? wasKicked(obj, asks.by) : asks.what === 'extraPaid' ? paidExtra(obj) : promised) ? s.then : s.otherwise)?.steps ?? []);
  });
  return [...gift, ...fix(steps)];
}

function mentionsKicked(s: StepIR): boolean {
  if (s.op !== 'if') return false;
  return isKicked(s.cond) !== null || s.then.steps.some(mentionsKicked) || (s.otherwise?.steps.some(mentionsKicked) ?? false);
}
