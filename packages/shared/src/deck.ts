import { XMLParser } from 'fast-xml-parser';
import type { Card } from './types.js';

/**
 * Which part of the deck an entry sits in. Cockatrice has four top-level zones (main, side, tokens
 * and maybeboard, here 'maybe': cards being considered, never played) and lets a deck nest zones of
 * its own inside a board; the group keeps its commanders in one called Commander, here 'commander'.
 */
export type DeckZone = 'main' | 'side' | 'commander' | 'tokens' | 'maybe';

/** One `<card>` line of a deck: a card name, the printing it was added from, and how many copies. */
export interface DeckEntry {
  /** Exactly as written in the file, trailing spaces and underscores included. */
  name: string;
  /** `setShortName`; empty when the deck line has none (basic lands, for one). */
  set: string;
  /** `collectorNumber`, kept as a string ("0001"); empty when absent. */
  num: string;
  /** Copies, at least 1. */
  count: number;
  zone: DeckZone;
  /** The card's uuid attribute (the printing's provider id), when the file has one. */
  uuid?: string;
  /**
   * The name of the deck's own zone the entry sits in, as written ("Commander" for a commander),
   * when it is not directly in one of Cockatrice's four zones.
   */
  customZone?: string;
}

export interface DeckList {
  name: string;
  format: string;
  bannerCard?: string;
  /** The deck's comments, trimmed; absent when the file has none. */
  comments?: string;
  /** The deck's tags, in order; absent when the file has none. */
  tags?: string[];
  /** In document order. */
  entries: DeckEntry[];
}

// Deck order matters (the entries are the deck), so read the document in order rather than
// grouped by tag. Names are kept as written: custom cards really do end in spaces.
const parser = new XMLParser({
  preserveOrder: true,
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  textNodeName: '#text',
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: false,
  ignoreDeclaration: true,
});

/** A node of the ordered tree: `{ tag: children, ':@': attributes }`, or `{ '#text': text }`. */
type OrderedNode = Record<string, unknown>;

function tagOf(node: OrderedNode): string | undefined {
  return Object.keys(node).find((key) => key !== ':@' && key !== '#text');
}

function childrenOf(node: OrderedNode, tag: string): OrderedNode[] {
  const children = node[tag];
  return Array.isArray(children) ? (children as OrderedNode[]) : [];
}

function attrOf(node: OrderedNode, attribute: string): string | undefined {
  const attributes = node[':@'];
  if (!attributes || typeof attributes !== 'object') return undefined;
  const value = (attributes as Record<string, unknown>)[`@_${attribute}`];
  return typeof value === 'string' ? value : undefined;
}

/** Concatenated text of an element, untrimmed. */
function textOf(children: OrderedNode[]): string {
  let out = '';
  for (const child of children) {
    const piece = child['#text'];
    if (typeof piece === 'string') out += piece;
  }
  return out;
}

/**
 * Zone names match case-insensitively. A zone Cockatrice does not know is one of the deck's own:
 * its cards belong to the board it sits in (the main deck when it sits in none).
 */
function zoneFromName(name: string | undefined, enclosing: DeckZone): DeckZone {
  switch (name?.trim().toLowerCase()) {
    case 'main':
      return 'main';
    case 'side':
      return 'side';
    case 'commander':
    case 'commanders':
    case 'command zone':
      return 'commander';
    case 'tokens':
      return 'tokens';
    case 'maybeboard':
      return 'maybe';
    default:
      return enclosing;
  }
}

/** Whether a group of this name is the commander's. */
export const isCommanderZone = (name: string | undefined): boolean => zoneFromName(name, 'main') === 'commander';

const STANDARD_ZONES: ReadonlySet<string> = new Set(['main', 'side', 'tokens', 'maybeboard']);

/** A missing or unreadable `number` means one copy. */
function countOf(raw: string | undefined): number {
  const text = raw?.trim() ?? '';
  return /^[+-]?\d+$/.test(text) ? Number(text) : 1;
}

/**
 * Collects the cards among `nodes` into `entries`. Zones may nest (a real Commander deck has its
 * `Commander` zone inside `main`); a card belongs to its nearest enclosing zone.
 */
