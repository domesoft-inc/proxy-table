// The blackjack table. With a game server it is an open one: the server deals to whoever sits there
// (blackjackFriends.ts). Without, the profile deals and plays the hand, and saves it, so closing the
// app leaves it where it was.
import './casino.css';
import { BETS, handValue, type Hand, type ProfileAction } from '@proxytable/shared';
import { findServer } from '../net/serverAddress.js';
import { act, onProfile, profile, profileState } from '../progress/profile.js';
import { button, make } from '../progress/ui.js';
import { cardBack, cardFace } from './blackjackCards.js';
import { OUTCOME, joinBlackjack, type Friends } from './blackjackFriends.js';
import type { Machine } from './machine.js';
import { testRefill } from './refill.js';
import { chips, deal, jingle, register, womp } from './sound.js';
import { statsPanel } from './stats.js';

const n = (x: number): string => x.toLocaleString('en-US');
function wonWords({ outcome, paid = 0, bet }: Hand): string {
  if (outcome === 'blackjack') return `Blackjack! You won ${n(paid - bet)} Pizza Rolls.`;
  if (outcome === 'win') return `You win ${n(paid - bet)} Pizza Rolls.`;
  if (outcome === 'push') return `A tie: your ${n(bet)} back.`;
  return outcome === 'bust' ? `Over 21. You lose ${n(bet)}.` : `The dealer wins. You lose ${n(bet)}.`;
}

/** What the table in the hall shows. The dealer's hidden card is only counted, in `back`. */
export interface BlackjackLook {
  table?: string;
  seat: number;
  dealer: number[];
  back: number;
  /** The dealer's total, of the cards that can be seen. */
  house: number;
  hands: { seat: number; cards: number[]; bet: number; total: number; name: string; words: string; turn: boolean }[];
}
/** Where you sit alone. */
const ALONE = 1;

