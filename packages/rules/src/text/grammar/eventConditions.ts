// The intervening "if" of a triggered ability about what its event was about (CR 603.4): "if it had
// a -1/-1 counter on it", "if its toughness was less than 1", "if that player controls more lands
// than you". compile.ts lists them after the conditions that stand anywhere. What left the
// battlefield is looked at as it last was there (CR 603.10a, 608.2h; triggers.ts itOf).
import type { Comparison, ConditionIR, ObjectFilter, Quantity, Ref, TriggerIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lazy, lit, map, number, opt, punct, seq, tok, word } from './kit.js';
import { filterPhrase, sortFilter } from './filter.js';
import { countedOnIt } from './condition.js';
import { anyCounterOnIt } from './conditionMore.js';
import { sourceAsIt } from './conditionFacts.js';
import { eventFacts } from './conditionBoard.js';
import { quantityPhrase } from './quantity.js';
import { statWord } from './turnFacts.js';

const IT: Ref = { t: 'it' };
const SELF: Ref = { t: 'self' };

/** Who the event was about, as a pronoun or "that creature". */
const it = alt(word('it'), lit('that (creature|permanent|artifact|land|spell|card|token)'));
const notA = alt(seq(alt(word("it's", "it isn't", "isn't"), lit('it is')), opt(word('not'))), seq(it, word("isn't", "wasn't")));

const kindOf: P<string> = tok((tk) => (tk.k === 'pt' ? tk.p + '/' + tk.t : tk.k === 'word' && !['counter', 'counters', 'a', 'an', 'no'].includes(tk.w) && tk.n === undefined ? tk.w : null));
const howMany: P<[Comparison, number]> = alt<P<[Comparison, number]>[]>(
  map(word('a', 'an'), () => ['>=', 1]),
  map(seq(number, lit('or more')), ([n]) => ['>=', n]),
  map(seq(number, lit('or fewer')), ([n]) => ['<=', n]),
  map(word('no'), () => ['<=', 0]),
);

const itsNumber: P<Comparison> = alt<P<Comparison>[]>(
  map(lit('less than or equal to'), () => '<=' as const), map(lit('greater than or equal to'), () => '>=' as const),
  map(alt(lit('less than'), lit('lower than')), () => '<' as const), map(lit('greater than'), () => '>' as const),
);
const orBeyond: P<Comparison> = alt(map(alt(lit('or less'), lit('or fewer')), () => '<=' as const), map(alt(lit('or greater'), lit('or more')), () => '>=' as const));
const stat = (s: 'power' | 'toughness' | 'manaValue', of: Ref): Quantity => ({ stat: s, of });

const more: P<'>' | '<'> = alt(map(word('more'), () => '>' as const), map(word('fewer', 'less'), () => '<' as const));
const plain = (f: ObjectFilter): ObjectFilter | null => (f.controller !== undefined || (f.zone !== undefined && f.zone !== 'battlefield') ? null : sortFilter((({ zone: _z, ...rest }) => rest)(f)));
const ofThatPlayer = (cond: ConditionIR): ConditionIR => ({ c: 'forPlayer', who: 'thatPlayer', cond });

const about: P<ConditionIR> = alt<P<ConditionIR>[]>(
  map(alt(lit('~ is on the battlefield'), lit("it's on the battlefield")), (): ConditionIR => ({ c: 'where', is: 'battlefield' })),
  anyCounterOnIt,
  lazy(() => countedOnIt),
  map(seq(it, word('has', 'had'), howMany, kindOf, word('counter', 'counters'), lit('on it')), ([, , [cmp, b], kind]) => ({ c: 'compare', a: { countersOn: IT, kind }, cmp, b })),
  map(seq(word('its'), statWord, word('is', 'was'), itsNumber, alt(number, lazy(() => quantityPhrase))), ([, s, , cmp, b]) => ({ c: 'compare', a: stat(s, IT), cmp, b })),
  map(seq(word('its'), statWord, word('is', 'was'), number, orBeyond), ([, s, , b, cmp]) => ({ c: 'compare', a: stat(s, IT), cmp, b })),
  // "if it has greater power than ~": both as they are now.
  map(seq(it, word('has', 'had'), alt(map(word('greater'), () => '>' as const), map(word('less', 'lesser'), () => '<' as const)), statWord, lit('than ~')), ([, , cmp, s]) => ({ c: 'compare', a: stat(s, IT), cmp, b: stat(s, SELF) })),
  map(seq(lit('~ dealt damage to'), it, lit('this turn')), () => ({ c: 'turnFact', fact: { k: 'damagedIt', by: SELF, what: IT } })),
  map(seq(notA, word('a', 'an'), filterPhrase), ([no, , f]) => {
    const what = f.plural ? null : plain(f.f);
    return what && /not|n't/.test(JSON.stringify(no)) ? { c: 'not', cond: { c: 'is', what: IT, filter: what } } : null;
  }),
  map(seq(lit('that player controls'), more, filterPhrase, lit('than you'), opt(word('do'))), ([, cmp, f]) => {
    const what = f.plural ? plain(f.f) : null;
    return what && ofThatPlayer({ c: 'compare', a: { count: sortFilter({ ...what, controller: 'thatPlayer' }) }, cmp, b: { count: sortFilter({ ...what, controller: 'you' }) } });
  }),
  map(seq(lit('that player has'), more, lit('life than you'), opt(word('do'))), ([, cmp]) => ofThatPlayer({ c: 'compare', a: { lifeOf: 'thatPlayer' }, cmp, b: { lifeOf: 'you' } })),
  map(alt(lit("it isn't that player's turn"), lit("it's not that player's turn"), lit("it is not that player's turn")), () => ({ c: 'not', cond: ofThatPlayer({ c: 'theirTurn' }) })),
  map(alt(lit("it's that player's turn"), lit("it is that player's turn")), () => ofThatPlayer({ c: 'theirTurn' })),
  // "Whenever a creature attacks one of your opponents, if that player is the monarch" (CR 726.1): the player attacked.
  map(lit('that player is the monarch'), () => ({ c: 'forPlayer', who: 'defendingPlayer', cond: { c: 'playerIs', as: 'monarch' } })),
  map(seq(lit('it was kicked'), alt(map(word('twice'), () => 2), map(seq(number, word('times')), ([n]) => n))), ([, n]) => ({ c: 'compare' as const, a: { bound: 'timesPaid' }, cmp: '>=' as const, b: n })),
  map(alt(lit('it was kicked'), lit('it was kicked with its kicker')), () => ({ c: 'kicked' })),
  lazy(() => eventFacts), lazy(() => sourceAsIt),
);

