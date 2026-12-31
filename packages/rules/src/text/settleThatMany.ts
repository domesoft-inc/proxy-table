// "Exile all creatures you control, then draw that many cards" (CR 608.2c): where neither the ability's
// event nor a number made earlier in the effect says how many, "that many" is how many objects the
// instruction right before it really acted on. Only after an instruction that acts on a whole group
// ("all creatures"), and only at the same level of the same effect; settleAmount.ts leaves the rest by hand.
import type { EffectIR, Quantity, Ref, ResultOf, StepIR } from '../ir.js';
import { carriesAmount } from './settleAmount.js';
import { ownWords } from './settleCast.js';
import type { AbilityBody } from './templates/table.js';

const DONE: Partial<Record<StepIR['op'], ResultOf>> = { exile: 'exiled', destroy: 'destroyed', sacrifice: 'sacrificed', returnToHand: 'returned' };
const MANY = '{"bound":"amount"}';

/**
 * "Create X Soldier creature tokens. If X is 5 or more, destroy all other creatures": said by an instant
 * or sorcery, which is no creature itself, "other" is other than what was just spoken of: tokens just
 * created, a creature chosen, targeted or given something, a whole group (CR 608.2c).
 */
export function settleOtherThanTokens(body: AbilityBody): AbilityBody | null {
  if (body.kind === 'spell' && countsOthers(body.effect.steps)) return null;
  if (body.kind === 'spell') return { ...body, effect: { steps: othersOf(body.effect.steps, false).map(besidesSacrificed) } };
  // An ability of a permanent: only after a choice, which "other" then leaves out ("Choose up to three Elves. You may exile all other creatures"), or of
  // tokens after one that was just created ("Create a token ... Then exile all other Spirit tokens you control").
  return body.kind === 'keyword' || !('effect' in body) || !body.effect.steps.some((s) => isChoice(s) || s.op === 'token') ? body : { ...body, effect: { ...body.effect, steps: othersOf(body.effect.steps, false, true) } };
}

/** What an instruction acts on, where that is said of permanents: what "other" may leave out in the next one. */
const actsOn = (s: StepIR): Ref | undefined => ('what' in s ? s.what as Ref : s.op === 'counters' ? s.on : s.op === 'damage' ? s.to : undefined);
/** What was named before is what "other" leaves out: "target creature gets +2/+1. Each other creature you control gets +1/+1", "Zombies you control get +2/+1. Other creatures you control get +1/+1". */
const names = (s: StepIR | undefined, before: boolean): boolean => {
  if (s === undefined) return before;
  if (s.op === 'token' || isChoice(s)) return true;
  const r = actsOn(s);
  return r !== undefined && (r.t === 'each' || (r.t === 'target' && r.req.what === 'object') || (r.t === 'it' && before));
};
/**
 * "Attacking creatures you control get +1/+0 for each other attacking creature", "Destroy target creature. If another creature died this
 * turn, draw a card": other than each of them, or than the target, which a count made by a spell cannot leave out. Left to the players.
 */
function countsOthers(v: unknown): boolean {
  if (typeof v !== 'object' || v === null) return false;
  const o = v as Record<string, unknown>;
  // An ability it gives counts for what has the ability.
  if ('abilities' in o) return false;
  const f = (o.count ?? (o.turned !== undefined ? o.filter : undefined)) as { other?: true; notRef?: unknown } | undefined;
  return (f?.other === true && f.notRef === undefined) || Object.values(o).some(countsOthers);
}
/** "You may sacrifice an Elf. If you do, return all other Elf cards from your graveyard to the battlefield": other than the one just sacrificed (CR 608.2c). */
function besidesSacrificed(s: StepIR): StepIR {
  if (s.op !== 'may' || !s.ifYouDo || !s.body.steps.some((x) => x.op === 'playerSacrifices')) return s;
  return { ...s, ifYouDo: { ...s.ifYouDo, steps: s.ifYouDo.steps.map((x) => {
    const r = actsOn(x);
    if (r?.t !== 'each' || r.filter.other !== true || r.filter.zone !== 'graveyard' || !('what' in x)) return x;
    const { other: _other, ...rest } = r.filter;
    return { ...x, what: { ...r, filter: { ...rest, notRef: { t: 'result', of: 'sacrificed' } } } } as StepIR;
  }) } };
}
const isChoice = (s: StepIR): boolean => s.op === 'chooses' || (s.op === 'eachDoes' && s.body.steps.some(isChoice));
function othersOf(steps: readonly StepIR[], named: boolean, choices = false): StepIR[] {
  let before = named;
  return steps.map((s, at) => {
    const r = actsOn(s);
    let out = s;
    if ((before || (choices && r?.t === 'each' && r.filter.token === true && steps[at - 1]?.op === 'token')) && r?.t === 'each' && r.filter.other === true && r.filter.notRef === undefined && (r.filter.zone ?? 'battlefield') === 'battlefield') {
      const { other: _other, ...rest } = r.filter;
      const now: Ref = { ...r, filter: { ...rest, notRef: { t: 'it' } } };
      out = { ...s, ['what' in s ? 'what' : s.op === 'counters' ? 'on' : 'to']: now } as StepIR;
    } else if (s.op === 'if') out = { ...s, then: { steps: othersOf(s.then.steps, before, choices) }, ...(s.otherwise ? { otherwise: { steps: othersOf(s.otherwise.steps, before, choices) } } : {}) };
    else if (s.op === 'may' && before) out = { ...s, body: { ...s.body, steps: othersOf(s.body.steps, before, choices) } };
    before = choices ? isChoice(s) : names(s, before);
    return out;
  });
}

