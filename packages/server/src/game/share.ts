// One player hands another a deck list. The server only checks its shape and passes it on: the one
// who receives it decides whether to keep it.
import { LIMITS, type DeckEntry, type SharedDeck } from '@proxytable/shared';
import * as v from '../validate.js';
import { name, send } from './seats.js';
import { Refused, type Handler } from './state.js';

const ZONES: ReadonlySet<string> = new Set(['main', 'side', 'commander', 'tokens', 'maybe']);
/** The most rows and copies a shared list holds: a full deck with a generous sideboard. */
const MOST_ROWS = 600;
// What the deck editor allows.
const MOST_COPIES = 999;
const MOST_NAME = 255;
const MOST_COMMENTS = 10_000;

function entryOf(raw: unknown): DeckEntry | null {
  const ref = v.cardRefs([raw], 1)?.[0];
  if (!ref || !v.isObject(raw)) return null;
  const { count, zone, customZone } = raw;
  if (!v.intIn(count, 1, MOST_COPIES) || typeof zone !== 'string' || !ZONES.has(zone)) return null;
  const own = customZone === undefined || customZone === '' ? null : v.cleanText(customZone, 1, MOST_NAME);
  // Refused, not silently moved out of its group.
  if (own === null && customZone !== undefined && customZone !== '') return null;
  return { ...ref, count, zone: zone as DeckEntry['zone'], ...(own ? { customZone: own } : {}) };
}

function deckOf(raw: unknown): SharedDeck | null {
  if (!v.isObject(raw) || !Array.isArray(raw.entries) || raw.entries.length === 0 || raw.entries.length > MOST_ROWS) return null;
  const entries = raw.entries.map(entryOf);
  if (entries.some((e) => e === null)) return null;
  const title = typeof raw.name === 'string' ? raw.name : '';
  const comments = typeof raw.comments === 'string' ? raw.comments : '';
  if (title.length > MOST_NAME || comments.length > MOST_COMMENTS) return null;
  return {
    name: v.cleanText(title, 1, MOST_NAME) ?? 'Unnamed deck',
    format: v.cleanText(raw.format, 1, LIMITS.maxName) ?? '',
    // Line by line, so that the line breaks stay.
    comments: comments.split(/\r?\n/).map((line) => v.cleanText(line, 1, MOST_COMMENTS) ?? '').join('\n').trim(),
    entries: entries as DeckEntry[],
  };
}

export const shareDeck: Handler = (g, seat, m) => {
  const to = m.to;
  if (!v.intIn(to, 0, g.seats.length - 1) || to === seat || !g.seats[to]?.connected || (typeof m.name === 'string' && m.name !== name(g, to))) throw new Refused('That player is not here.');
  const deck = deckOf(m.deck);
  if (!deck) throw new Refused('That deck could not be sent.');
  send(g, to, { t: 'sharedDeck', from: name(g, seat), deck });
  return false;
};
