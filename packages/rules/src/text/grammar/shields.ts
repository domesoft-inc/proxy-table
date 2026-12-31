// Prevention shields that are used up (CR 615.7): "prevent the next 2 damage that would be dealt
// to you this turn", "... to target creature this turn", "... to you and/or permanents you control
// this turn", and what is said of them after: "When damage is prevented this way, ..." (CR 615.13).
// Also the attack wording such a shield is often found behind: "one or more creatures an opponent
// controls attack you". "This turn" must be said: a shield with no end is another thing.
import type { PlayerRef, Ref, StepIR, TriggerIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, map, number, opt, punct, seq, word } from './kit.js';
import { amount } from './quantity.js';
import { itRef, objectRef, target } from './target.js';
import { counterKind } from './counterWords.js';
import { tokenPhrase } from './token.js';

type Steps = StepIR[];
type Prevent = Extract<StepIR, { op: 'prevent' }>;
type Whom = Pick<Prevent, 'what' | 'player' | 'andPermanents'>;

const SELF: Ref = { t: 'self' };
const one = (p: PlayerRef): Whom => ({ player: p });

/** Whose damage the shield stops: a player, a player and their permanents, a target, the source itself. */
const whom: P<Whom> = alt<P<Whom>[]>(
  // ("and/or" is three tokens.)
  map(seq(word('you'), alt(seq(word('and'), punct('/'), word('or')), word('and'), word('or')), alt(lit('permanents you control'), lit('a permanent you control'))),
    (): Whom => ({ player: 'you', andPermanents: true })),
  map(target, (r): Whom => ({ what: r })),
  map(lit('target player'), () => one('targetPlayer')),
  map(lit('target opponent'), () => one('targetOpponent')),
  map(word('you'), () => one('you')),
  map(lit('~'), (): Whom => ({ what: SELF })),
  map(word('it'), (): Whom => ({ what: { t: 'it' } })),
);

const THIS_TURN = lit('this turn');
const head = seq(lit('prevent the'), word('next', 'first'), amount, opt(word('combat')), lit('damage that would be dealt'));

/** "Prevent the next 3 damage that would be dealt to any target this turn" (CR 615.7). */
export const preventNext: P<Steps> = alt<P<Steps>[]>(
  map(seq(head, word('to'), whom, THIS_TURN), ([[, , n, combat], , w]): Steps => [{ op: 'prevent', n, side: 'to', ...(combat ? { combat: true as const } : {}), ...w }]),
  map(seq(head, THIS_TURN, word('to'), whom), ([[, , n, combat], , , w]): Steps => [{ op: 'prevent', n, side: 'to', ...(combat ? { combat: true as const } : {}), ...w }]),
);

const THAT_MANY = seq(lit('put that many'), counterKind, lit('counters on'), alt(word('it'), lit('that creature')));
const ONE_EACH = seq(word('for'), word('each'), map(number, (n) => (n === 1 ? n : null)), lit('damage prevented this way'));
/** "... to that creature this turn, prevent that damage and put that many +1/+1 counters on it" and "For each 1 damage prevented this way, create a ... token" (CR 615.5). */
export const preventThen: P<Steps> = alt<P<Steps>[]>(
  map(seq(lit('if damage would be dealt to'), itRef, lit('this turn'), punct(','), lit('prevent that damage and'), THAT_MANY),
    ([, what, , , , [, kind]]): Steps => [{ op: 'prevent', what, side: 'to', after: { counters: kind } }]),
  map(seq(lit('prevent all'), opt(word('combat')), lit('damage that would be dealt to you this turn'), punct('.'), ONE_EACH, opt(punct(',')), lit('create'), tokenPhrase), ([, combat, , , , , , r]): Steps | null => {
    const { spec, n, ...rest } = r;
    return n !== 1 || Object.keys(rest).length > 0 || JSON.stringify(spec).includes('"t":') ? null : [{ op: 'prevent', player: 'you', side: 'to', ...(combat ? { combat: true as const } : {}), after: { tokens: spec } }];
  }),
  // "Until end of turn, all damage that would be dealt to you and creatures you control is dealt to that creature instead" (CR 614.9).
  map(seq(lit('until end of turn'), opt(punct(',')), lit('all damage that would be dealt to you and'), opt(word('other')), lit('creatures you control is dealt to'), objectRef, word('instead')),
    ([, , , , , to]): Steps | null => (to.t === 'target' || to.t === 'it' || to.t === 'self' ? [{ op: 'redirect', to }] : null)),
);

/** "When damage is prevented this way, ...": each time the shield of the sentence before prevents damage (CR 615.13, 603.7). */
export const whenPrevented: P<unknown> = seq(word('when', 'whenever'), lit('damage is prevented this way'), opt(punct(',')));

/** The delayed trigger for a shield just made, or null when the instruction before made none. */
export function shieldTrigger(last: StepIR | undefined, body: { steps: StepIR[] }): StepIR | null {
  if (!last || last.op !== 'prevent') return null;
  // One that stops everything says what it stopped only when marked so, and only over players.
  if (last.n === undefined) {
    if (!last.player || last.what || last.sources) return null;
    last.told = true;
  }
  return { op: 'delayed', when: { ev: 'prevented' }, body, watch: 'shield', dur: 'untilEOT' };
}

/** "one or more creatures an opponent controls attack you": once for each such attack on you (CR 508.1, 603.2c), as "an opponent attacks you". */
const attackYouWords: P<TriggerIR> = map(
  seq(lit('one or more creatures'), alt(lit('an opponent controls'), lit('your opponents control')), word('attack', 'attacks'), word('you')),
  (): TriggerIR => ({ ev: 'attacks', whose: 'opponent', oneOrMore: true, filter: { types: ['creature'], controller: 'opponent' }, defender: 'you' }),
);
const OF_THE_GROUP: ReadonlySet<string> = new Set(['it', 'its', "it's", 'itself', 'them', 'those', 'they']);
/**
 * Not read when the effect speaks of "them" or "it" with no target said before: that would be the
 * attackers, of which the engine knows one only (as triggerEvents.ts holds for every group event).
 */
export const attackYou: P<TriggerIR> = (t, i, c) => {
  const r = attackYouWords(t, i, c);
  if (!r) return null;
  let targeted = false;
  for (const tk of t.slice(r.i)) {
    if (tk.k !== 'word') continue;
    if (tk.w === 'target') targeted = true;
    else if (OF_THE_GROUP.has(tk.w) && !targeted) return null;
  }
  return r;
};
