// Static abilities one or two cards print, of cards that have nothing else left to read (CR 604, 611.3).
import type { ObjectFilter } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, map, punct, seq, word } from './kit.js';
import type { StaticRead } from './static.js';

/** The creature the source is attached to, while it fits the rest. */
const host = (more: ObjectFilter): ObjectFilter => ({ ...more, types: ['creature'], trait: { ...more.trait, isHost: true } });

/** "As long as equipped creature's toughness is greater than its power, it assigns combat damage equal to its toughness ...": an Equipment has no power, so "it" is the creature (CR 301.5, 510.1a). */
const toughHost: P<StaticRead> = map(seq(lit('as long as'), word('equipped', 'enchanted'), lit("creature's toughness is greater than its power"), punct(','), lit('it assigns combat damage equal to its toughness rather than its power')), () =>
  ({ mods: [{ rule: { k: 'damageByToughness' as const, affected: { filter: host({ trait: { own: { stat: 'toughness', cmp: '>', than: 'power' } } }) } } }] }));

export const sweepStatics: P<StaticRead>[] = [alt(toughHost)];
