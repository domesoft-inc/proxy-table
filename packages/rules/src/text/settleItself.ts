// "It" and "them" in a trigger whose event is about no object (CR 608.2c). The engine takes "it" to be
// what the event was about until an instruction acts on something. "At the beginning of your upkeep", "whenever
// an opponent draws a card" and "whenever you scry" are about no object, so there "it" is what the sentence
// itself spoke of: this permanent ("deals damage equal to the number of counters on it"), what it is
// attached to ("put a counter on equipped creature if it's red"), or, as "them", the player of the event.
import type { ConditionIR, EffectIR, Quantity, Ref, StepIR } from '../ir.js';
import type { AbilityBody } from './templates/table.js';
import { eventsIn } from './linkedX.js';

/** Trigger events whose facts name no object (triggers.ts factsOf: subject null, no "it" bound). */
const NO_OBJECT: ReadonlySet<string> = new Set(['step', 'gainsLife', 'losesLife', 'getsCounters', 'draws', 'becomesMonarch', 'winsFlip', 'rolls', 'prevented', 'scries', 'spendsMana', 'clashes',
  'shuffles', 'searches', 'facesDilemma', 'paysLife', 'losesGame', 'dayNight', 'proliferates', 'ringTempts', 'crime', 'completesDungeon', 'collectsEvidence', 'bends', 'state', 'discovers']);

/** The parts of an instruction that are groups of instructions of their own. */
export const INNER = ['body', 'ifYouDo', 'whenYouDo', 'ifYouDont', 'then', 'otherwise', 'win', 'lose'] as const;
const NESTED: ReadonlySet<string> = new Set([...INNER, 'modes', 'abilities', 'ability', 'effect', 'spec', 'whenSpent']);
type Rec = Record<string, unknown>;

const plainIt = (x: unknown): boolean => typeof x === 'object' && x !== null && (x as Rec).t === 'it' && (x as Rec).noun === undefined && (x as Rec).itself === undefined;

/** The instruction with every plain "it" of its own words named as ref. */
function named(s: StepIR, ref: Ref): StepIR {
  const put = (x: unknown): unknown => {
    if (typeof x !== 'object' || x === null) return x === 'controllerOfIt' && ref.t === 'self' ? 'you' : x;
    if (Array.isArray(x)) return x.map(put);
    if (plainIt(x)) return ref;
    // ("With the same name as that creature" says which: where none was spoken of, it is no reading.)
    return Object.fromEntries(Object.entries(x as Rec).map(([k, v]) => [k, NESTED.has(k) || k === 'sharesNameWith' ? v : put(v)]));
  };
  return put(s) as StepIR;
}

/** Whether the instruction acts on an object (or a group, or cards) that "it" means from then on. */
function acts(s: StepIR): boolean {
  const rec = s as unknown as Rec;
  if (['what', 'on', 'to'].some((k) => typeof rec[k] === 'object' && rec[k] !== null && (rec[k] as Rec).t !== undefined && (rec[k] as Rec).t !== 'player' && !((rec[k] as Rec).t === 'bound' && (rec[k] as Rec).name === 'player'))) return true;
  return !['damage', 'counters', 'gainLife', 'loseLife', 'draw', 'if', 'may', 'pay', 'addMana', 'scry', 'surveil'].includes(s.op);
}

/** What a condition's "it" is when the instruction it stands on names what this permanent is attached to. */
function attachedOf(s: StepIR): Ref | null {
  const first = s.op === 'if' ? s.then.steps[0] as unknown as Rec | undefined : undefined;
  const on = (first?.['on'] ?? first?.['what']) as Ref | undefined;
  return on?.t === 'equipped' || on?.t === 'enchanted' ? on : null;
}

/** "Put a counter on enchanted creature if it is tapped. Otherwise, remove a counter from it": the one that was asked about. */
function otherwiseOfAttached(s: StepIR, e: EffectIR): EffectIR {
  const on = attachedOf(s);
  const first = e.steps[0];
  if (on === null || s.op !== 'if' || first?.op !== 'counters' || !plainIt(first.on) || !/"t":"(?:it|enchanted|equipped)"/.test(JSON.stringify(s.cond))) return e;
  return { ...e, steps: [{ ...first, on }, ...e.steps.slice(1)] };
}

