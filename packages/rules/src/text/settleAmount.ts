// "Draw that many cards": "that many" must be a number the engine has when the instruction is
// carried out. It has one from the trigger event (damage dealt, life gained or lost, counters put,
// the creatures of "one or more ... attack": triggers.ts binds 'amount') or from a die rolled or a
// number chosen earlier in the same effect (effects/chance.ts). Anywhere else the words are not
// read, and the line is left to the players.
import { countsMoved } from '../ir.js';
import type { EffectIR, Quantity, StepIR, TriggerIR } from '../ir.js';
import { ownWords } from './settleCast.js';
import type { AbilityBody } from './templates/table.js';

/** Trigger events whose facts carry an amount. */
export function carriesAmount(w: TriggerIR): boolean {
  return ['dealsDamage', 'dealtDamage', 'gainsLife', 'losesLife', 'countersPut', 'counterRemoved', 'getsCounters', 'paysLife', 'prevented', 'dealtExcess', 'discovers', 'manaResolves'].includes(w.ev) || (w.ev === 'attacks' && w.oneOrMore === true) || w.aimed === true
    // "Whenever you roll a 1 or 2, put that many +1/+1 counters on ~": the result (CR 706.2).
    || (w.ev === 'rolls' && !w.oneOrMore)
    // "A spell with mana value equal to the number of doom counters on ~": the number both are (triggers.ts).
    || (w.ev === 'cast' && w.filter?.manaValueVs?.cmp === '=')
    // "A noncreature spell with one or more blue mana symbols in its mana cost": how many of them it has (triggers.ts).
    || (w.ev === 'cast' && w.filter?.trait?.symbol !== undefined);
}

/** A delayed trigger's own event (CR 603.7): the same. */
const laterCarries = (w: TriggerIR): boolean => [w, ...(w.or ?? [])].every(carriesAmount);

const INNER = ['body', 'ifYouDo', 'whenYouDo', 'ifYouDont', 'win', 'lose', 'then', 'otherwise'] as const;

/** Parts of an instruction with instructions, or whole abilities, of their own: judged as they are. */
const OTHERS: ReadonlySet<string> = new Set([...INNER, 'modes', 'abilities', 'ability', 'spec', 'whenSpent', 'except']);

/**
 * Whether these steps use "that many" in any way before one of them, at their own level, has rolled a die or had a number chosen.
 * Not in an ability they hand to something else (CR 113.3): that one is read on its own, with its own event.
 */
function usesBeforeMaking(steps: readonly StepIR[]): boolean {
  for (const s of steps) {
    if (s.op === 'roll' || s.op === 'chooseValue') return false;
    if (ownWords(s).includes('"bound":"amount"')) return true;
  }
  return false;
}

/** "If one or more creatures died this turn, you gain that much life": the number the condition is about (CR 603.4). */
export function amountOfCondition<B extends AbilityBody>(body: B): B {
  if (body.kind !== 'triggered' || carriesAmount(body.when) || body.when.or) return body;
  // "Whenever a creature you control with one or more counters on it dies, exile that many cards": the counters it had (CR 603.10a).
  const kind = body.when.ev === 'dies' && !body.when.oneOrMore ? body.when.filter?.counters?.kind : undefined;
  const [first, ...later] = body.effect.steps;
  if (kind !== undefined && first && usesBeforeMaking([first]) && !/"op":"(delayed|may)"|"abilities"/.test(JSON.stringify(first)) && !JSON.stringify(later).includes('"bound":"amount"')) {
    const had = JSON.stringify({ countersOn: { t: 'it' }, kind } satisfies Quantity);
    return { ...body, effect: { ...body.effect, steps: [JSON.parse(JSON.stringify(first).replaceAll('{"bound":"amount"}', had)) as StepIR, ...later] } };
  }
  const asked = body.ifCond;
  if (asked?.c !== 'happened' || asked.n !== undefined || asked.who === 'opponent' || (asked.what !== 'creatureDied' && asked.what !== 'lifeGained')) return body;
  if (!usesBeforeMaking(body.effect.steps) || /"op":"delayed"|"abilities"/.test(JSON.stringify(body.effect))) return body;
  const number = JSON.stringify({ happened: asked.what, who: asked.who } satisfies Quantity);
  return { ...body, effect: JSON.parse(JSON.stringify(body.effect).replaceAll('{"bound":"amount"}', number)) as EffectIR };
}

