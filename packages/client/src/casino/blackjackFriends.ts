// The open blackjack table, the screen's half: sitting down at the one on the casino floor, with whoever
// is there, and showing everyone's hands. The server deals; each player's own profile stakes and is paid.
import {
  handPays, handValue, versionProtocol, type BlackjackPlayer, type BlackjackServerMsg, type Outcome,
} from '@proxytable/shared';
import { findServer } from '../net/serverAddress.js';
import { act, profile } from '../progress/profile.js';
import { button, make } from '../progress/ui.js';
import { cardBack, cardFace } from './blackjackCards.js';
import { STATIONS } from './floor/plan.js';
import { knownName, playerId, type Machine } from './machine.js';
import { bell, chips, deal, jingle, register, womp } from './sound.js';
import { keepKey, seatKey } from './tableKey.js';

const STATION = STATIONS.findIndex((s) => s.kind === 'blackjack');
const RETRY_MS = 2000;
const n = (x: number): string => x.toLocaleString('en-US');

type Table = Extract<BlackjackServerMsg, { t: 'blackjackTable' }>;

export const OUTCOME: Record<Outcome, string> = { blackjack: 'Blackjack!', win: 'Wins', push: 'Tie', lose: 'Loses', bust: 'Bust' };

export interface Friends {
  /** Goes on the felt. */
  element: HTMLElement;
  /** Puts `amount` down for the next hand. */
  bet(amount: number): void;
  /** Whether a bet can be put down now. */
  canBet(): boolean;
  draw(): void;
  leave(): void;
}