/** "Target creature deals damage equal to its power", "target creature gets +X/+X, where X is its power": said of the target, in a sentence about it, so its amounts stay as they were read. */
function ofTheAimed(s: StepIR, out: StepIR): StepIR {
  const about = s.op === 'damage' ? s.from : s.op === 'pump' ? s.what : undefined;
  if (about?.t !== 'target') return out;
  const [read, now] = [s as unknown as Rec, { ...(out as unknown as Rec) }];
  for (const k of ['n', 'p', 't']) if (k in read) now[k] = read[k];
  return now as unknown as StepIR;
}

/** Walks the instructions until one acts on something; returns whether one did. */
function own(e: EffectIR, them: boolean): { e: EffectIR; acted: boolean } {
  let acted = false;
  const steps = e.steps.map((s): StepIR => {
    if (acted) return s;
    let out: StepIR = them && s.op === 'damage' && plainIt(s.to) ? { ...s, to: { t: 'bound', name: 'player' } } : s;
    out = ofTheAimed(s, named(out, attachedOf(s) ?? { t: 'self' }));
    let inside = false;
    const rec = { ...(out as unknown as Rec) };
    for (const k of INNER) {
      const inner = rec[k] as EffectIR | undefined;
      if (!inner?.steps) continue;
      // What was done when somebody chose to is there for "if you do"; the other branch starts afresh.
      if ((k === 'ifYouDo' || k === 'whenYouDo') && inside) continue;
      const r = own(k === 'otherwise' ? otherwiseOfAttached(s, inner) : inner, them);
      rec[k] = r.e;
      if (r.acted && k !== 'otherwise' && k !== 'ifYouDont') inside = true;
    }
    if (Array.isArray(rec['modes'])) rec['modes'] = (rec['modes'] as EffectIR[]).map((m) => own(m, them).e);
    acted = inside || acts(s);
    return rec as unknown as StepIR;
  });
  return { e: { ...e, steps }, acted };
}

/** Events about a player and an object (or a spell) of theirs: "them" is the player (triggers.ts binds it), one object is never "them". */
const OF_A_PLAYER: ReadonlySet<string> = new Set(['cast', 'sacrificed', 'discards', 'playsLand', 'activates', 'tapsForMana', 'copies']);

/** "Whenever a player casts a spell, ... ~ deals 4 damage to them", before anything else is spoken of. */
function toThem(e: EffectIR): EffectIR {
  const [first, ...rest] = e.steps;
  if (first?.op === 'if') return { ...e, steps: [{ ...first, then: toThem(first.then) }, ...rest] };
  return first?.op === 'damage' && plainIt(first.to) ? { ...e, steps: [{ ...first, to: { t: 'bound', name: 'player' } }, ...rest] } : e;
}

/**
 * "Whenever you cast a spell, ~ deals damage equal to its power to any target": the sentence is about this permanent, so "its"
 * and "on it" are too, whatever the event or an instruction before was about. "That creature's power" is said otherwise, and
 * damage dealt by something else says so (from).
 */
function byItself(e: EffectIR): EffectIR {
  return { ...e, steps: e.steps.map((s): StepIR => {
    const rec = { ...(s as unknown as Rec) };
    if (s.op === 'damage' && s.from === undefined) {
      const n = ofSelf(s.n);
      if (n !== null) rec['n'] = n;
    }
    for (const k of INNER) if ((rec[k] as EffectIR | undefined)?.steps) rec[k] = byItself(rec[k] as EffectIR);
    if (Array.isArray(rec['modes'])) rec['modes'] = (rec['modes'] as EffectIR[]).map(byItself);
    return rec as unknown as StepIR;
  }) };
}

