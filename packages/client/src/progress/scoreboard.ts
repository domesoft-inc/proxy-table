// The screen after a game: the verdict, the card of the match, the XP receipt tallying up and
// everything that happened, over everything until closed.
import './scoreboard.css';
import { MANA, SCRATCH_THEMES, SCRATCH_TIERS, boardSize, bringsPick, climbOf, manaTotal, type AdvancedStats, type MatchStats, type Mvp, type Receipt, type ReceiptRow, type ResultPlayer, type Unearned } from '@proxytable/shared';
import { picture } from '../casino/pictures.js';
import { advancedStats } from './advancedPanel.js';
import { profile } from './profile.js';
import { onReceipts, tableReceipts } from './social.js';
import { onWagerOutcome, wagerOutcome } from './wagers.js';
import { backUrl } from '../store/apply.js';
import type { BACKS } from '../store/content/backs.js';
import { motionLevel } from '../ui/motion.js';
import { button, celebrateAll, make, xpBar } from './ui.js';

/** What the game itself was like, when there was one to tell of (the testing screen may have none). */
export interface MatchReport {
  stats: MatchStats;
  /** Everything else that was counted, behind a button. */
  advanced?: AdvancedStats;
  mvp?: Mvp | null;
  /** How long it lasted, in seconds; 0 when unknown. */
  seconds?: number;
  table?: ResultPlayer[];
  /** Draws the MVP card: its picture and frame. Without it the card is drawn by name alone. */
  card?: (name: string) => HTMLElement;
  /** Each player's card back, in the table's order; a player without one gets the stock back. */
  backs?: ((typeof BACKS)[number] | undefined)[];
  /** Which game this was, to show the others' receipts as they arrive. */
  gameId?: string;
  /** A game with a computer player: the receipt is only what it would have been worth. */
  practice?: boolean;
}

/** A player's level, when the room has told it; a computer player has none. */
const levelled = (rows: readonly ReceiptRow[], name: string): string => {
  const level = rows.find((r) => r.name === name)?.level;
  return level === undefined ? '' : `Lv ${level.toLocaleString('en-US')}`;
};

/**
 * Everyone's end of the match: a name and level each, and the receipt of whichever is picked, or the
 * statistics of a computer player, who has neither level nor receipt. It fills in as the others' apps
 * send theirs. Returns the panel and what stops it listening.
 */
function everyonePanel(gameId: string, withStats = false): { element: HTMLElement; stop(): void } {
  const tabs = make('div', 'sb-players');
  const shown = make('div', 'sb-theirs');
  const element = panel('sb-everyone', 'Everyone’s experience', tabs, shown);
  let picked: number | null = null;
  let drawn = '';
  const draw = (): void => {
    const rows = tableReceipts(gameId);
    element.hidden = rows.length === 0;
    tabs.replaceChildren(
      ...rows.map((row) => {
        const tab = button(`sb-player${row.seat === picked ? ' on' : ''}${row.won ? ' won' : ''}`, `${row.won ? '♛ ' : ''}${row.name}`, () => {
          picked = picked === row.seat ? null : row.seat;
          draw();
        });
        if (row.level !== undefined) tab.append(make('span', 'sb-lv', `Lv ${n(row.level)}`));
        return tab;
      }),
    );
    const row = rows.find((r) => r.seat === picked);
    const key = row ? `${row.seat}|${row.receipt ? 1 : 0}|${JSON.stringify(row.stats ?? 0)}` : '';
    if (key === drawn) return;
    drawn = key;
    if (!row) return shown.replaceChildren();
    shown.replaceChildren(
      ...(row.bot ? [] : [row.receipt ? xpPanel(row.receipt, true) : make('p', 'sb-dim', 'Their receipt has not arrived yet.')]),
      // A player has their own on their screen; a watcher has no other place to read them.
      ...((withStats || row.bot) && row.stats ? [statsPanel({ stats: row.stats, ...(row.advanced ? { advanced: row.advanced } : {}), seconds: row.seconds ?? 0 }, row.receipt, `${row.name}’s match statistics`)] : []),
    );
  };
  draw();
  return { element, stop: onReceipts(draw) };
}

/** The one results screen of someone watching that is open, and the game it is about. */
let tableResults: { gameId: string; close(): void } | null = null;

