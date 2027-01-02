// Static abilities one or two cards print, of cards that have nothing else left to read (CR 604, 611.3).
import type { ConditionIR, ObjectFilter, RuleModIR } from '../../ir.js';
import { counterKind } from './counterWords.js';
import type { P } from './kit.js';
import { keywordAbility } from '../../ir.js';
import { condition } from './condition.js';
import { manaRun } from './cost.js';
import { filterPhrase } from './filter.js';
import { alt, lazy, lit, map, number, punct, seq, word } from './kit.js';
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

/** "~ can't attack unless defending player controls an enchantment or an enchanted permanent" (CR 508.1c), "~ can't be blocked unless defending player controls three or more creatures that share a creature type" (CR 509.1b). */
const defenderHas = (cond: ConditionIR): ConditionIR => ({ c: 'forPlayer', who: 'defendingPlayer', cond });
const theirKind: P<ConditionIR> = map(seq(word('a', 'an'), filterPhrase), ([, f]) =>
  (f.plural || (f.f.zone ?? 'battlefield') !== 'battlefield' || f.f.controller !== undefined ? null : { c: 'controls', filter: { ...f.f, controller: 'thatPlayer' } }));
const unlessDefender: P<StaticRead> = map(seq(lit('~'), alt(map(lit("can't attack"), () => 'cantAttack' as const), map(lit("can't be blocked"), () => 'cantBeBlocked' as const)), lit('unless defending player controls'), alt<P<ConditionIR>[]>(
  map(seq(theirKind, word('or'), theirKind), ([a, , b]): ConditionIR => ({ c: 'any', conds: [a, b] })),
  map(seq(number, lit('or more creatures that share a creature type')), ([n]): ConditionIR => ({ c: 'compare', a: { mostOfOneType: { types: ['creature'], controller: 'thatPlayer' } }, cmp: '>=', b: n })),
)), ([, k, , cond]) => ({ mods: [{ rule: { k, affected: { t: 'self' } } }], cond: { c: 'not', cond: defenderHas(cond) } }));

/** "~ has cascade as long as there are four or more card types among cards in your graveyard": of the spell, on the stack (CR 113.6, 702.85a). */
const spellHas: P<StaticRead> = map(seq(lit('~ has'), word('cascade', 'storm'), lit('as long as'), lazy(() => condition)), ([, kw, , cond]) =>
  ({ mods: [{ layer: '6', affected: { t: 'self' }, modify: { k: 'addAbilities', abilities: [keywordAbility(kw as 'cascade' | 'storm')] } }], zone: 'stack', cond }));

/** "You may cast ~ from your graveyard if you pay {1} more to cast it for each other creature card in your graveyard", "..., but not from anywhere else": what sameWordsSweep.ts makes of the second half. */
const fromYard: P<StaticRead> = alt<P<StaticRead>[]>(
  map(seq(lit('~ costs'), manaRun, lit('more to cast from your graveyard for each'), filterPhrase), ([, n, , f]) =>
    (f.f.zone !== 'graveyard' ? null : { mods: [{ rule: { k: 'costChange', spells: {}, who: 'you', self: true, delta: n, reduce: false, from: ['graveyard'], per: { count: f.f } } }], zone: 'stack' })),
  map(lit('~ can be cast only from your graveyard'), () => ({ mods: [{ rule: { k: 'castOnlyIf', from: 'graveyard' } }] })),
);

/** "Each creature card in your graveyard has the chosen creature type in addition to its other types": characteristics.ts gives it there (CR 205.1b, 613.1d). */
const yardTypes: P<StaticRead> = map(lit('each creature card in your graveyard has the chosen creature type in addition to its other types'), () =>
  ({ mods: [{ layer: '4', affected: { filter: { types: ['creature'], controller: 'you', zone: 'graveyard' } }, modify: { k: 'addTypes', supertypes: [], types: [], subtypes: [], chosen: true, elsewhere: 'graveyard' } }] }));

export const sweepStatics: P<StaticRead>[] = [alt(toughHost, standsIn, unlessDefender, spellHas, fromYard, yardTypes)];
