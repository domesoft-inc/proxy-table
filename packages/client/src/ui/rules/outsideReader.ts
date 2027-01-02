// Fetched by outsideCards.ts: the player's own cards as the answer to "a card you own from outside the
// game". The search is the deck editor's, and what the effect asks for is judged by the engine's own
// reading of the printed card, so that what is offered here is what the room will accept.
import type { PromptBody } from '@proxytable/rules';
import { compileCard, makeDef, outsideFits, type CardDef } from '@proxytable/rules';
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

const COLORS = '(?:white|blue|black|red|green)';
/** "~ is all colors", "~ is blue and red", "~ is every nonbasic land type", and fuse: what a card says it is wherever it lies. */
const DEFINES = new RegExp('\\bis (?:all colors|colorless|every nonbasic land type|' + COLORS + '(?:,? (?:and )?' + COLORS + ')*)[.]?\\s*(?:[(]|$)|^fuse\\b', 'im');

/**
 * Whether the card's text has a say in what it is (library.ts makeFace): those words, or an Aura or an Equipment whose type line
 * leaves that out. Only such a card is read as the room reads it: reading all of a player's cards for one question would take minutes.
 */
const definesItself = (card: DbCard['card']): boolean => DEFINES.test(card.text)
  || (/^enchant /im.test(card.text) && !/\bAura\b/i.test(card.typeLine)) || (/^equip\b/im.test(card.text) && !/\bEquipment\b/i.test(card.typeLine));

/** The card as the room will know it, as far as an effect may ask about it. */
function defOf(card: DbCard['card']): CardDef {
  const wire = toRulesCard(card);
  if (!definesItself(card)) return makeDef({ owner: 0, card: wire });
  const [front, second] = compileCard(card).faces;
  return makeDef({ owner: 0, card: wire, ...(front ? { extra: front.abilities } : {}), ...(second ? { extraBack: second.abilities } : {}) });
}

export class OutsideCards {
  private readonly db: CardDb;
  /** What the cards that had to be read are, kept for the next question. */
  private readonly read = new Map<DbCard, CardDef>();
  /** For the question last asked: the cards it allows, whatever is searched for. */
  private allowed: { of: string; cards: Set<DbCard> } | null = null;

  constructor(index: Pick<CardIndex, 'byName' | 'bySetNum'>) {
    this.db = new CardDb(index);
  }

  private defFor(row: DbCard): CardDef {
    const known = this.read.get(row);
    if (known) return known;
    const def = defOf(row.card);
    if (definesItself(row.card)) this.read.set(row, def);
    return def;
  }

  private allowedBy(q: OutsideQuestion): Set<DbCard> {
    const of = JSON.stringify(q.filter);
    if (this.allowed?.of === of) return this.allowed.cards;
    const fits = (row: DbCard): boolean => {
      const { card } = row;
      if (card.isToken || card.side === 'back') return false;
      try {
        return outsideFits(q.filter, this.defFor(row));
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
