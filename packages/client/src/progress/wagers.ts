// The wager window at the left of an online game: place a bet early, and it is settled when the game
// ends. A rules game settles itself from what the server reports; at the free table someone says who
// won. The bets are each player's own: nothing is sent to the others.
import './wagers.css';
import { testRefill } from '../casino/refill.js';
import { BETS, DRAW_RANGES, chance, describeWager, lifeRanges, timesFor, type GameFacts, type ServerMsg, type WagerKind } from '@proxytable/shared';
import { onServerMessage } from '../net/serverBus.js';
import { act, profile, profileState } from './profile.js';
import { button, make } from './ui.js';

/** Bets close once everyone has had this many turns. */
const OPEN_TURNS = 2;

export interface WagerTable {
  room: string;
  /** Seats by name, and the bettor's own. */
  names: string[];
  mine: number;
  startingLife: number;
  turn: number;
  rules: boolean;
  life: number[];
  /** Cards gone from each library since the game was first seen: a starting figure for the draws. */
  libraries: number[];
}

let table: WagerTable | null = null;
let shut = false;
let note = '';
let amount: number = BETS[0];
let panel: { element: HTMLElement; draw(): void } | null = null;
let started: { room: string; libraries: number[] } | null = null;
/** The last rules game's result, waiting for every seat's draws. */
let result: Extract<ServerMsg, { t: 'gameResult' }> | null = null;
let receipts: Extract<ServerMsg, { t: 'tableReceipts' }> | null = null;

const open = (): number => (table ? Math.max(0, table.names.length * OPEN_TURNS - table.turn + 1) : 0);

async function settle(facts: GameFacts): Promise<void> {
  if (!table) return;
  const before = profile().rolls;
  const came = await act({ k: 'wagerSettle', room: table.room, facts });
  const back = profile().rolls - before;
  note = !came.ok ? (came.reason ?? '') : back > 0 ? `Your wagers paid ${back.toLocaleString('en-US')} Pizza Rolls!` : 'No wager came in this time.';
  panel?.draw();
}

/** A rules game's end arrives in two messages, in either order: who won, and every seat's draws. */
function judge(): void {
  if (!table?.rules || !result || receipts?.gameId !== result.gameId) return;
  const draws = table.names.map((_, seat) => receipts!.rows.find((r) => r.seat === seat)?.stats?.draws ?? null);
  const winner = result.draw ? null : result.table.findIndex((p) => p.won);
  const facts = { winner: winner === -1 ? null : winner, life: result.table.map((p) => p.life), draws };
  result = null;
  receipts = null;
  if (profile().wagers?.some((w) => w.room === table!.room)) void settle(facts);
}

onServerMessage((message: ServerMsg) => {
  if (message.t === 'gameResult') result = message;
  // A game against the computer reports this way: it counts for bets only on the test page.
  else if (message.t === 'botResult' && profileState().test) result = message.result;
  else if (message.t === 'tableReceipts') receipts = message;
  else return;
  judge();
});

const choose = (label: string, options: readonly string[]): [HTMLElement, HTMLSelectElement, (next: readonly string[]) => void] => {
  const select = make('select');
  select.setAttribute('aria-label', label);
  let shown = '';
  const fill = (next: readonly string[]): void => {
    if (next.join('\n') === shown) return;
    shown = next.join('\n');
    const was = select.value;
    select.replaceChildren(...next.map((text, i) => {
      const option = make('option', '', text);
      option.value = String(i);
      return option;
    }));
    select.value = was && Number(was) < next.length ? was : '0';
  };
  fill(options);
  const row = make('label', 'wg-row');
  row.append(make('span', '', label), select);
  return [row, select, fill];
};

