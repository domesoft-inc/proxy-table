// Fetched by outsideCards.ts: the player's own cards as the answer to "a card you own from outside the
// game". The search is the deck editor's, and what the effect asks for is judged by the engine's own
// reading of the printed card, so that what is offered here is what the room will accept.
import type { PromptBody } from '@proxytable/rules';
import { makeDef, outsideFits } from '@proxytable/rules';
import type { CardIndex, IndexCard } from '../../data/cardIndex.js';
import { toRulesCard } from '../../net/rulesCards.js';
import { CardDb, type DbCard } from '../deckEditor/cardDb.js';
import { parseFilterString } from '../deckEditor/filterString.js';

export type OutsideQuestion = Extract<PromptBody, { k: 'outside' }>;

export interface OutsideFound {
  /** What the search leaves of the cards the effect allows, in name order. */
  cards: IndexCard[];
  /** How many more there are in colors the player's commander does not have. */
  offColor: number;
  /** Why the search could not be read, or null. */
  error: string | null;
}

const plain = (name: string): string => name.trim().toLowerCase().replace(/\s+/g, ' ');

export class OutsideCards {
  private readonly db: CardDb;
  /** For the question last asked: the cards it allows, whatever is searched for. */
  private allowed: { of: string; cards: Set<DbCard> } | null = null;

  constructor(index: Pick<CardIndex, 'byName' | 'bySetNum'>) {
    this.db = new CardDb(index);
  }

  private allowedBy(q: OutsideQuestion): Set<DbCard> {
    const of = JSON.stringify([q.filter, q.taken]);
    if (this.allowed?.of === of) return this.allowed.cards;
    const taken = new Set(q.taken);
    const fits = ({ card }: DbCard): boolean => {
      if (card.isToken || card.side === 'back' || taken.has(plain(card.name))) return false;
      try {
        return outsideFits(q.filter, makeDef({ owner: 0, card: toRulesCard(card) }));
      } catch {
        return false;
      }
    };
    const cards = new Set(this.db.cards.filter(fits));
    this.allowed = { of, cards };
    return cards;
  }

  find(q: OutsideQuestion, search: string, anyColor: boolean): OutsideFound {
    const parsed = parseFilterString(search);
    const allowed = this.allowedBy(q);
    const cards: IndexCard[] = [];
    let offColor = 0;
    for (const row of this.db.search((card) => allowed.has(card) && parsed.accept(card))) {
      const on = row.card.colorIdentity.every((c) => (q.identity as readonly string[]).includes(c));
      if (!on) offColor += 1;
      if (on || anyColor) cards.push(row.card);
    }
    return { cards, offColor, error: parsed.error };
  }
}

export { preferredRef } from '../deckEditor/cardDb.js';