/**
 * "Whenever you cast a spell, if this artifact has fewer than three charge counters on it, put a charge
 * counter on it": the last thing spoken of is this permanent, not what the event was about, where the
 * condition counts the same counters on it (CR 608.2c). "That creature" is still the event's.
 */
function countersOnSelf(body: AbilityBody): AbilityBody {
  if (body.kind !== 'triggered' || body.ifCond === undefined) return body;
  const asked = JSON.stringify(body.ifCond);
  const own = (s: StepIR): StepIR => (s.op === 'may' ? { ...s, body: { ...s.body, steps: s.body.steps.map(own) } }
    : s.op === 'counters' && ((s.on.t === 'it' && s.on.noun === undefined) || (s.on.t === 'bound' && s.on.name === 'it')) && asked.includes('"countersOn":' + JSON.stringify({ t: 'self' }) + ',"kind":' + JSON.stringify(s.kind)) ? { ...s, on: { t: 'self' } } : s);
  const [first, ...rest] = body.effect.steps;
  return first === undefined ? body : { ...body, effect: { ...body.effect, steps: [own(first), ...rest] } };
}

/** "{2}: ~ gets +X/+X until end of turn, where X is its power": with nothing spoken of before it, "its" is this creature's (CR 608.2h). */
function ownStat(body: AbilityBody): AbilityBody {
  const [first, ...rest] = body.kind === 'activated' ? body.effect.steps : [];
  if (body.kind !== 'activated' || first?.op !== 'pump' || first.what.t !== 'self') return body;
  const own = (q: Quantity): Quantity => JSON.parse(JSON.stringify(q).split('"of":{"t":"it"}').join('"of":{"t":"self"}')) as Quantity;
  return { ...body, effect: { ...body.effect, steps: [{ ...first, p: own(first.p), t: own(first.t) }, ...rest] } };
}

export function settleThatMany(read: AbilityBody): AbilityBody {
  const body = ownStat(countersOnSelf(read));
  if (!('effect' in body) || !JSON.stringify(body.effect).includes(MANY)) return body;
  // "... is put into a graveyard, if it had one or more counters on it, you may put that number of ...": the counters it had (CR 603.10a).
  if (body.kind === 'triggered' && body.ifCond?.c === 'compare' && typeof body.ifCond.a === 'object' && 'countersOn' in body.ifCond.a && body.ifCond.a.countersOn.t === 'it' && body.when.ev !== 'countersPut') {
    // Of what the event was about, whatever the instructions have spoken of since (a token just created).
    const had = { ...body.ifCond.a, countersOn: { t: 'bound', name: body.when.ev === 'dies' || body.when.ev === 'leaves' ? 'itLki' : 'it' } };
    return { ...body, effect: JSON.parse(JSON.stringify(body.effect).split(MANY).join(JSON.stringify(had))) as EffectIR };
  }
  if (body.kind === 'triggered' && [body.when, ...(body.when.or ?? [])].some(carriesAmount)) return body;
  // "if ... you control a prime number of lands, ... put that many +1/+1 counters on it": as many as there are of what the condition counted.
  const prime = body.kind === 'triggered' ? (body.ifCond?.c === 'all' ? body.ifCond.conds : [body.ifCond]).find((c) => c?.c === 'prime') : undefined;
  if (prime?.c === 'prime') return { ...body, effect: JSON.parse(JSON.stringify(body.effect).split(MANY).join(JSON.stringify(prime.of))) as EffectIR } as AbilityBody;
  const fix = (e: EffectIR): EffectIR => {
    let made = false;
    return { steps: e.steps.map((s, i): StepIR => {
      if (s.op === 'roll' || s.op === 'chooseValue') made = made || s.op === 'roll' || s.of === 'number';
      const before = e.steps[i - 1];
      const of = before ? DONE[before.op] : undefined;
      // "Sacrifice any number of lands. Search your library for up to that many land cards": as many as you chose to.
      if (!made && s.op === 'search' && before?.op === 'sacrifice' && before.what.t === 'it' && e.steps[i - 2]?.op === 'chooses' && ownWords(s).includes(MANY)) return JSON.parse(JSON.stringify(s).split(MANY).join(JSON.stringify({ result: 'sacrificed' }))) as StepIR;
      if (made || !before || of === undefined || !('what' in before) || (before.what as { t: string }).t !== 'each' || !ownWords(s).includes(MANY)) return s;
      // "At the beginning of the next end step, ... that many": a step of the turn has no number of its own; how many it was is handed on to it (CR 603.7c).
      if (s.op === 'delayed' && s.when.ev === 'step' && !s.when.or && s.watch === undefined) return { ...s, tally: of };
      if (s.op !== 'draw' && s.op !== 'revealUntil' && s.op !== 'gainLife' && s.op !== 'token' && s.op !== 'search') return s;
      return JSON.parse(JSON.stringify(s).split(MANY).join(JSON.stringify({ result: of }))) as StepIR;
    }) };
  };
  return { ...body, effect: fix(body.effect) } as AbilityBody;
}