function build(): { element: HTMLElement; draw(): void } {
  const element = make('aside', 'wg-panel');
  element.setAttribute('aria-label', 'Wagers');
  const tab = button('st-btn wg-tab', 'Wagers', () => {
    shut = false;
    draw();
  });
  const body = make('section', 'wg-body');
  const head = make('div', 'wg-head');
  head.append(make('h3', '', 'Wagers'), button('st-btn wg-hide', 'Hide', () => {
    shut = true;
    draw();
  }));
  const purse = make('p', 'wg-purse');
  const when = make('p', 'pg-dim');
  const KINDS: readonly (readonly [WagerKind, string])[] = [['winner', 'Who wins'], ['life', 'My life at the end'], ['exact', 'My exact life'], ['draws', 'Cards drawn']];
  const [kindRow, kind] = choose('Bet on', KINDS.map((k) => k[1]));
  const [whoRow, who, fillWho] = choose('Player', ['']);
  const [pickRow, pick, fillPick] = choose('Guess', ['']);
  const exact = make('input');
  exact.type = 'number';
  exact.min = '1';
  exact.value = '10';
  exact.setAttribute('aria-label', 'Exact life');
  const exactRow = make('label', 'wg-row');
  exactRow.append(make('span', '', 'Life'), exact);
  const amounts = BETS.map((value) => button('st-btn wg-bet', String(value), () => {
    amount = value;
    draw();
  }));
  const betRow = make('div', 'wg-bets');
  betRow.append(...amounts);
  const odds = make('p', 'wg-odds');
  const place = button('st-btn wg-place', 'Place wager', () => {
    if (!table) return;
    const ask = picked();
    void act({ k: 'wagerPlace', room: table.room, amount, ...ask }).then((came) => {
      note = came.ok ? '' : (came.reason ?? 'That did not go through.');
      draw();
    });
  });
  const form = make('div');
  form.append(kindRow, whoRow, pickRow, exactRow, betRow, odds, place);
  const list = make('div', 'wg-list');
  const [winnerRow, winner, fillWinner] = choose('Winner', ['']);
  const drawnBox = make('div');
  const drawn = new Map<number, HTMLInputElement>();
  const over = button('st-btn wg-settle', 'The game is over', () => {
    if (!table) return;
    const at = Number(winner.value);
    void settle({
      winner: at < table.names.length ? at : null,
      life: [...table.life],
      draws: table.names.map((_, seat) => (drawn.has(seat) ? Math.max(0, Math.floor(Number(drawn.get(seat)!.value) || 0)) : null)),
    });
  });
  const ending = make('div', 'wg-ending');
  ending.append(make('p', 'pg-dim', 'When the game is over, say how it went. Life is read off the table.'), winnerRow, drawnBox, over);
  const said = make('p', 'wg-said');
  said.setAttribute('aria-live', 'polite');
  body.append(head, purse, when, form, list, ending, said, ...testRefill());
  element.append(tab, body);
  for (const control of [kind, who, pick]) control.addEventListener('change', () => draw());
  exact.addEventListener('input', () => draw());

  function picked(): { kind: WagerKind; seat: number; pick: number; names: string[]; mine: number; startingLife: number } {
    const t = table!;
    const k = KINDS[Number(kind.value)]![0];
    const seat = k === 'winner' || k === 'draws' ? Number(who.value) : t.mine;
    const value = k === 'winner' ? 0 : k === 'exact' ? Math.floor(Number(exact.value) || 0) : Number(pick.value);
    return { kind: k, seat, pick: value, names: t.names, mine: t.mine, startingLife: t.startingLife };
  }

  function draw(): void {
    const t = table;
    element.hidden = !t;
    if (!t) return;
    tab.hidden = !shut;
    body.hidden = shut;
    const p = profile();
    const bets = (p.wagers ?? []).filter((w) => w.room === t.room);
    purse.textContent = `${p.rolls.toLocaleString('en-US')} Pizza Rolls`;
    const left = open();
    when.textContent = left ? `Bets close after everyone’s second turn (${left} turn${left === 1 ? '' : 's'} left).` : 'Betting is closed for this game.';
    form.hidden = !left;
    if (left) {
      const k = KINDS[Number(kind.value)]![0];
      whoRow.hidden = k !== 'winner' && k !== 'draws';
      fillWho(t.names.map((name, i) => (i === t.mine ? `${name} (you)` : name)));
      pickRow.hidden = k === 'winner' || k === 'exact';
      fillPick(k === 'draws' ? DRAW_RANGES.map((r) => r.label) : lifeRanges(t.startingLife).map((r) => r.label));
      exactRow.hidden = k !== 'exact';
      amounts.forEach((b, i) => b.setAttribute('aria-pressed', String(BETS[i] === amount)));
      const odd = chance(picked(), p.matches);
      odds.textContent = odd
        ? `About 1 in ${odd > 0.4 ? Math.round(10 / odd) / 10 : Math.round(1 / odd)} · a win pays ${Math.floor(amount * timesFor(odd)).toLocaleString('en-US')}`
        : `Guess from 1 to ${t.startingLife * 2}.`;
      place.disabled = !odd || p.rolls < amount;
    }
    list.replaceChildren(...bets.map((w) => {
      const line = make('div', 'wg-line');
      line.append(make('span', '', `${describeWager(w)}: ${w.amount} to win ${Math.floor(w.amount * w.times).toLocaleString('en-US')}`));
      if (left) line.append(button('st-btn wg-back', 'Take back', () => void act({ k: 'wagerCancel', id: w.id }).then(draw)));
      return line;
    }));
    // Not while bets are open: or one could be placed on how things stand and settled at once.
    ending.hidden = t.rules || !bets.length || left > 0;
    if (!ending.hidden) {
      fillWinner([...t.names, 'Nobody (a draw)']);
      const seats = [...new Set(bets.filter((w) => w.kind === 'draws').map((w) => w.seat))];
      for (const seat of [...drawn.keys()]) if (!seats.includes(seat)) drawn.delete(seat);
      for (const seat of seats) {
        if (drawn.has(seat)) continue;
        const input = make('input');
        input.type = 'number';
        input.min = '0';
        input.value = String(t.libraries[seat] ?? 0);
        input.setAttribute('aria-label', `Cards ${t.names[seat]} drew`);
        drawn.set(seat, input);
      }
      drawnBox.replaceChildren(...seats.map((seat) => {
        const row = make('label', 'wg-row');
        row.append(make('span', '', `${t.names[seat]} drew`), drawn.get(seat)!);
        return row;
      }));
    }
    said.textContent = note;
  }

  return { element, draw };
}

/** Called each time the table is drawn; null where there is nobody to bet with. */
export function showWagers(next: (Omit<WagerTable, 'libraries'> & { libraryCounts: number[] }) | null): void {
  if (!next) return hideWagers();
  const { libraryCounts, ...rest } = next;
  if (started?.room !== rest.room) {
    started = { room: rest.room, libraries: libraryCounts };
    note = '';
    shut = false;
    // A bet on a game that was walked away from comes back.
    if (profile().wagers?.some((w) => w.room !== rest.room)) void act({ k: 'wagerRefund', room: rest.room });
  }
  table = { ...rest, libraries: libraryCounts.map((count, i) => Math.max(0, (started!.libraries[i] ?? count) - count)) };
  panel ??= build();
  // On the page itself: the table is redrawn from scratch and would take the window with it.
  if (!panel.element.isConnected) document.body.append(panel.element);
  panel.draw();
}

export function hideWagers(): void {
  panel?.element.remove();
  panel = null;
  table = null;
  started = null;
  result = null;
  receipts = null;
}
