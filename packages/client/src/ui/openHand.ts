// "Open hand" on a computer player's plate during the game, when the host lets watchers see its
// hand. The waiting room says so too (waitingRoom.ts); this keeps it in sight at the table, because
// a player could be watching from a second window.
import type { PlayerView, ServerMsg } from '@proxytable/shared';
import { onServerMessage } from '../net/serverBus.js';
import { h } from './dom.js';
import { registerTableFeature } from './tableFeatures.js';

/** The seats whose hand watchers may see, from a message that says; null when it is not about that. */
export function openSeats(m: ServerMsg | { t: 'spectator' }): number[] | null {
  // Another room, or this one again: what was known is out of date until its `room` message comes.
  if (m.t === 'seat' || m.t === 'spectator') return [];
  if (m.t !== 'room') return null;
  return (m.bots ?? []).filter((b) => b.open === true).map((b) => b.seat);
}

// Kept from the moment the page is told, which is before there is a table to show it on.
let open: readonly number[] = [];
onServerMessage((m) => {
  open = openSeats(m) ?? open;
});

registerTableFeature(({ root, opponentArea }) => {
  const tags = new Map<number, HTMLElement>();
  const plate = (seat: number): HTMLElement | null | undefined =>
    opponentArea(seat)?.querySelector<HTMLElement>('.seat-plate') ?? root.querySelector<HTMLElement>(`.seat-area[data-seat="${seat}"] .seat-plate`);
  return {
    update(view: PlayerView) {
      for (const p of view.players) {
        const at = open.includes(p.seat) ? plate(p.seat) : null;
        let tag = tags.get(p.seat);
        if (!at) {
          tag?.remove();
          continue;
        }
        if (!tag) {
          tag = h('span.active-tag.open-hand-tag', { title: 'Anyone watching this game can see this hand' }, 'open hand');
          tags.set(p.seat, tag);
        }
        if (tag.parentNode !== at) at.append(tag);
      }
    },
    destroy() {
      for (const tag of tags.values()) tag.remove();
    },
  };
});
