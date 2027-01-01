// "That creature", "that land", "that spell": which earlier thing of the ability the words mean
// (CR 608.2c). The engine keeps one "it": what the instruction before acted on, and before any
// instruction what the trigger event was about (effects/context.ts). That is right when the noun
// fits it. When it does not ("Target creature gets +1/+1. Destroy target artifact. You gain life
// equal to that creature's power"), the words mean something named earlier: the one target or the
// event's object the noun fits is put in its place. With none or several, nobody can tell, and the
// line is not understood.
import type { AbilityIR, CostIR, EffectIR, Ref, StepIR, TriggerIR } from '../ir.js';
import { dealsAny } from '../ir.js';
import type { Kinds, ThatNoun } from './grammar/referents.js';
import { fits, kindsOfFilter, kindsOfRef } from './grammar/referents.js';

type Body = Omit<AbilityIR, 'conf' | 'span' | 'why'>;
type Rec = Record<string, unknown>;

/** A thing the ability spoke of. ref: how to name it again (null: it cannot be named, like "each creature" or a token just made). */
interface Ante { ref: Ref | null; kinds: Kinds; self?: true; unknown?: true; lost?: true; /** It was destroyed or moved away by the instruction that named it. */ gone?: true }
/** any: whether anything the words could refer to was spoken of yet (the trigger event, or an instruction that acts on objects). */
interface State { cur: Ante | null; seen: Ante[]; any: boolean; /** In an ability set up for later about a group: the one target named before (flow.ts AIMED). */ kept?: Ante }

const UNKNOWN: Ante = { ref: null, kinds: null, unknown: true };
/** Instructions that act on no object: "it" stays what it was. */
const NO_OBJECT: ReadonlySet<string> = new Set(['roll', 'gainLife', 'loseLife', 'setLife', 'addMana', 'if', 'may', 'pay', 'modal', 'delayed', 'manual', 'scry', 'surveil', 'flip']);
/** Instructions about players only: "it" stays what it was, and they name no object of their own. */
const PLAYERS_ONLY: ReadonlySet<string> = new Set(['draw', 'playerRule', 'extraTurn', 'skip', 'becomeMonarch', 'loseGame', 'winGame']);
/** Instructions after which what they acted on is no longer where it was (a move onto the battlefield brings it there: touched). */
const GONE: ReadonlySet<string> = new Set(['destroy', 'sacrifice', 'exile', 'returnToHand', 'counter', 'move', 'shuffleInto', 'ownerTucks']);
/** Instructions whose branches run or not: after them "it" is only known when no branch changed it. */
const BRANCHES: ReadonlySet<string> = new Set(['if', 'may', 'pay', 'modal', 'flip']);
/**
 * Of those branches, only one runs: what one names, another cannot mean. Not of "may", whose "if you
 * do" follows what was done, nor of several modes or coins.
 */
const oneOnly = (s: StepIR): boolean => s.op === 'if' || s.op === 'pay' || (s.op === 'flip' && s.n === undefined && !s.untilLost) || (s.op === 'modal' && s.max === 1 && s.maxIf === undefined);
/** What is set up for later has targets of its own (CR 603.7, 603.12): an earlier target cannot be named in it. */
const LATER: ReadonlySet<string> = new Set(['whenYouDo', 'atEndStep']);
/** Trigger events about a player, a step or the state of the game: they name no object (triggers.ts factsOf gives them no "it"). */
const NO_OBJECT_EVENTS: ReadonlySet<string> = new Set(['step', 'gainsLife', 'losesLife', 'getsCounters', 'draws', 'becomesMonarch', 'winsFlip', 'rolls', 'state', 'prevented', 'discovers']);

const isEffect = (x: unknown): x is EffectIR => typeof x === 'object' && x !== null && Array.isArray((x as Rec).steps);
const isAbility = (x: unknown): boolean => typeof x === 'object' && x !== null && typeof (x as Rec).kind === 'string' && ('effect' in (x as Rec) || 'mods' in (x as Rec) || 'rep' in (x as Rec) || 'text' in (x as Rec));