/**
 * For someone who only watched: everyone's statistics, receipts and levels, and nothing of their own. One at a
 * time: asked for again for the game it already shows (the rows are sent again to whoever
 * reconnects) it does nothing, and it closes itself when the players take the ending back.
 */
export function showTableResults(gameId: string): void {
  if (tableResults?.gameId === gameId) return;
  tableResults?.close();
  const root = make('div', 'sb-over draw still');
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'Match results');
  const scroll = make('div', 'sb-scroll');
  const sheet = make('div', 'sb-sheet');
  const everyone = everyonePanel(gameId, true);
  const head = make('header', 'sb-head');
  head.append(make('h2', 'sb-verdict', 'Match over'), make('p', 'sb-facts', 'Pick a player to see their statistics and receipt'));
  sheet.append(head, everyone.element);
  const foot = make('footer', 'sb-foot');
  const close = (): void => {
    everyone.stop();
    withdrawn();
    root.remove();
    if (tableResults?.close === close) tableResults = null;
  };
  // The ending was taken back: there is no match result to show any more.
  const withdrawn = onReceipts(() => {
    if (tableReceipts(gameId).length === 0) close();
  });
  const go = button('sb-continue', 'Continue', close);
  foot.append(go);
  scroll.append(sheet);
  root.append(scroll, foot);
  document.body.append(root);
  tableResults = { gameId, close };
  go.focus({ preventScroll: true });
}

function cardBack(back: (typeof BACKS)[number] | undefined, className: string): HTMLElement {
  const el = make('i', `sb-back ${className}`, back ? '' : 'PT');
  el.setAttribute('aria-hidden', 'true');
  if (back) {
    el.style.background = `${backUrl(back.svg)} center/100% 100%`;
    el.style.borderColor = back.edge;
  }
  return el;
}

const n = (x: number): string => x.toLocaleString('en-US');
const ordinal = (place: number): string => `${place}${['th', 'st', 'nd', 'rd'][place % 100 > 10 && place % 100 < 14 ? 0 : place % 10] ?? 'th'}`;
const clock = (seconds: number): string => (seconds >= 3600 ? `${Math.floor(seconds / 3600)} h ${Math.floor((seconds % 3600) / 60)} min` : seconds >= 60 ? `${Math.floor(seconds / 60)} min ${seconds % 60} s` : `${seconds} s`);

