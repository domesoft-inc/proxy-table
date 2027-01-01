// Wagers on an online game of Magic. The betting board sits at the left of the waiting room; the bets
// lock when the game starts. A rules game settles them from what the server reports; at the free
// table, where the server does not judge, someone says who won. Nothing is sent to the others.
import './wagers.css';
import { testRefill } from '../casino/refill.js';
import {
  MARKETS, PARLAY_LEGS, PARLAY_MAX_TIMES, WAGER_KINDS, WAGER_STATS, chance, describeLeg, legResult, parlayBack, parlayTimes, rangesFor, sameQuestion, seenFor, timesFor,
  type GameFacts, type Market, type Profile, type ServerMsg, type Wager, type WagerKind, type WagerLeg,
} from '@proxytable/shared';
import { hasCasino, hasSportsbook, wagerPays, wagerXp } from '@proxytable/shared';
import { onServerMessage } from '../net/serverBus.js';
import { getPref, setPref } from '../prefs.js';
import { picture } from '../casino/pictures.js';
import { act, profile, profileState } from './profile.js';
import { button, make } from './ui.js';

/** At the free table the result can be told once everyone has had this many turns. */
const EARLIEST_TURNS = 2;
/** How long a rules game's bets wait for the other players' figures. */
const WAIT_MS = 8000;

export interface LobbyBets {
  room: string;
  /** Seats by name, and the bettor's own; -1 for someone watching. */
  names: string[];
  mine: number;
  startingLife: number;
  rules: boolean;
}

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

let amount = 25;
let tab: Market['group'] = 'match';
let subject = 0;
let exactLife = 10;
let note = '';
/** The legs on the slip, not yet placed, and the room they are about. */
let picks: (Pick<WagerLeg, 'kind' | 'seat' | 'pick' | 'name'> & { startingLife: number })[] = [];
let picksRoom = '';

/** Whether the Sportsbook is folded open; kept, so it stays as the player left it. */
const OPEN = 'wagersOpen';
const isOpen = (): boolean => getPref<boolean>(OPEN, false) === true;

/* ------------------------------------------------------------------ the board in the waiting room */

let lobby: LobbyBets | null = null;
let board: HTMLElement | null = null;
let drawn = '';
/** The icon at the left that opens the board and puts it away. */
let icon: HTMLButtonElement | null = null;

function drawIcon(at: LobbyBets): void {
  if (!icon) return;
  const open = isOpen();
  const riding = betsIn(at.room).length;
  icon.setAttribute('aria-expanded', String(open));
  icon.setAttribute('aria-label', `${open ? 'Hide' : 'Open'} the Sportsbook${riding ? `, ${riding} wagers placed` : ''}`);
  icon.title = open ? 'Hide the Sportsbook' : 'Open the Sportsbook';
  icon.replaceChildren(picture('🏆', 'wg-icon-art', ''), make('span', '', open ? 'Hide' : 'Wagers'), ...(riding ? [make('b', 'wg-badge', String(riding))] : []));
}

/** Whether a leg no longer makes sense: the player left the seat, or the settings changed. */
const gone = (at: LobbyBets, leg: Pick<WagerLeg, 'kind' | 'seat'> & { name: string }, startingLife: number): boolean =>
  (leg.name !== '' && at.names[leg.seat] !== leg.name)
  || ((leg.kind === 'life' || leg.kind === 'exact') && startingLife !== at.startingLife)
  || (MARKETS[leg.kind].rulesOnly && !at.rules);

/** Open bets that no longer make sense come back, and such legs leave the slip. */
function prune(at: LobbyBets): void {
  for (const w of betsIn(at.room)) {
    if (w.locked) continue;
    if (w.legs.some((leg) => gone(at, leg, w.startingLife))) void act({ k: 'wagerCancel', id: w.id }).then(draw);
  }
  const kept = picks.filter((leg) => leg.seat < at.names.length && !gone(at, leg, leg.startingLife));
  // The same list while nothing left it: a bet being placed tells by that whether to empty it.
  if (kept.length !== picks.length) picks = kept;
}