function collectEntries(nodes: OrderedNode[], zone: DeckZone, entries: DeckEntry[], customZone?: string): void {
  for (const node of nodes) {
    const tag = tagOf(node);
    if (tag === 'zone') {
      const zoneName = attrOf(node, 'name');
      const own = zoneName !== undefined && zoneName.trim() !== '' && !STANDARD_ZONES.has(zoneName.trim().toLowerCase());
      const into = zoneFromName(zoneName, zone);
      // A group inside the commander's stays the commander's: it goes by that name, or saving would lose what it is.
      const kept = own && into === 'commander' && !isCommanderZone(zoneName) ? customZone : zoneName;
      collectEntries(childrenOf(node, 'zone'), into, entries, own ? kept : undefined);
    } else if (tag === 'card') {
      const name = attrOf(node, 'name') ?? '';
      const count = countOf(attrOf(node, 'number'));
      if (name.trim() === '' || count < 1) continue;
      const entry: DeckEntry = {
        name,
        set: attrOf(node, 'setShortName')?.trim() ?? '',
        num: attrOf(node, 'collectorNumber')?.trim() ?? '',
        count,
        zone,
      };
      const uuid = attrOf(node, 'uuid')?.trim() ?? '';
      if (uuid !== '') entry.uuid = uuid;
      if (customZone !== undefined) entry.customZone = customZone;
      entries.push(entry);
    }
  }
}

/**
 * Parses a Cockatrice deck (`.cod`). Entries come in document order, all zones together; filter
 * on `zone` for one of them. Card names are kept verbatim. A document that is not a deck gives
 * an empty list rather than an error, so check `entries.length`.
 */
export function parseCod(xml: string): DeckList {
  const doc = parser.parse(xml) as OrderedNode[];
  const root = doc.find((node) => tagOf(node) === 'cockatrice_deck');
  const deck: DeckList = { name: '', format: '', entries: [] };
  if (!root) return deck;

  const children = childrenOf(root, 'cockatrice_deck');
  for (const node of children) {
    switch (tagOf(node)) {
      case 'deckname':
        deck.name = textOf(childrenOf(node, 'deckname')).trim();
        break;
      case 'format':
        deck.format = textOf(childrenOf(node, 'format')).trim();
        break;
      case 'bannerCard': {
        // A card name like the entries', so not trimmed either.
        const banner = textOf(childrenOf(node, 'bannerCard'));
        if (banner.trim() !== '') deck.bannerCard = banner;
        break;
      }
      case 'comments': {
        const comments = textOf(childrenOf(node, 'comments')).trim();
        if (comments !== '') deck.comments = comments;
        break;
      }
      case 'tags': {
        const tags = childrenOf(node, 'tags')
          .filter((child) => tagOf(child) === 'tag')
          .map((child) => textOf(childrenOf(child, 'tag')).trim())
          .filter((tag) => tag !== '');
        if (tags.length > 0) deck.tags = tags;
        break;
      }
      default:
    }
  }
  collectEntries(children, 'main', deck.entries);
  return deck;
}

/**
 * Indexes cards by their exact name, trailing spaces included, for `resolveDeck`. When two cards
 * share a name the first one wins, so pass the custom sets before `cards.xml` and `tokens.xml`
 * and a custom card shadows a real card of the same name (the custom sets do reprint a few, such
 * as Sol Ring). The index holds one card per name, so a deck entry's set and number do not pick
 * between same-named cards; they stay on the entry for choosing art.
 */
export function buildNameIndex(cards: Iterable<Card>): Map<string, Card> {
  const index = new Map<string, Card>();
  for (const card of cards) {
    if (!index.has(card.name)) index.set(card.name, card);
  }
  return index;
}

/** Lookups for names that differ from a map key only by surrounding whitespace. */
function indexByTrimmedName(byName: Map<string, Card>): Map<string, Card> {
  const trimmed = new Map<string, Card>();
  for (const [key, card] of byName) {
    const loose = key.trim();
    if (!trimmed.has(loose)) trimmed.set(loose, card);
  }
  return trimmed;
}

/**
 * Looks up every deck entry, all zones, in entry order. A name matches the map exactly first,
 * then ignoring surrounding spaces (the custom data has `Sol Ring  `, a deck may say `Sol Ring`
 * or the other way round). `resolved` repeats a card once per copy; `missing` lists each entry
 * that matched nothing once, whatever its count.
 */
export function resolveDeck(
  deck: DeckList,
  byName: Map<string, Card>,
): { resolved: Card[]; missing: DeckEntry[] } {
  const resolved: Card[] = [];
  const missing: DeckEntry[] = [];
  // Built on the first exact miss only: most decks resolve without it.
  let trimmedIndex: Map<string, Card> | undefined;

  for (const entry of deck.entries) {
    let found = byName.get(entry.name);
    if (!found) {
      const loose = entry.name.trim();
      trimmedIndex ??= indexByTrimmedName(byName);
      found = byName.get(loose) ?? trimmedIndex.get(loose);
    }
    if (!found) {
      missing.push(entry);
      continue;
    }
    for (let copy = 0; copy < entry.count; copy++) resolved.push(found);
  }
  return { resolved, missing };
}