/** What a thing of these kinds can be called once it "becomes" something (CR 205.1): the types it is given are added or take the place of its own. */
function become(kinds: Kinds, s: Extract<StepIR, { op: 'become' }>): Kinds {
  let now: Set<string> | null = kinds === null ? null : new Set(kinds);
  for (const { modify: m } of s.mods) {
    if (m.k === 'setTypes' && m.types !== null) now = new Set([...m.types, 'permanent', ...(now?.has('token') ? ['token'] : [])]);
    else if (m.k === 'addTypes') for (const t of m.types) now?.add(t);
    // Types taken away: the words no longer say what it is.
    else if (m.k === 'removeTypes' && m.types.length > 0) now = null;
  }
  return now;
}

/** The object an instruction acts on, as the engine will remember it. */
function touched(s: StepIR): Ante | 'same' {
  const t = touchedAs(s);
  if (t !== 'same' && !t.unknown && GONE.has(s.op) && !(s.op === 'move' && s.to === 'battlefield')) return { ...t, gone: true };
  return s.op !== 'become' || t === 'same' || t.unknown || t.self ? t : became(t, s);
}

/** The same thing after it "becomes" something. Types taken from it: what it may still be called is not in the words. */
function became(a: Ante, s: Extract<StepIR, { op: 'become' }>): Ante {
  const kinds = become(a.kinds, s);
  return kinds === null && a.kinds !== null ? { ...a, kinds, lost: true } : { ...a, kinds };
}

/** Cards milled, discarded, looked at, or chosen in a hand or a graveyard: no permanent, so no "that creature". */
function onlyCards(s: StepIR): boolean {
  switch (s.op) {
    case 'mill': case 'discard': case 'look': case 'impulse': return true;
    case 'chooses': return s.filter.zone !== undefined && s.filter.zone !== 'battlefield' && s.filter.zone !== 'stack';
    case 'dig': case 'search': case 'revealUntil': return s.to !== 'battlefield';
    case 'exile': return s.what.t === 'top';
    default: return false;
  }
}

/** What was spoken of last is cards that are no permanents. */
const cardsOnly = (a: Ante): boolean => a.ref === null && a.kinds !== null && a.kinds.has('card') && !a.kinds.has('permanent');
/** What only a creature can get. */
const OF_CREATURES: ReadonlySet<string> = new Set(['pump', 'combatRule']);

function touchedAs(s: StepIR): Ante | 'same' {
  if (NO_OBJECT.has(s.op) || PLAYERS_ONLY.has(s.op)) return 'same';
  if (s.op === 'token') return { ref: null, kinds: new Set(['token', 'permanent', 'creature', 'artifact', 'enchantment', 'land']) };
  if (onlyCards(s)) return { ref: null, kinds: new Set(['card']) };
  const rec = s as unknown as Rec;
  const acted = s.op === 'damage' ? s.to : s.op === 'counters' ? s.on : rec.what;
  if (typeof acted !== 'object' || acted === null || typeof (acted as Rec).t !== 'string') return UNKNOWN;
  const r = acted as Ref;
  if (r.t === 'it') return 'same';
  if (r.t === 'self') return { ref: null, kinds: null, self: true };
  if (r.t === 'player') return 'same';
  if (r.t === 'target') {
    const kinds = kindsOfRef(r);
    return kinds === undefined ? 'same' : { ref: r, kinds };
  }
  if (r.t === 'each') return { ref: null, kinds: kindsOfFilter(r.filter) };
  return UNKNOWN;
}

/** Instructions that name their own target and an amount beside it. */
const AIMED: ReadonlySet<string> = new Set(['counters', 'pump', 'damage']);
/**
 * "Put X +1/+1 counters on target creature, where X is that creature's power": the amount is of the instruction's own target
 * (CR 608.2c). said: only where the words are "that <noun>" and the noun fits it; otherwise only where they are "its".
 */
