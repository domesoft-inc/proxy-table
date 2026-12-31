// Conditions few cards ask, of the board or of the player: the top card of a zone (CR 401.6), the most common color.
import type { ConditionIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, map, opt, seq, word } from './kit.js';
import { colorWord } from './vocab.js';
import { filterPhrase } from './filter.js';
import { withoutZone } from './otherPlayers.js';

/** "The top card of your library is an artifact or creature card", "... is black". */
const topCard: P<ConditionIR> = map(seq(lit('the top card of your'), word('library', 'graveyard'), word('is'), alt(colorWord, map(seq(opt(word('a', 'an')), filterPhrase), ([, f]) => f))), ([, zone, , f]) =>
  (typeof f === 'string' ? { c: 'topCard' as const, zone: zone as 'library' | 'graveyard', filter: { colors: [f] } } : f.plural || f.f.controller !== undefined || (f.f.zone !== undefined && f.f.zone !== 'battlefield') ? null : { c: 'topCard' as const, zone: zone as 'library' | 'graveyard', filter: withoutZone(f.f) }));

/** "Red is the most common color among all permanents or is tied for most common". */
const commonColor: P<ConditionIR> = map(seq(colorWord, lit('is the most common color among'), opt(word('all')), filterPhrase, lit('or is tied for most common')), ([color, , , f]) =>
  (!f.plural || (f.f.zone ?? 'battlefield') !== 'battlefield' ? null : { c: 'commonColor' as const, color, among: f.f }));

export const rareConditions: P<ConditionIR> = alt<P<ConditionIR>[]>(topCard, commonColor);