/** The amount with its power, toughness or counters as this permanent's; null when it speaks of none. */
function ofSelf(q: Quantity, whose: Ref = { t: 'self' }): Quantity | null {
  if (typeof q !== 'object') return null;
  if ('stat' in q) return plainIt(q.of) && q.stat !== 'manaValue' ? { ...q, of: whose } : null;
  if ('countersOn' in q) return plainIt(q.countersOn) ? { ...q, countersOn: whose } : null;
  if ('times' in q) { const of = ofSelf(q.of, whose); return of === null ? null : { ...q, of }; }
  return null;
}

/**
 * The first instruction of an activated ability, before anything is spoken of: "Remove a counter from ~: It deals 1 damage to any target",
 * "Sacrifice ~: You gain life equal to its power". The source is meant, for which the engine binds no "it"; it may be gone, given up to pay (CR 113.7a, 608.2h).
 */
function ofSource(e: EffectIR): EffectIR {
  const [first, ...rest] = e.steps;
  if (first?.op === 'damage' && plainIt(first.from)) {
    const { from: _it, ...plain } = first;
    // "It deals 3 damage to target player and 3 damage to up to one target creature": one sentence, so one dealer.
    let same = first.withNext === true;
    return { ...e, steps: [plain, ...rest.map((s): StepIR => {
      if (!same || s.op !== 'damage' || !plainIt(s.from)) { same = false; return s; }
      same = s.withNext === true;
      const { from: _too, ...more } = s;
      return more;
    })] };
  }
  const alone = first?.op === 'gainLife' || first?.op === 'loseLife' || first?.op === 'draw' || (first?.op === 'counters' && first.on.t === 'self');
  const n = alone ? ofSelf(first.n) : null;
  return n === null ? e : { ...e, steps: [{ ...first, n } as StepIR, ...rest] };
}

/** Instructions about players only, after which "it" is still whatever it was. */
const QUIET: ReadonlySet<StepIR['op']> = new Set(['draw', 'gainLife', 'loseLife', 'scry', 'surveil', 'addMana']);
const quiet = (s: StepIR): boolean => QUIET.has(s.op) || (s.op === 'if' && s.then.steps.every(quiet) && (s.otherwise?.steps ?? []).every(quiet));

/** "{T}: Draw a card. If it's legendary, ...": asked before the ability has spoken of anything else, so of its source (the engine binds no "it" here). */
function askedOfSource(e: EffectIR): EffectIR {
  const at = e.steps.findIndex((s) => !quiet(s));
  return { ...e, steps: e.steps.map((s, i): StepIR => (s.op === 'if' && (at < 0 || i <= at) ? { ...s, cond: (named({ op: 'if', cond: s.cond, then: { steps: [] } }, { t: 'self' }) as typeof s).cond } : s)) };
}

/** "If you sacrificed an Angel this way, create a number of Blood tokens equal to its toughness": what was sacrificed to pay (CR 608.2h). */
const ofSacrificed = (e: EffectIR): EffectIR => ({ ...e, steps: e.steps.map((s): StepIR => {
  if (s.op !== 'if' || s.cond.c !== 'result' || s.cond.of !== 'sacrificed' || s.then.steps[0]?.op !== 'token') return s;
  const [then, ...more] = s.then.steps;
  return { ...s, then: { ...s.then, steps: [named(then, { t: 'bound', name: 'sacrificed' }), ...more] } };
}) });

