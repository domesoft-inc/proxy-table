// Trigger events that one to three cards print (CR 603.2): the first spell of a kind in a turn or out of a graveyard, a creature that
// blocks several, what is sacrificed or destroyed, damage to several creatures at once, cards exiled during your turn, a Saga's last
// chapter, abilities named by their keyword, two events said of one thing.
import type { Comparison, ObjectFilter, TriggerIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, map, number, opt, punct, seq, word } from './kit.js';
import { filterPhrase, sortFilter } from './filter.js';
import { attachedSubject, kindOf, subject, whoseWord } from './trigger.js';

const SELF: ObjectFilter = { nameIsSelf: true };
const FIRST: [Comparison, number] = ['=', 1];
const one = alt(attachedSubject, map(subject, (f) => ({ filter: f })));
/** Kinds of spell, without the stack they are on: "noncreature spell". */
const spell = (f: { f: ObjectFilter; plural?: boolean }): ObjectFilter | null => {
  if (f.plural || (f.f.zone !== undefined && f.f.zone !== 'stack') || f.f.controller !== undefined) return null;
  const { zone: _z, ...kind } = f.f;
  return Object.keys(kind).length > 0 ? sortFilter(kind) : null;
};
const permanents = (f: { f: ObjectFilter; plural?: boolean }): ObjectFilter | null => (f.plural && (f.f.zone === undefined || f.f.zone === 'battlefield') ? kindOf(f.f) : null);

const spells: P<TriggerIR> = alt<P<TriggerIR>[]>(
  // "The first noncreature spell of a turn is cast": whoever casts it.
  map(seq(lit('the first'), filterPhrase, lit('of a turn is cast')), ([, f]) => { const kind = spell(f); return kind && { ev: 'cast' as const, whose: 'each' as const, filter: kind, more: { time: FIRST } }; }),
  // (The words of the graveyard are read with those of the spell.)
  map(seq(lit('you cast your first'), filterPhrase, lit('each turn')), ([, f]) => {
    if (f.f.zone !== 'graveyard' || f.f.controller !== 'you') return null;
    const { zone: _z, controller: _c, ...rest } = f.f;
    const kind = spell({ f: rest, plural: f.plural });
    return kind && { ev: 'cast' as const, whose: 'your' as const, filter: kind, from: ['graveyard' as const], fromWhose: 'your' as const, more: { time: FIRST } };
  }),
);

const KEYWORD_ABILITY = { boast: 'boast', outlast: 'outlast', embalm: 'embalm' } as const;
/** CR 702.142, 702.107, 702.128, 702.129: by the word its card says it with. */
const named: P<TriggerIR> = alt<P<TriggerIR>[]>(
  map(seq(whoseWord, lit('(activate|activates) a boast ability')), ([w]) => ({ ev: 'activates' as const, whose: w, activated: KEYWORD_ABILITY.boast })),
  map(seq(whoseWord, lit('(activate|activates) an'), alt(lit('eternalize or embalm ability'), lit('embalm or eternalize ability'))), ([w]) => ({ ev: 'activates' as const, whose: w, activated: KEYWORD_ABILITY.embalm })),
  map(lit("you activate ~ 's outlast ability"), () => ({ ev: 'activates' as const, whose: 'your' as const, filter: SELF, activated: KEYWORD_ABILITY.outlast })),
);

const deeds: P<TriggerIR> = alt<P<TriggerIR>[]>(
  map(lit('players finish voting'), () => ({ ev: 'finishVoting' as const, whose: 'each' as const })),
  map(seq(one, word('blocks'), number, lit('or more creatures')), ([a, , n]) => (n < 2 ? null : { ev: 'blocks' as const, ...a, more: { blocking: ['>=', n] as [Comparison, number] } })),
  // Wherever it goes: what is exiled instead of dying was destroyed all the same.
  map(seq(subject, lit('is sacrificed or destroyed')), ([f]) => ({ ev: 'leaves' as const, filter: f, more: { givenUpOrDestroyed: true as const } })),
  map(lit('the final chapter ability of a saga you control triggers'), () => ({ ev: 'finalChapter' as const, filter: { subtypes: ['Saga'], controller: 'you' as const } })),
  map(seq(lit('you attack with creatures with total power'), number, lit('or (greater|more) for the first time each turn')), ([, n]) => ({
    ev: 'attacks' as const, whose: 'your' as const, oneOrMore: true as const, filter: { types: ['creature' as const], controller: 'you' as const }, more: { totalPower: ['>=', n] as [Comparison, number], time: FIRST } })),
  map(seq(lit('you put one or more +1/+1 counters on one or more'), filterPhrase), ([, f]) => { const what = permanents(f); return what && { ev: 'countersPut' as const, whose: 'your' as const, oneOrMore: true as const, counter: '+1/+1', filter: what, more: { together: true as const } }; }),
  map(seq(lit('one or more'), filterPhrase, lit('phase out')), ([, f]) => { const what = permanents(f); return what && { ev: 'phasesOut' as const, filter: what, oneOrMore: true as const }; }),
);

const combatOr = map(opt(word('combat')), (k) => (k === undefined ? {} : { combat: true as const }));
const damage: P<TriggerIR> = alt<P<TriggerIR>[]>(
  // Once for all it deals damage to at one time (CR 603.2c).
  map(seq(one, word('deals'), combatOr, lit('damage to one or more'), filterPhrase), ([a, , k, , f]) => { const what = permanents(f); return what && { ev: 'dealsDamage' as const, ...a, ...k, victim: what, oneOrMore: true as const }; }),
  // Each of the two is an event of its own; whose source it was is known for both.
  map(seq(lit('a source an opponent controls deals'), combatOr, lit('damage to you or a'), filterPhrase), ([, k, , f]): TriggerIR | null => {
    if (f.plural || (f.f.zone !== undefined && f.f.zone !== 'battlefield') || f.f.controller !== 'you') return null;
    return { ev: 'dealsDamage', filter: { controller: 'opponent' }, whose: 'your', ...k, or: [{ ev: 'dealsDamage', filter: { controller: 'opponent' }, victim: kindOf(f.f), ...k }] };
  }),
);

/** Cards, never tokens (CR 108.2b), put into exile from the places named. */
const exiled: P<TriggerIR> = alt<P<TriggerIR>[]>(
  map(seq(lit('one or more cards are put into exile from graveyards and'), punct('/'), lit('or the battlefield'), opt(lit('during your turn'))), ([, , , yours]) => ({
    ev: 'exiled' as const, filter: { token: false }, from: ['graveyard' as const, 'battlefield' as const], oneOrMore: true as const, ...(yours === undefined ? {} : { turn: 'your' as const }) })),
  map(seq(lit('one or more'), opt(word('other')), lit('cards are put into exile from anywhere')), ([, other]) => ({ ev: 'exiled' as const, filter: { token: false, ...(other === undefined ? {} : { other: true as const }) }, oneOrMore: true as const })),
);

/** A permanent that enters, but not from your hand: a token enters from nowhere (CR 111.1). */
const elsewhere: P<TriggerIR> = map(seq(subject, lit('enters from anywhere other than your hand')), ([f]) => (f.token === true ? null : { ev: 'enters' as const, filter: f, notFromHand: true as const }));

export const eventsScarce: P<TriggerIR> = alt<P<TriggerIR>[]>(spells, named, deeds, damage, exiled, elsewhere);
