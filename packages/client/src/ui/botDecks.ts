// The deck J.A.R.V.I.S. sits down with when nobody chooses one for him: one of his own from the deck
// folder if there are any (deckPrefix), a preconstructed deck now and then, and otherwise a new one that
// he builds from this player's card library. docs/COMPUTER-PLAYER.md.
import { PLAYMAT_PRESETS, type Card, type DeckEntry, type DeckList, type Playmat } from '@proxytable/shared';
import type { CardIndex } from '../data/cardIndex.js';
import { encodePlaymat } from '../playmat/encode.js';
import { selectDeck, summarizeDeck, type DeckSelection } from './lobbyModel.js';

export const BOT_NAME = 'J.A.R.V.I.S.';

/** A deck file whose name starts like this is one of that player's: "J.A.R.V.I.S. plays Goblins.cod". */
export const deckPrefix = (who: string): string => `${who} plays `;

/** He, or she for one of his colleagues. */
export const manners = (who: string) => (who.startsWith(BOT_NAME) ? { he: 'he', him: 'him', his: 'his' } : { he: 'she', him: 'her', his: 'her' });

export interface OwnDeck {
  selection: DeckSelection;
  /** What to call it in the waiting room. */
  about: string;
  /** What to remember it by, so that he plays something else next time. */
  key: string;
}

export interface OwnDeckDeps {
  /** The computer player's name. */
  who: string;
  index: Pick<CardIndex, 'byName' | 'bySetNum' | 'findCard' | 'listDecks' | 'loadDeck'>;
  /** Uniform [0, 1). */
  dice(): number;
  /** What he has played lately, newest first: he looks for something else. */
  recent: readonly string[];
  /** Decks the host has just turned down: never offered, even when nothing else of that kind is left. */
  passed?: readonly string[];
}

const PRECON_SHARE = 0.2;
/** Of the rest, how often one of his files is chosen when he has some. */
const FILE_SHARE = 0.65;

/** The real cards, one of each name: a custom card that shares a real one's name does not hide it. */
function* library(index: OwnDeckDeps['index']): Iterable<Card> {
  for (const c of index.byName.values()) if (!c.isCustom) yield c;
  for (const c of index.bySetNum.values()) if (!c.isCustom) yield c;
}

function selectionOf(name: string, cards: readonly { card: Card; count: number }[], commanders: readonly Card[], index: OwnDeckDeps['index']): DeckSelection {
  const entry = (card: Card, count: number, zone: DeckEntry['zone']): DeckEntry => ({ name: card.name, count, zone, set: card.printings[0]?.set ?? '', num: card.printings[0]?.num ?? '' });
  const entries = [...commanders.map((c) => entry(c, 1, 'commander')), ...cards.map((c) => entry(c.card, c.count, 'main'))];
  const deck: DeckList = { name, format: 'commander', entries };
  const summary = summarizeDeck(name, deck, index);
  return { file: name, summary, commanders: summary.commanderZone };
}

/** A deck for him, or null when this library cannot make one. Fails when the code that finds it cannot be fetched. */
export async function ownDeck({ who, index, dice, recent, passed = [] }: OwnDeckDeps): Promise<OwnDeck | null> {
  const prefix = deckPrefix(who);
  const { his: whose } = manners(who);
  const fresh = <T>(from: readonly T[], name: (x: T) => string): T | undefined => {
    const open = from.filter((x) => !passed.includes(name(x)));
    const left = open.filter((x) => !recent.includes(name(x)));
    const pool = left.length > 0 ? left : open;
    return pool[Math.min(pool.length - 1, Math.floor(dice() * pool.length))];
  };
  const real = new Map<string, Card>();
  for (const c of library(index)) if (!real.has(c.name)) real.set(c.name, c);

  if (dice() < PRECON_SHARE) {
    // By its own file: the package's list of decks (bot/decks) brings the whole rules engine with it.
    const { PRECONS, preconCards } = await import('../../../rules/src/bot/precons.js');
    const has = PRECONS.filter((p) => p.commanders.every((n) => real.has(n)) && preconCards(p).every((c) => real.has(c.name)));
    const p = fresh(has, (x) => x.name);
    if (p) return { selection: selectionOf(p.name, preconCards(p).map((c) => ({ card: real.get(c.name)!, count: c.count })), p.commanders.map((n) => real.get(n)!), index), about: `${p.name}, a precon from ${p.year}`, key: p.name };
  }
  if (dice() < FILE_SHARE) {
    const his = await index.listDecks().then((all) => all.filter((d) => d.name.startsWith(prefix)), () => []);
    const d = fresh(his, (x) => x.name.slice(prefix.length));
    // A file that cannot be read is no reason to have no deck.
    const selection = d ? await selectDeck(index, d.file).catch(() => null) : null;
    if (d && selection) return { selection, about: `${d.name.slice(prefix.length)}, one of ${whose} own`, key: d.name.slice(prefix.length) };
  }
  // Only a deck he builds needs the engine, which reads the cards for it.
  const { brew } = await import('@proxytable/rules/bot/decks');
  const b = brew(real.values(), { dice, avoid: [...passed, ...recent] });
  if (!b) return null;
  const counts = new Map<Card, number>();
  for (const c of b.cards) counts.set(c, (counts.get(c) ?? 0) + 1);
  const { name } = b.commander;
  return { selection: selectionOf(name, [...counts].map(([card, count]) => ({ card, count })), [b.commander], index), about: `a new deck of ${whose} own, led by ${name}${b.theme ? ` (${b.theme})` : ''}`, key: name };
}

/** A mat: a picture in the `playmats` folder whose name starts with this player's, when there is one, else any of the built-in ones. */
export async function ownMat(who: string, index: Pick<CardIndex, 'listPlaymats'>, dice: () => number, encode: (picture: Blob) => Promise<string> = encodePlaymat): Promise<Playmat> {
  const any = <T>(from: readonly T[]): T | undefined => from[Math.min(from.length - 1, Math.floor(dice() * from.length))];
  const mine = await (index.listPlaymats?.() ?? Promise.resolve([])).catch(() => []);
  const picture = any(mine.filter((m) => m.name.startsWith(`${who} `)));
  // A picture that cannot be read costs him his mat, not his game.
  const data = picture && (await picture.read().then(encode).catch(() => null));
  return data ? { kind: 'image', data, fit: 'cover' } : { kind: 'preset', id: any(PLAYMAT_PRESETS)!, fit: 'cover' };
}

const KEY = 'proxytable:bot-recent';
const KEEP = 10;

/** What he played lately, on this device. Storage may be missing or full; then he may repeat himself. */
export function recentDecks(): string[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string').slice(0, KEEP) : [];
  } catch {
    return [];
  }
}

export function rememberDeck(name: string): void {
  try {
    localStorage.setItem(KEY, JSON.stringify([name, ...recentDecks().filter((n) => n !== name)].slice(0, KEEP)));
  } catch {
    // As above.
  }
}

/** He was offered this one and did not keep it, so it is not something he has played. */
export function forgetDeck(name: string): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(recentDecks().filter((n) => n !== name)));
  } catch {
    // As above.
  }
}