/** "You may have ~ get +1/-1 until end of turn. If you don't, it gets -1/+1 until end of turn": what the choice was about, on which nothing has acted when it was declined. Once the targets have their numbers: it is the one target, not a second. */
function declined(e: EffectIR): EffectIR {
  return { ...e, steps: e.steps.map((s): StepIR => {
    // "You may have it deal damage equal to its power to target creature. If you do, it assigns no combat damage": what dealt the damage, not what was dealt it (CR 510.1a).
    const dealt = s.op === 'may' && s.body.steps.length === 1 ? s.body.steps[0] : undefined;
    const none = s.op === 'may' ? s.ifYouDo?.steps[0] : undefined;
    if (s.op === 'may' && s.ifYouDo && dealt?.op === 'damage' && plainIt(dealt.from) && none?.op === 'rule' && none.rule === 'assignsNone' && plainIt(none.what)) {
      return { ...s, ifYouDo: { ...s.ifYouDo, steps: [{ ...none, what: { t: 'bound', name: 'it' } }, ...s.ifYouDo.steps.slice(1)] } };
    }
    if (s.op !== 'may' || !s.ifYouDont) return s;
    const about = (s.body.steps[0] as unknown as Rec | undefined)?.['what'] as Ref | undefined;
    const [first, ...rest] = s.ifYouDont.steps;
    if ((about?.t !== 'self' && about?.t !== 'target') || first === undefined || !plainIt((first as unknown as Rec)['what'])) return s;
    return { ...s, ifYouDont: { ...s.ifYouDont, steps: [{ ...first, what: about } as StepIR, ...rest] } };
  }) };
}

/** Instructions that leave the thing they are about where it was. */
const KEEPING: ReadonlySet<StepIR['op']> = new Set(['pump', 'tap', 'untap', 'control', 'grant']);

/**
 * "You may pay {2}. If you do, double target creature's power. That creature must be blocked this combat if able": whether the last sentence
 * holds of the target when the offer was declined too, the text does not say, and nothing in the rules settles it (CR 118.12, 608.2c): not read.
 * "Tap target creature. It doesn't untap during ..." goes with the tapping, and so with the offer.
 */
export function pastOffer(steps: readonly StepIR[]): boolean {
  return steps.some((s, i) => {
    const offer = steps[i - 1];
    const did = offer?.op === 'may' && !offer.ifYouDo && !offer.ifYouDont ? offer.body.steps : offer?.op === 'pay' && !offer.otherwise ? offer.then?.steps ?? [] : [];
    const aim = (did[0] as unknown as Rec | undefined)?.['what'] as Ref | undefined;
    const ref = (s as unknown as Rec)['what'] as Ref | undefined;
    if (aim?.t !== 'target' || ref?.t !== 'it' || ref.itself) return false;
    return did.every((d, n) => KEEPING.has(d.op) && (n === 0 || ((d as unknown as Rec)['what'] as Ref | undefined)?.t === 'it')) && !(did[did.length - 1]?.op === 'tap' && JSON.stringify(s).includes('ntap'));
  });
}

/**
 * "You may exile it. If you do, choose an opponent with the most life. That player faces a villainous choice": with the offer declined nobody
 * was chosen, so what is said of that player goes with the offer (CR 608.2c).
 */
export function withOffer(body: AbilityBody): AbilityBody {
  if (!('effect' in body)) return body;
  const { steps } = body.effect;
  const at = steps.findIndex((s, i) => s.op === 'may' && s.ifYouDo?.steps[s.ifYouDo.steps.length - 1]?.op === 'choosePlayer' && !s.ifYouDont && (steps[i + 1] as { who?: unknown } | undefined)?.who === 'thatPlayer');
  const offer = steps[at];
  if (offer?.op !== 'may' || !offer.ifYouDo) return body;
  return { ...body, effect: { ...body.effect, steps: [...steps.slice(0, at), { ...offer, ifYouDo: { ...offer.ifYouDo, steps: [...offer.ifYouDo.steps, ...steps.slice(at + 1)] } }] } };
}

/**
 * "When that creature dies this turn, exile cards, then choose one. Until the end of your next turn, you may play that card":
 * the cards are exiled only as the event comes, so the leave to play them is given then, by the same ability (CR 603.7).
 */
export function withLater(body: AbilityBody): AbilityBody {
  if (!('effect' in body)) return body;
  const { steps } = body.effect;
  const at = steps.findIndex((s, i) => {
    const next = steps[i + 1];
    if (s.op !== 'delayed' || next?.op !== 'mayCast' || next.what.t !== 'it') return false;
    const last = s.body.steps[s.body.steps.length - 1];
    return (last?.op === 'exile' && last.what.t === 'top') || (last?.op === 'chooses' && last.outOf?.t === 'result');
  });
  const [later, leave] = [steps[at], steps[at + 1]];
  if (later?.op !== 'delayed' || !leave) return body;
  return { ...body, effect: { ...body.effect, steps: [...steps.slice(0, at), { ...later, body: { ...later.body, steps: [...later.body.steps, leave] } }, ...steps.slice(at + 2)] } };
}

