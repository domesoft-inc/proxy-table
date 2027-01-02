// The rules data of a deck's cards, as a rules room wants it before the deck (rulesProtocol.ts
// RulesCard): name, text, type line, cost, P/T, loyalty, layout and links, from the player's own
// card database. No art and no printings. Back faces and the tokens a card makes go too, so the
// engine can read them. Sent in chunks that each fit one message.
import { RULES_LIMITS, tokenNames, type Card, type CardRef, type RulesCard } from '@proxytable/shared';
import { flipTarget } from '../ui/viewModel.js';

export interface CardSource {
  findCard(ref: CardRef): Card | undefined;
  byName: ReadonlyMap<string, Card>;
}

/**
 * Most characters of card JSON in one rulesCards message. The server takes 64 KiB per message;
 * a character can take up to three bytes, so this stays well under.
 */
export const CHUNK_BYTES = 20 * 1024;
const MAX_LINE = 200;
const MAX_RELATED = 30;

const clip = (s: string, n: number): string => (s.length > n ? s.slice(0, n) : s);

/** One card face as the engine reads it. `name` overrides the database name (the deck's spelling). */
export function toRulesCard(card: Card, extra: { name?: string; transform?: string | null } = {}): RulesCard {
  const out: RulesCard = {
    name: clip(extra.name ?? card.name, MAX_LINE),
    text: clip(card.text ?? '', RULES_LIMITS.maxCardText),
    typeLine: clip(card.typeLine ?? '', MAX_LINE),
    mainType: clip(card.mainType ?? '', MAX_LINE),
    manaCost: clip(card.manaCost ?? '', 100),
    colors: [...(card.colors ?? [])],
    colorIdentity: [...(card.colorIdentity ?? [])],
    layout: clip(card.layout || 'normal', 40),
    side: card.side === 'back' ? 'back' : 'front',
    isToken: card.isToken === true,
    related: card.related.filter((r) => r.attach !== 'transform').map((r) => clip(r.name, MAX_LINE)).slice(0, MAX_RELATED),
  };
  if (card.pt) out.pt = clip(card.pt, 20);
  if (card.loyalty) out.loyalty = clip(card.loyalty, 20);
  if (extra.transform) out.transform = clip(extra.transform, MAX_LINE);
  return out;
}

/**
 * The cards a text speaks of after "named" that this database has: the longest run of words that is
 * a card's name. The deck need not hold them ("search your library for a card named ...").
 */
export function namedCards(text: string, byName: ReadonlyMap<string, Card>): string[] {
  const out = new Set<string>();
  if (!/\bnamed\s/.test(text)) return [];
  // Card files have names with stray spaces around them: found by the trimmed name after an exact miss, as a deck's are.
  const loose = new Map<string, Card>();
  for (const [key, card] of byName) if (key !== key.trim() && !loose.has(key.trim())) loose.set(key.trim(), card);
  const find = (name: string): Card | undefined => byName.get(name) ?? loose.get(name);
  for (const m of text.matchAll(/\bnamed\s+/g)) {
    const words = text.slice(m.index + m[0].length, m.index + m[0].length + MAX_LINE).split(/\s+/).slice(0, 12);
    for (let n = words.length; n > 0; n--) {
      const said = words.slice(0, n).join(' ');
      const hit = find(said) ?? find(said.replace(/[^\p{L}\p{N}]+$/u, ''));
      if (hit) { out.add(clip(hit.name.trim(), MAX_LINE)); break; }
    }
  }
  return [...out].slice(0, MAX_RELATED);
}

/**
 * The tokens a text creates by name alone ("create a Lucky Coin token", "two Lucky Coin tokens") that
 * this database has: a card file may lack the link to its token. Where it has no such token, the card
 * of that name says what the token is (CR 111.11).
 */
export function namedTokens(text: string, byName: ReadonlyMap<string, Card>): Card[] {
  const out = new Set<Card>();
  for (const name of tokenNames(text)) {
    // A card of the same name that is no token does not stand in the way of the token.
    const plain = byName.get(name);
    const hit = [plain, byName.get(name + ' Token')].find((c) => c?.isToken) ?? plain;
    if (hit) out.add(hit);
  }
  return [...out].slice(0, MAX_RELATED);
}

/** A card the player's database does not have: sent with no text, so the deck can still be played (by hand). */
export function stubCard(name: string): RulesCard {
  return { name: clip(name, MAX_LINE), text: '', typeLine: '', mainType: '', manaCost: '', colors: [], colorIdentity: [], layout: 'normal', side: 'front', isToken: false, related: [] };
}

/**
 * Every card entry a deck needs: each distinct card (commanders first), its other face, and the
 * tokens it makes (with theirs). missing: deck cards this database does not have (sent as stubs).
 */