/** Puts an outcome on the slip, or takes it off again; it replaces another answer to the same question. */
function choose(kind: WagerKind, seat: number, pick: number): void {
  const had = picks.some((l) => sameQuestion(l, { kind, seat }) && l.seat === seat && l.pick === pick);
  const rest = picks.filter((l) => !sameQuestion(l, { kind, seat }));
  if (!had && rest.length >= PARLAY_LEGS) note = `A parlay takes at most ${PARLAY_LEGS} legs.`;
  else {
    const name = MARKETS[kind].seat || kind === 'winner' || kind === 'mostlife' ? (lobby?.names[seat] ?? '') : '';
    picks = had ? rest : [...rest, { kind, seat, pick, name, startingLife: lobby?.startingLife ?? 0 }];
    note = '';
  }
  draw();
}

function place(): void {
  const at = lobby;
  if (!at || !picks.length) return;
  const legs = picks;
  void act({ k: 'wagerPlace', room: at.room, amount, legs, names: at.names, mine: at.mine, startingLife: at.startingLife }).then((came) => {
    note = came.ok ? '' : (came.reason ?? 'That did not go through.');
    if (came.ok && picks === legs) picks = [];
    draw();
  });
}

const oddsOf = (kind: WagerKind, seat: number, pick: number): number =>
  lobby ? chance({ kind, seat, pick, names: lobby.names, mine: lobby.mine, startingLife: lobby.startingLife }, profile().matches) : 0;

/** One outcome: how likely, what it multiplies by, and the button that puts it on the slip. */
function option(label: string, kind: WagerKind, seat: number, pick: number): HTMLElement {
  const p = oddsOf(kind, seat, pick);
  const bet = button('wg-option', '', () => choose(kind, seat, pick));
  const on = picks.some((l) => l.kind === kind && l.seat === seat && l.pick === pick);
  const bar = make('span', 'wg-bar');
  bar.setAttribute('style', `--at: ${Math.round(p * 100)}%`);
  bet.append(make('span', 'wg-label', label), bar,
    make('span', 'wg-chance', `${p < 0.01 ? '<1' : Math.round(p * 100)}%`),
    make('span', 'wg-times', `${timesFor(p)}×`), make('span', 'wg-back', on ? '✓ on slip' : 'add'));
  bet.disabled = !p;
  bet.setAttribute('aria-pressed', String(on));
  bet.setAttribute('aria-label', `${on ? 'Take off' : 'Add'} ${label}, ${timesFor(p)} times`);
  return bet;
}

/** What the profile remembers about the thing bet on. */
function history(kind: WagerKind, seat: number): string {
  const at = lobby!;
  const seen = seenFor({ kind, seat, names: at.names, mine: at.mine }, profile().matches);
  if (!seen.length) return 'Nothing remembered yet: these odds are a plain guess.';
  const average = seen.reduce((a, b) => a + b, 0) / seen.length;
  const unit = kind === 'clock' ? ' minutes' : '';
  return `${seen.length} game${seen.length === 1 ? '' : 's'} remembered: average ${Math.round(average * 10) / 10}${unit}, from ${Math.min(...seen)} to ${Math.max(...seen)}.`;
}

/** Everyone at the table, as your match history knows them. */
function form(): HTMLElement {
  const at = lobby!;
  const table = make('table', 'wg-form');
  const row = (cells: readonly string[], cell: 'th' | 'td'): HTMLTableRowElement => {
    const tr = make('tr');
    tr.append(...cells.map((text) => make(cell, '', text)));
    return tr;
  };
  table.append(row(['Player', 'Games', 'Wins', 'Win %', 'Avg life'], 'th'));
  at.names.forEach((name, seat) => {
    const theirs = profile().matches.flatMap((m) => m.table.filter((p) => (seat === at.mine ? p.you : p.name === name)));
    const wins = theirs.filter((p) => p.won).length;
    table.append(row([
      name, String(theirs.length), String(wins),
      theirs.length ? `${Math.round((wins / theirs.length) * 100)}%` : '–',
      theirs.length ? String(Math.round(theirs.reduce((a, p) => a + p.life, 0) / theirs.length)) : '–',
    ], 'td'));
  });
  return table;
}

function card(kind: WagerKind): HTMLElement {
  const at = lobby!;
  const about = MARKETS[kind];
  const seat = about.seat ? subject : 0;
  const box = make('article', 'wg-card');
  box.append(make('h4', '', about.title), make('p', 'wg-about', about.about));
  if (kind === 'winner' || kind === 'mostlife') {
    box.append(...at.names.map((name, i) => option(i === at.mine ? `${name} (you)` : name, kind, i, 0)));
    return box;
  }
  box.append(make('p', 'wg-history', history(kind, seat)));
  if (kind === 'exact') {
    const input = make('input', 'wg-exact');
    input.type = 'number';
    input.min = '1';
    input.max = String(at.startingLife * 2);
    input.value = String(exactLife);
    input.setAttribute('aria-label', 'Exact life');
    const slot = make('div');
    const show = (): void => slot.replaceChildren(option(`Exactly ${exactLife}`, kind, seat, exactLife));
    input.addEventListener('input', () => {
      exactLife = Math.floor(Number(input.value) || 0);
      show();
    });
    show();
    box.append(input, slot);
    return box;
  }
  box.append(...rangesFor(kind, at.startingLife, at.names.length).map((range, pick) => option(range.label, kind, seat, pick)));
  return box;
}

