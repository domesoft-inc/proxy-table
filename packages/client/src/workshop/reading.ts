// How the rules engine reads a card of a set: the deck editor's reader, over the set's own cards.
import { parseCardDatabase, type Card, type RulesCardReport } from '@proxytable/shared';
import { readGroup, RulesReader, type ReadGroup } from '../ui/deckEditor/rulesRead.js';

export interface Reading {
  group: ReadGroup;
  report: RulesCardReport;
}

const oneCard = (block: string): Card | undefined => parseCardDatabase(`<cockatrice_carddatabase version="4"><cards>${block}</cards></cockatrice_carddatabase>`)[0];
const known = new Map<string, Reading | null>();

/** A reader for the cards of one set file, so that its tokens and other faces are found. */
export function engineReader(file: string): (block: string) => Reading | null {
  let byName: Map<string, Card> | null = null;
  return (block) => {
    let reading = known.get(block);
    if (reading === undefined) {
      byName ??= new Map(parseCardDatabase(file).map((c) => [c.name, c]));
      const card = oneCard(block);
      const report = card ? new RulesReader({ findCard: () => card, byName }).card({ name: card.name, set: '', num: '' }) : null;
      reading = report ? { group: readGroup(report), report } : null;
      if (known.size > 3000) known.clear();
      known.set(block, reading);
    }
    return reading;
  };
}
