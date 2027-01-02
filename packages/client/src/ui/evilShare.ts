// A deck's evil score (data/evil.ts) outside the deck editor: on the decks to choose from, and beside
// each player's name in the waiting room. The server is told only the number.
import type { CardRef, ClientMsg, ServerMsg } from '@proxytable/shared';
import type { CardIndex } from '../data/cardIndex.js';
import { evilLabel, titleOf, type DeckEvil } from '../data/evil.js';
import { evilOfDeck, loadEvil } from '../data/evilList.js';
import { onLeftRoom, onServerMessage } from '../net/serverBus.js';
import { h } from './dom.js';
import type { DeckSelection, DeckSummary } from './lobbyModel.js';

export function summaryEvil(summary: DeckSummary, commanders: readonly CardRef[], index: Pick<CardIndex, 'findCard'>): DeckEvil {
  const copies = new Map<string, number>();
  for (const { name } of summary.cards) copies.set(name, (copies.get(name) ?? 0) + 1);
  const leads = new Map<string, number>();
  for (const { name } of commanders) leads.set(name, (leads.get(name) ?? 0) + 1);
  // Another copy in the deck is a card like any other.
  return evilOfDeck(summary.distinct.flatMap(({ ref }) => {
    const all = copies.get(ref.name) ?? 0;
    const led = Math.min(all, leads.get(ref.name) ?? 0);
    return [{ count: led, commander: true }, { count: all - led, commander: false }].filter((x) => x.count > 0).map((x) => ({ card: index.findCard(ref), ...x }));
  }));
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
