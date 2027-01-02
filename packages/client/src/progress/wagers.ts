// The bets once they are placed (bookie/zone.ts is where that happens): they lock when the game
// starts. A rules game settles them from what the server reports; at the free table, where the
// server does not judge, someone says who won. Nothing is sent to the others.
import './wagers.css';
import { hasCasino, hasSportsbook, marketOf, wagerPays, wagerStats, wagerWon, wagerXp, wasPlayed, type GameFacts, type Leg, type ReceiptRow, type ServerMsg, type Wager } from '@proxytable/shared';
import { onServerMessage } from '../net/serverBus.js';
import { act, profile, profileState } from './profile.js';
import { button, make } from './ui.js';

/** At the free table the result can be told once everyone has had this many turns. */
const EARLIEST_TURNS = 2;
/** How long a rules game's bets wait for the other players' figures. */
const WAIT_MS = 8000;

export interface GameBets {
  room: string;
  names: string[];
  turn: number;
  rules: boolean;
  life: number[];
  libraryCounts: number[];
  /** Watching without a seat: nothing of the game's result is sent to them as a player's is. */
  watching?: boolean;
  /** The rules game is over, so the life totals shown are the last. */
  over?: boolean;
}

const n = (value: number): string => value.toLocaleString('en-US');
const betsIn = (room: string): Wager[] => (profile().wagers ?? []).filter((w) => w.room === room);
const pays = wagerPays;

/* ------------------------------------------------------------------ before the game */

/** The table as it stands while bets are taken. */
export interface ZoneBets {
  names: readonly string[];
  startingLife: number;
  rules: boolean;
}

/** A bet that still makes sense: everyone it is about sits where they did, and the settings are the same. */
const stands = (w: Leg, at: ZoneBets): boolean =>
  (w.name === '' || at.names[w.seat] === w.name) && (w.foe === undefined || at.names[w.foe] === w.foeName)
  && w.startingLife === at.startingLife && w.players === at.names.length && (at.rules || !marketOf(w.kind)?.rulesOnly);

let sweeping = false;
let swept = '';
/**
 * Called each time the room is drawn before its game starts. `at`: the Bookie Zone is open; null: it
 * is closed, so what was staked and not locked comes back; undefined: the server has not said yet.
 */
export function beforeGame(room: string, at: ZoneBets | null | undefined): void {
  endGame();
  if (sweeping || !room) return;
  // Bets on a room that was left before its game come back.
  if (swept !== room) {
    swept = room;
    if (profile().wagers?.length) return void act({ k: 'wagerSweep', room });
  }
  const stale = betsIn(room).filter((w) => w.locked || at === null || (at && !(w.legs ?? [w]).every((leg) => stands(leg, at))));
  if (!stale.length) return;
  sweeping = true;
  void (async () => {
    // A locked bet whose game is gone is lost.
    if (stale.some((w) => w.locked)) await act({ k: 'wagerSweep', room });
    for (const w of stale) if (!w.locked) await act({ k: 'wagerCancel', id: w.id });
  })().finally(() => void (sweeping = false));
}

/* ------------------------------------------------------------------ while the game runs */

let game: (GameBets & { opened: number[] }) | null = null;
let chip: HTMLElement | null = null;
let ledger = false;
let chipDrawn = '';
/** The last rules game's end: who won, and then each seat's figures, in either order. */
let result: Extract<ServerMsg, { t: 'gameResult' }> | null = null;
let receipts: Extract<ServerMsg, { t: 'tableReceipts' }> | null = null;
let waiting: ReturnType<typeof setTimeout> | undefined;

/** How the bets on one game have gone: won less staked, and how many are still to be judged. */
export interface WagerOutcome {
  net: number;
  judged: number;
  pending: number;
}
const outcomes = new Map<string, WagerOutcome>();
const watchers = new Set<() => void>();

/** For the end-of-match screen; null when nothing was bet on the game. */
export function wagerOutcome(gameId: string): WagerOutcome | null {
  const came = outcomes.get(gameId);
  if (came) return came;
  const riding = (profile().wagers ?? []).filter((w) => w.locked).length;
  return riding ? { net: 0, judged: 0, pending: riding } : null;
}

export function onWagerOutcome(fn: () => void): () => void {
  watchers.add(fn);
  return () => void watchers.delete(fn);
}

/** One at a time: two at once would each count the same bets. */
let settling: Promise<void> = Promise.resolve();