export function deckCardData(deck: { cards: readonly CardRef[]; commanders: readonly CardRef[] }, index: CardSource): { cards: RulesCard[]; missing: string[] } {
  const out = new Map<string, RulesCard>();
  const missing: string[] = [];
  const key = (name: string): string => name.trim().toLowerCase().replace(/\s+/g, ' ');
  const add = (card: Card, name?: string): void => {
    const k = key(name ?? card.name);
    if (out.has(k)) return;
    const back = card.side === 'back' ? null : flipTarget(card, index.byName as ReadonlyMap<string, Card>);
    out.set(k, toRulesCard(card, { ...(name ? { name } : {}), transform: back }));
    if (back !== null) {
      const face = index.byName.get(back);
      if (face && !out.has(key(face.name))) out.set(key(face.name), toRulesCard({ ...face, side: 'back' }));
    }
  };
  for (const ref of [...deck.commanders, ...deck.cards]) {
    if (out.has(key(ref.name))) continue;
    const card = index.findCard(ref) ?? index.byName.get(ref.name);
    if (!card) {
      missing.push(ref.name);
      out.set(key(ref.name), stubCard(ref.name));
      continue;
    }
    add(card, ref.name);
  }
  // The tokens the deck's cards make, one level down (a token naming another token is rare).
  for (const entry of [...out.values()]) {
    for (const name of entry.related) {
      const token = index.byName.get(name);
      if (token && !out.has(key(token.name))) add(token);
    }
    for (const token of namedTokens(entry.text, index.byName)) if (!out.has(key(token.name))) add(token);
  }
  for (const entry of out.values()) {
    const named = namedCards(entry.text, index.byName);
    if (named.length > 0) entry.named = named;
  }
  return { cards: [...out.values()].slice(0, RULES_LIMITS.maxCardsPerSeat), missing };
}

/** The data that goes with one card from outside the game: its own, its other face, and what says what the tokens it makes are. */
export function outsideCardData(ref: CardRef, index: CardSource): RulesCard[] {
  const [card, ...more] = deckCardData({ cards: [ref], commanders: [] }, index).cards;
  if (!card) return [];
  const back = more.find((c) => c.side === 'back' && c.name === card.transform);
  // A card that is no token may say what a token created by its name alone is (CR 111.11).
  const made = new Set([card, back].flatMap((c) => namedTokens(c?.text ?? '', index.byName)).map((c) => c.name));
  // The room takes nothing else with it: another card this one names stays outside.
  return [card, ...more.filter((c) => c === back || c.isToken || (c.side !== 'back' && made.has(c.name)))].slice(0, MAX_RELATED);
}

/** The size of a message as the server counts it: the bytes of its JSON in UTF-8. */
const bytesOf = (x: unknown): number => new TextEncoder().encode(JSON.stringify(x)).length;

/**
 * The card entries of one rulesOutside message, for everything picked: each once, the cards themselves and
 * their back faces first, then the data of their tokens (any back face before the rest) as far as the room's two limits allow (how many
 * entries, and how large the message may be). rest: the message without them. null: the picked cards
 * alone are too much for one message.
 */
export function outsideCards(picked: readonly (readonly RulesCard[])[], rest: object = {}): RulesCard[] | null {
  const needed = new Map<string, RulesCard>();
  const more = new Map<string, RulesCard>();
  for (const [card] of picked) if (card && !needed.has(card.name)) needed.set(card.name, card);
  for (const [card, ...others] of picked) for (const c of others) {
    const into = c.side === 'back' && c.name === card?.transform ? needed : more;
    if (!into.has(c.name)) into.set(c.name, c);
  }
  // (A comma goes with each: one too many at most.)
  let bytes = bytesOf({ ...rest, cards: [] });
  const out = [...needed.values()];
  for (const c of out) bytes += bytesOf(c) + 1;
  if (out.length > RULES_LIMITS.maxOutsideCards || bytes > RULES_LIMITS.maxOutsideBytes) return null;
  const backsFirst = [...more.values()].sort((a, b) => Number(b.side === 'back') - Number(a.side === 'back'));
  for (const c of backsFirst) {
    if (needed.has(c.name)) continue;
    const size = bytesOf(c) + 1;
    if (out.length >= RULES_LIMITS.maxOutsideCards) break;
    if (bytes + size > RULES_LIMITS.maxOutsideBytes) continue;
    out.push(c);
    bytes += size;
  }
  return out;
}

/** Splits card entries into groups whose JSON stays under `budget` bytes (one message each). */
export function chunkCards(cards: readonly RulesCard[], budget = CHUNK_BYTES): RulesCard[][] {
  const chunks: RulesCard[][] = [];
  let current: RulesCard[] = [];
  let size = 0;
  for (const card of cards) {
    const n = JSON.stringify(card).length + 1;
    if (current.length > 0 && size + n > budget) {
      chunks.push(current);
      current = [];
      size = 0;
    }
    current.push(card);
    size += n;
  }
  if (current.length > 0 || chunks.length === 0) chunks.push(current);
  return chunks;
}