/** "if <what the event was about ...>". */
export const eventIf: P<ConditionIR> = map(seq(word('if'), about), ([, c]) => c);

/** "If one or more of them entered from a graveyard or was cast from a graveyard", "if two or more of those creatures are attacking you ...": which of them count for a "one or more" event, as parts of the event itself. */
export const groupIf: P<Partial<TriggerIR>> = map(seq(word('if'), alt<P<Partial<TriggerIR>>[]>(
  map(lit('one or more of them entered from a graveyard or was cast from a graveyard'), () => ({ ev: 'enters', from: ['graveyard'], orCast: true })),
  map(lit('they entered or were cast from a graveyard'), () => ({ ev: 'enters', from: ['graveyard'], orCast: true })),
  map(lit('one or more of them entered from exile or was cast from exile'), () => ({ ev: 'enters', from: ['exile'], orCast: true })),
  map(seq(number, lit('or more of those creatures are attacking you and'), punct('/'), lit('or planeswalkers you control')), ([n]) => ({ ev: 'attacks', defender: 'youOrYours', attackers: ['>=', n], recheck: true })),
)), ([, w]) => w);
/** The event with those parts, or null when it is no such event or says something of the kind already. */
export function narrowed(when: TriggerIR, by: Partial<TriggerIR>): TriggerIR | null {
  if (when.ev !== by.ev || !when.oneOrMore || when.or || when.from || when.defender || when.attackers) return null;
  return { ...when, ...by };
}

/** Events with one object that "it" is, and those that say which player "that player" is. */
const HAS_IT: readonly string[] = ['enters', 'dies', 'leaves', 'attacks', 'blocks', 'becomesBlocked', 'cast', 'copies', 'tapped', 'untapped', 'sacrificed', 'discards', 'exiled', 'createsToken', 'turnedFaceUp', 'dealtDamage'];
const HAS_PLAYER: readonly string[] = ['cast', 'getsCounters', 'draws', 'gainsLife', 'losesLife', 'step', 'discards', 'sacrificed', 'playsLand'];

/** Whether a trigger's event says what the condition asks about; if not, the words are left unread. */
export function eventAnswers(when: TriggerIR, cond: ConditionIR): boolean {
  const said = JSON.stringify(cond);
  return [when, ...(when.or ?? [])].every((w) => {
    // "It's on the battlefield" is said of the source, so of no other thing the event is about.
    if (said.includes('"is":"battlefield"') || said.includes('"is":"cameUnder"') || said.includes('"dealtEver"')) return w.ev === 'step' || w.filter?.nameIsSelf === true;
    // "Kicked" is said of the source itself, as it enters (CR 702.33e); so is an additional cost that was paid.
    if ((said.includes('"kicked"') || said.includes('"extraPaid"')) && !(w.ev === 'enters' && w.filter?.nameIsSelf === true)) return false;
    if (said.includes('"of":"source"')) return w.ev === 'enters' && w.filter?.nameIsSelf === true && !w.oneOrMore;
    if (said.includes('"castMana"') || said.includes('"of":"spell"')) return w.ev === 'cast' && !w.oneOrMore;
    if (said.includes('"youCast"') || said.includes('"cameFrom"')) return w.ev === 'enters' && !w.oneOrMore;
    if (said.includes('"playerIs"') || said.includes('"defendingPlayer"')) return w.ev === 'attacks' && !w.oneOrMore && (w.defender === 'player' || w.defender === 'notYou');
    if (said.includes('"who":"thatPlayer"')) return HAS_PLAYER.includes(w.ev) || (w.ev === 'enters' && w.filter?.controller === 'opponent');
    return !said.includes('"it"') || (HAS_IT.includes(w.ev) && !w.oneOrMore) 
      || (w.ev === 'dealsDamage' && !w.victim && !w.oneOrMore)   // What dealt it. (With a victim "it" may be either.)
      || w.ev === 'countersPut' || w.ev === 'counterRemoved';   // (Counters: always of one permanent.)
  });
}