/** A parlay's legs in words, one under another. */
const legLines = (w: Wager): HTMLElement[] => w.legs.map((leg) => make('span', 'wg-leg', `${describeLeg(leg, w.startingLife)} · ${leg.times}×`));

/** The slip being put together: the legs, the stake and what it would pay. */
function builder(): HTMLElement {
  const at = lobby!;
  const box = make('section', 'wg-slip wg-builder');
  box.append(make('h4', '', `Parlay slip (${picks.length} leg${picks.length === 1 ? '' : 's'})`));
  if (!picks.length) box.append(make('p', 'wg-about', 'Click outcomes below to add them. Their odds multiply, and every one of them has to come in.'));
  const legs = picks.map((leg) => ({ ...leg, times: timesFor(oddsOf(leg.kind, leg.seat, leg.pick)) }));
  for (const leg of legs) {
    const line = make('div', 'wg-line');
    const off = button('wg-drop', '✕', () => choose(leg.kind, leg.seat, leg.pick));
    off.setAttribute('aria-label', `Take off: ${describeLeg(leg, at.startingLife)}`);
    line.append(make('span', 'wg-leg', `${describeLeg(leg, at.startingLife)} · ${leg.times}×`), off);
    box.append(line);
  }
  const stakes = make('div', 'wg-stakes');
  const input = make('input', 'wg-amount');
  input.type = 'number';
  input.min = '1';
  input.step = '1';
  input.value = amount ? String(amount) : '';
  input.setAttribute('aria-label', 'Pizza Rolls to stake');
  const times = parlayTimes(legs);
  const pay = make('strong', 'wg-pays');
  const go = button('wg-chip wg-place', picks.length > 1 ? 'Place parlay' : 'Place bet', place);
  const show = (): void => {
    pay.textContent = picks.length ? `${times}×${times >= PARLAY_MAX_TIMES ? ' (the most)' : ''} · pays ${n(wagerPays({ amount, times }))}` : '';
    go.disabled = !picks.length || amount < 1 || profile().rolls < amount;
  };
  const set = (value: number): void => {
    amount = Math.max(0, Math.floor(value) || 0);
    show();
  };
  input.addEventListener('input', () => set(Number(input.value)));
  show();
  stakes.append(make('span', '', 'Stake'), input, button('wg-chip', 'All in', () => {
    set(profile().rolls);
    input.value = String(amount);
  }));
  box.append(stakes, pay, go);
  return box;
}

function slip(bets: readonly Wager[]): HTMLElement {
  const box = make('section', 'wg-slip');
  box.append(make('h4', '', `Your bets (${bets.length})`));
  if (!bets.length) box.append(make('p', 'wg-about', 'Nothing placed yet.'));
  for (const w of bets) {
    const line = make('div', 'wg-line');
    const words = make('span', 'wg-what');
    words.append(make('strong', '', `${w.legs.length > 1 ? `${w.legs.length}-leg parlay: ` : ''}${n(w.amount)} at ${w.times}× · pays ${n(pays(w))}`), ...legLines(w));
    const drop = button('wg-drop', w.locked ? '🔒' : '✕', () => void act({ k: 'wagerCancel', id: w.id }).then(draw));
    drop.disabled = !!w.locked;
    drop.setAttribute('aria-label', `Take back: ${w.legs.map((leg) => describeLeg(leg, w.startingLife)).join(' and ')}`);
    line.append(words, drop);
    box.append(line);
  }
  if (bets.length) {
    const totals = make('div', 'wg-totals');
    totals.append(make('span', '', `Staked ${n(bets.reduce((a, w) => a + w.amount, 0))}`), make('span', '', `If every bet wins ${n(bets.reduce((a, w) => a + pays(w), 0))}`));
    box.append(totals, make('p', 'wg-about', 'Take any of these back until the game starts. Then they are locked, and leaving a game before it is decided loses them.'));
  }
  return box;
}

