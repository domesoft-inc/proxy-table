// Playing lands and casting permanent spells from your graveyard by a permission good for one a turn
// (castWays.ts): of each permanent type, or one card in all, which may gain an ability.
import type { RuleModIR, StaticIR } from '../../ir.js';
import type { StaticRead } from './static.js';
import { spellsFromYard } from './casts.js';
import { granted } from './effect.js';
import { filterPhrase } from './filter.js';
import type { P } from './kit.js';
import { lazy, lit, map, opt, punct, seq, word } from './kit.js';

const rule = (r: RuleModIR): StaticIR => ({ rule: r });

export const yardPlays: P<StaticRead>[] = [
  // "During each of your turns, you may play a land and cast a permanent spell of each permanent type from your graveyard" (CR 110.4, 601.2a).
  map(seq(lit('during each of your turns'), opt(punct(',')), lit('you may play a land and cast a permanent spell of each permanent type from your graveyard')), () =>
    ({ mods: [rule({ k: 'castFrom', zone: 'graveyard', cards: { types: ['artifact', 'battle', 'creature', 'enchantment', 'land', 'planeswalker'] }, who: 'you', play: true, yourTurn: true, eachType: true })] })),
  // "Once during each of your turns, you may play a land from your graveyard or cast a permanent spell with mana value 3 or less
  // from your graveyard. If you do, it gains '...'": one card a turn, whichever it is.
  map(seq(lit('once during each of your turns'), opt(punct(',')), lit('you may play a land from your graveyard or cast'), word('a', 'an'), filterPhrase, opt(seq(punct('.'), lit('if you do'), opt(punct(',')), lit('it gains'), lazy(() => granted)))), ([, , , , f, more]) => {
    const cards = f.plural ? null : spellsFromYard(f.f);
    return cards === null ? null : { mods: [rule({ k: 'castFrom', zone: 'graveyard', cards, who: 'you', play: true, orLand: true, oncePerTurn: true, yourTurn: true, ...(more ? { gains: more[4] } : {}) })] };
  }),
];
