// How the rules engine reads a card of a set: the deck editor's reader, over the set's own cards.
import { parseCardDatabase, type Card, type RulesCardReport } from '@proxytable/shared';
import { readGroup, RulesReader, type ReadGroup } from '../ui/deckEditor/rulesRead.js';
import { remembered } from './remembered.js';
import { unescapeXml } from './xmlText.js';

export interface Reading {
  group: ReadGroup;
  report: RulesCardReport;
}

const oneCard = (block: string): Card | undefined => parseCardDatabase(`<cockatrice_carddatabase version="4"><cards>${block}</cards></cockatrice_carddatabase>`)[0];
const known = remembered<Reading | null>();

/** A reader for the cards of one set file, so that its tokens and other faces are found. */
export function engineReader(file: string): (block: string) => Reading | null {
  let byName: Map<string, Card> | null = null;
  const cards = (): Map<string, Card> => (byName ??= new Map(parseCardDatabase(file).map((c) => [c.name, c])));
  return (block) => {
    // What the cards it links to say is part of how it reads.
    const linked = /<(?:reverse-)?related[\s>]/.test(block) ? [...block.matchAll(/<(?:reverse-)?related[^>]*>([^<]*)</g)].map((m) => JSON.stringify(cards().get(unescapeXml(m[1]!)) ?? null)) : [];
    return known([block, ...linked].join('\x01'), () => {
      const card = oneCard(block);
      const report = card ? new RulesReader({ findCard: () => card, byName: cards() }).card({ name: card.name, set: '', num: '' }) : null;
      return report ? { group: readGroup(report), report } : null;
    });
  };
}