function draw(): void {
  const at = lobby;
  if (!at) return;
  drawIcon(at);
  if (!board) return;
  const p: Profile = profile();
  const bets = betsIn(at.room);
  // Redrawn only when something it shows has changed: the waiting room updates on every word of chat.
  const now = JSON.stringify([at, bets, p.rolls, p.matches.length, tab, subject, note, picks]);
  if (now === drawn && board.firstChild) return;
  drawn = now;
  const typing = board.querySelector('.wg-amount') === document.activeElement;
  const head = make('header', 'wg-head');
  head.append(make('span', 'wg-kicker', 'PROXY TABLE'), make('h3', '', 'Sportsbook'), make('p', 'wg-purse', `${n(p.rolls)} Pizza Rolls`));
  if (at.names.length < 2) {
    board.replaceChildren(head, make('p', 'wg-about wg-wait', 'Wagers open once another player sits down.'), ...testRefill());
    return;
  }
  subject = Math.min(subject, at.names.length - 1);
  const tabs = make('div', 'wg-tabs');
  for (const [group, label] of [['match', 'The match'], ['player', 'Players'], ['battle', 'Battle stats']] as const) {
    const choice = button('wg-tab', label, () => {
      tab = group;
      draw();
    });
    choice.setAttribute('aria-pressed', String(group === tab));
    tabs.append(choice);
  }
  const parts: HTMLElement[] = [head, slip(bets), builder(), tabs];
  const kinds = WAGER_KINDS.filter((k) => MARKETS[k].group === tab);
  if (tab === 'battle' && !at.rules) parts.push(make('p', 'wg-about wg-wait', 'Battle stats are counted at rules tables only. Make a rules room to bet on them.'));
  else {
    if (tab !== 'match') {
      const who = make('div', 'wg-players');
      who.append(...at.names.map((name, i) => {
        const chip = button('wg-chip', i === at.mine ? `${name} (you)` : name, () => {
          subject = i;
          draw();
        });
        chip.setAttribute('aria-pressed', String(i === subject));
        return chip;
      }));
      parts.push(who);
    } else parts.push(form());
    parts.push(...kinds.map((kind) => card(kind)));
  }
  const said = make('p', 'wg-said', note);
  said.setAttribute('aria-live', 'polite');
  board.replaceChildren(...parts.slice(0, 2), said, ...parts.slice(2), ...testRefill());
  if (typing) board.querySelector<HTMLInputElement>('.wg-amount')?.focus();
}

/** Puts the board under the icon, or takes it away, as the player last chose. */
function fold(): void {
  if (!icon) return;
  if (!isOpen()) {
    board?.remove();
    board = null;
  } else if (!board) {
    board = make('section', 'wg-board');
    board.setAttribute('aria-label', 'Wagers');
    icon.after(board);
    drawn = '';
  }
  draw();
}

