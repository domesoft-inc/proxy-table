// Whole instructions of one or two spells that have nothing else left to read: what becomes of the permanent whose ability is countered, creatures of no common type.
import type { ObjectFilter, Ref, StepIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, map, number, punct, seq, word } from './kit.js';
import { filterPhrase, sortFilter } from './filter.js';
import { target } from './target.js';

type Steps = StepIR[];
type Aimed = Extract<Ref, { t: 'target' }>;
const dot = punct('.');
const comma = punct(',');
const aimAt = (text: string, filter: ObjectFilter): Aimed => ({ t: 'target', i: 0, req: { what: 'object', filter: sortFilter({ ...filter, zone: 'stack' }), min: 1, max: 1, text } });

const player = (text: string, players: 'any' | 'opponent'): Aimed => ({ t: 'target', i: 0, req: { what: 'player', players, min: 1, max: 1, text } });

/** (The plain one is laterPlayed.ts's.) "Counter target spell or ability an opponent controls that targets a land you control. If a permanent's ability is countered this way, destroy that permanent" (CR 113.7a, 602.5, 701.6a). */
const counterAbility: P<Steps> = alt<P<Steps>[]>(
  map(seq(lit('counter target spell or ability an opponent controls that targets a land you control'), dot, lit("if a permanent's ability is countered this way"), comma, lit('destroy that permanent')), (): Steps =>
    [{ op: 'counter', what: aimAt('target spell or ability an opponent controls that targets a land you control', { controller: 'opponent', onStack: ['spell', 'activated', 'triggered'], targets: { types: ['land'], controller: 'you' } }), source: 'destroy' }]),
  map(seq(lit('counter target activated ability from an artifact'), comma, word('creature'), comma, word('enchantment'), comma, lit('or land'), dot, lit("that permanent's activated abilities can't be activated this turn")), (): Steps =>
    [{ op: 'counter', what: aimAt('target activated ability from an artifact, creature, enchantment, or land', { onStack: ['activated'], fromSource: { types: ['artifact', 'creature', 'enchantment', 'land'] } }), source: 'cantActivate' }]),
);

/** "Choose two target creatures that share no creature types. Those creatures fight each other" (CR 701.14a). */
const strangersFight: P<Steps> = map(seq(lit('choose two target creatures that share no creature types'), dot, lit('those creatures fight each other')), (): Steps => [
  { op: 'aim', what: { t: 'target', i: 0, req: { what: 'object', filter: { types: ['creature'] }, min: 2, max: 2, text: 'two target creatures that share no creature types', apartBy: 'creatureType' } } },
  { op: 'fight', a: { t: 'it' }, b: { t: 'it' }, pair: true },
]);

/** "Target player chooses a card in their hand and discards the rest" (CR 701.9b): all but one, of their choice. */
const keepOneCard: P<Steps> = map(lit('target player chooses a card in their hand and discards the rest'), (): Steps =>
  [{ op: 'eachDoes', who: 'targetPlayer', whoRef: player('target player', 'any'), body: { steps: [{ op: 'discard', who: 'thatPlayer', n: { minus: [{ cards: 'hand', of: 'thatPlayer' }, 1] } }] } }]);

/** "~ deals damage to target creature equal to the number of creatures you control in excess of the number of creatures target opponent controls" (CR 107.1b): none when there is no excess. */
const inExcess: P<Steps> = map(seq(lit('~ deals damage to'), target, lit('equal to the number of'), filterPhrase, lit('in excess of the number of'), filterPhrase, lit('target opponent controls')), ([, to, , mine, , theirs]): Steps | null =>
  (!mine.plural || !theirs.plural || mine.f.controller !== 'you' || theirs.f.controller !== undefined ? null
    : [{ op: 'damage', to, n: { minus: [{ count: mine.f }, { count: theirs.f, of: player('target opponent', 'opponent') }] } }]));

/** "For each five counters removed this way, take an extra turn after this one", "draw a card for each five ..." (CR 107.1a): of a cost that took them all, its X. */
const turnPerSo: P<Steps> = map(seq(lit('for each'), number, lit('counters removed this way'), comma, lit('take an extra turn after this one')), ([, parts]): Steps | null =>
  (parts < 2 ? null : [{ op: 'extraTurn', who: 'you', n: { half: { x: true }, parts } }]));

export const wholeSweep: P<Steps> = alt<P<Steps>[]>(counterAbility, strangersFight, keepOneCard, inExcess, turnPerSo);
