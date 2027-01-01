// "It connives", "that creature explores" (CR 608.2c): the creature the ability spoke of last, which
// the instructions between (draw, mill) do not change; before any it is what the event was about.
// The grammar writes the event's object ({ t: 'bound', name: 'it' }) for either.
import type { EffectIR, Ref, StepIR } from '../ir.js';
import { SAID_BEFORE } from '../ir.js';
import { fits, kindsOfRef } from './grammar/referents.js';
import type { AbilityBody } from './templates/table.js';

type Rec = Record<string, unknown>;
/** event: nothing else was spoken of. unknown: something that cannot be named again. */
type Said = Extract<Ref, { t: 'target' | 'self' }> | 'event' | 'unknown';

const isEffect = (x: unknown): x is EffectIR => typeof x === 'object' && x !== null && Array.isArray((x as Rec).steps);
const isEventsOwn = (r: unknown): boolean => typeof r === 'object' && r !== null && (r as Rec).t === 'bound' && (r as Rec).name === 'it';
/** Instructions with others inside that are of another moment, or say themselves whom they are about. */
const APART: ReadonlySet<string> = new Set(['delayed', 'eachOne']);
/** What they acted on is no longer there to do anything. */
const GONE: ReadonlySet<string> = new Set(['destroy', 'exile', 'sacrifice', 'returnToHand', 'move', 'shuffleInto', 'ownerTucks', 'counter']);

/** The creature spoken of last by these instructions. other: whether the event was about something else than the source. */
function lastSaid(before: readonly StepIR[], other: boolean): Said {
  for (const s of [...before].reverse()) {
    if (APART.has(s.op)) continue;
    if (s.op === 'token') return 'unknown';
    const rec = s as unknown as Rec;
    const inner = Object.values(rec).filter(isEffect);
    for (const e of inner.reverse()) {
      const said = lastSaid(e.steps, other);
      if (said !== 'event') return said;
    }
    const acted = (rec.what ?? rec.on ?? rec.to) as Ref | undefined;
    if (typeof acted !== 'object' || acted === null || typeof acted.t !== 'string') continue;
    if (acted.t === 'target') {
      const kinds = kindsOfRef(acted);
      if (kinds === undefined || fits('creature', kinds) === 'no') continue;
      return acted.req.max !== 1 || GONE.has(s.op) ? 'unknown' : acted;
    }
    if (acted.t === 'self') return other ? 'unknown' : { t: 'self' };
    if (acted.t === 'each' || acted.t === 'several' || acted.t === 'oneOf') return 'unknown';
  }
  return 'event';
}

/**
 * "At the beginning of your end step, put a blight counter on it": a step and an activation name nobody,
 * so "it" said first of all is the permanent that says so, and so is the "it" of the toll after it.
 */
function itselfFirst(body: AbilityBody): AbilityBody {
  // "Whenever a creature dealt damage by enchanted creature this turn dies, put a +1/+1 counter on that creature": the enchanted one; on the one that died no counter is put.
  if (body.kind === 'triggered' && body.when.damagedBy === 'attached' && body.when.ev === 'dies' && body.effect.steps[0]?.op === 'counters' && body.effect.steps[0].on.t === 'it' && body.effect.steps[0].on.noun === 'creature') {
    return { ...body, effect: { ...body.effect, steps: [{ ...body.effect.steps[0], on: { t: 'enchanted' } }, ...body.effect.steps.slice(1)] } };
  }
  if (body.kind !== 'activated' && !(body.kind === 'triggered' && body.when.ev === 'step')) return body;
  const [first, second, ...rest] = body.effect.steps;
  // ("At the beginning of enchanted creature's controller's upkeep, ... that creature": the one enchanted, settleThat.ts.)
  if (first?.op !== 'counters' || first.on.t !== 'it' || (body.kind === 'triggered' && body.when.player === 'attachedController' && first.on.noun !== undefined)) return body;
  const itself: Ref = { t: 'self' };
  const next = second?.op === 'blightToll' && second.on.t === 'it' ? { ...second, on: itself } : second;
  return { ...body, effect: { ...body.effect, steps: [{ ...first, on: itself }, ...(next ? [next] : []), ...rest] } };
}

/** "You may have it deal 2 damage to another creature you control": something else was chosen since it was spoken of. */
const DEALT_BY_IT = '"from":{"t":"bound","name":"it"}';

/** null: who is to connive or to deal the damage cannot be said, so the line is left to the players. */
export function settleSubject(said: AbilityBody): AbilityBody | null {
  const body = itselfFirst(said);
  const words = JSON.stringify(body);
  if (!words.includes('"op":"explore"') && !words.includes('"act":"connives"') && !words.includes(DEALT_BY_IT)) return body;
  let lost = false;
  const other = body.kind === 'triggered' && body.when.filter?.nameIsSelf !== true;
  const again = (r: Ref): Ref => (r.t === 'target' ? { ...r, i: SAID_BEFORE } : r);

  const explorer = (before: readonly StepIR[]): Ref => {
    const said = lastSaid(before, other);
    if (said === 'unknown' || before.length === 0) return { t: 'it' };
    if (said !== 'event') return again(said);
    return body.kind === 'triggered' ? { t: 'bound', name: 'it' } : { t: 'it' };
  };
  const conniver = (before: readonly StepIR[], as: Ref): Ref => {
    const said = lastSaid(before, other);
    if (said === 'event') return as;
    // Its controller draws and discards (CR 701.50a), and the instructions are yours.
    if (said === 'unknown' || (said.t === 'target' && said.req.filter?.controller !== 'you')) { lost = true; return as; }
    return again(said);
  };

  const dealer = (before: readonly StepIR[], as: Ref): Ref => {
    const said = lastSaid(before, other);
    if (said === 'unknown' || (said === 'event' && body.kind !== 'triggered')) lost = true;
    return said === 'unknown' || said === 'event' ? as : again(said);
  };

  const walk = (steps: readonly StepIR[], outer: readonly StepIR[]): StepIR[] => {
    const out: StepIR[] = [];
    let whom: Ref | null = null;   // of the connive being carried out: draw, discard, counters, acted
    steps.forEach((s, i) => {
      const last = steps[i + 3];
      if (s.op === 'draw' && last?.op === 'acted' && last.act === 'connives' && isEventsOwn(last.what)) whom = conniver([...outer, ...out], last.what);
      if (whom !== null && s.op === 'counters') { out.push({ ...s, on: whom }); return; }
      if (whom !== null && s.op === 'acted') { out.push({ ...s, what: whom }); whom = null; return; }
      if (s.op === 'explore' && isEventsOwn(s.what)) { out.push({ ...s, what: explorer([...outer, ...out]) }); return; }
      if (s.op === 'damage' && s.from && isEventsOwn(s.from)) { out.push({ ...s, from: dealer([...outer, ...out], s.from) }); return; }
      const before = APART.has(s.op) ? [] : [...outer, ...out];
      const rec: Rec = { ...(s as unknown as Rec) };
      const done: StepIR[] = [];
      for (const [k, v] of Object.entries(rec)) if (isEffect(v)) { const now = walk(v.steps, [...before, ...done]); rec[k] = { ...v, steps: now }; if (k === 'body') done.push(...now); }
      out.push(rec as unknown as StepIR);
    });
    return out;
  };
  if (!('effect' in body)) return JSON.parse(words.replace(/("op":"explore","what":)\{"t":"bound","name":"it"\}/g, '$1{"t":"it"}')) as AbilityBody;
  const effect: EffectIR = { ...body.effect, steps: walk(body.effect.steps, []) };
  return lost ? null : { ...body, effect } as AbilityBody;
}