/** Called each time the waiting room is drawn, before the game starts. `slot` is its left side. */
export function showLobbyWagers(slot: HTMLElement, next: LobbyBets | null): void {
  // No Sportsbook before it has dropped.
  if (!next || !hasSportsbook(profile())) {
    slot.replaceChildren();
    board = icon = lobby = null;
    return;
  }
  const arrived = icon?.parentElement !== slot || lobby?.room !== next.room;
  lobby = next;
  if (picksRoom !== next.room) {
    picks = [];
    picksRoom = next.room;
  }
  if (arrived) {
    endGame();
    board = null;
    icon = button('wg-icon', '', () => {
      setPref(OPEN, !isOpen());
      fold();
    });
    slot.replaceChildren(icon);
    void act({ k: 'wagerSweep', room: next.room }).then(draw);
  }
  prune(next);
  fold();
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

function settle(room: string, facts: GameFacts, final: boolean, gameId?: string): Promise<void> {
  settling = settling.then(async () => {
    const before = betsIn(room);
    if (!before.length) return;
    const { level } = profile();
    const casino = hasCasino(profile());
    const came = await act({ k: 'wagerSettle', room, facts, final });
    const left = betsIn(room);
    const judged = before.filter((w) => !left.some((o) => o.id === w.id));
    if (!judged.length) return;
    // Worked out from the bets themselves: the game's own pay lands in the purse about now too.
    const back = judged.reduce((sum, w) => {
      return sum + (parlayBack(w, facts, true) ?? 0);
    }, 0);
    const net = back - judged.reduce((sum, w) => sum + w.amount, 0);
    if (gameId) {
      const was = outcomes.get(gameId);
      outcomes.set(gameId, { net: (was?.net ?? 0) + net, judged: (was?.judged ?? 0) + judged.length, pending: left.length });
      for (const fn of [...watchers]) fn();
    }
    const xp = wagerXp(judged.reduce((sum, w) => sum + (w.legs.some((leg) => legResult(leg, w.startingLife, facts) === 'won') ? (parlayBack(w, facts, true) ?? 0) : 0), 0));
    const now = profile();
    const up = `${now.level > level ? ` You reached level ${now.level}!` : ''}${!casino && hasCasino(now) ? ' The Casino is open.' : ''}`;
    note = !came.ok ? (came.reason ?? '') : back > 0 ? `Your wagers paid ${n(back)} Pizza Rolls${xp ? ` and ${n(xp)} XP` : ''}!${up}` : 'No wager came in this time.';
    const toast = make('div', 'wg-toast', note);
    toast.setAttribute('role', 'status');
    document.body.append(toast);
    setTimeout(() => toast.remove(), 7000);
    chipDrawn = '';
    drawChip();
  });
  return settling;
}

/** A watcher goes by the end-of-match rows everyone is sent: who won, what each did, how long it took. */
function judgeWatched(at: GameBets): void {
  if (!at.over || !receipts?.gameId) return;
  const rows = new Map(receipts.rows.map((r) => [r.seat, r]));
  const winner = receipts.rows.find((r) => r.won)?.seat;
  void settle(at.room, {
    winner: winner ?? null,
    life: [...at.life],
    turns: at.turn,
    seconds: receipts.rows.find((r) => r.seconds !== undefined)?.seconds ?? null,
    stats: at.names.map((_, seat) => {
      const stats = rows.get(seat)?.stats;
      return stats ? Object.fromEntries(WAGER_STATS.map((key) => [key, stats[key]])) : null;
    }),
  }, true, receipts.gameId);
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
      return stats ? Object.fromEntries(WAGER_STATS.map((key) => [key, stats[key]])) : null;
    }),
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

/** At the free table only: a small mark that bets are riding, which opens to say how the game went. */
function drawChip(): void {
  const at = game;
  const bets = at ? betsIn(at.room) : [];
  if (!at || at.rules || !bets.length) {
    chip?.remove();
    chip = null;
    return;
  }
  chip ??= make('aside', 'wg-ledger');
  // On the page itself: the table is redrawn from scratch and would take it along.
  if (!chip.isConnected) document.body.append(chip);
  const ready = at.turn > at.names.length * EARLIEST_TURNS;
  const now = JSON.stringify([bets, ready, ledger, at.names]);
  if (now === chipDrawn && chip.firstChild) return;
  chipDrawn = now;
  const toggle = button('wg-chip', `🔒 ${bets.length} wager${bets.length === 1 ? '' : 's'} locked`, () => {
    ledger = !ledger;
    drawChip();
  });
  if (!ledger) return void chip.replaceChildren(toggle);
  const box = make('div', 'wg-ledger-body');
  for (const w of bets) box.append(make('p', '', `${w.legs.map((leg) => describeLeg(leg, w.startingLife)).join(' + ')}: pays ${n(pays(w))}`));
  if (!ready) box.append(make('p', 'wg-about', 'You can say how it went after everyone’s second turn.'));
  else {
    const winner = make('select');
    winner.setAttribute('aria-label', 'Winner');
    winner.append(...[...at.names, 'Nobody (a draw)'].map((name, i) => {
      const item = make('option', '', name);
      item.value = String(i);
      return item;
    }));
    const inputs = new Map<number, HTMLInputElement>();
    const rows: HTMLElement[] = [];
    for (const seat of new Set(bets.flatMap((w) => w.legs).filter((l) => l.kind === 'draws').map((l) => l.seat))) {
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
  }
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
  board = icon = lobby = null;
  if (game?.room !== next.room) {
    result = receipts = null;
    note = '';
    game = { ...next, opened: next.libraryCounts };
    chipDrawn = '';
  } else game = { ...next, opened: game.opened };
  if (betsIn(next.room).some((w) => !w.locked)) void act({ k: 'wagerLock', room: next.room }).then(drawChip);
  drawChip();
  if (next.watching) judge();
}

export function hideWagers(): void {
  board?.remove();
  icon?.remove();
  board = icon = lobby = null;
  endGame();
}