/** "Whenever a creature ... dies, create a token and exile that card": a token is no card (CR 108.2b), so it is the card of the event. */
const notTheToken = (e: EffectIR): EffectIR => ({ ...e, steps: e.steps.map((s, i): StepIR =>
  ((s.op === 'exile' || s.op === 'move') && e.steps[i - 1]?.op === 'token' && s.what.t === 'it' && s.what.noun === 'card' ? { ...s, what: { t: 'bound', name: 'it' } } : s)) });

/**
 * "Create a ... token, then mill two cards. If a black card was milled this way, put a counter on that token":
 * the cards milled would be what was done last, so the cards are milled first; nobody can act in between (CR 608.2c, 117.2e).
 * So for a discard. null: something else came between that the engine would take for the token.
 */
export function tokenPastMill(e: EffectIR): EffectIR | null {
  const at = e.steps.findIndex((s) => s.op === 'token');
  const user = e.steps.findIndex((s, i) => i > at && JSON.stringify(s).includes('"noun":"token"'));
  if (at < 0 || user < 0) return e;
  const between = e.steps.slice(at + 1, user);
  if (between.some((s) => s.op === 'proliferate' || s.op === 'sacrifice' || s.op === 'playerSacrifices')) return null;
  const given = (s: StepIR): boolean => (s.op === 'mill' || s.op === 'discard') && typeof s.n === 'number';
  if (!between.some(given)) return e;
  return between.every(given) ? { ...e, steps: [...e.steps.slice(0, at), ...between, ...e.steps.slice(at, at + 1), ...e.steps.slice(user)] } : null;
}
/** "Enchanted creature deals damage equal to its power": "its" is the creature's that deals it, whatever the event was about. */
const byAttached = (e: EffectIR): EffectIR => ({ ...e, steps: e.steps.map((s): StepIR => {
  if (s.op !== 'damage' || (s.from?.t !== 'enchanted' && s.from?.t !== 'equipped')) return s;
  const n = ofSelf(s.n, s.from);
  return n === null ? s : { ...s, n };
}) });

/**
 * "You may put an Aura card from your hand onto the battlefield attached to it": the card just chosen is what the engine's "it"
 * means by then, and nothing is attached to itself (CR 303.4d): it is what the event was about, or this permanent where the
 * instruction before returned it.
 */
export function hostOfChosen(body: AbilityBody): AbilityBody {
  if (!('effect' in body)) return body;
  const inside = (steps: readonly StepIR[], before: Ref | null): StepIR[] => steps.map((s, i): StepIR => {
    const last = steps[i - 1];
    const host: Ref | null = last?.op === 'move' && last.what.t === 'self' ? last.what : before;
    if (s.op === 'may') return { ...s, body: { ...s.body, steps: inside(s.body.steps, host) } };
    if (s.op !== 'move' || s.what.t !== 'it' || s.attachTo?.t !== 'it' || last?.op !== 'chooses' || before === null) return s;
    return { ...s, attachTo: before };
  });
  const of: Ref | null = body.kind === 'triggered' && !NO_OBJECT.has(body.when.ev) ? { t: 'bound', name: 'it' } : null;
  return { ...body, effect: { ...body.effect, steps: inside(body.effect.steps, of) } } as AbilityBody;
}

/** What something that was sacrificed cannot get or do any more. */
const STAYING: ReadonlySet<string> = new Set(['pump', 'grant', 'untap', 'tap', 'counters', 'become', 'rule', 'combatRule', 'transform']);

