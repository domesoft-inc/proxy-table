// "Exile all creatures you control, then draw that many cards" (CR 608.2c): where neither the ability's
// event nor a number made earlier in the effect says how many, "that many" is how many objects the
// instruction right before it really acted on. Only after an instruction that acts on a whole group
// ("all creatures"), and only at the same level of the same effect; settleAmount.ts leaves the rest by hand.
import type { EffectIR, Quantity, Ref, ResultOf, StepIR } from '../ir.js';
import { countsMoved } from '../ir.js';
import { carriesAmount } from './settleAmount.js';
import { saidByCostOrLoss } from './grammar/thisWay.js';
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
  const body = saidByCostOrLoss(ownStat(countersOnSelf(read)));
  if (!('effect' in body) || !JSON.stringify(body.effect).includes(MANY)) return body;
  // "... is put into a graveyard, if it had one or more counters on it, you may put that number of ...": the counters it had (CR 603.10a).
  if (body.kind === 'triggered' && body.ifCond?.c === 'compare' && typeof body.ifCond.a === 'object' && 'countersOn' in body.ifCond.a && body.ifCond.a.countersOn.t === 'it' && body.when.ev !== 'countersPut') {
    // Of what the event was about, whatever the instructions have spoken of since (a token just created).
    const had = { ...body.ifCond.a, countersOn: { t: 'bound', name: body.when.ev === 'dies' || body.when.ev === 'leaves' ? 'itLki' : 'it' } };
    return { ...body, effect: JSON.parse(JSON.stringify(body.effect).split(MANY).join(JSON.stringify(had))) as EffectIR };
  }
  if (body.kind === 'triggered' && [body.when, ...(body.when.or ?? [])].some((w) => carriesAmount(w) || countsMoved(w))) return body;
  // "If you sacrificed one or more permanents this turn, ~ deals that much damage": as many as the condition counted.
  const did = body.kind === 'triggered' ? body.ifCond : undefined;
  if (did?.c === 'happened' && did.n?.[0] === '>=' && did.n[1] === 1 && (did.who === 'you' || did.who === 'anyone')) return { ...body, effect: JSON.parse(JSON.stringify(body.effect).split(MANY).join(JSON.stringify({ happened: did.what, who: did.who }))) as EffectIR } as AbilityBody;
  // "if ... you control a prime number of lands, ... put that many +1/+1 counters on it": as many as there are of what the condition counted.
  const prime = body.kind === 'triggered' ? (body.ifCond?.c === 'all' ? body.ifCond.conds : [body.ifCond]).find((c) => c?.c === 'prime') : undefined;
  if (prime?.c === 'prime') return { ...body, effect: JSON.parse(JSON.stringify(body.effect).split(MANY).join(JSON.stringify(prime.of))) as EffectIR } as AbilityBody;
  // "Whenever you roll a 1 or 2, put that many +1/+1 counters on ~": the number rolled (CR 706.2).
  if (body.kind === 'triggered' && body.when.ev === 'rolls' && !body.when.or && !body.when.oneOrMore && !/"op":"(?:roll|chooseValue|delayed)"/.test(JSON.stringify(body.effect))) return { ...body, effect: JSON.parse(JSON.stringify(body.effect).split(MANY).join('{"bound":"rolled"}')) as EffectIR };
  const fix = (e: EffectIR): EffectIR => {
    let made = false;
    /** The number the instruction just before was carried out with, while the next ones still say "that many". */
    let kept: Quantity | null = null;
    const PLAIN = ['search', 'draw', 'gainLife', 'token', 'damage', 'counters', 'loseLife'];
    return { steps: e.steps.map((s, i): StepIR => {
      if (s.op === 'roll' || s.op === 'chooseValue') made = made || s.op === 'roll' || s.of === 'number';
      // Each mode by itself: its "that many" is of what that mode did, never of another one or of what came before the choice (CR 700.2).
      if (!made && s.op === 'modal') return { ...s, modes: s.modes.map((m) => ({ ...m, ...fromBefore(fix(m), null, false).e })) };
      // "You may discard any number of cards. If you do, draw that many cards"; "... Put that many +1/+1 counters on ~ and draw that many cards"; "remove all charge counters from ~ and create that many tokens".
      const last = e.steps[i - 1];
      const chosen = (x: StepIR | undefined): boolean => x?.op === 'discard' && x.upTo === true;
      if (!made && s.op === 'may' && s.body.steps.length === 1 && chosen(s.body.steps[0]) && s.ifYouDo && s.ifYouDo.steps.every((x) => PLAIN.includes(x.op))) return { ...s, ifYouDo: JSON.parse(JSON.stringify(s.ifYouDo).split(MANY).join(JSON.stringify({ result: 'discarded' }))) as EffectIR };
      kept = last?.op === 'may' && !last.ifYouDo && !last.ifYouDont && !last.whenYouDo && last.body.steps.length === 1 && chosen(last.body.steps[0]) ? { result: 'discarded' }
        : last?.op === 'counters' && last.remove === true && last.all === true ? { result: 'countersRemoved' } : chosen(last) ? { result: 'discarded' } : kept;
      if (!made && kept !== null) {
        if (PLAIN.includes(s.op) && ownWords(s).includes(MANY)) return JSON.parse(JSON.stringify(s).split(MANY).join(JSON.stringify(kept))) as StepIR;
        kept = null;
      }
      // "You may remove any number of counters from among creatures you control. If you do, put that many ...": as many as came off.
      if (!made && s.op === 'may' && s.body.steps.length === 1 && s.body.steps[0]?.op === 'takeCounters' && s.ifYouDo) return { ...s, ifYouDo: JSON.parse(JSON.stringify(s.ifYouDo).split(MANY).join(JSON.stringify({ result: 'countersRemoved' }))) as EffectIR };
      const before = e.steps[i - 1];
      const of = before?.op === 'move' && before.to === 'graveyard' ? 'buried' : before?.op === 'move' && before.to === 'battlefield' ? 'entered' : before ? DONE[before.op] : undefined;
      // "Sacrifice any number of lands. Search your library for up to that many land cards": as many as you chose to.
      if (!made && s.op === 'search' && before?.op === 'sacrifice' && before.what.t === 'it' && e.steps[i - 2]?.op === 'chooses' && ownWords(s).includes(MANY)) return JSON.parse(JSON.stringify(s).split(MANY).join(JSON.stringify({ result: 'sacrificed' }))) as StepIR;
      // "Discard any number of cards. Search your library for up to that many ...": as many as were discarded.
      if (!made && before?.op === 'discard' && before.upTo && ['search', 'draw', 'gainLife', 'token', 'damage', 'counters', 'loseLife'].includes(s.op) && ownWords(s).includes(MANY)) return JSON.parse(JSON.stringify(s).split(MANY).join(JSON.stringify({ result: 'discarded' }))) as StepIR;
      if (made || !before || of === undefined || !('what' in before) || ((before.what as { t: string }).t !== 'each' && (before.what as { t: string }).t !== 'linked' && !(before.what?.t === 'target' && before.what.req.max > 1)) || !ownWords(s).includes(MANY)) return s;
      // "At the beginning of the next end step, ... that many": a step of the turn has no number of its own; how many it was is handed on to it (CR 603.7c).
      if (s.op === 'delayed' && s.when.ev === 'step' && !s.when.or && s.watch === undefined) return { ...s, tally: of };
      if (s.op !== 'draw' && s.op !== 'revealUntil' && s.op !== 'gainLife' && s.op !== 'token' && s.op !== 'search' && s.op !== 'damage' && s.op !== 'loseLife') return s;
      return JSON.parse(JSON.stringify(s).split(MANY).join(JSON.stringify({ result: of }))) as StepIR;
    }) };
  };
  // "If eight or more mana was spent to cast that spell, ... that much damage": the mana spent (CR 601.2h).
  const spent = body.kind === 'triggered' && body.when.ev === 'cast' && !body.when.or && !body.when.oneOrMore;
  return { ...body, effect: fromBefore(fix(body.effect), null, spent).e } as AbilityBody;
}

