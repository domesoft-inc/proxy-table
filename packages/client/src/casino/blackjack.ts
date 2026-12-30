// The blackjack table. The profile deals and plays the hand, and saves it, so closing the app leaves
// it where it was; this shows it.
import './casino.css';
import { BETS, handValue, type Hand, type ProfileAction } from '@proxytable/shared';
import { act, onProfile, profile, profileState } from '../progress/profile.js';
import { button, make } from '../progress/ui.js';
import { testRefill } from './refill.js';
import { blip, jingle, tick } from './sound.js';
import { statsPanel } from './stats.js';

const n = (x: number): string => x.toLocaleString('en-US');
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const SUITS = [['♠', 'spades'], ['♥', 'hearts'], ['♦', 'diamonds'], ['♣', 'clubs']] as const;

export function cardFace(card: number): HTMLElement {
  const rank = RANKS[card % 13]!;
  const [mark, suit] = SUITS[Math.floor(card / 13)]!;
  const el = make('div', `cs-card ${suit === 'hearts' || suit === 'diamonds' ? 'red' : ''}`);
  el.setAttribute('role', 'img');
  el.setAttribute('aria-label', `${rank} of ${suit}`);
  el.append(make('b', '', rank), make('span', '', mark));
  return el;
}

function cardBack(): HTMLElement {
  const el = make('div', 'cs-card back');
  el.setAttribute('role', 'img');
  el.setAttribute('aria-label', 'Face-down card');
  return el;
}

function wonWords({ outcome, paid = 0, bet }: Hand): string {
  if (outcome === 'blackjack') return `Blackjack! You won ${n(paid - bet)} Pizza Rolls.`;
  if (outcome === 'win') return `You win ${n(paid - bet)} Pizza Rolls.`;
  if (outcome === 'push') return `A tie: your ${n(bet)} back.`;
  return outcome === 'bust' ? `Over 21. You lose ${n(bet)}.` : `The dealer wins. You lose ${n(bet)}.`;
}

export function openBlackjack(root: HTMLElement, onClose: () => void): void {
  const page = make('div', 'pg-page cs-scene cs-blackjack-room');
  const head = make('div', 'pg-head');
  let bet: number = BETS[1];
  /** A move is on its way. */
  let busy = false;

  const purse = make('b');
  const staked = make('span', 'pg-dim');
  const dealerTotal = make('span', 'cs-total');
  const dealer = make('div', 'cs-hand');
  const playerTotal = make('span', 'cs-total');
  const player = make('div', 'cs-hand');
  const said = make('p', 'cs-said');
  said.setAttribute('aria-live', 'polite');
  const note = make('p', 'pg-dim');
  const stats = statsPanel('blackjack');

  const bets = BETS.map((amount) => button('st-btn cs-bet', String(amount), () => {
    bet = amount;
    draw();
  }));
  const dealButton = button('cs-spin cs-deal', 'Deal', () => void move({ k: 'deal', bet }));
  const make2 = (name: 'hit' | 'stand' | 'double', label: string): HTMLButtonElement =>
    button(`cs-bet cs-move cs-${name}`, label, () => {
      const hand = profile().blackjack;
      if (hand) void move({ k: 'bj', move: name, hand: profile().casinoStats?.blackjack?.plays ?? 0, cards: hand.player.length });
    });
  const hitButton = make2('hit', 'Hit');
  const standButton = make2('stand', 'Stand');
  const doubleButton = make2('double', 'Double');

  const betting = make('div', 'cs-controls');
  betting.append(make('span', 'cs-label', 'BET'), ...bets, dealButton);
  const playing = make('div', 'cs-controls');
  playing.append(hitButton, standButton, doubleButton);

  function draw(): void {
    const p = profile();
    const hand = p.blackjack;
    const live = hand !== undefined && !hand.outcome;
    purse.textContent = `${n(p.rolls)} Pizza Rolls`;
    staked.textContent = live ? `Bet on the table: ${n(hand.bet)}` : '';
    // The dealer's second card stays face down until the hand is over.
    dealer.replaceChildren(...(hand ? (live ? [cardFace(hand.dealer[0]!), cardBack()] : hand.dealer.map(cardFace)) : [cardBack(), cardBack()]));
    player.replaceChildren(...(hand ? hand.player.map(cardFace) : [cardBack(), cardBack()]));
    dealerTotal.textContent = hand ? String(handValue(live ? hand.dealer.slice(0, 1) : hand.dealer).total) : '';
    playerTotal.textContent = hand ? String(handValue(hand.player).total) : '';
    said.textContent = !hand ? 'Pick a bet and deal.' : live ? 'Hit or stand?' : wonWords(hand);
    betting.hidden = live;
    playing.hidden = !live;
    doubleButton.hidden = !live || hand.player.length !== 2 || p.rolls < hand.bet;
    bets.forEach((b, i) => b.setAttribute('aria-pressed', String(BETS[i] === bet)));
    const { problem } = profileState();
    note.textContent = problem ?? '';
    note.hidden = !problem;
    stats.draw();
  }

  async function move(action: ProfileAction): Promise<void> {
    if (busy) return;
    busy = true;
    const came = await act(action);
    busy = false;
    draw();
    if (!came.ok) {
      said.textContent = came.reason ?? 'That did not go through.';
      return;
    }
    const outcome = profile().blackjack?.outcome;
    if (outcome === 'blackjack') jingle(false);
    else if (outcome === 'win') blip();
    else tick();
  }

  const off = onProfile(() => draw());
  head.append(
    button('st-btn', '← Back', () => {
      off();
      page.remove();
      onClose();
    }),
    make('h1', 'cs-neon', 'Blackjack'),
    make('span'),
  );

  const felt = make('section', 'cs-felt');
  const meters = make('div', 'cs-meters');
  meters.append(purse, staked);
  const seat = (title: string, total: HTMLElement, cards: HTMLElement): HTMLElement => {
    const el = make('div', 'cs-seat');
    const name = make('div', 'cs-name');
    name.append(make('span', '', title), total);
    el.append(name, cards);
    return el;
  };
  felt.append(meters, seat('Dealer', dealerTotal, dealer), seat('You', playerTotal, player), said, betting, playing);

  const rules = make('section', 'pg-card cs-pays');
  for (const [what, pays] of [['Win', '1× your bet'], ['Blackjack (ace and a ten dealt)', '1.5× your bet'], ['Tie', 'bet back']] as const) {
    const line = make('div', 'pg-line');
    line.append(make('span', '', what), make('b', '', pays));
    rules.append(line);
  }
  rules.append(make('p', 'pg-dim', 'The dealer draws to 16 and stands on any 17. Each hand is dealt from a fresh deck. No splitting or insurance yet.'));

  draw();
  const stage = make('div', 'cs-stage');
  stage.append(felt, note, ...testRefill());
  const floor = make('div', 'cs-floor');
  floor.append(rules, stage, stats.element);
  page.append(head, floor);
  root.append(page);
}
