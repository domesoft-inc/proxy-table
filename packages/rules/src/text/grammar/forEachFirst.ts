// "For each land you control, draw a card", "for each creature exiled this way, its controller draws a card":
// the number said before the instruction. It is the instruction once with that number.
import type { Quantity, Ref, ResultOf, StepIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lazy, lit, map, not, opt, punct, seq, word } from './kit.js';
import { filterPhrase, sortFilter } from './filter.js';
import { forEach } from './quantity.js';
import { forEachThisWay } from './thisWay.js';
import { goesOn } from './thirdPerson.js';

type Steps = StepIR[];
const DOES: readonly StepIR['op'][] = ['draw', 'gainLife', 'loseLife', 'counters', 'mill', 'damage', 'proliferate', 'token'];

/** The one instruction, done n times over; null when it is not one plain "a card", "1 life", "a counter". */
function times(steps: Steps, n: Quantity): StepIR | null {
  const s = steps.length === 1 ? steps[0] : undefined;
  if (!s || !DOES.includes(s.op) || !('n' in s) || s.n !== 1) return null;
  // "Put a +1/+1 counter on that creature": each of the things counted, which is not the same.
  // "~ deals 1 damage to that land's controller": to each of their controllers, which eachOne below says.
  if (s.op === 'damage' && JSON.stringify(s.to).includes('controllerOfIt')) return null;
  // (A counter on each of a group, so many times over, is so many counters on each.)
  // "For each flip you won, create a token that's a copy of that creature": what was counted are no objects, so it is still the one spoken of.
  if (s.op === 'token' && typeof n === 'object' && 'bound' in n && s.spec.copyOf?.t === 'it') return { ...s, n };
  const onAll = s.op === 'counters' && s.on.t === 'each' && !s.remove;
  if ((onAll ? /"t":"it"|"by":|"upTo"/ : /"t":"(?:it|each)"|"by":|"divide"|"upTo"|"max":(?!1\b)/).test(JSON.stringify(s))) return null;
  return { ...s, n } as StepIR;
}

const WAY_FIRST = lazy(() => seq(forEachThisWay, opt(punct(','))));
const COUNT_FIRST = lazy(() => seq(forEach, punct(','), not(lit('its controller'))));
/** clause: how one instruction is read (effect.ts). */
export const forEachFirst = (clause: P<Steps>): P<Steps> => (t, i, c) => {
  const way = WAY_FIRST(t, i, c);
  const lead = way ?? COUNT_FIRST(t, i, c);
  if (!lead) return null;
  const n = lead.v[0];
  const rest = clause(t, lead.i, c);
  if (!rest) return null;
  const one = times(rest.v, n);
  if (!one) return null;
  // ("Its controller creates a token" of each: effect.ts reads it for each player, or the loop does it for each of them.)
  if (one.op === 'token' && one.under === 'controllerOfIt') return null;
  const whose = 'who' in one ? one.who : undefined;
  if (whose === 'controllerOfIt') {
    // "... its controller draws a card and loses 1 life": both for each of them, so it is not read here.
    if (goesOn(t, rest.i, c)) return null;
    // "Its controller draws a card": each player as many as were theirs (CR 608.2h).
    if (!way || typeof n !== 'object' || !('result' in n) || n.filter?.controller !== undefined) return null;
    return { v: [{ op: 'eachDoes', who: 'eachPlayer', body: { steps: [{ ...one, who: 'thatPlayer', n: { ...n, filter: { ...(n.filter ?? {}), controller: 'thatPlayer' } } } as StepIR] } }], i: rest.i };
  }
  return whose === undefined || whose === 'you' || whose === 'eachOpponent' || whose === 'eachPlayer' ? { v: [one], i: rest.i } : null;
};

const OBJECTS: readonly string[] = ['destroyed', 'sacrificed', 'died', 'exiled', 'returned', 'tapped', 'untapped', 'milled', 'discarded'];
/** "For each of those tokens, ...", "for each land destroyed this way, ...", "for each attacking creature, ...": what is done once for each, of which the words after it speak (StepIR eachOne, CR 608.2c). */
export const forEachDo: P<Ref> = alt<P<Ref>[]>(
  map(seq(lit('for each of'), alt(word('them'), lit('those (creatures|tokens|permanents|cards|lands|artifacts)')), punct(',')), (): Ref => ({ t: 'it' })),
  map(seq(forEachThisWay, punct(',')), ([q]): Ref | null => (typeof q === 'object' && 'result' in q && OBJECTS.includes(q.result) && Object.keys(q).every((k) => k === 'result' || k === 'filter') && q.filter?.controller === undefined
    ? { t: 'result', of: q.result as ResultOf, ...(q.filter ? { only: q.filter } : {}) } : null)),
  map(seq(lit('for each'), filterPhrase, punct(',')), ([, f]): Ref | null => (f.plural || (f.f.zone ?? 'battlefield') !== 'battlefield' || !f.f.types ? null : { t: 'each', filter: sortFilter(f.f) })),
);
/** Whether what is done speaks of the one thing it is done for, and of nothing the loop would change: a player told to draw or discard as "you" would be that thing's controller (effects/inTurn.ts). */
export const ofEachOne = (steps: Steps): boolean => {
  const said = JSON.stringify(steps);
  return /"t":"it"|OfIt"/.test(said) && !said.includes('"op":"manual"') && !said.includes('"t":"target"') && !steps.some((s) => (s.op === 'draw' || s.op === 'discard') && s.who === 'you');
};
