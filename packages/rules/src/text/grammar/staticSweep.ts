// Static abilities one or two cards print, of cards that have nothing else left to read (CR 604, 611.3).
import type { ObjectFilter, RuleModIR } from '../../ir.js';
import { counterKind } from './counterWords.js';
import type { P } from './kit.js';
import { alt, lit, map, punct, seq, word } from './kit.js';
import type { StaticRead } from './static.js';

/** The creature the source is attached to, while it fits the rest. */
const host = (more: ObjectFilter): ObjectFilter => ({ ...more, types: ['creature'], trait: { ...more.trait, isHost: true } });

/** "As long as equipped creature's toughness is greater than its power, it assigns combat damage equal to its toughness ...": an Equipment has no power, so "it" is the creature (CR 301.5, 510.1a). */
const toughHost: P<StaticRead> = map(seq(lit('as long as'), word('equipped', 'enchanted'), lit("creature's toughness is greater than its power"), punct(','), lit('it assigns combat damage equal to its toughness rather than its power')), () =>
  ({ mods: [{ rule: { k: 'damageByToughness' as const, affected: { filter: host({ trait: { own: { stat: 'toughness', cmp: '>', than: 'power' } } }) } } }] }));

const rule = (r: RuleModIR): StaticRead => ({ mods: [{ rule: r }] });
/** What takes the place of a destruction or of untapping (destruction.ts, untapStep.ts). */
const standsIn: P<StaticRead> = alt(
  map(seq(lit('if enchanted'), word('land', 'creature', 'permanent', 'artifact'), lit('would be destroyed'), punct(','), lit('instead sacrifice ~ and that'), word('land', 'creature', 'permanent', 'artifact'), lit('gains indestructible until end of turn')), ([, a, , , , b]) =>
    (a === b ? rule({ k: 'sacrificedForHost' }) : null)),
  map(seq(lit('if a permanent with'), word('a', 'an'), counterKind, lit("counter on it would untap during its controller's untap step"), punct(','), lit('remove all'), counterKind, lit('counters from it instead')), ([, , a, , , , b]) =>
    (a === b ? rule({ k: 'untapsForCounter', who: 'any', counter: a }) : null)),
  map(seq(lit('if ~ would untap during your untap step'), punct(','), lit('remove'), word('a', 'an'), counterKind, lit('counter from it instead'), punct('.'), lit('if you do'), punct(','), lit('untap it')), ([, , , , counter]) =>
    rule({ k: 'untapsForCounter', who: 'self', counter })),
);

export const sweepStatics: P<StaticRead>[] = [alt(toughHost, standsIn)];
