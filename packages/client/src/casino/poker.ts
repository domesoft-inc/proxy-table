// Video poker, Jacks or Better. The profile deals and keeps the hand, so leaving loses nothing.
import { POKER_PAYS, pokerRank, pokerWin } from '@proxytable/shared';
import { act, profile } from '../progress/profile.js';
import { button, make } from '../progress/ui.js';
import { cardBack, cardFace } from './blackjackCards.js';
import type { Machine } from './machine.js';
import { betRow, n, openRoom, type Room } from './room.js';
import { blip, chips, deal, flip, jingle, register, womp } from './sound.js';

/** What the machine in the hall shows. */
export interface PokerLook {
  cards: number[];
  held: boolean[];
  bet: number;
  /** The place in POKER_PAYS of what lies there, or -1. */
  has: number;
  /** The hand is over. */
  over: boolean;
  win: number;
}

export function openPoker(root: HTMLElement, onClose: () => void, machine?: Machine): () => void {
  let busy = false;
  let held = [false, false, false, false, false];
  const row = make('div', 'cs-hand cs-poker-hand');
  const bets = betRow(() => room.draw());
  const go = button('cs-spin cs-poker-go', 'Deal', () => void move());
  const controls = make('div', 'cs-controls');
  controls.append(bets.element, go);

  const room: Room = openRoom(root, onClose, {
    game: 'poker',
    title: 'Video Poker',
    pays: POKER_PAYS.map(({ name, pays }) => [name, `${pays}× bet`] as const),
    footnote: 'Click the cards to keep, then draw: the others are changed once. A pair of jacks, queens, kings or aces gives your bet back.',
    draw() {
      bets.draw();
      const hand = profile().poker;
      const live = hand !== undefined && hand.came === undefined;
      row.replaceChildren(...(hand ? hand.cards.map((card, i) => {
        const b = button('cs-poker-card', '', () => hold(i));
        b.disabled = !live;
        b.setAttribute('aria-pressed', String(live && held[i]!));
        b.append(cardFace(card), make('span', '', live && held[i] ? 'HELD' : ''));
        return b;
      }) : Array.from({ length: 5 }, cardBack)));
      bets.element.hidden = live;
      go.textContent = live ? 'Draw' : 'Deal';
      go.disabled = busy;
      machine?.show({
        cards: hand?.cards ?? [], held: live ? held : [], bet: hand && live ? hand.bet : bets.bet, has: hand ? hand.came ?? pokerRank(hand.cards) : -1, over: !live, win: hand && !live ? pokerWin(hand) : 0,
      } satisfies PokerLook);
    },
  });
  const words = (): string => {
    const hand = profile().poker;
    if (!hand) return 'Pick a bet and deal.';
    if (hand.came !== undefined) return 'Pick a bet and deal.';
    const has = POKER_PAYS[pokerRank(hand.cards)]?.name;
    return has ? `${has}! Click the cards to keep, then draw.` : 'Click the cards to keep, then draw.';
  };
  room.said.textContent = words();
  room.play.append(row, controls);
  room.draw();

  function hold(i: number): void {
    const hand = profile().poker;
    if (busy || !hand || hand.came !== undefined || i > 4) return;
    held = held.map((h, at) => (at === i ? !h : h));
    blip();
    room.draw();
  }

  async function move(): Promise<void> {
    if (busy) return;
    busy = true;
    const p = profile();
    const live = p.poker !== undefined && p.poker.came === undefined;
    const changed = held.filter((h) => !h).length;
    const came = await act(live ? { k: 'pokerDraw', held, hand: p.casinoStats?.poker?.plays ?? 0 } : { k: 'pokerDeal', bet: bets.bet });
    busy = false;
    held = [false, false, false, false, false];
    const hand = profile().poker;
    if (!came.ok || !hand) room.said.textContent = came.reason ?? 'That did not go through.';
    else if (hand.came === undefined) {
      chips(2);
      deal(5);
      room.said.textContent = words();
    } else {
      if (changed) flip();
      const win = pokerWin(hand);
      const name = POKER_PAYS[hand.came]?.name;
      room.said.textContent = win > hand.bet ? `${name}! You won ${n(win)} Pizza Rolls.` : win ? `${name}: your ${n(win)} back.` : 'Nothing this time.';
      if (hand.came >= 0 && hand.came <= 3) jingle(hand.came <= 2);
      else if (win > hand.bet) register();
      else if (!win) womp();
    }
    room.draw();
  }
  if (machine) machine.press = (place) => (place === 5 ? void move() : hold(place));
  return room.leave;
}