/** `changed`: something here moved; `tell`: words for under the table; `full`: there is no chair for you. */
export function joinBlackjack(changed: () => void, tell: (words: string) => void, machine?: Machine, full?: () => void): Friends {
  let socket: WebSocket | null = null;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let gone = false;
  let sitting: { id: string; name: string } | null = null;
  let table: Table | null = null;
  /** One money move at a time, in the order the table sent them. */
  let paying: Promise<void> = Promise.resolve();
  const element = make('div', 'cs-bj-friends');
  const say = (msg: object): void => void (socket && socket.readyState !== 0 && socket.send(JSON.stringify({ t: 'blackjack', ...msg })));

  const status = make('p', 'pg-dim', 'Sitting down…');
  const sitDown = (): void => say({ a: 'open', station: STATION, name: knownName(), playerId: playerId(), key: seatKey() });
  element.append(status);

  const mine = (): BlackjackPlayer | null => (table ? table.players[table.seat] ?? null : null);
  const move = (name: 'hit' | 'stand' | 'double') => button(`cs-bet cs-move cs-${name}`, name[0]!.toUpperCase() + name.slice(1), () => say({ a: 'move', move: name }));
  const moves = make('div', 'cs-controls');
  const hitButton = move('hit');
  const standButton = move('stand');
  const doubleButton = move('double');
  moves.append(hitButton, standButton, doubleButton);
  const dealerTotal = make('span', 'cs-total');
  const dealer = make('div', 'cs-hand');
  const seats = make('div', 'cs-bj-seats');
  const turnLine = make('p', 'cs-said');

  function hand(title: string, total: HTMLElement, cards: HTMLElement): HTMLElement {
    const el = make('div', 'cs-seat');
    const name = make('div', 'cs-name');
    name.append(make('span', '', title), total);
    el.append(name, cards);
    return el;
  }

  /** What this player's own hand came to, or is waiting for. */
  function words(t: Table): string {
    const me = mine()!;
    if (me.outcome) {
      const paid = handPays(me.outcome, me.bet);
      if (me.outcome === 'blackjack') return `Blackjack! You won ${n(paid - me.bet)} Pizza Rolls.`;
      if (me.outcome === 'win') return `You win ${n(paid - me.bet)} Pizza Rolls.`;
      if (me.outcome === 'push') return `A tie: your ${n(me.bet)} back.`;
      return `${me.outcome === 'bust' ? 'Over 21' : 'The dealer wins'}. You lose ${n(me.bet)}.`;
    }
    if (t.phase === 'playing') {
      if (t.turn === t.seat) return 'Your move: hit or stand?';
      return `${t.players[t.turn!]?.name ?? 'Someone'} is choosing…`;
    }
    if (me.bet) return 'Bet down. Waiting for the others (30 seconds at most).';
    return 'Put your bet down to be dealt in.';
  }

  /** How many cards and bets were down, and whose turn it was, to hear what is new. */
  let cardsDown = 0;
  let betsDown = 0;
  let turnOf: number | null = null;
  function draw(): void {
    const t = table;
    if (!t) return;
    const me = mine();
    if (!me) return;
    const cards = t.dealer.length + t.players.reduce((sum, who) => sum + (who?.cards.length ?? 0), 0);
    const bets = t.players.filter((who) => who?.bet).length;
    if (cards > cardsDown) deal(Math.min(8, cards - cardsDown));
    if (bets > betsDown) chips(3);
    if (t.turn === t.seat && turnOf !== t.seat) bell();
    [cardsDown, betsDown, turnOf] = [cards, bets, t.turn];
    const hidden = t.phase === 'playing';
    dealer.replaceChildren(...(t.dealer.length ? [...t.dealer.map(cardFace), ...(hidden ? [cardBack()] : [])] : [cardBack(), cardBack()]));
    dealerTotal.textContent = t.dealer.length ? String(handValue(t.dealer).total) : '';
    seats.replaceChildren(...t.players.flatMap((who, i) => {
      if (!who) return [];
      const total = make('span', 'cs-total', who.cards.length ? String(handValue(who.cards).total) : '');
      const cards = make('div', 'cs-hand');
      cards.append(...who.cards.map(cardFace));
      const el = hand(`${who.name}${i === t.seat ? ' (you)' : ''}${who.here ? '' : ' (gone)'}`, total, cards);
      el.classList.toggle('turn', t.turn === i);
      el.append(make('div', 'pg-dim', who.outcome ? OUTCOME[who.outcome] : who.bet ? `Bet ${n(who.bet)}` : 'No bet yet'));
      return [el];
    }));
    machine?.show({
      table: t.id,
      seat: t.seat,
      dealer: t.dealer,
      back: hidden && t.dealer.length ? 1 : 0,
      house: t.dealer.length ? handValue(t.dealer).total : 0,
      hands: t.players.flatMap((who, seat) => (who ? [{ seat, cards: who.cards, bet: who.bet, total: who.cards.length ? handValue(who.cards).total : 0, name: who.name, words: who.outcome ? OUTCOME[who.outcome] : who.here ? '' : 'gone', turn: t.turn === seat }] : [])),
    });
    const myTurn = t.turn === t.seat;
    moves.hidden = !myTurn;
    doubleButton.hidden = !myTurn || me.cards.length !== 2 || profile().rolls < me.bet;
    turnLine.textContent = words(t);
    changed();
  }

  /** The hand this visit has a stake on; leaving the table forgets it, and the stake with it. */
  let held: string | null = null;
  /** Settles a stake on a hand whose end was not seen; 'push' gives it back. Nothing when it was paid. */
  function close(round: string | null, outcome: Outcome, bet?: number): void {
    if (round === null) return;
    paying = paying.then(async () => {
      const down = profile().tableStake;
      if (down?.round !== round || down.over) return;
      // A double whose update was missed: its extra is staked first. If it cannot be afforded, the
      // hand is paid on what was staked.
      if (bet !== undefined && bet > down.bet) await act({ k: 'bjTable', round, bet });
      await act({ k: 'bjTableEnd', round, outcome });
    });
  }

  /** The profile keeps up with the table: stakes what is down, and takes what it paid. */
  function settle(t: Table): void {
    const me = t.players[t.seat];
    const round = `${t.id}:${t.round}`;
    // A hand staked in this visit that the table has moved past: the connection was down when it
    // ended, and nobody can say how it went, so the stake comes back.
    if (held !== null && held !== round) {
      // The server says how the hand before went; one it cannot speak for gives the stake back.
      const known = t.last && held === `${t.id}:${t.last.round}` ? t.last : undefined;
      close(held, known?.outcome ?? 'push', known?.bet);
      held = null;
    }
    if (!me?.bet || t.phase === 'betting') return;
    held = round;
    paying = paying.then(async () => {
      const staked = profile().tableStake;
      if (staked?.round !== round || (!staked.over && staked.bet < me.bet)) await act({ k: 'bjTable', round, bet: me.bet });
      const now = profile().tableStake;
      if (!me.outcome || now?.round !== round || now.over) return;
      await act({ k: 'bjTableEnd', round, outcome: me.outcome });
      if (me.outcome === 'blackjack') jingle(false);
      else if (me.outcome === 'win') register();
      else if (me.outcome === 'push') chips(2);
      else womp();
    });
  }

  function seated(t: Table): void {
    const before = table;
    table = t;
    sitting = { id: t.id, name: t.players[t.seat]?.name ?? '' };
    if (before?.id !== t.id) {
      const count = make('p', 'pg-dim', 'An open table: anyone in the casino can sit down and leave when they like.');
      element.replaceChildren(count, hand('Dealer', dealerTotal, dealer), seats, turnLine, moves);
    }
    settle(t);
    draw();
  }

  // A hand staked before the app was closed or reloaded: sit back down to hear how it went.
  const saved = profile().tableStake;
  if (saved && !saved.over) {
    held = saved.round;
    sitting = { id: saved.round.split(':')[0]!, name: knownName() };
  }

  async function connect(url: string): Promise<void> {
    const ws = new WebSocket(url, versionProtocol());
    socket = ws;
    ws.onopen = () => {
      if (ws !== socket) return;
      if (sitting) say({ a: 'sit', table: sitting.id, name: sitting.name, playerId: playerId(), key: seatKey(sitting.id) });
      else sitDown();
    };
    ws.onmessage = (event) => {
      if (ws !== socket || gone || typeof event.data !== 'string') return;
      let msg: BlackjackServerMsg | { t: 'error'; text: string };
      try {
        msg = JSON.parse(event.data) as typeof msg;
      } catch {
        return;
      }
      if (msg.t === 'blackjackTable') {
        keepKey(msg.id);
        seated(msg);
      } else if (msg.t === 'blackjackError' || msg.t === 'error') {
        tell(msg.text);
        if (msg.text === 'That table is gone.' && sitting) {
          // The server forgot the hand: a stake on it comes back.
          close(held, 'push');
          held = null;
          sitting = null;
          table = null;
          element.replaceChildren(status);
          sitDown();
          changed();
        } else if (!table) {
          // No chair, so you play the dealer by yourself.
          sitting = null;
          full?.();
        }
      }
    };
    ws.onclose = () => {
      if (ws !== socket || gone) return;
      // Never got in, and nothing is staked there: you play the dealer by yourself.
      if (!table && held === null && full) return full();
      tell('The connection dropped. Reconnecting…');
      retry = setTimeout(() => void connect(url), RETRY_MS);
    };
  }

  void findServer().then((url) => {
    if (gone) return;
    if (!url) {
      full?.();
      return;
    }
    void connect(url);
  });

  return {
    element,
    bet: (amount) => say({ a: 'bet', amount }),
    canBet: () => !!table && table.phase !== 'playing' && (table.phase === 'done' || !mine()?.bet),
    draw,
    leave() {
      gone = true;
      // Getting up in the middle of a hand gives the stake up.
      if (table?.phase === 'playing' && held === `${table.id}:${table.round}`) close(held, 'lose');
      // Before the table has answered, a stake brought back from last time keeps its seat: getting
      // up now would return a hand that may already be lost.
      if (table || held === null) say({ a: 'leave' });
      clearTimeout(retry);
      socket?.close();
      socket = null;
    },
  };
}