/**
 * "You may discard any number of cards. If you do, draw that many cards and add that much {R}": one number, of what was done just
 * before, in both; never the damage that set the ability off (CR 608.2c).
 */
function sameNumber(value: unknown): void {
  if (typeof value !== 'object' || value === null) return;
  const steps = (value as { steps?: unknown }).steps;
  if (Array.isArray(steps)) {
    let last: Quantity | null = null;
    for (const s of steps as { n?: Quantity }[]) {
      if (typeof s.n !== 'object') continue;
      if ('result' in s.n) last = s.n;
      else if (last !== null && 'bound' in s.n && s.n.bound === 'amount') s.n = last;
    }
  }
  for (const v of Object.values(value)) sameNumber(v);
}

/** An ability with sameNumber told of it. */
export function oneNumber<B extends AbilityBody>(body: B): B {
  if (body.kind !== 'spell' && body.kind !== 'activated' && body.kind !== 'triggered') return body;
  const words = JSON.stringify(body.effect);
  if (!words.includes('"bound":"amount"') || !words.includes('"result":')) return body;
  const effect = JSON.parse(words) as EffectIR;
  sameNumber(effect);
  return { ...body, effect };
}

/** null when a "draw that many" of this ability has no number to stand on. */
export function settleAmount(body: AbilityBody): AbilityBody | null {
  if (body.kind !== 'spell' && body.kind !== 'activated' && body.kind !== 'triggered') return body;
  if (!JSON.stringify(body.effect).includes('"bound":"amount"')) return body;
  const fromEvent = body.kind === 'triggered' && [body.when, ...(body.when.or ?? [])].every((w) => carriesAmount(w) || countsMoved(w));
  let ok = true;
  /** Returns whether a number has been made by the end of these steps. */
  const visit = (steps: readonly StepIR[], had: boolean): boolean => {
    let have = had;
    for (const s of steps) {
      // "Draw that many", "that much damage", "up to that many target creatures", "with mana value less than or equal to that damage": in its own words anywhere.
      if (!have && ownWords(Object.fromEntries(Object.entries(s).filter(([k]) => !OTHERS.has(k)))).includes('"bound":"amount"')) ok = false;
      if (s.op === 'roll' || s.op === 'chooseValue') have = true;
      // A delayed trigger has its own event (CR 603.7): "that many" in it is that event's number or none.
      if (s.op === 'delayed') {
        // Without one, its body may still make its own before the words: a die rolled, a number chosen.
        if (!laterCarries(s.when) && s.tally === undefined && usesBeforeMaking(s.body.steps)) ok = false;
        visit(s.body.steps, laterCarries(s.when) || s.tally !== undefined);
        continue;
      }
      const rec = s as unknown as Record<string, unknown>;
      // A reflexive "when you do" keeps the number the effect had (CR 603.12; effects/flow.ts hands it on).
      // "You may roll a d6. If you do, draw that many cards": what the player chose to do is done first
      // (effects/choices.ts), so its number is there for "if you do" and for "when you do"; never for "if you don't".
      let done = have;
      // "If excess damage is dealt this way, create that many ...": the condition has the number (grammar/thisWay.ts puts it in later).
      const asks = s.op === 'if' && s.cond.c === 'compare' && typeof s.cond.a === 'object' && 'result' in s.cond.a;
      for (const key of INNER) {
        const inner = rec[key] as EffectIR | undefined;
        if (!inner) continue;
        const after = visit(inner.steps, (key === 'ifYouDo' || key === 'whenYouDo') && s.op === 'may' ? done || (key === 'whenYouDo' && s.tally !== undefined) : asks && key === 'then' ? true : have);
        if (key === 'body') done = after;
      }
      if (s.op === 'modal') for (const m of s.modes) visit(m.steps, have);
    }
    return have;
  };
  visit(body.effect.steps, fromEvent);
  return ok ? body : null;
}