/** Counts a number up from nothing, starting after `delay` ms. Returns the element. */
function rolling(el: HTMLElement, to: number, delay: number, still: boolean, say: (x: number) => string): HTMLElement {
  el.textContent = say(still ? to : 0);
  if (still || to === 0) {
    el.textContent = say(to);
    return el;
  }
  const length = Math.min(1100, 350 + Math.sqrt(to) * 40);
  let from: number | null = null;
  const tick = (now: number): void => {
    if (!el.isConnected) return;
    from ??= now + delay;
    const share = Math.min(1, Math.max(0, (now - from) / length));
    el.textContent = say(Math.round(to * (1 - (1 - share) ** 3)));
    if (share < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  return el;
}

/** Gold motes drifting up behind the screen, until it closes. Exported for its test. */
export function motes(canvas: HTMLCanvasElement, won: boolean): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const colors = won ? ['#ffd76a', '#fff3c4', '#ff9d3f', '#8ef7ff'] : ['#8fa0ff', '#c9d2ff', '#7a5cff', '#5ad1ff'];
  const bits = Array.from({ length: 90 }, () => ({ x: Math.random(), y: Math.random(), r: 0.6 + Math.random() * 2.6, up: 0.015 + Math.random() * 0.05, sway: Math.random() * 6.3, color: colors[Math.floor(Math.random() * colors.length)]! }));
  let last = performance.now();
  let seen = false;
  const tick = (now: number): void => {
    if (canvas.isConnected) seen = true;
    else if (seen) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    // Giving a canvas its size makes a new picture the size of the window: only when the size has
    // changed. Otherwise the old frame is wiped.
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    } else ctx.clearRect(0, 0, width, height);
    for (const b of bits) {
      b.y = (b.y - b.up * dt + 1) % 1;
      b.sway += dt;
      ctx.globalAlpha = 0.25 + 0.55 * Math.abs(Math.sin(b.sway * 1.6));
      ctx.fillStyle = ctx.shadowColor = b.color;
      ctx.shadowBlur = b.r * 5;
      ctx.beginPath();
      ctx.arc(b.x * width + Math.sin(b.sway) * 14, b.y * height, b.r, 0, Math.PI * 2);
      ctx.fill();
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

function panel(className: string, title: string, ...children: (Node | null)[]): HTMLElement {
  const root = make('section', `sb-panel ${className}`);
  root.append(make('h3', 'sb-title', title), ...children.filter((c): c is Node => c !== null));
  return root;
}

function mvpPanel(match: MatchReport): HTMLElement {
  const mvp = match.mvp;
  if (!mvp) return panel('sb-mvp none', 'Match MVP', make('p', 'sb-dim', 'No card stood out this game.'));
  const stage = make('div', 'sb-stage');
  const rays = make('i', 'sb-rays');
  const holder = make('div', 'sb-card');
  holder.append(match.card ? match.card(mvp.name) : make('div', 'sb-plain', mvp.name));
  stage.append(rays);
  // Your own back, tucked behind your card.
  const you = match.table?.findIndex((seat) => seat.you) ?? -1;
  if (you >= 0) stage.append(cardBack(match.backs?.[you], 'behind'));
  stage.append(holder);
  const ribbon = make('div', 'sb-ribbon');
  ribbon.append(make('small', '', 'MATCH MVP'), make('b', '', mvp.headline));
  const feats = make('ul', 'sb-feats');
  feats.append(...mvp.feats.map((f) => make('li', '', f)));
  return panel('sb-mvp', mvp.token ? 'Your standout token' : 'Your standout card', stage, ribbon, make('div', 'sb-name', mvp.name), mvp.title ? make('div', 'sb-badge', mvp.title) : null, feats);
}

/** The bets on this game, under its pay: what they won or lost, and what the game came to with them. */
function wagerLines(box: HTMLElement, earned: number, gameId: string): void {
  const came = wagerOutcome(gameId);
  if (!came) return void box.replaceChildren();
  const signed = (x: number): string => `${x < 0 ? '−' : '+'}${n(Math.abs(x))} 🍕`;
  const line = (label: string, value: string, tone: string): HTMLElement => {
    const el = make('div', `sb-line wager ${tone}`);
    el.append(make('span', '', label), make('b', '', value));
    return el;
  };
  const tone = (x: number): string => (x < 0 ? 'down' : 'up');
  const lines: HTMLElement[] = [];
  if (came.judged) lines.push(line(`Wagers (${came.judged} settled)`, signed(came.net), tone(came.net)));
  if (came.pending) lines.push(line(`${came.pending} wager${came.pending === 1 ? '' : 's'} still being judged`, '…', 'up'));
  if (came.judged) lines.push(line('Pizza Rolls from this game', signed(earned + came.net), `sum ${tone(earned + came.net)}`));
  box.replaceChildren(...lines);
}

/** The drop that opens the casino. */
/** A drop on the receipt: what it looks like, then its name and a line about it. */
function drop(kind: string, art: HTMLElement, name: string, about: string, delay: number): HTMLElement {
  const el = make('div', `sb-drop ${kind}`);
  el.style.animationDelay = `${delay}ms`;
  const words = make('span');
  words.append(make('b', '', name), make('small', '', about));
  el.append(art, words);
  return el;
}

/** The scratch cards this game dropped, each as a little ticket in its rarity's colour. */
function cardDrops(count: number, delay: number): HTMLElement {
  const row = make('span', 'sb-tickets');
  for (const card of (profile().scratchCards ?? []).slice(-count)) {
    const tier = SCRATCH_TIERS[card.tier]!;
    const ticket = make('i', 'sb-ticket');
    ticket.setAttribute('style', `--tier: ${tier.color}`);
    ticket.title = `${tier.name}${card.theme ? ` · ${SCRATCH_THEMES[card.theme].label}` : ''}`;
    ticket.append(picture(card.theme ? SCRATCH_THEMES[card.theme].icons[0] : '🍕', '', ticket.title), make('small', '', tier.name));
    row.append(ticket);
  }
  return drop('sb-card-drop', row, `${count} scratch card${count === 1 ? '' : 's'}`, `Scratch ${count === 1 ? 'it' : 'them'} in the Casino`, delay);
}

function chipDrop(delay: number): HTMLElement {
  return drop('sb-chip-drop', make('i', 'sb-chip', '♠'), 'Casino Chip', 'The Casino is now open on the main screen', delay);
}

const UNEARNED: Record<Unearned, string> = {
  byHand: 'A fix decided this game: no win, streak or bonus XP, only what you did in it.',
  idle: 'You played nothing this game, so it gives no XP.',
  short: 'The game ended before one whole turn, so it gives no XP.',
};

function xpPanel(r: Receipt, still: boolean, wagers?: HTMLElement): HTMLElement {
  let row = 0;
  const delay = (): number => 500 + row * 120;
  const root = panel('sb-receipt', 'Experience receipt');
  const line = (label: string, amount: number, say: (x: number) => string, className = ''): HTMLElement => {
    const el = make('div', `sb-line ${className}`);
    el.style.animationDelay = `${delay()}ms`;
    el.append(make('span', '', label), rolling(make('b'), amount, delay(), still, say));
    root.append(el);
    row += 1;
    return el;
  };
  const note = (label: string, value: string): void => {
    const el = make('div', 'sb-line hot');
    el.style.animationDelay = `${delay()}ms`;
    el.append(make('span', '', label), make('b', '', value));
    root.append(el);
    row += 1;
  };
  const p = r.placement;
  if (r.unearned) root.append(make('p', 'sb-practice', UNEARNED[r.unearned]));
  const finish = r.draw ? 'Draw' : `Finished ${ordinal(p.place)}`;
  line(`${finish} of ${p.players} · table ×${p.table} · ${p.rounds} rounds ×${p.length.toFixed(1)}`, p.xp, (x) => `${n(x)} XP`);
  line('Match score (from the statistics below)', r.score, (x) => `+${n(x)} XP`);
  if (r.multiplier > 1) {
    const stamp = make('div', 'sb-streak');
    stamp.style.animationDelay = `${delay()}ms`;
    stamp.append(make('b', '', `×${r.multiplier}`), make('span', '', `${r.streak} wins in a row`));
    root.append(stamp);
    row += 1;
    line('Match XP after the streak', r.matchXp, (x) => `${n(x)} XP`);
  }
  for (const c of r.challenges) line(`Challenge: ${c.text}`, c.xp, (x) => `+${n(x)} XP`, 'hot');
  if (r.bonuses?.length) {
    const list = make('div', 'sb-bonus');
    list.style.animationDelay = `${delay()}ms`;
    const head = make('div', 'sb-bonus-head');
    head.append(make('span', '', 'Bonus XP'), make('b', '', `+${n(r.bonuses.reduce((sum, b) => sum + b.xp, 0))} XP`));
    list.append(head);
    for (const b of r.bonuses) {
      const el = make('div', 'sb-bonus-row');
      el.append(make('span', '', b.text), ...(b.count === undefined ? [] : [make('i', '', `×${n(b.count)}`)]), make('b', '', `+${n(b.xp)} XP`));
      list.append(el);
    }
    root.append(list);
    row += 1;
  }
  if (r.welcomeXp) line('First game bonus', r.welcomeXp, (x) => `+${n(x)} XP`, 'hot');
  line('Total XP', r.totalXp, (x) => `${n(x)} XP`, 'total');
  const rolls = line(`${n(p.rolls)} for placing + ${n(r.score)} score`, r.rolls, (x) => `+${n(x)} 🍕`, 'rolls');
  rolls.prepend(make('em', '', 'Pizza Roll payout'));
  if (wagers) root.append(wagers);
  // Nothing tells of the casino before it opens; the cards wait there.
  if (r.cards) {
    root.append(cardDrops(r.cards, delay()));
    row += 1;
  }
  // A huge challenge can be worth a hundred levels: sum them up instead of listing each.
  const many = r.levels.length > 6;
  if (many) {
    const all = climbOf(r);
    note(`${n(all.levels)} levels, up to level ${n(all.to)}`, '⬆');
    note(`${n(all.picks)} new chest picks`, '🎁');
  }
  for (const up of many ? r.levels.filter((l) => l.storeKey || l.newChallenge) : r.levels) {
    if (up.storeKey) note('Level 1: Store Key unlocked, plus a Rare Chest', '🔑');
    else note(`Level ${up.level}${bringsPick(up.level) ? ': pick 1 of 3 chests' : ''}`, '⬆');
    if (up.newChallenge) {
      root.append(drop('sb-board-drop', make('i', 'sb-board', '★'), 'New challenge slot', `Level ${up.level}: your challenge board now holds ${boardSize(up.level)}`, delay()));
      row += 1;
    }
  }
  // What the level opens: handed over here, and only then shown on the main screen.
  for (const id of Array.isArray(r.unlocks) ? r.unlocks : []) {
    root.append(id === 'casino' ? chipDrop(delay())
      : drop('sb-book-drop', picture('🏆', 'sb-book', ''), 'Sportsbook', 'Bet Pizza Rolls in the Bookie Zone before a game', delay()));
    row += 1;
  }
  if (r.levels.some((l) => bringsPick(l.level) || l.chest)) root.append(make('p', 'sb-dim', 'Your chests are waiting in your Inventory on the main screen.'));
  return root;
}

type Factor = Receipt['factors'][number];
/** One statistic: its name, the number, and what it was in the match score. */
type Stat = [label: string, value: number | string, factor?: Factor | undefined];

function statGroups(s: MatchStats, r: Receipt | undefined, seconds: number): [string, Stat[]][] {
  const paid = (key: Factor['key']): Factor | undefined => r?.factors.find((f) => f.key === key);
  return [
    ['Damage', [
      ['Damage dealt', s.damage, paid('damage')],
      ['… in combat', s.combatDamage],
      ['… from spells and abilities', s.damage - s.combatDamage],
      ['Times you dealt damage', s.hits, paid('hits')],
      ['Biggest single hit', s.biggestHit],
      ['Damage you took', s.damageTaken],
      ['Damage your permanents took', s.soaked],
      ['Life gained', s.lifeGained],
      ['Life lost', s.lifeLost],
    ]],
    ['Spells', [
      ['Spells cast', s.spells, paid('spells')],
      ['Creatures', s.creature],
      ['Instants', s.instant],
      ['Sorceries', s.sorcery],
      ['Artifacts', s.artifact],
      ['Enchantments', s.enchantment],
      ['Planeswalkers', s.planeswalker],
      ['Abilities activated', s.activations],
    ]],
    ['Creatures and combat', [
      ['Attacks', s.attacks],
      ['Blocks', s.blocks],
      ['Opposing creatures that died', s.foesDestroyed],
      ['Opposing creatures exiled', s.foesExiled],
      ['Your creatures that died', s.creaturesLost],
      ['Tokens made', s.tokens],
      ['Counters you placed', s.counters],
    ]],
    ['Cards', [
      ['Cards drawn', s.draws, paid('draws')],
      ['Lands played', s.lands, paid('lands')],
      ['Your cards sent to the graveyard', s.graveyard, paid('graveyard')],
      ['Your cards exiled', s.exiled, paid('exiled')],
      ['Brought back from the graveyard', s.recurred, paid('recurred')],
    ]],
    ['Tempo', [
      ['Turns played at the table', s.turns],
      ['Your turns', s.ownTurns],
      ['Your longest turn', s.longestTurn ? clock(s.longestTurn) : '–'],
      ['Match length', seconds ? clock(seconds) : '–'],
    ]],
  ];
}

const MANA_NAME = { W: 'White', U: 'Blue', B: 'Black', R: 'Red', G: 'Green', C: 'Colorless' } as const;

function statsPanel(match: MatchReport, r: Receipt | undefined, title = 'Match statistics'): HTMLElement {
  const grid = make('div', 'sb-groups');
  for (const [heading, stats] of statGroups(match.stats, r, match.seconds ?? 0)) {
    const group = make('div', 'sb-group');
    group.append(make('h4', '', heading));
    for (const [label, value, factor] of stats) {
      const row = make('div', `sb-stat${value === 0 ? ' zero' : ''}`);
      row.append(make('span', '', label));
      if (factor?.points) {
        const tag = make('em', '', `+${n(factor.points)} XP${factor.counted === undefined ? '' : ' max'}`);
        if (factor.counted !== undefined) tag.title = `Only the first ${n(factor.counted)} count`;
        row.append(tag);
      }
      row.append(make('b', '', typeof value === 'number' ? n(value) : value));
      group.append(row);
    }
    grid.append(group);
  }
  const mana = make('div', 'sb-group');
  mana.append(make('h4', '', `Mana made · ${n(manaTotal(match.stats))}`));
  const most = Math.max(1, ...MANA.map((c) => match.stats.mana[c]));
  for (const c of MANA) {
    const count = match.stats.mana[c];
    const row = make('div', `sb-stat bar mana-${c}${count ? '' : ' zero'}`);
    const track = make('i');
    const fill = make('u');
    fill.style.width = `${(count / most) * 100}%`;
    track.append(fill);
    row.append(make('span', '', MANA_NAME[c]), track, make('b', '', n(count)));
    mana.append(row);
  }
  grid.append(mana);
  return panel('sb-stats', title, grid, match.advanced ? advancedStats(match.advanced) : null);
}

/**
 * The rewards screen over the whole window. Continue only takes it away: after a game the table is
 * behind it, with the way back to the main menu (ui/gameOver.ts), which waits while this is up.
 */
export function showScoreboard(r: Receipt, onClose: () => void = () => {}, match?: MatchReport): void {
  const still = motionLevel() !== 'full';
  const root = make('div', `sb-over ${r.draw ? 'draw' : r.won ? 'win' : 'loss'}${still ? ' still' : ''}`);
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', 'Match results');
  const sky = make('canvas', 'sb-motes');
  const scroll = make('div', 'sb-scroll');
  const sheet = make('div', 'sb-sheet');

  const head = make('header', 'sb-head');
  const p = r.placement;
  const facts = [r.draw ? 'A draw' : `${ordinal(p.place)} of ${p.players}`, `${p.rounds} rounds`, match?.seconds ? clock(match.seconds) : ''].filter(Boolean);
  head.append(make('h2', 'sb-verdict', r.draw ? 'Draw' : r.won ? 'Victory' : 'Defeat'), make('p', 'sb-facts', facts.join('  ◆  ')));
  if (match?.table?.length) {
    const seats = make('div', 'sb-table');
    for (const [index, player] of match.table.entries()) {
      const seat = make('div', `sb-seat${player.won ? ' won' : ''}${player.you ? ' you' : ''}`);
      const words = make('div', 'sb-who');
      const level = make('em', 'sb-lv', levelled(tableReceipts(match.gameId ?? ''), player.name));
      level.dataset.player = player.name;
      words.append(make('b', '', `${player.won ? '♛ ' : ''}${player.name}`), level, make('small', '', player.deck || 'No commander'), make('span', '', `${n(player.life)} life`));
      seat.append(cardBack(match.backs?.[index], 'small'), words);
      seats.append(seat);
    }
    head.append(seats);
  }

  const bar = make('div', 'sb-level');
  bar.append(xpBar());
  const main = make('div', `sb-main${match ? '' : ' solo'}`);
  if (match) main.append(mvpPanel(match));
  const wagers = make('div', 'sb-wagers');
  const gameId = match?.gameId;
  const bets = (): void => wagerLines(wagers, r.rolls, gameId!);
  if (gameId) bets();
  const rebet = gameId ? onWagerOutcome(bets) : null;
  main.append(xpPanel(r, still, wagers));

  const everyone = match?.gameId ? everyonePanel(match.gameId) : null;
  // Levels beside the names fill in when the room's list arrives.
  const relevel = match?.gameId
    ? onReceipts(() => {
        for (const el of head.querySelectorAll<HTMLElement>('.sb-lv')) el.textContent = levelled(tableReceipts(match.gameId!), el.dataset.player ?? '');
      })
    : null;
  const close = (): void => {
    everyone?.stop();
    relevel?.();
    rebet?.();
    root.remove();
    onClose();
  };
  const foot = make('footer', 'sb-foot');
  const go = button('sb-continue', 'Continue', close);
  foot.append(go);

  if (match?.practice) head.append(make('p', 'sb-practice', 'Practice game: nothing here is added to your profile.'));
  sheet.append(head, bar, main);
  if (everyone) sheet.append(everyone.element);
  if (match) sheet.append(statsPanel(match, r));
  scroll.append(sheet);
  root.append(sky, scroll, foot);
  document.body.append(root);
  go.focus({ preventScroll: true });
  if (!still) motes(sky, r.won);
  celebrateAll(r.levels);
}
