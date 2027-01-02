// A deck's evil score (data/evil.ts) outside the deck editor: on the decks to choose from, and beside
// each player's name in the waiting room. The server is told only the number.
import type { CardRef, ClientMsg, ServerMsg } from '@proxytable/shared';
import type { CardIndex, IndexCard } from '../data/cardIndex.js';
import { evilLabel, titleOf, type DeckEvil } from '../data/evil.js';
import { evilOfDeck, loadEvil } from '../data/evilList.js';
import { onLeftRoom, onServerMessage } from '../net/serverBus.js';
import { h } from './dom.js';
import type { DeckSelection, DeckSummary } from './lobbyModel.js';

export function summaryEvil(summary: DeckSummary, commanders: readonly CardRef[], index: Pick<CardIndex, 'findCard'>): DeckEvil {
  // By the card each copy is, and not by its name: a homemade card may have the name of a real one.
  const rows = new Map<IndexCard, { all: number; led: number }>();
  for (const ref of summary.cards) {
    const card = index.findCard(ref);
    if (!card) continue; // Nobody knows its words: it scores nothing.
    const row = rows.get(card);
    if (row) row.all += 1; else rows.set(card, { all: 1, led: 0 });
  }
  for (const ref of commanders) {
    const card = index.findCard(ref);
    const row = card && rows.get(card);
    if (row && row.led < row.all) row.led += 1;
  }
  // Another copy in the deck is a card like any other.
  return evilOfDeck([...rows].flatMap(([card, { all, led }]) =>
    [{ count: led, commander: true }, { count: all - led, commander: false }].filter((x) => x.count > 0).map((x) => ({ card, ...x }))));
}

/** "Dread Sovereign · 63.42 Evil Score". */
export function evilTag(score: number): HTMLElement {
  const tag = h('span.ptl-tag.evil');
  setEvil(tag, score);
  return tag;
}
export function setEvil(tag: HTMLElement, score: number): void {
  const label = evilLabel(titleOf(score), score);
  // The label again, in case a narrow place cuts it short.
  tag.title = label + ' (how annoying it is to play against, from 0 to 100, estimated from its cards)';
  tag.dataset.evil = String(Math.min(9, Math.floor(score / 10)));
  tag.textContent = label;
}

let send: ((m: ClientMsg) => boolean) | null = null;
/** Whether this room knows of evil scores: an older server does not. */
let supported = false;
let mine: number | null = null;
/** What the room was told last; null: nothing, which is also what it starts from. */
let told: number | null = null;
let asked = 0;

function tell(): void {
  if (send && supported && mine !== told && send({ t: 'myEvil', score: mine })) told = mine;
}

/** The deck this player has in force in the waiting room; null: none. */
export async function ownDeck(deck: DeckSelection | null, index: Pick<CardIndex, 'findCard'>): Promise<void> {
  const ask = ++asked;
  await loadEvil();
  if (ask !== asked) return; // another deck was chosen meanwhile
  mine = deck ? Math.round(summaryEvil(deck.summary, deck.commanders, index).score * 100) / 100 : null;
  tell();
}

// The next room is told nothing of this one's deck. (A lost connection comes back to the same room, with the same deck.)
onLeftRoom(() => {
  asked += 1;
  mine = null;
  send = null;
  told = null;
});
onServerMessage((message: ServerMsg, sender) => {
  // A new connection, which has been told nothing yet. Someone watching has no deck to tell of.
  const t = (message as { t: string }).t;
  if (t === 'seat' || t === 'spectator') {
    send = t === 'seat' ? sender : null;
    supported = false;
    told = null;
  } else if (message.t === 'room' && send) {
    supported = message.evil !== undefined;
    tell();
  }
});
