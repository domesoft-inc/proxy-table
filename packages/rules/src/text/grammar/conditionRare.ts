// Conditions few cards ask, of the board or of the player: the top card of a zone (CR 401.6), the most common color.
import type { ConditionIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lazy, lit, map, opt, seq, word } from './kit.js';
import { colorWord } from './vocab.js';
import { filterPhrase, sortFilter } from './filter.js';
import { withoutZone } from './otherPlayers.js';
import { fewConditions } from './conditionFew.js';
import { tailConditions } from './tailConditions.js';

/** "The top card of your library is an artifact or creature card", "... is black". */
const topCard: P<ConditionIR> = map(seq(lit('the top card of your'), word('library', 'graveyard'), word('is'), alt(colorWord, map(seq(opt(word('a', 'an')), filterPhrase), ([, f]) => f))), ([, zone, , f]) =>
  (typeof f === 'string' ? { c: 'topCard' as const, zone: zone as 'library' | 'graveyard', filter: { colors: [f] } } : f.plural || f.f.controller !== undefined || (f.f.zone !== undefined && f.f.zone !== 'battlefield') ? null : { c: 'topCard' as const, zone: zone as 'library' | 'graveyard', filter: withoutZone(f.f) }));

/** "Red is the most common color among all permanents or is tied for most common". */
const commonColor: P<ConditionIR> = map(seq(colorWord, lit('is the most common color among'), opt(word('all')), filterPhrase, lit('or is tied for most common')), ([color, , , f]) =>
  (!f.plural || (f.f.zone ?? 'battlefield') !== 'battlefield' ? null : { c: 'commonColor' as const, color, among: f.f }));

/** "You control a permanent of each color": one may be of several. */
export const eachColor: P<ConditionIR> = map(lit('you control a permanent of each color'), () =>
  ({ c: 'all' as const, conds: (['W', 'U', 'B', 'R', 'G'] as const).map((color) => ({ c: 'compare' as const, a: { count: { colors: [color], controller: 'you' as const } }, cmp: '>=' as const, b: 1 })) }));
/** "An artifact creature you control is attacking". */
const someAttacking: P<ConditionIR> = map(seq(word('a', 'an'), filterPhrase, lit('is attacking')), ([, f]) =>
  (f.plural || (f.f.zone ?? 'battlefield') !== 'battlefield' ? null : { c: 'compare' as const, a: { count: sortFilter({ ...f.f, attacking: true }) }, cmp: '>=' as const, b: 1 }));

/** "There is an instant card and a sorcery card in your graveyard": one of each. */
const oneOfEachInYard: P<ConditionIR> = map(seq(lit('there is'), word('a', 'an'), filterPhrase, word('and'), word('a', 'an'), filterPhrase), ([, , a, , , b]) => {
  if (a.plural || b.plural || a.f.controller !== undefined || a.f.zone !== undefined || b.f.zone !== 'graveyard' || b.f.controller !== 'you') return null;
  const some = (f: typeof a.f): ConditionIR => ({ c: 'compare', a: { count: sortFilter({ ...f, zone: 'graveyard', controller: 'you' }) }, cmp: '>=', b: 1 });
  return { c: 'all' as const, conds: [some(a.f), some(b.f)] };
});

export const rareConditions: P<ConditionIR> = alt<P<ConditionIR>[]>(oneOfEachInYard, topCard, commonColor, someAttacking, lazy(() => tailConditions), lazy(() => fewConditions));