export function openBlackjack(root: HTMLElement, onClose: () => void, machine?: Machine): () => void {
  const page = make('div', 'pg-page cs-scene cs-blackjack-room');
  const head = make('div', 'pg-head');
  let friends: Friends | null = null;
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
  const mySeats = make('div');
  const stats = statsPanel('blackjack');

  const stakeBox = make('input');
  stakeBox.type = 'number';
  stakeBox.min = stakeBox.step = '1';
  stakeBox.value = String(BETS[1]);
  stakeBox.addEventListener('input', () => draw());
  const stakeField = make('label', 'cs-field');
  stakeField.append(make('span', 'cs-label', 'BET'), stakeBox);
  const stakeNow = (): number => Math.max(0, Math.floor(Number(stakeBox.value) || 0));
  const allIn = button('st-btn cs-bet cs-all', 'All in', () => {
    stakeBox.value = String(profile().rolls);
    draw();
  });
  const dealButton = button('cs-spin cs-deal', 'Deal', () => {
    if (friends) friends.bet(stakeNow());
    else void move({ k: 'deal', bet: stakeNow() });
  });
  const make2 = (name: 'hit' | 'stand' | 'double', label: string): HTMLButtonElement =>
    button(`cs-bet cs-move cs-${name}`, label, () => {
      const hand = profile().blackjack;
      if (hand) void move({ k: 'bj', move: name, hand: profile().casinoStats?.blackjack?.plays ?? 0, cards: hand.player.length });
    });
  const hitButton = make2('hit', 'Hit');
  const standButton = make2('stand', 'Stand');
  const doubleButton = make2('double', 'Double');

  const betting = make('div', 'cs-controls');
  betting.append(stakeField, allIn, dealButton);
  const alone = (): void => {
    friends?.leave();
    friends?.element.remove();
    friends = null;
    draw();
  };
  let closed = false;
  /** Joins the open table, once the hand being played by yourself is done. */
  const sitDown = (): void => {
    const hand = profile().blackjack;
    if (friends || closed || (hand && !hand.outcome)) return;
    friends = joinBlackjack(() => drawControls(), (words) => void (said.textContent = words), machine, alone);
    mySeats.before(friends.element);
    draw();
  };
  /** Whether there is a server with such a table. */
  let open = false;
  const playing = make('div', 'cs-controls');
  playing.append(hitButton, standButton, doubleButton);

  /** The bet row and the money, alone or at a table. */
  function drawControls(): void {
    const p = profile();
    purse.textContent = `${n(p.rolls)} Pizza Rolls`;
    const stake = stakeNow();
    dealButton.textContent = friends ? 'Bet' : 'Deal';
    dealButton.disabled = busy || stake < 1 || stake > p.rolls;
    // A move still being saved takes no other.
    for (const b of [hitButton, standButton, doubleButton]) b.disabled = busy;
    if (friends) {
      betting.hidden = !friends.canBet();
      const down = p.tableStake;
      staked.textContent = down && !down.over ? `Bet on the table: ${n(down.bet)}` : '';
    }
  }

  function draw(): void {
    if (closed) return;
    const p = profile();
    mySeats.hidden = !!friends;
    const { problem } = profileState();
    note.textContent = problem ?? '';
    note.hidden = !problem;
    stats.draw();
    drawControls();
    if (friends) {
      playing.hidden = true;
      said.textContent = '';
      return friends.draw();
    }
    const hand = p.blackjack;
    const live = hand !== undefined && !hand.outcome;
    staked.textContent = live ? `Bet on the table: ${n(hand.bet)}` : '';
    // The dealer's second card stays face down until the hand is over.
    dealer.replaceChildren(...(hand ? (live ? [cardFace(hand.dealer[0]!), cardBack()] : hand.dealer.map(cardFace)) : [cardBack(), cardBack()]));
    player.replaceChildren(...(hand ? hand.player.map(cardFace) : [cardBack(), cardBack()]));
    machine?.show({
      seat: ALONE,
      dealer: hand ? (live ? hand.dealer.slice(0, 1) : hand.dealer) : [],
      back: live ? 1 : 0,
      house: hand ? handValue(live ? hand.dealer.slice(0, 1) : hand.dealer).total : 0,
      hands: hand ? [{ seat: ALONE, cards: hand.player, bet: hand.bet, total: handValue(hand.player).total, name: '', words: hand.outcome ? OUTCOME[hand.outcome] : '', turn: live }] : [],
    } satisfies BlackjackLook);
    dealerTotal.textContent = hand ? String(handValue(live ? hand.dealer.slice(0, 1) : hand.dealer).total) : '';
    playerTotal.textContent = hand ? String(handValue(hand.player).total) : '';
    said.textContent = !hand ? 'Pick a bet and deal.' : live ? 'Hit or stand?' : wonWords(hand);
    betting.hidden = live;
    playing.hidden = !live;
    doubleButton.hidden = !live || hand.player.length !== 2 || p.rolls < hand.bet;
  }

  async function move(action: ProfileAction): Promise<void> {
    if (busy) return;
    busy = true;
    drawControls();
    const before = profile().blackjack;
    const [had, house] = [before?.player.length ?? 0, before?.dealer.length ?? 0];
    const came = await act(action);
    busy = false;
    if (closed) return;
    draw();
    if (!came.ok) {
      said.textContent = came.reason ?? 'That did not go through.';
      return;
    }
    const after = profile().blackjack;
    const outcome = after?.outcome;
    // A new hand is four cards and the chips; after that, what was drawn.
    const drawn = action.k === 'deal' ? 4 : (after?.player.length ?? 0) - had + (after?.dealer.length ?? 0) - house;
    if (action.k === 'deal' || (action.k === 'bj' && action.move === 'double')) chips(4);
    if (drawn > 0) deal(Math.min(6, drawn));
    const then = Math.min(6, Math.max(0, drawn)) * 160 + 150;
    if (outcome === 'blackjack') setTimeout(() => jingle(false), then);
    else if (outcome === 'win') setTimeout(register, then);
    else if (outcome === 'lose' || outcome === 'bust') setTimeout(womp, then);
    else if (outcome === 'push') setTimeout(() => chips(2), then);
    if (outcome && open) setTimeout(sitDown, then + 2500);
  }

  const off = onProfile(() => draw());
  const close = (): void => {
    closed = true;
    off();
    friends?.leave();
    page.remove();
    onClose();
  };
  head.append(
    button('st-btn', '← Back', close),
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
  mySeats.append(seat('Dealer', dealerTotal, dealer), seat('You', playerTotal, player));
  felt.append(meters, mySeats, said, betting, playing);

  const rules = make('section', 'pg-card cs-pays');
  for (const [what, pays] of [['Win', '1× your bet'], ['Blackjack (ace and a ten dealt)', '1.5× your bet'], ['Tie', 'bet back']] as const) {
    const line = make('div', 'pg-line');
    line.append(make('span', '', what), make('b', '', pays));
    rules.append(line);
  }
  rules.append(make('p', 'pg-dim', 'The dealer draws to 16 and stands on any 17. Each hand is dealt from a fresh deck. No splitting or insurance yet. The table is open: friends can sit down beside you at any time. Getting up in the middle of a hand with others loses the bet.'));

  draw();
  const stage = make('div', 'cs-stage');
  stage.append(felt, note, ...testRefill());
  const floor = make('div', 'cs-floor');
  floor.append(rules, stage, stats.element);
  page.append(head, floor);
  root.append(page);
  void findServer().catch(() => null).then((url) => {
    open = !!url;
    if (open) sitDown();
  });
  return close;
}
