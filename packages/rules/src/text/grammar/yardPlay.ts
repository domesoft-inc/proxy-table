// Playing lands and casting permanent spells from your graveyard by a permission good for one a turn
// (castWays.ts): of each permanent type, or one card in all, which may gain an ability.
import type { ObjectFilter, RuleModIR, StaticIR } from '../../ir.js';
import type { StaticRead } from './static.js';
import { spellsFromYard } from './casts.js';
import { granted } from './effect.js';
import { filterPhrase, sortFilter } from './filter.js';
import type { P } from './kit.js';
import { lazy, lit, map, opt, punct, seq, word } from './kit.js';

const rule = (r: RuleModIR): StaticIR => ({ rule: r });

/** What "historic lands" and "historic spells" have in common besides being lands and spells: the same description of both, or null. */
function alike(land: ObjectFilter, spell: ObjectFilter): ObjectFilter | null {
  const bare = (f: ObjectFilter): ObjectFilter => sortFilter(Object.fromEntries(Object.entries(f).filter(([k, v]) => k !== 'zone' && k !== 'types' && v !== undefined)) as ObjectFilter);
  const [a, b] = [bare(land), bare(spell)];
  return JSON.stringify(land.types) === '["land"]' && spell.types === undefined && Object.keys(a).length > 0 && JSON.stringify(a) === JSON.stringify(b) ? a : null;
}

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
  // "Once during each of your turns, you may play a historic land or cast a historic permanent spell from your graveyard. If you do, it gains '...'".
  map(seq(lit('once during each of your turns'), opt(punct(',')), lit('you may play'), word('a', 'an'), filterPhrase, lit('or cast'), word('a', 'an'), filterPhrase, opt(seq(punct('.'), lit('if you do'), opt(punct(',')), lit('it gains'), lazy(() => granted)))), ([, , , , land, , , spell, more]) => {
    const from = land.plural || spell.plural || land.f.zone !== undefined ? null : spellsFromYard(spell.f);
    // A permanent spell is one of a card that is no instant or sorcery (CR 110.4a), and so is a land.
    const { not, ...rest } = from ?? {};
    const kind = from && JSON.stringify(not) === '{"types":["instant","sorcery"]}' && alike(land.f, rest);
    return kind ? { mods: [rule({ k: 'castFrom', zone: 'graveyard', cards: from, who: 'you', play: true, oncePerTurn: true, yourTurn: true, ...(more ? { gains: more[4] } : {}) })] } : null;
  }),
];