/**
 * "You may sacrifice a Forest. If you do, that creature gains trample", "... it gets +2/+2": not what was sacrificed, but what the
 * event was about. "You may behold an Elf. If you do, untap that land": an Elf is beheld in between, and the land stays what is spoken of.
 */
export function notTheGivenUp(body: AbilityBody): AbilityBody {
  if (!('effect' in body)) return body;
  const event: Ref | null = body.kind === 'triggered' && eventsIn(body.when).every((w) => !NO_OBJECT.has(w.ev)) ? { t: 'bound', name: 'it' } : null;
  const steps = body.effect.steps.map((s): StepIR => {
    const [did, ...more] = s.op === 'may' ? s.body.steps : [];
    const [first, ...rest] = s.op === 'may' ? s.ifYouDo?.steps ?? [] : [];
    if (s.op !== 'may' || did === undefined || first === undefined || more.length > 0 || !STAYING.has(first.op)) return s;
    const key = 'on' in first ? 'on' : 'what';
    const ref = (first as unknown as Rec)[key] as Ref | undefined;
    if (ref?.t !== 'it' || ref.itself) return s;
    if (did.op === 'behold' && ref.noun === 'land') return { ...s, body: { ...s.body, steps: [{ ...did, keepIt: true }] } };
    if (did.op !== 'playerSacrifices' || event === null) return s;
    return { ...s, ifYouDo: { ...s.ifYouDo, steps: [{ ...first, [key]: event } as StepIR, ...rest] } };
  });
  return { ...body, effect: { ...body.effect, steps } } as AbilityBody;
}

/** Whether a condition is said of this permanent and of nothing the event was about. */
function ofSelfAlone(cond: ConditionIR | undefined): boolean {
  const said = cond === undefined ? '' : JSON.stringify(cond);
  return said.includes('"t":"self"') && !/"t":"(?:it|bound)"|"(?:who|of|controller)":"(?:thatPlayer|controllerOfIt)"/.test(said);
}

/** "Whenever a creature enters, you gain 1 life. If ~ isn't a creature, it becomes a 3/3 Angel creature": the sentence's own "it" is ~. */
const ofOwnIf = (e: EffectIR): EffectIR => ({ ...e, steps: e.steps.map((s): StepIR => {
  const first = s.op === 'if' && ofSelfAlone(s.cond) ? s.then.steps[0] : undefined;
  return s.op === 'if' && first?.op === 'become' && plainIt(first.what) ? { ...s, then: { ...s.then, steps: [{ ...first, what: { t: 'self' } }, ...s.then.steps.slice(1)] } } : s;
}) });

/**
 * "At the beginning of ... end step, if enchanted creature didn't attack this turn, destroy it": the creature or the Aura, and the
 * sentence does not say which; left to the players. (Of an event about the creature itself, "it" is that creature.)
 */
export function hostOrItself(body: AbilityBody): boolean {
  if (body.kind !== 'triggered' || body.ifCond === undefined) return false;
  const of = [...JSON.stringify(body.ifCond).matchAll(/"t":"(\w+)"/g)].map((m) => m[1]);
  const ownEvent = eventsIn(body.when).every((w) => NO_OBJECT.has(w.ev) || w.filter?.nameIsSelf === true);
  const first = body.effect.steps[0] as unknown as Rec | undefined;
  return ownEvent && of.length === 1 && (of[0] === 'enchanted' || of[0] === 'equipped') && first !== undefined && plainIt(first['what'] ?? first['on']);
}