function settle(room: string, facts: GameFacts, final: boolean, gameId?: string, left = false): Promise<void> {
  settling = settling.then(async () => {
    const before = betsIn(room);
    if (!before.length) return;
    const { level } = profile();
    const casino = hasCasino(profile());
    const came = await act({ k: 'wagerSettle', room, facts, final });
    const open = betsIn(room);
    const judged = before.filter((w) => !open.some((o) => o.id === w.id));
    if (!judged.length) return;
    // Worked out from the bets themselves: the game's own pay lands in the purse about now too.
    const back = judged.reduce((sum, w) => {
      const hit = wagerWon(w, facts);
      return sum + (hit === null || (hit && facts.byHand) ? w.amount : hit ? pays(w) : 0);
    }, 0);
    const net = back - judged.reduce((sum, w) => sum + w.amount, 0);
    if (gameId) {
      const was = outcomes.get(gameId);
      outcomes.set(gameId, { net: (was?.net ?? 0) + net, judged: (was?.judged ?? 0) + judged.length, pending: open.length });
      for (const fn of [...watchers]) fn();
    }
    const xp = wagerXp(judged.reduce((sum, w) => sum + (wagerWon(w, facts) && !facts.byHand ? pays(w) : 0), 0));
    const now = profile();
    const up = `${now.level > level ? ` You reached level ${now.level}!` : ''}${!casino && hasCasino(now) ? ' The Casino is open.' : ''}`;
    const note = !came.ok ? (came.reason ?? '') : !wasPlayed(facts.turns) ? `The game ended before one whole turn, so your wagers were called off. ${n(back)} Pizza Rolls came back.` : facts.byHand && back > 0 ? `A fix decided this game, so winning wagers only give their stake back: ${n(back)} Pizza Rolls.` : back > 0 ? `Your wagers paid ${n(back)} Pizza Rolls${xp ? ` and ${n(xp)} XP` : ''}!${up}` : 'No wager came in this time.';
    const toast = make('div', 'wg-toast', left ? `The game you left is over. ${note}` : note);
    toast.setAttribute('role', 'status');
    document.body.append(toast);
    setTimeout(() => toast.remove(), 7000);
    chipDrawn = '';
    drawChip();
  });
  return settling;
}

/** What the end-of-match rows everyone is sent tell: who won, what each did, how long it took. */
function factsOf(all: readonly ReceiptRow[], names: readonly string[], life: readonly number[], turns: number): GameFacts {
  const rows = new Map(all.map((r) => [r.seat, r]));
  return {
    winner: all.find((r) => r.won)?.seat ?? null,
    life: [...life],
    turns,
    seconds: all.find((r) => r.seconds !== undefined)?.seconds ?? null,
    stats: names.map((_, seat) => {
      const stats = rows.get(seat)?.stats;
      return stats ? wagerStats(stats) : null;
    }),
    advanced: names.map((_, seat) => rows.get(seat)?.advanced ?? null),
    names: names.map((name, seat) => rows.get(seat)?.name ?? name),
    byHand: all.some((r) => r.byHand),
  };
}

function judgeWatched(at: GameBets): void {
  if (at.over && receipts?.gameId) void settle(at.room, factsOf(receipts.rows, at.names, at.life, at.turn), true, receipts.gameId);
}

/** The rooms whose game was watched with a bet on it, and left: the home screen asks the server how those ended. A player who leaves loses their bets. */
export const betsLeftBehind = (): string[] => [...new Set((profile().wagers ?? []).filter((w) => w.locked && w.watched).map((w) => w.room))];

export function settleLeftBehind({ room, life, turns, rows }: Extract<ServerMsg, { t: 'gameEnded' }>): void {
  const names = life.map((_, seat) => rows.find((r) => r.seat === seat)?.name ?? '');
  // Another server may have had a room of the same id: the bets are to be about these players.
  if (betsIn(room).some((w) => !w.watched || !(w.legs ?? [w]).every((leg) => leg.players === names.length && (leg.name === '' || names[leg.seat] === leg.name)))) return;
  void settle(room, factsOf(rows, names, life, turns), true, undefined, true);
}

