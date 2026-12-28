// Decks passed between players in a room. What arrives is only kept if the player says so.
import type { ClientMsg, SharedDeck } from '@proxytable/shared';
import { defaultStore } from '../data/kvStore.js';
import { createMyDecks, deckListToStored, type StoredDeck } from '../data/myDecks.js';
import { onLeftRoom, onServerMessage } from '../net/serverBus.js';
import { h } from './dom.js';
import './deckShare.css';

let room: { seat: number; players: { seat: number; name: string; connected: boolean }[]; send: (m: ClientMsg) => boolean } | null = null;

/** Computer players, who have no use for a deck sent to them. */
let bots: number[] = [];

/** The other players who can be sent a deck now; empty when not in a room. */
export function shareTargets(): { seat: number; name: string }[] {
  if (!room) return [];
  const { seat } = room;
  return room.players.filter((p) => p.seat !== seat && p.connected && !bots.includes(p.seat)).map((p) => ({ seat: p.seat, name: p.name }));
}

/** Whether this page is watching the room without a seat. */
export const watchingRoom = (): boolean => (room?.seat ?? 0) < 0;

/** False when it could not be sent: the room is gone or the connection down. */
export function sendDeck(to: number, deck: StoredDeck, toName?: string): boolean {
  const { name, format, comments } = deck;
  const entries = deck.entries.map(({ name: card, set, num, count, zone, customZone }) => ({ name: card, set, num, count, zone, ...(customZone ? { customZone } : {}) }));
  return room?.send({ t: 'shareDeck', to, ...(toName === undefined ? {} : { name: toName }), deck: { name, format, comments, entries } }) ?? false;
}

const keep = async (deck: SharedDeck): Promise<void> => {
  const decks = createMyDecks(defaultStore());
  await decks.save(deckListToStored(deck, { name: deck.name }));
};

/** Asks whether to keep a deck that arrived. */
export function offerSharedDeck(from: string, deck: SharedDeck, save: (deck: SharedDeck) => Promise<void> = keep, host: HTMLElement = document.body): void {
  const cards = deck.entries.filter((e) => e.zone === 'main' || e.zone === 'commander').reduce((n, e) => n + e.count, 0);
  const note = h('span', null, from + ' sent you the deck “' + deck.name + '” (' + cards + (cards === 1 ? ' card).' : ' cards).'));
  const box = h('div.pt-shared-deck', { role: 'alertdialog', 'aria-label': 'A deck was sent to you' }, note);
  const add = h('button.btn.primary', { type: 'button' }, 'Add to my decks');
  const no = h('button.btn', { type: 'button', onclick: () => box.remove() }, 'No thanks');
  add.addEventListener('click', () => {
    add.disabled = true;
    save(deck).then(
      () => {
        note.textContent = '“' + deck.name + '” is in My decks.';
        add.remove();
        no.textContent = 'Close';
      },
      () => {
        note.textContent = 'The deck could not be saved on this computer.';
        add.disabled = false;
      },
    );
  });
  box.append(add, no);
  // Several can arrive at once: one above another.
  let pile = host.querySelector?.('.pt-shared-decks') as HTMLElement | null | undefined;
  if (!pile) {
    pile = h('div.pt-shared-decks');
    host.append(pile);
  }
  pile.append(box);
}

onLeftRoom(() => {
  room = null;
  bots = [];
});

onServerMessage((message, send) => {
  if (message.t === 'state') room = { seat: message.view.seat, players: message.view.players, send };
  else if (message.t === 'room') bots = message.bots?.map((b) => b.seat) ?? [];
  else if (message.t === 'sharedDeck') offerSharedDeck(message.from, message.deck);
});
