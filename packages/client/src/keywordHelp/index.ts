// What the keyword panel asks: the keywords of a card, explained. This brings the dictionary with it,
// so it is fetched when the first card is enlarged (ui/keywordPanel.ts), never at the start.
import dictionary from './dictionary.json';
import { invented, KeywordFinder, type CardText, type Given, type Help } from './match.js';
import type { Dictionary, HelpEntry } from './param.js';

export type { CardText, Given, Help } from './match.js';

interface PoolCard extends CardText {
  isCustom: boolean;
}

const { entries } = dictionary as unknown as Dictionary;
let plain: KeywordFinder | null = null;
/** The dictionary with what the group's own cards invent, for each card database that was asked about. */
const pools = new WeakMap<ReadonlyMap<string, PoolCard>, { size: number; words: readonly HelpEntry[]; finder: KeywordFinder }>();

/**
 * The keywords of `card`, each with what it means. `pool`: the viewer's card database, whose own
 * cards may explain a keyword this one only names. `given`: what a permanent has been given.
 */
export function keywordHelp(card: CardText, pool: ReadonlyMap<string, PoolCard>, given?: Given): Help[] {
  plain ??= new KeywordFinder(entries);
  let known = pools.get(pool);
  if (!known || known.size !== pool.size) {
    const words = invented([...pool.values()].filter((c) => c.isCustom), plain);
    known = { size: pool.size, words, finder: words.length > 0 ? new KeywordFinder([...entries, ...words]) : plain };
    pools.set(pool, known);
  }
  // What the card itself says of a keyword goes before what another card says of it.
  const own = invented([card], plain);
  const finder = own.length > 0 ? new KeywordFinder([...entries, ...own, ...known.words.filter((w) => !own.some((o) => o.name.toLowerCase() === w.name.toLowerCase()))]) : known.finder;
  return finder.find(card, given);
}