const INNER = ['body', 'then', 'otherwise', 'ifYouDo', 'ifYouDont', 'whenYouDo'] as const;
const NESTED: ReadonlySet<string> = new Set([...INNER, 'win', 'lose', 'modes', 'abilities', 'cond']);
type Rec = Record<string, unknown>;

/** An amount that says the same once the instruction with it is over: not the size of a hand it changed, nor an amount it does not know itself; nobody says "that many" of a number they just wrote. */
const lasts = (n: unknown): n is Quantity => typeof n === 'object' && n !== null && !/"cards":|"bound":|"t":"target"/.test(JSON.stringify(n));

/**
 * "You gain that much life", "discard that many cards", "deals that much damage": the amount of the instruction right before, or of the
 * other branch of the same "if" (CR 608.2c). What was sacrificed or lost is counted as it really happened. last: that amount.
 */
function fromBefore(e: EffectIR, before: Quantity | null, spent: boolean): { e: EffectIR; last: Quantity | null } {
  let last = before;
  let made = false;
  const steps = e.steps.map((s, i): StepIR => {
    if (s.op === 'roll' || (s.op === 'chooseValue' && s.of === 'number')) made = true;
    if (made || s.op === 'delayed') { last = null; return s; }
    const put = (x: unknown): unknown => (typeof x !== 'object' || x === null ? x : JSON.stringify(x) === MANY && last !== null ? last : Array.isArray(x) ? x.map(put)
      : Object.fromEntries(Object.entries(x as Rec).map(([k, v]) => [k, NESTED.has(k) ? v : put(v)])));
    const out = put(s) as Rec;
    const cond = s.op === 'if' ? s.cond : undefined;
    const mana: Quantity | null = spent && cond?.c === 'compare' && JSON.stringify(cond.a) === '{"bound":"castMana"}' ? { bound: 'castMana' } : null;
    let inside: Quantity | null = null;
    for (const k of INNER) {
      const inner = out[k] as EffectIR | undefined;
      if (!inner?.steps) continue;
      const r = fromBefore(inner, k === 'then' && mana !== null ? mana : k === 'ifYouDo' || k === 'otherwise' ? inside ?? last : k === 'whenYouDo' ? null : last, spent && mana === null);
      out[k] = r.e;
      if (k === 'body' || k === 'then') inside = r.last;
    }
    const prev = e.steps[i - 1];
    if (s.op === 'sacrifice' && s.what.t === 'it' && prev?.op === 'chooses') last = { result: 'sacrificed' };
    // (Within one instruction after the condition, "sacrifice ~ and it deals that much damage", the mana is still what is meant.)
    else if (s.op === 'sacrifice' && s.what.t === 'self') { /* the same amount is still meant */ }
    else if (s.op === 'loseLife' && (s.who === 'targetPlayer' || s.who === 'targetOpponent' || s.who === 'you')) last = { result: 'lifeLost' };
    // (An amount read off a life total is another one once life was gained.)
    else if (s.op === 'gainLife' && s.who === 'you' && JSON.stringify(s.n).includes('"lifeOf":')) last = { result: 'lifeGained' };
    else if ((s.op === 'gainLife' || s.op === 'draw' || s.op === 'addMana') && lasts((out as { n?: unknown }).n)) last = (out as { n: Quantity }).n;
    else last = null;
    return out as unknown as StepIR;
  });
  return { e: { ...e, steps }, last };
}