/** words: the ability as it is written. */
export function settleItself(said: AbilityBody, words: string): AbilityBody {
  if (said.kind !== 'triggered' && said.kind !== 'activated') return said;
  let body: typeof said = { ...said, effect: byAttached(said.effect) };
  if (body.kind === 'activated') {
    const ofCost = body.cost.parts.some((p) => 'what' in p && p.what.t !== 'self');
    const effect = ofCost ? body.effect : askedOfSource(body.effect);
    return { ...body, effect: byItself(body.cost.parts.some((p) => p.k === 'sacrifice' && p.what.t === 'choose') ? ofSacrificed(ofSource(effect)) : ofSource(effect)) };
  }
  if (!eventsIn(body.when).every((w) => NO_OBJECT.has(w.ev))) {
    // (With nothing before it, "it" already is the source of an event about ~ itself.)
    const about = eventsIn(body.when).every((w) => w.filter?.nameIsSelf === true);
    if (body.effect.steps.length === 0) return body;
    // "Whenever a creature dies, if ~ isn't a creature, put a charge counter on it": the sentence spoke of ~ last ("that creature" is said of the other).
    if (!about && ofSelfAlone(body.ifCond) && !JSON.stringify(body.effect).includes('"controllerOfIt"')) return { ...body, effect: byItself(own(body.effect, false).e) };
    if (!about) body = { ...body, effect: ofOwnIf(body.effect) };
    const [first, ...rest] = body.effect.steps as [StepIR, ...StepIR[]];
    const later = about ? { ...body.effect, steps: [...(first.op === 'may' ? byItself({ steps: [first] }).steps : [first]), ...byItself({ steps: rest }).steps] } : byItself(body.effect);
    const them = /\bdamage to them\b/i.test(words) && eventsIn(body.when).every((w) => OF_A_PLAYER.has(w.ev) && w.oneOrMore !== true);
    const out = them ? toThem(later) : later;
    return { ...body, effect: notTheToken(out) };
  }
  // "... deals 1 damage to them": one player is meant, the one of the event (a group of things would have been named first).
  const { e } = own(body.effect, /\bdamage to them\b/i.test(words));
  return { ...body, effect: byItself(e) };
}

/** The one target object an instruction names without acting on it as "what", "on" or "to" (effects.ts keeps those as "it"): in its amount, or as what something else fights. */
function besides(s: StepIR): Ref | null {
  const found = new Map<string, Ref>();
  const look = (x: unknown): void => {
    if (typeof x !== 'object' || x === null) return;
    if ((x as Ref).t === 'target') { found.set(String((x as { i: number }).i), x as Ref); return; }
    for (const [k, v] of Object.entries(x as Rec)) if (!NESTED.has(k)) look(v);
  };
  look(s.op === 'fight' ? [s.a, s.b] : 'n' in s ? s.n : null);
  const [one] = [...found.values()];
  return found.size === 1 && one?.t === 'target' && one.req.what === 'object' && one.req.max === 1 ? one : null;
}

/**
 * "Draw cards equal to the mana value of target artifact you control. An opponent gains control of that permanent", "~ fights target
 * creature. If that creature would die this turn, exile it instead": the target, which the engine does not hold as "it" (CR 608.2c). Runs once the targets have their numbers.
 */
export function settleLoneTarget(body: AbilityBody): AbilityBody {
  if (body.kind !== 'triggered' && body.kind !== 'activated' && body.kind !== 'spell') return body;
  let lone: Ref | null = null;
  const steps = body.effect.steps.map((s): StepIR => {
    const out = lone !== null ? named(s, lone) : s;
    const next = ['draw', 'gainLife', 'loseLife', 'fight'].includes(s.op) ? besides(s) : null;
    if (next !== null) lone = next;
    else if (s.op !== 'choosePlayer' && s.op !== 'draw' && s.op !== 'gainLife' && s.op !== 'loseLife') lone = null;
    return out;
  });
  return { ...body, effect: declined({ ...body.effect, steps }) };
}

/** "... deals 2 damage to target creature. It deals ..." (never "that creature deals"). */
const IT_DEALS = /\bdamage (?:equal to [^.]* )?to [^.]*?(?:\. (?:then )?|,? (?:and|then|and then) )it (?:also )?deals\b/i;

/**
 * "Target creature gets +3/+3, up to one other target creature gets +2/+2, and ... Those creatures gain vigilance": every one of
 * them, each of which had an instruction of its own, not the last (CR 608.2c). Once the targets have their numbers.
 */