function judge(): void {
  const at = game;
  if (at?.rules && at.watching) return judgeWatched(at);
  if (!at?.rules || !result || receipts?.gameId !== result.gameId) return;
  const rows = receipts.rows;
  const facts: GameFacts = {
    winner: result.draw || !result.table.some((p) => p.won) ? null : result.table.findIndex((p) => p.won),
    life: result.table.map((p) => p.life),
    turns: at.turn,
    seconds: result.seconds,
    stats: result.table.map((_, seat) => {
      const stats = rows.find((r) => r.seat === seat)?.stats;
      return stats ? wagerStats(stats) : null;
    }),
    advanced: result.table.map((_, seat) => rows.find((r) => r.seat === seat)?.advanced ?? null),
    names: result.table.map((p) => p.name),
    byHand: result.table.some((p) => p.byHand),
  };
  const all = facts.stats.every(Boolean);
  clearTimeout(waiting);
  const { gameId } = result;
  void settle(at.room, facts, all, gameId);
  // A player whose figures never come (a computer player has none) must not hold the bets for good.
  if (!all) waiting = setTimeout(() => void settle(at.room, facts, true, gameId), WAIT_MS);
}

onServerMessage((message: ServerMsg) => {
  if (message.t === 'gameResult') result = message;
  // A game against the computer reports this way: it counts for bets only on the test page.
  else if (message.t === 'botResult' && profileState().test) result = message.result;
  else if (message.t === 'tableReceipts') receipts = message;
  else return;
  judge();
});

/**
 * Nothing shows of the bets while a game runs. Only the free table, which cannot tell who won, gets a
 * button to say how the game went, once it can have been decided.
 */
function drawChip(): void {
  const at = game;
  const bets = at ? betsIn(at.room) : [];
  if (!at || at.rules || !bets.length || at.turn <= at.names.length * EARLIEST_TURNS) {
    chip?.remove();
    chip = null;
    return;
  }
  chip ??= make('aside', 'wg-ledger');
  // On the page itself: the table is redrawn from scratch and would take it along.
  if (!chip.isConnected) document.body.append(chip);
  const now = JSON.stringify([bets, ledger, at.names]);
  if (now === chipDrawn && chip.firstChild) return;
  chipDrawn = now;
  const toggle = button('wg-chip', 'Settle wagers', () => {
    ledger = !ledger;
    drawChip();
  });
  if (!ledger) return void chip.replaceChildren(toggle);
  const box = make('div', 'wg-ledger-body');
  const winner = make('select');
  winner.setAttribute('aria-label', 'Winner');
  winner.append(...[...at.names, 'Nobody (a draw)'].map((name, i) => {
    const item = make('option', '', name);
    item.value = String(i);
    return item;
  }));
  const inputs = new Map<number, HTMLInputElement>();
  const rows: HTMLElement[] = [];
  for (const seat of new Set(bets.flatMap((w) => w.legs ?? [w]).filter((leg) => leg.kind === 'draws').map((leg) => leg.seat))) {
    const input = make('input');
    input.type = 'number';
    input.min = '0';
    input.value = String(Math.max(0, (at.opened[seat] ?? 0) - (at.libraryCounts[seat] ?? 0)));
    input.setAttribute('aria-label', `Cards ${at.names[seat]} drew`);
    inputs.set(seat, input);
    const row = make('label', '', `${at.names[seat]} drew `);
    row.append(input);
    rows.push(row);
  }
  const over = button('wg-chip', 'The game is over', () => {
    // Read now: the form is not redrawn when life or the turn moves on.
    const at = game;
    if (!at) return;
    const picked = Number(winner.value);
    const started = Math.min(...bets.map((w) => w.locked ?? Date.now()));
    void settle(at.room, {
      winner: picked < at.names.length ? picked : null,
      life: [...at.life],
      turns: at.turn,
      seconds: Math.round((Date.now() - started) / 1000),
      stats: at.names.map((_, seat) => (inputs.has(seat) ? { draws: Math.max(0, Math.floor(Number(inputs.get(seat)!.value) || 0)) } : null)),
    }, true);
  });
  const label = make('label', '', 'Winner ');
  label.append(winner);
  box.append(make('p', 'wg-about', 'When the game is over, say how it went. Life is read off the table.'), label, ...rows, over);
  chip.replaceChildren(toggle, box);
}

function endGame(): void {
  game = null;
  ledger = false;
  chip?.remove();
  chip = null;
}

/** Called each time the game is drawn, for a seated player or a watcher: the bets lock. */
export function showGameWagers(next: GameBets | null): void {
  if (!next || !hasSportsbook(profile())) return endGame();
  if (game?.room !== next.room) {
    result = receipts = null;
    game = { ...next, opened: next.libraryCounts };
    chipDrawn = '';
  } else game = { ...next, opened: game.opened };
  if (betsIn(next.room).some((w) => !w.locked)) void act({ k: 'wagerLock', room: next.room, ...(next.watching ? { watching: true } : {}) }).then(drawChip);
  drawChip();
  if (next.watching) judge();
}

export function hideWagers(): void {
  endGame();
}
