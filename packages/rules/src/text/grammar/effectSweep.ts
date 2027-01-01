// Whole instructions of one or two spells that have nothing else left to read: what becomes of the permanent whose ability is countered, creatures of no common type.
import type { ObjectFilter, Ref, StepIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lazy, lit, map, punct, seq, word } from './kit.js';
import { sortFilter } from './filter.js';
import { target } from './target.js';

type Steps = StepIR[];
type Aimed = Extract<Ref, { t: 'target' }>;
const dot = punct('.');
const comma = punct(',');
const aimAt = (text: string, filter: ObjectFilter): Aimed => ({ t: 'target', i: 0, req: { what: 'object', filter: sortFilter({ ...filter, zone: 'stack' }), min: 1, max: 1, text } });
const ability: P<Aimed> = map(lazy(() => target), (r) => (r.t === 'target' && r.req.max === 1 && r.req.min === 1 && r.req.filter?.onStack?.some((k) => k !== 'spell') ? r : null));
const noneThisTurn = lit("activated abilities of that permanent can't be activated this turn");

/** "Counter target activated or triggered ability. If a permanent's ability is countered this way, activated abilities of that permanent can't be activated this turn" (CR 113.7a, 602.5, 701.6a). */
const counterAbility: P<Steps> = alt<P<Steps>[]>(
  map(seq(word('counter'), ability, dot, lit("if a permanent's ability is countered this way"), comma, alt(map(noneThisTurn, () => 'stopped' as const), map(lit('destroy that permanent'), () => 'destroyed' as const))), ([, what, , , , itsSource]): Steps =>
    [{ op: 'counter', what, itsSource }]),
  map(seq(lit('counter target spell or ability an opponent controls that targets a land you control'), dot, lit("if a permanent's ability is countered this way"), comma, lit('destroy that permanent')), (): Steps =>
    [{ op: 'counter', what: aimAt('target spell or ability an opponent controls that targets a land you control', { controller: 'opponent', onStack: ['spell', 'activated', 'triggered'], targets: { types: ['land'], controller: 'you' } }), itsSource: 'destroyed' }]),
  map(seq(lit('counter target activated ability from an artifact'), comma, word('creature'), comma, word('enchantment'), comma, lit('or land'), dot, lit("that permanent's activated abilities can't be activated this turn")), (): Steps =>
    [{ op: 'counter', what: aimAt('target activated ability from an artifact, creature, enchantment, or land', { onStack: ['activated'], fromSource: { types: ['artifact', 'creature', 'enchantment', 'land'] } }), itsSource: 'stopped' }]),
);

/** "Choose two target creatures that share no creature types. Those creatures fight each other" (CR 701.14a). */
const strangersFight: P<Steps> = map(seq(lit('choose two target creatures that share no creature types'), dot, lit('those creatures fight each other')), (): Steps => [
  { op: 'aim', what: { t: 'target', i: 0, req: { what: 'object', filter: { types: ['creature'] }, min: 2, max: 2, text: 'two target creatures that share no creature types', apartBy: 'creatureType' } } },
  { op: 'fight', a: { t: 'it' }, b: { t: 'it' }, pair: true },
]);

export const wholeSweep: P<Steps> = alt<P<Steps>[]>(counterAbility, strangersFight);