export function ofEveryTarget(body: AbilityBody, words: string): AbilityBody {
  if (!('effect' in body) || !/\. those creatures (?:gain|get) /i.test(words)) return body;
  const aims: Ref[] = [];
  const steps = body.effect.steps.map((s): StepIR => {
    if (s.op === 'pump' && s.what.t === 'target') { aims.push(s.what); return s; }
    const all: Ref = { t: 'several', of: [...aims] };
    const many = aims.length > 1;
    aims.length = 0;
    return many && (s.op === 'grant' || s.op === 'pump') && plainIt(s.what) ? { ...s, what: all } : s;
  });
  return { ...body, effect: { ...body.effect, steps } } as AbilityBody;
}

/**
 * "If {R} was spent to cast this spell, it deals 3 damage to each creature without flying", "~ deals 2 damage to each white creature. It deals
 * 2 damage to each player who ...": the spell, as long as nothing but it was spoken of, or several at once, which are no "it" (CR 608.2c).
 */
function spellDeals(e: EffectIR): EffectIR {
  const steps: StepIR[] = [];
  for (const [i, s] of e.steps.entries()) {
    let out: StepIR = s;
    if (s.op === 'damage' && plainIt(s.from)) { const { from: _it, ...rest } = s; out = rest; }
    else if ((s.op === 'if' && !/"t":"(?:target|it|bound)"/.test(JSON.stringify(s.cond))) || s.op === 'eachDoes') {
      const rec = { ...(s as unknown as Rec) };
      for (const k of INNER) if ((rec[k] as EffectIR | undefined)?.steps) rec[k] = spellDeals(rec[k] as EffectIR);
      out = rec as unknown as StepIR;
    }
    steps.push(out);
    if (!onlyDeals(out)) return { ...e, steps: [...steps, ...e.steps.slice(i + 1)] };
  }
  return { ...e, steps };
}
/** Nothing but damage of the spell to several at once, here or under its conditions. */
const onlyDeals = (s: StepIR): boolean => (s.op === 'damage' ? s.from === undefined && (s.to.t === 'each' || s.to.t === 'player' || (s.to.t === 'bound' && s.to.name === 'player'))
  : (s.op === 'if' || s.op === 'eachDoes') && INNER.every((k) => ((s as unknown as Rec)[k] as EffectIR | undefined)?.steps?.every(onlyDeals) ?? true));

/**
 * "{T}: ~ deals 2 damage to target creature. It deals damage equal to its power to itself": the one that dealt the damage before goes on
 * dealing, not what was damaged, which the engine holds as "it" (CR 608.2c). Null when it was something else than ~ that dealt
 * it, or a spell, which has no power and can't be dealt damage: whom the sentence means is not told.
 */
export function settleDealer(said: AbilityBody, words: string): AbilityBody | null {
  const body = said.kind === 'spell' ? { ...said, effect: spellDeals(said.effect) } : said;
  if (!('effect' in body) || !IT_DEALS.test(words)) return body;
  let clear = true;
  const walk = (e: EffectIR): EffectIR => ({ ...e, steps: e.steps.map((s, i): StepIR => {
    const before = e.steps[i - 1];
    if (s.op === 'damage' && s.from !== undefined && plainIt(s.from) && before?.op === 'damage' && !before.withNext) {
      const own = before.from === undefined || before.from.t === 'self' || (plainIt(before.from) && body.kind === 'triggered' && eventsIn(body.when).every((w) => w.filter?.nameIsSelf === true));
      if (!own || body.kind === 'spell') { clear = false; return s; }
      const { from: _it, ...rest } = named(s, { t: 'self' }) as Extract<StepIR, { op: 'damage' }>;
      return rest;
    }
    const rec = { ...(s as unknown as Rec) };
    for (const k of INNER) if ((rec[k] as EffectIR | undefined)?.steps) rec[k] = walk(rec[k] as EffectIR);
    if (Array.isArray(rec['modes'])) rec['modes'] = (rec['modes'] as EffectIR[]).map(walk);
    return rec as unknown as StepIR;
  }) });
  const effect = walk(body.effect);
  return clear ? { ...body, effect } as AbilityBody : null;
}