function amountOfTarget(s: StepIR, said: boolean): StepIR {
  const rec = s as unknown as Rec;
  const to = (s.op === 'damage' ? s.to : s.op === 'counters' ? s.on : rec.what) as Ref | undefined;
  if (!AIMED.has(s.op) || to?.t !== 'target' || to.req.what !== 'object' || to.req.max !== 1) return s;
  const kinds = kindsOfRef(to);
  const put = (x: unknown): unknown => {
    if (typeof x !== 'object' || x === null) return x;
    if (Array.isArray(x)) return x.map(put);
    const r = x as Rec;
    if (r.t === 'it' && (typeof r.noun === 'string') === said) return !said || (kinds !== undefined && r.each !== true && fits(r.noun as ThatNoun, kinds) !== 'no') ? to : r;
    return Object.fromEntries(Object.entries(r).map(([k, v]) => [k, put(v)]));
  };
  return Object.fromEntries(Object.entries(rec).map(([k, v]) => [k, k === 'n' || k === 'p' || k === 't' ? put(v) : v])) as unknown as StepIR;
}

/** How a cost took the one thing "that <noun>" can mean, when it took one thing only and the noun fits it. */
function costTook(cost: CostIR | undefined, noun: ThatNoun): 'sacrifice' | 'discard' | 'exile' | null {
  const gave = cost?.parts.filter((p) => 'what' in p) ?? [];
  const [p] = gave;
  if (gave.length !== 1 || !p || !('what' in p) || (p.k !== 'sacrifice' && p.k !== 'discard' && p.k !== 'exile') || p.what.t !== 'choose' || p.n !== 1 || p.all || p.random) return null;
  if (p.k === 'sacrifice') return fits(noun, kindsOfFilter(p.what.filter)) === 'yes' ? 'sacrifice' : null;
  return noun === 'card' ? p.k : null;
}

/** Whether a cost takes anything but the source itself: "it" may then be that. */
const hasObjects = (cost: CostIR | undefined): boolean => cost?.parts.some((p) => 'what' in p && p.what.t !== 'self') === true;

export interface Settled { body: Body; unclear: string | null }

/** Decides every "that <noun>" of an effect whose targets are numbered, and takes the nouns off. */
/**
 * "Target creature you control gets +2/+0 if it's night. Then it deals damage ...": the target is chosen
 * whether or not the first part happens (CR 601.2c), so "it" in the next instruction is that target by name.
 */
function targetOfIf(body: Body): Body {
  const { effect } = body as { effect?: EffectIR };
  const [first, next, ...rest] = effect?.steps ?? [];
  if (!effect || first?.op !== 'if' || first.otherwise || first.then.steps.length !== 1 || !next) return body;
  const what = (first.then.steps[0] as unknown as Rec).what as Ref | undefined;
  if (what?.t !== 'target') return body;
  const swap = (x: unknown): unknown => {
    if (typeof x !== 'object' || x === null || isEffect(x) || isAbility(x)) return x;
    if (Array.isArray(x)) return x.map(swap);
    if ((x as Rec).t === 'it' && (x as Rec).noun === undefined) return what;
    return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, swap(v)]));
  };
  return { ...body, effect: { ...effect, steps: [first, swap(next) as StepIR, ...rest] } } as Body;
}

/**
 * "You may sacrifice a Food. If you do, target creature gets +4/+4. If you don't, that creature gets +2/+2": the target is
 * chosen whatever is done (CR 601.2c), and of an offer declined nothing else was spoken of.
 */
function targetOfOffer(body: Body): Body {
  const { effect, when } = body as { effect?: EffectIR; when?: unknown };
  if (!effect || when !== undefined) return body;
  let changed = false;
  const steps = effect.steps.map((s, at): StepIR => {
    if (at > 0 || s.op !== 'may' || !s.ifYouDo || !s.ifYouDont) return s;
    const aims = s.ifYouDo.steps.flatMap((x) => { const w = (x as unknown as Rec).what as Ref | undefined; return w?.t === 'target' ? [w] : []; });
    const [aim] = aims;
    if (aims.length !== 1 || !aim || (JSON.stringify(s).match(/"t":"target"/g) ?? []).length !== 1) return s;
    const swap = (x: unknown): unknown => {
      if (typeof x !== 'object' || x === null || isAbility(x)) return x;
      if (Array.isArray(x)) return x.map(swap);
      const r = x as Rec;
      if (r.t === 'it' && typeof r.noun === 'string' && r.each !== true && fits(r.noun as ThatNoun, kindsOfRef(aim) ?? null) !== 'no') { changed = true; return aim; }
      return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, swap(v)]));
    };
    return { ...s, ifYouDont: swap(s.ifYouDont) as EffectIR };
  });
  return changed ? { ...body, effect: { ...effect, steps } } as Body : body;
}

export function settleThat(said: Body): Settled {
  const body = targetOfOffer(targetOfIf(said));
  const b = { ...body } as Body & { cost?: CostIR; effect?: EffectIR; when?: { ev: string; whose?: string; player?: string; victim?: unknown; oneOrMore?: true; or?: { ev: string }[]; subject?: string; filter?: { nameIsSelf?: true }; opposing?: { nameIsSelf?: true } } };
  if (!b.effect) return { body, unclear: null };
  // "Target creature gets +X/+0 until end of turn, where X is its power", of a spell or an ability with no event and no cost that "it" could mean.
  const [first] = b.effect.steps;
  if (first && first.op !== 'damage' && (!b.when || NO_OBJECT_EVENTS.has(b.when.ev)) && !b.cost?.parts.some((p) => 'what' in p && p.what.t !== 'self')) b.effect = { ...b.effect, steps: [amountOfTarget(first, false), ...b.effect.steps.slice(1)] };
  // An activated ability, and a trigger on a step of the turn, with nothing spoken of before: "it" is their own source ("{B}: If ~ is untapped, put a +1/+1 counter on it").
  const mine = (b as { kind: string }).kind === 'activated' ? !hasObjects(b.cost) : b.when !== undefined && [b.when, ...(b.when.or ?? [])].every((w) => w.ev === 'step');
  if (!(mine ? /"noun":|"saidIt":|"t":"it"/ : /"noun":|"saidIt":|"spellTargets"/).test(JSON.stringify(b.effect))) return { body: b, unclear: null };
  let unclear: string | null = null;
  let recalled = false;
  /** "Whenever ~ deals damage, ... that creature": said of what it damaged (TriggerIR.damagedIt). */
  let damagedIt = false;

  /** An event about the creature the source is attached to, with no other creature in what is done. */
  const attachedActs = b.when !== undefined && !b.when.or && b.when.subject === 'attached' && !/"types":\[[^\]]*"creature"/.test(JSON.stringify(b.effect));
  const resolve = (noun: ThatNoun, st: State, later: boolean, each: boolean): Ref => {
    const plain: Ref = { t: 'it' };
    // "Choose target creature. Whenever you attack this turn, ~ deals damage to that creature": not one of those attacking.
    if (st.kept && !each && fits(noun, st.kept.kinds) === 'yes') return { t: 'bound', name: 'aimed' };
    // "At the beginning of enchanted creature's controller's upkeep, ... untap that creature": no event about it, but it was named.
    if (b.when?.player === 'attachedController' && !b.when.or && noun !== 'card' && noun !== 'spell' && noun !== 'token' && !each && (st.cur === null || (st.cur.ref === null && st.cur.kinds === null && st.seen.length === 0) || fits(noun, st.cur.kinds) === 'no')) return { t: 'enchanted' };
    if (each && st.cur !== null && cardsOnly(st.cur)) return plain;
    // Nothing was spoken of yet: no event about an object, no instruction that acts on one.
    if (!st.any) {
      // "Until end of turn, whenever you cast a spell, copy it": the spell of the event waited for (grammar/copies.ts).
      if (noun === 'spell' && !each) return plain;
      // "Sacrifice another nontoken creature: Return that card ...": the one card the cost took (StepIR recall).
      if (noun === 'card' && !each && b.cost?.parts.filter((p) => p.k === 'sacrifice').length === 1 && b.cost.parts.some((p) => p.k === 'sacrifice' && p.what.t === 'choose' && p.n === 1)) { recalled = true; return plain; }
      unclear ??= 'what "' + (each ? 'each of them' : 'that ' + noun) + '" means: nothing is named before it';
      return plain;
    }
    // "Each of them", "each of those creatures": things that are still there.
    if (each && st.cur?.gone) {
      unclear ??= 'what "each of them" means after they were destroyed or moved';
      return plain;
    }
    if (st.cur?.lost) {
      unclear ??= 'whether it is still a ' + noun + ' after the types it lost';
      return plain;
    }
    // "Whenever you cast ..., you may discard a card. If you do, copy that spell": what was discarded, tapped or chosen in between is no spell; the event's own is meant.
    if (noun === 'spell' && !later && b.when?.ev === 'cast' && !b.when.or && st.cur && (st.cur.kinds === null || cardsOnly(st.cur)) && st.cur.ref === null && !st.cur.self) return { t: 'bound', name: 'it' };
    // "Whenever you discard a card, you may sacrifice ~. If you do, return that card to your hand": not ~, but the card discarded.
    if (noun === 'card' && !each && !later && b.when?.ev === 'discards' && !b.when.or && !b.when.oneOrMore && st.cur?.self && st.seen.every((a) => a.self)) return { t: 'bound', name: 'it' };
    // (One of the cards may be a spell by now.)
    if (noun === 'spell' && st.cur !== null && cardsOnly(st.cur)) return plain;
    if (st.cur === null && b.when && dealsAny(b.when) && b.when.filter?.nameIsSelf) damagedIt = true;
    // "Whenever equipped creature attacks, you may return a land you control to its owner's hand. If you do, that creature gets +2/+2": the one of
    // the event, as long as no creature was spoken of since.
    if (noun === 'creature' && !each && attachedActs && st.cur !== null && st.cur.ref === null && !st.cur.self && st.seen.length === 0) return { t: 'bound', name: 'it' };
    if (st.cur === null || (!st.cur.self && fits(noun, st.cur.kinds) !== 'no')) return plain;
    const named = st.seen.filter((a) => a !== st.cur && a.ref !== null && !a.self && !(later && a.ref.t === 'target'));
    const distinct = (list: Ante[]): Ante[] => list.filter((a, i) => list.findIndex((x) => JSON.stringify(x.ref) === JSON.stringify(a.ref)) === i);
    const sure = distinct(named.filter((a) => fits(noun, a.kinds) === 'yes'));
    const maybe = distinct(named.filter((a) => fits(noun, a.kinds) === 'maybe'));
    const one = sure.length === 1 ? sure[0] : sure.length === 0 && maybe.length === 1 ? maybe[0] : undefined;
    if (one === undefined || one.ref === null) {
      unclear ??= 'which ' + noun + ' "that ' + noun + '" means';
      return plain;
    }
    return one.ref;
  };

  /** A step's own words: every "that <noun>" in them, before the step acts. Effects inside are left for runNested. */
  const own = (x: unknown, st: State, later: boolean): unknown => {
    if (typeof x !== 'object' || x === null || isEffect(x) || isAbility(x)) return x;
    if (Array.isArray(x)) return x.map((y) => own(y, st, later));
    const rec = x as Rec;
    // "Sacrifice another creature: Draw X cards, where X is that creature's power", "discard a card: ... that card's mana value": the one the cost took (CR 608.2h).
    if (typeof rec.stat === 'string' && !st.any && !b.when) {
      const of = rec.of as Rec;
      const given = of?.t === 'it' && typeof of.noun === 'string' ? costTook(b.cost, of.noun as ThatNoun) : null;
      if (given === 'sacrifice') return { ...rec, of: { t: 'bound', name: 'sacrificed' } };
      if (given !== null) return { result: given === 'discard' ? 'discarded' : 'exiled', by: rec.stat, paid: true };
    }
    // "~ and that creature": the other one is never ~ itself.
    if (rec.t === 'several' && Array.isArray(rec.of) && (rec.of as Rec[])[0]?.t === 'self') return { ...rec, of: own(rec.of, { ...st, cur: { ref: null, kinds: null, self: true } }, later) };
    // "Counter target spell. Discard a card. If that spell targeted a creature you control": the spell the effect named, which has left the stack (CR 608.2h).
    if (rec.c === 'spellTargets' && (rec.what as Rec).t === 'it') {
      if (st.cur && st.cur.ref?.t !== 'target' && fits('spell', st.cur.kinds) !== 'no' && !cardsOnly(st.cur)) return rec;
      const spells = [...new Map(st.seen.filter((a) => a.ref !== null && !a.self && !(later && a.ref.t === 'target') && fits('spell', a.kinds) === 'yes').map((a) => [JSON.stringify(a.ref), a.ref])).values()];
      if (spells.length === 1) return { ...rec, what: spells[0] };
      if (st.any) unclear ??= 'which spell it asks the targets of';
      return rec;
    }
    if (rec.t === 'it' && typeof rec.noun === 'string') return resolve(rec.noun as ThatNoun, st, later, rec.each === true);
    // "That creature's controller": the engine knows the controller of "it" only.
    if (rec.t === 'player' && typeof rec.noun === 'string') {
      const whose = resolve(rec.noun as ThatNoun, st, later, false);
      if (whose.t === 'target' && whose.req.max === 1 && rec.p === 'controllerOfIt') return { t: 'player', p: rec.p, of: whose };
      if (whose.t !== 'it') unclear ??= 'whose controller "that ' + rec.noun + "'s controller\" means";
      return { t: 'player', p: rec.p };
    }
    // "For each land you control, create a token that's a copy of it": "it" is each of them only when
    // nothing was spoken of before that "it" could mean instead.
    if (rec.t === 'each' && rec.saidIt === true) {
      if (st.any) unclear ??= 'whether "it" is each of them or what was named before';
      const { saidIt: _said, ...each } = rec;
      return own(each, st, later);
    }
    // "... to any target. If that creature is ..., instead" (grammar/instead.ts): the target, unless the event was about such a thing too.
    if (rec.t === 'bound' && typeof rec.noun === 'string') {
      const noun = rec.noun as ThatNoun;
      if (st.seen.some((a) => a.ref?.t === 'bound' && fits(noun, a.kinds) === 'yes')) unclear ??= 'which ' + noun + ' "that ' + noun + '" means';
      return { t: 'bound', name: rec.name };
    }
    return Object.fromEntries(Object.entries(rec).map(([k, v]) => [k, own(v, st, later)]));
  };

  /** "Whenever a creature dies, earthbend X, where X is that creature's power": of what the event was about, not of the land, which the engine has acted on by then. */
  const earthbent = (s: StepIR, last: StepIR | undefined, before: State): StepIR => {
    if (s.op !== 'counters' || last?.op !== 'become' || !last.earthbend || !b.when || !JSON.stringify(s.n).includes('"noun"')) return s;
    const event = (x: unknown): unknown => (typeof x !== 'object' || x === null ? x : Array.isArray(x) ? x.map(event)
      : (x as Rec).t === 'it' ? { t: 'bound', name: 'it' } : Object.fromEntries(Object.entries(x).map(([k, v]) => [k, event(v)])));
    return { ...s, n: event(own(s.n, before, false)) } as StepIR;
  };
  const runEffect = (e: EffectIR, st: State, later: boolean): EffectIR => {
    let before: State = { ...st, seen: [...st.seen] };
    return { ...e, steps: e.steps.map((s, i) => {
      const said = earthbent(s, e.steps[i - 1], before);
      before = { ...st, seen: [...st.seen] };
      return runStep(said, st, later);
    }) };
  };

  /** branch: what a branch of the instruction starts from (st, or what was known before all of them), or null when it always runs. */
  let done: { cur: Ante | null } | null = null;
  const runNested = (x: unknown, st: State, later: boolean, branch: State | null, key?: string): unknown => {
    if (typeof x !== 'object' || x === null || isAbility(x)) return x;
    if (isEffect(x)) {
      const apart = key !== undefined && LATER.has(key);
      if (!branch && !apart) return runEffect(x, st, later);
      // A branch, or what happens later: it starts from what is known there and leaves "it" unknown when it changed it.
      // "You may discard a card. If you do, ...": after what was done.
      const from = key === 'ifYouDo' && branch !== null && done ? { ...branch, cur: done.cur } : branch !== null && !apart ? branch : st;
      const inner: State = { cur: from.cur, seen: [...from.seen], any: from.any };
      const out = runEffect(x, inner, later || apart);
      if (key === 'body') done = { cur: inner.cur };
      if (!apart) {
        st.any ||= inner.any;
        for (const a of inner.seen) if (!st.seen.includes(a)) st.seen.push(a);
        if (inner.cur !== from.cur) st.cur = UNKNOWN;
      }
      return out;
    }
    if (Array.isArray(x)) return x.map((y) => runNested(y, st, later, branch, key));
    return Object.fromEntries(Object.entries(x as Rec).map(([k, v]) => [k, runNested(v, st, later, branch, k)]));
  };

  /** What an instruction acts on first is the source itself, and so is what it counts then ("put X counters on it, where X is its power"). Where something else acts, "its" is that thing's. */
  const ownFirst = (s: StepIR): StepIR => {
    const rec = s as unknown as Rec;
    const isIt = (x: unknown): boolean => typeof x === 'object' && x !== null && (x as Rec).t === 'it' && (x as Rec).noun === undefined;
    if (!isIt(rec.what) && !isIt(rec.on)) return s;
    const swap = (x: unknown): unknown => (isIt(x) ? { t: 'self' } : typeof x !== 'object' || x === null || isEffect(x) || isAbility(x) ? x : Array.isArray(x) ? x.map(swap) : Object.fromEntries(Object.entries(x).map(([k, v]) => [k, swap(v)])));
    return swap(s) as StepIR;
  };

  const runStep = (said: StepIR, st: State, later: boolean): StepIR => {
    const first = mine && !st.any && !later ? ownFirst(said) : said;
    // "If that card is a land card, destroy that creature. Otherwise, it gets +3/+3": no card gets that.
    const s = OF_CREATURES.has(first.op) && 'what' in first && first.what?.t === 'it' && first.what.noun === undefined && st.cur !== null && cardsOnly(st.cur) ? { ...first, what: { t: 'it', noun: 'creature' } } as StepIR : first;
    // After an event about ~ itself, "that creature" is not ~: it is the target the same instruction names.
    // Named nowhere before: "that creature" is then the instruction's own target, unless the event or the cost was about one.
    const own_ = own(st.cur === null && (st.any || (!b.when && !hasObjects(b.cost))) ? amountOfTarget(s, true) : s, st, later) as StepIR;
    const apart = s.op === 'delayed';
    const inner: State = apart ? { cur: st.cur, seen: [...st.seen], any: st.any } : st;
    // "Until end of turn, whenever a creature deals combat damage to you, destroy that creature": the later event's own object (CR 603.7c).
    if (s.op === 'delayed' && s.watch === undefined && !NO_OBJECT_EVENTS.has(s.when.ev) && !s.when.or && !s.when.opposing && s.when.filter && s.when.filter.nameIsSelf !== true) {
      inner.any = true;
      inner.cur = { ref: null, kinds: kindsOfFilter(s.when.filter, s.when.ev === 'cast' ? 'stack' : 'battlefield') };
    }
    if (s.op === 'delayed' && s.when.oneOrMore && st.cur?.ref?.t === 'target' && st.cur.ref.req.max === 1) inner.kept = st.cur;
    // Inside an instruction that acts on something, or after a condition or a price that names something else, "it" may be that.
    const quiet = !st.any && (!NO_OBJECT.has(s.op) || (s.op === 'if' && /"filter":/.test(JSON.stringify(s.cond)) && !/"t":"self"/.test(JSON.stringify(s.cond))) || (s.op === 'pay' && hasObjects(s.cost)));
    if (quiet) inner.any = true;
    const out = runNested(own_, inner, later || apart, !BRANCHES.has(s.op) ? null : oneOnly(s) ? { ...inner, seen: [...inner.seen] } : inner) as StepIR;
    if (quiet) st.any = false;
    const t = touched(out);
    // A card chosen and put onto the battlefield is a permanent by then, of what kind the words do not say.
    if (t === 'same' && out.op === 'move' && out.to === 'battlefield' && st.cur !== null && cardsOnly(st.cur)) st.cur = UNKNOWN;
    // "Draw a card and reveal it": the card drawn is what is spoken of from here.
    if (out.op === 'draw' && out.note) { st.any = true; st.cur = { ref: null, kinds: null }; st.seen.push(st.cur); return out; }
    // "It becomes ...": the thing spoken of stays, what it can be called changes.
    if (t === 'same' && out.op === 'become' && out.what.t === 'it' && st.cur !== null && !st.cur.unknown && !st.cur.self) {
      const next = became(st.cur, out);
      const at = st.seen.indexOf(st.cur);
      if (at >= 0) st.seen[at] = next;
      st.cur = next;
    }
    // (A branch or a nested effect says so itself as it runs.)
    if (!PLAYERS_ONLY.has(out.op) && !NO_OBJECT.has(out.op)) st.any = true;
    if (t !== 'same') {
      st.cur = t;
      if (!t.unknown) st.seen.push(t);
    }
    // "~ becomes a copy of another target creature": that creature was named too.
    if (out.op === 'becomeCopy' && out.what.t === 'self' && out.of.t === 'target') st.seen.push({ ref: out.of, kinds: kindsOfRef(out.of) ?? null });
    return out;
  };

  // An event may be about an object the words can mean ("Whenever you cast a spell, copy that spell"); a step of the turn or a gain of life is about none.
  const start: State = { cur: null, seen: [], any: b.when !== undefined && [b.when, ...(b.when.or ?? [])].some((w) => !NO_OBJECT_EVENTS.has(w.ev)) };
  // "Whenever ~ blocks a creature": the event's "it" is the creature on the other side (triggers.ts).
  // What the spell targets, where the words speak of that (TriggerMore.aboutTarget).
  const { more, targets } = (b.when ?? {}) as Partial<TriggerIR>;
  const aimed = more?.aboutTarget ? targets ?? more.targetsOnly ?? {} : undefined;
  // ("Whenever you cast a spell that targets ..." says nothing more of the spell: it is a spell all the same.)
  // "Whenever ~ or another creature you control dies": of either, what the other is said to be.
  const either = b.when?.filter?.nameIsSelf && b.when.or?.length === 1 && b.when.or[0]?.ev === b.when.ev && (b.when.or[0] as TriggerIR).filter?.other ? (b.when.or[0] as TriggerIR).filter : undefined;
  const about = (aimed as { nameIsSelf?: true } | undefined) ?? b.when?.opposing ?? either ?? b.when?.filter ?? (b.when?.ev === 'cast' && !b.when.or ? {} : undefined);
  if (b.when && about && about.nameIsSelf !== true) {
    const event: Ante = { ref: { t: 'bound', name: 'it' }, kinds: kindsOfFilter(about as never, b.when.ev === 'cast' && !aimed ? 'stack' : 'battlefield') };
    start.cur = event;
    start.seen.push(event);
  }
  const effect = strip(runEffect(b.effect, start, false)) as EffectIR;
  return { body: { ...body, ...(damagedIt ? { when: { ...b.when, damagedIt: true } } : {}), effect: recalled ? { ...effect, steps: [{ op: 'recall' }, ...effect.steps] } : effect } as Body, unclear };
}

/** Every noun note taken off: for what settleThat does not look into (a quoted ability) and for readings that never reach it. */
export function strip(x: unknown): unknown {
  if (typeof x !== 'object' || x === null) return x;
  if (Array.isArray(x)) return x.map(strip);
  const rec = x as Rec;
  if (rec.t === 'it' && 'noun' in rec) return { t: 'it' };
  if (rec.t === 'player' && 'noun' in rec) return { t: 'player', p: rec.p };
  if (rec.t === 'bound' && 'noun' in rec) return { t: 'bound', name: rec.name };
  return Object.fromEntries(Object.entries(rec).filter(([k]) => !(k === 'saidIt' && rec.t === 'each')).map(([k, v]) => [k, strip(v)]));
}
