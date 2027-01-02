// The Bookie Zone: the two minutes of betting between "everyone is ready" and the first hand. Flat menus:
// the players at the left, the board in the middle, the bet slip, the specials and the chat at the
// right, and the way out along the bottom. The bets stay in this player's own profile; the room
// hears only whether they are done (server bookie.ts) and the lobby says when it is over.
import './zone.css';
import {
  CURVE, MARKETS, MOST_TIMES, PARLAY_LEGS, WAGERS_OPEN, chance, clash, describePick, describeWager, hasSportsbook, legOf, marketOf, quoteParlay, rangesFor, sayTimes, specials, timesFor, unhinged, wagerPays,
  type BookieMsg, type CardRef, type ClientMsg, type Market, type MarketGroup, type Scout, type TableAsk, type Trait, type Wager, type WagerPick,
} from '@proxytable/shared';
import { testRefill } from '../casino/refill.js';
import type { CardIndex } from '../data/cardIndex.js';
import { imageUrl } from '../data/imageResolver.js';
import type { OpenZone } from '../net/roomClient.js';
import { act, onProfile, profile } from '../progress/profile.js';
import { button, make } from '../progress/ui.js';
import { cardArt, ImageCache } from '../ui/cardFace.js';
import { ChatTab } from '../ui/chatTab.js';
import { brand } from '../ui/lobbyKit.js';
import { settingsButton } from '../ui/settingsDialog.js';
import { BOOKIE, drawing } from './art.js';
import { showKnight } from './knight.js';

export interface ZoneState {
  room: string;
  names: string[];
  /** This player's seat; -1 for someone watching. */
  mine: number;
  startingLife: number;
  rules: boolean;
  /** The computer players' seats. */
  bots: number[];
  /** By seat. */
  seats: { commanders: CardRef[]; away: boolean; streak: number }[];
  zone: OpenZone;
  scouts: (Scout | null)[];
  log: readonly string[];
  connected: boolean;
}

export interface ZoneOptions {
  index: CardIndex;
  send(m: ClientMsg): void;
  /** Back to the waiting room, for everyone. */
  onBack(): void;
  onLeave(): void;
}

export interface BookieZone {
  element: HTMLElement;
  update(state: ZoneState): void;
  destroy(): void;
}

type Tab = 'match' | 'player' | 'battle' | 'grudge' | 'unhinged' | 'parlays' | 'decks';
const TABS: readonly (readonly [Tab, string])[] = [
  ['match', 'The match'], ['player', 'Players'], ['battle', 'Battle stats'], ['grudge', 'Grudges'], ['unhinged', 'Unhinged'], ['parlays', 'Parlays'], ['decks', 'Decks'],
];
const QUICK_STAKES = [25, 100];
/** When the clock turns red. */
const HURRY_MS = 10_000;
/** Most bets a search lists. */
const MOST_FOUND = 14;

const HECKLES: Record<Tab | 'hurry' | 'locked' | 'skipped', readonly string[]> = {
  match: ['Step up, fresh meat. Somebody is losing their rolls tonight.', 'I smell blood in the water. Could be yours.'],
  player: ['Bet on your friends. Bet against your friends. I get my cut either way.', 'Betting on yourself? Adorable.'],
  battle: ['Numbers never lie. I do, but the numbers never do.', 'Pick a stat. Any stat. I have a tooth riding on it.'],
  grudge: ['Ooh, bad blood. My favourite flavour.', 'Hold a grudge? Hold a ticket.'],
  unhinged: ['Now you are speaking goblin.', 'Nobody has ever won one of these. Probably.'],
  parlays: ['Stack them up. What could go wrong?', 'One ticket, ten ways to cry.'],
  decks: ['I had a peek at the decks. Only the numbers. Mostly.', 'Read the sheet. Then ignore it, like everybody.'],
  hurry: ['Tick tock! Rolls on the table!', 'Last call, chum!'],
  locked: ['No take-backs. Well, a few take-backs, until the clock runs out.'],
  skipped: ['A knight. In MY den. Somebody mop the honour off the floor.'],
};

/** What the scouting table says of a deck besides its basics. */
const SCOUTED: readonly (readonly [Trait, string])[] = [
  ['tokens', 'Token makers'], ['draw', 'Card draw'], ['ramp', 'Mana makers'], ['burn', 'Burn'], ['wipes', 'Board wipes'], ['counterspell', 'Counterspells'], ['lifegain', 'Life gain'], ['legends', 'Legends'],
];

const n = (value: number): string => value.toLocaleString('en-US');
const percent = (p: number): string => (p <= 0 ? '–' : p < 0.01 ? '<1%' : `${Math.round(p * 100)}%`);
/** The same, with the long shots told apart. */
const longShot = (p: number): string => (p > 0 && p < 0.01 ? `1 in ${1 / p < 1e15 ? n(Math.round(1 / p)) : (1 / p).toExponential(1).replace('e+', 'e')}` : percent(p));
/** A share of games already played, where none is an answer. */
const rate = (won: number, of: number): string => `${Math.round((won / of) * 100)}%`;
const tenth = (x: number): string => n(Math.round(x * 10) / 10);
const same = (a: WagerPick, b: WagerPick): boolean => a.kind === b.kind && a.seat === b.seat && a.foe === b.foe && a.pick === b.pick;

export function createBookieZone({ index, send, onBack, onLeave }: ZoneOptions): BookieZone {
  let state: ZoneState | null = null;
  let tab: Tab = 'match';
  /** The player whose bets are shown, and the other one of a grudge. */
  let seat = 0;
  let foe = 1;
  let started = false;
  let statKind = 'damage';
  let exactLife = 20;
  let search = '';
  let picks: WagerPick[] = [];
  let mode: 'parlay' | 'single' = 'parlay';
  let stake = 25;
  let note = '';
  let busy = false;
  /** Goes up when the player skips or the zone closes: bets still being placed one by one stop there. */
  let called = 0;
  /** Asked once more about picks that were never staked. */
  let warned = false;
  const open = new Set<string>(['Life', 'The box score', 'Damage and life', 'Attack and defense']);
  const images = new ImageCache((ref) => imageUrl(index, ref));

  const say = (m: BookieMsg): void => send(m);
  const table = (): TableAsk => ({ names: state!.names, mine: state!.mine, startingLife: state!.startingLife, ...(state!.scouts.length ? { scouts: state!.scouts } : {}) });
  const oddsOf = (pick: WagerPick): number => chance({ ...pick, ...table() }, profile().matches);
  const placed = (): Wager[] => (profile().wagers ?? []).filter((w) => w.room === state!.room);
  const left = (): number => Math.max(0, state!.zone.until - Date.now());
  const done = (): 'locked' | 'skipped' | null => (state!.zone.locked.includes(state!.mine) ? 'locked' : state!.zone.skipped.includes(state!.mine) ? 'skipped' : null);
  const canBet = (): boolean => !!state && state.connected && hasSportsbook(profile()) && done() === null && left() > 0;
  const who = (s: number): string => `${state!.names[s] ?? '?'}${s === state!.mine ? ' (you)' : ''}`;
  const offered = (m: Market): boolean => state!.rules || !m.rulesOnly;

  /* ---------------------------------------------------------------- the frame */

  const clock = make('b', 'bz-clock');
  clock.setAttribute('role', 'timer');
  const purse = make('b', 'bz-purse');
  const heckle = make('p', 'bz-heckle');
  const banner = make('section', 'bz-banner');
  const titles = make('div', 'bz-titles');
  titles.append(make('span', 'bz-kicker', 'PROXY TABLE SPORTSBOOK'), make('h1', '', 'The Bookie Zone'), make('p', 'bz-lead', 'Everyone is ready. Bets lock when the game starts.'), heckle);
  const closes = make('div', 'bz-box bz-timer');
  closes.append(make('span', '', 'Bets close in'), clock);
  const rolls = make('div', 'bz-box');
  rolls.append(make('span', '', 'Your Pizza Rolls'), purse);
  banner.append(drawing(BOOKIE, 'bz-bookie'), titles, closes, rolls);

  const players = make('aside', 'bz-players');
  players.setAttribute('aria-label', 'Players');
  const tabs = make('div', 'bz-tabs');
  const find = make('input', 'bz-search');
  find.type = 'search';
  find.placeholder = 'Search every bet: tokens, first blood, biggest hit…';
  find.setAttribute('aria-label', 'Search every bet');
  find.addEventListener('input', () => {
    search = find.value.trim().toLowerCase();
    drawBoard();
  });
  const board = make('div', 'bz-board');
  const middle = make('main', 'bz-main');
  middle.append(tabs, find, board);

  const slip = make('section', 'bz-panel bz-slip');
  slip.setAttribute('aria-label', 'Bet slip');
  const offers = make('section', 'bz-panel bz-specials');
  const chat = new ChatTab((text) => send({ t: 'chat', text }), true);
  const chatBox = make('section', 'bz-panel bz-chat');
  chatBox.append(make('h2', '', 'Room chat'), chat.element);
  const right = make('aside', 'bz-right');
  right.append(slip, offers, chatBox);

  const grid = make('div', 'bz-grid');
  grid.append(players, middle, right);
  const count = make('div', 'bz-count');
  const ways = make('div', 'bz-ways');
  const bar = make('footer', 'bz-bar');
  bar.append(count, ways);

  const top = make('header', 'ptl-topbar');
  const back = button('ptl-btn ghost', 'Back to room', onBack);
  back.title = 'Takes everyone back to the waiting room; bets that are not locked come back';
  top.append(brand(), make('span', 'ptl-spacer'), back, settingsButton(), button('ptl-btn ghost', 'Leave room', onLeave));
  const element = make('div', 'ptl bz');
  element.append(top, banner, grid, bar);

  /** What each part was last drawn from: the room is told of every word of chat, and a part that says the same keeps its focus and scroll. */
  const drawn = new Map<HTMLElement, string>();
  function part(el: HTMLElement, from: unknown, build: () => HTMLElement[]): void {
    const key = JSON.stringify(from);
    if (drawn.get(el) === key) return;
    drawn.set(el, key);
    el.replaceChildren(...build());
  }
  /** All that the odds are made of. */
  const book = (): unknown[] => [state!.names, state!.startingLife, state!.scouts, state!.rules, profile().matches.length, canBet()];

  let heckled = '';
  function heckleAbout(about: keyof typeof HECKLES): void {
    if (heckled === about) return;
    heckled = about;
    const lines = HECKLES[about];
    heckle.textContent = `“${lines[Math.floor(Math.random() * lines.length)]}”`;
  }

  /* ---------------------------------------------------------------- the players */

  function playerCard(s: number): HTMLElement {
    const at = state!;
    const scout = at.scouts[s] ?? null;
    const form = scout?.form;
    const p = oddsOf({ kind: 'winner', seat: s, pick: 0 });
    const card = button(`bz-player bz-seat-${s}`, '', () => {
      seat = s;
      if (foe === s) foe = (s + 1) % at.names.length;
      if (tab !== 'player' && tab !== 'battle' && tab !== 'grudge') tab = 'player';
      draw();
    });
    card.setAttribute('aria-pressed', String(s === seat));
    const streak = at.seats[s]?.streak;
    card.setAttribute('aria-label', `Bets on ${who(s)}${streak ? `, win streak ${n(streak)}` : ''}`);
    const pictures = make('span', 'bz-pics');
    for (const ref of at.seats[s]?.commanders ?? []) {
      const pic = make('span', 'bz-pic');
      pic.append(cardArt(ref, index.findCard(ref), images));
      pictures.append(pic);
    }
    if (!pictures.childElementCount) pictures.append(make('span', 'bz-pic bz-nopic', (at.names[s]?.trim()[0] ?? '?').toUpperCase()));
    const bot = at.bots.includes(s);
    const how = bot ? 'bot' : at.zone.locked.includes(s) ? 'locked' : at.zone.skipped.includes(s) ? 'skipped' : at.seats[s]?.away ? 'away' : 'choosing';
    const badge = make('span', `bz-badge ${how}`, { bot: 'Computer', locked: 'Locked in', skipped: 'Refused to gamble', away: 'Away', choosing: 'Choosing' }[how]);
    const head = make('span', 'bz-phead');
    const words = make('span', 'bz-pwords');
    const leaders = (at.seats[s]?.commanders ?? []).map((c) => c.name).join(' & ');
    words.append(make('b', '', who(s)), make('span', 'bz-deck', scout?.deck?.name ?? ''), make('span', 'bz-cmdr', leaders === scout?.deck?.name ? '' : leaders), badge);
    if (streak) {
      const won = make('span', 'bz-badge streak', `🔥 Win streak: ${n(streak)}`);
      won.title = 'Games won in a row. It multiplies their match XP until somebody beats them.';
      words.append(won);
    }
    head.append(pictures, words);
    const odds = make('span', 'bz-podds');
    const fill = make('span', 'bz-fill');
    fill.setAttribute('style', `--at: ${Math.round(p * 100)}%`);
    odds.append(make('span', '', 'Chance to win'), make('b', '', percent(p)), fill);
    const facts = make('span', 'bz-facts');
    const lives = form?.lives ?? [];
    for (const [label, value] of [
      ['Games', form ? String(form.games) : '–'],
      ['Wins', form ? String(form.wins) : '–'],
      ['Win rate', form?.games ? rate(form.wins, form.games) : '–'],
      ['Avg life', lives.length ? String(Math.round(lives.reduce((a, b) => a + b, 0) / lives.length)) : '–'],
    ] as const) {
      const fact = make('span');
      fact.append(make('small', '', label), make('b', '', value));
      facts.append(fact);
    }
    const last = make('span', 'bz-last');
    last.append(make('small', '', 'Last five'), ...(form?.last.length ? form.last.map((r) => make('i', `bz-${r}`, r)) : [make('em', '', 'no games yet')]));
    card.append(head, odds, facts, last);
    return card;
  }

  /* ---------------------------------------------------------------- the board */

  /** What stays on the slip beside a pick: one pick of each bet, so a second one takes the first one's place. */
  function beside(pick: WagerPick): WagerPick[] {
    const { subject } = marketOf(pick.kind)!;
    return picks.filter((p) => p.kind !== pick.kind || (subject !== 'who' && subject !== 'table' && (p.seat !== pick.seat || p.foe !== pick.foe)));
  }

  function toggle(pick: WagerPick): void {
    if (!canBet()) return;
    const had = picks.some((p) => same(p, pick));
    picks = beside(pick);
    note = '';
    if (!had) {
      if (picks.length >= PARLAY_LEGS) note = `The slip holds at most ${PARLAY_LEGS} picks.`;
      else picks = [...picks, pick];
    }
    warned = false;
    draw();
  }

  /** The pick on the slip that keeps this one off it; singles each ride on their own stake, so there nothing does. */
  function blockedBy(pick: WagerPick): WagerPick | undefined {
    // A pick on the slip can always be taken off it.
    if (mode !== 'parlay' || picks.some((p) => same(p, pick))) return undefined;
    return beside(pick).find((p) => clash(p, pick, state!.startingLife, state!.names.length));
  }

  /** One outcome: how likely, what it pays, and a click that puts it on the slip. */
  function option(label: string, pick: WagerPick): HTMLElement {
    const p = oddsOf(pick);
    const on = picks.some((x) => same(x, pick));
    const el = button('bz-opt', '', () => toggle(pick));
    const blocker = blockedBy(pick);
    el.disabled = !p || !canBet() || !!blocker;
    if (blocker) {
      el.classList.add('blocked');
      el.title = `Cannot share a parlay with: ${describePick(legOf(blocker, table()))}`;
    }
    el.setAttribute('aria-pressed', String(on));
    el.setAttribute('aria-label', `${describePick(legOf(pick, table()))}: ${percent(p)}, pays ${timesFor(p)} times`);
    const fill = make('span', 'bz-fill');
    fill.setAttribute('style', `--at: ${Math.round(p * 100)}%`);
    el.append(make('span', 'bz-label', label), fill, make('span', 'bz-p', percent(p)), make('b', 'bz-times', p ? sayTimes(timesFor(p)) : '–'));
    return el;
  }

  /** What is remembered of earlier games, in words. */
  function memory(kind: string, market: Market, s: number): string {
    const scouts = market.subject === 'table' ? state!.scouts : market.subject === 'player' ? [state!.scouts[s] ?? null] : [];
    let games = 0;
    let sum = 0;
    if (kind === 'life') {
      const lives = scouts.flatMap((x) => x?.form.lives ?? []);
      games = lives.length;
      sum = lives.reduce((a, b) => a + b, 0);
    } else {
      for (const x of scouts) {
        const had = x?.form.sums[kind];
        if (had) {
          games += had[0];
          sum += had[1];
        }
      }
    }
    if (!games) return '';
    if (market.kind === 'yesno') return `Happened in ${percent(sum / games) === '–' ? 'none' : percent(sum / games)} of earlier games`;
    if (kind === 'outHow') return '';
    const unit = kind === 'clock' ? ' minutes' : market.kind === 'percent' ? '%' : market.kind === 'time' ? ' seconds' : '';
    return `${market.kind === 'turn' ? 'Usually turn' : 'Average in earlier games:'} ${tenth(sum / games)}${unit}`;
  }

  function marketCard(kind: string, s = seat, against = foe): HTMLElement {
    const at = state!;
    const market = marketOf(kind)!;
    const box = make('article', 'bz-market');
    const head = make('header');
    head.append(make('h3', '', market.title));
    const known = memory(kind, market, s);
    if (known) head.append(make('span', 'bz-known', known));
    box.append(head);
    if (market.about) box.append(make('p', 'bz-about', market.about));
    const rows = make('div', 'bz-rows');
    /** The outcomes offered here, for the line that says why they are gray. */
    const offers: WagerPick[] = [];
    const offer = (label: string, pick: WagerPick): HTMLElement => {
      offers.push(pick);
      return option(label, pick);
    };
    if (market.subject === 'who') rows.append(...at.names.map((_, i) => offer(who(i), { kind, seat: i, pick: 0 })));
    else if (kind === 'exact') {
      const input = make('input', 'bz-exact');
      input.type = 'number';
      input.min = '1';
      input.max = String(at.startingLife * 2);
      input.value = String(exactLife);
      input.setAttribute('aria-label', 'Exact life');
      const slot = make('div');
      offers.push({ kind, seat: s, pick: exactLife });
      const show = (): void => slot.replaceChildren(option(`exactly ${exactLife}`, { kind, seat: s, pick: exactLife }));
      input.addEventListener('input', () => {
        exactLife = Math.floor(Number(input.value) || 0);
        show();
      });
      show();
      rows.append(input, slot);
    } else {
      const about = market.subject === 'table' ? { kind, seat: 0 } : market.subject === 'pair' ? { kind, seat: s, foe: against } : { kind, seat: s };
      rows.append(...rangesFor(kind, at.startingLife, at.names.length).flatMap((r, pick) => (oddsOf({ ...about, pick }) ? [offer(r.label, { ...about, pick })] : [])));
    }
    box.append(rows);
    const blocker = offers.map(blockedBy).find(Boolean);
    if (blocker) box.append(make('p', 'bz-blocked', `Gray: already settled by your pick “${describePick(legOf(blocker, table()))}”.`));
    return box;
  }

  const chips = (label: string, chosen: number, choose: (s: number) => void, without = -1): HTMLElement => {
    const row = make('div', 'bz-chips');
    row.append(make('span', '', label));
    state!.names.forEach((_, s) => {
      if (s === without) return;
      const chip = button(`bz-chip bz-seat-${s}`, who(s), () => {
        choose(s);
        draw();
      });
      chip.setAttribute('aria-pressed', String(s === chosen));
      row.append(chip);
    });
    return row;
  };
  const pickPlayer = (s: number): void => {
    seat = s;
    if (foe === s) foe = (s + 1) % state!.names.length;
  };

  /** The bets of some groups, folded under their headings. */
  function sections(groups: readonly MarketGroup[], skip: readonly string[] = []): HTMLElement[] {
    const by = new Map<string, string[]>();
    for (const [kind, m] of MARKETS) if (groups.includes(m.group) && offered(m) && !skip.includes(kind)) by.set(m.section, [...(by.get(m.section) ?? []), kind]);
    return [...by].map(([title, kinds]) => {
      const box = make('section', 'bz-section');
      const unfolded = open.has(title);
      const head = button('bz-fold', '', () => {
        if (!open.delete(title)) open.add(title);
        drawBoard();
      });
      head.setAttribute('aria-expanded', String(unfolded));
      head.append(make('b', '', title), make('span', '', `${kinds.length} bet${kinds.length === 1 ? '' : 's'}`));
      box.append(head);
      if (unfolded) {
        const cards = make('div', 'bz-cards');
        cards.append(...kinds.map((kind) => marketCard(kind)));
        box.append(cards);
      }
      return box;
    });
  }

  /** The player bets with their own pickers, as they stand on the first page. */
  function betsOnPlayer(): HTMLElement {
    const box = make('section', 'bz-panel');
    const select = make('select', 'bz-stat');
    select.setAttribute('aria-label', 'What to bet on');
    const groups = new Map<string, HTMLOptGroupElement>();
    for (const [kind, m] of MARKETS) {
      if (m.subject !== 'player' || !offered(m)) continue;
      let group = groups.get(m.section);
      if (!group) {
        group = make('optgroup');
        group.label = m.section;
        groups.set(m.section, group);
      }
      const item = make('option', '', m.title);
      item.value = kind;
      item.selected = kind === statKind;
      group.append(item);
    }
    select.append(...groups.values());
    if (!offered(marketOf(statKind)!)) statKind = 'life';
    select.value = statKind;
    select.addEventListener('change', () => {
      statKind = select.value;
      drawBoard();
    });
    const head = make('div', 'bz-row');
    head.append(make('h2', '', 'Bets on a player'), select);
    box.append(head, chips('Player', seat, pickPlayer), marketCard(statKind));
    return box;
  }

  const RULES_ONLY = 'These are counted at rules tables only. Make a rules room to bet on them.';

  function boardOf(): HTMLElement[] {
    if (search) {
      const words = search.split(/\s+/);
      const found = [...MARKETS].filter(([, m]) => offered(m) && words.every((w) => `${m.title} ${m.section} ${m.about}`.toLowerCase().includes(w))).map(([kind]) => kind);
      const cards = make('div', 'bz-cards');
      cards.append(...found.slice(0, MOST_FOUND).map((kind) => marketCard(kind)));
      return [
        chips('Player', seat, pickPlayer),
        make('p', 'bz-about', found.length > MOST_FOUND ? `${found.length} bets found; the first ${MOST_FOUND} are shown.` : `${found.length} bet${found.length === 1 ? '' : 's'} found.`),
        cards,
      ];
    }
    const at = state!;
    switch (tab) {
      case 'match': {
        const first = make('div', 'bz-cards');
        first.append(...['winner', 'rounds', 'clock'].map((kind) => marketCard(kind)));
        return [first, betsOnPlayer(), scouting(), ...sections(['match'], ['winner', 'rounds', 'clock'])];
      }
      case 'player':
        return [chips('Bets on', seat, pickPlayer), ...sections(['player', 'drama'])];
      case 'battle':
        return at.rules ? [chips('Bets on', seat, pickPlayer), ...sections(['battle'])] : [make('p', 'bz-about', RULES_ONLY)];
      case 'grudge': {
        if (!at.rules) return [make('p', 'bz-about', RULES_ONLY)];
        const cards = make('div', 'bz-cards');
        cards.append(...[...MARKETS].filter(([, m]) => m.group === 'grudge').map(([kind]) => marketCard(kind)));
        return [chips('What', seat, pickPlayer), chips('does to', foe, (s) => void (foe = s), seat), cards];
      }
      case 'unhinged': {
        const box = make('section', 'bz-panel');
        box.append(make('h2', '', 'The longest shots on the board'), make('p', 'bz-about', 'Nobody sane takes these. They pay like it.'));
        const rows = make('div', 'bz-rows');
        rows.append(...unhinged(table(), profile().matches, at.rules).map((pick) => option(describePick(legOf(pick, table())), pick)));
        box.append(rows);
        return [box];
      }
      case 'parlays': {
        const box = make('section', 'bz-panel');
        box.append(
          make('h2', '', 'How a parlay works'),
          make('p', 'bz-about', `Put two to ${PARLAY_LEGS} picks on the slip from any page. They ride on one stake, and every one of them must come in. The odds multiply, up to ${MOST_TIMES} times the stake. Once a pick is on the slip, the bets it already settles turn gray: with exactly 24 life, every range of that player’s life. Picks that only go together, such as one player’s damage and attacks, pay less than two that have nothing to do with each other.`),
        );
        const cards = make('div', 'bz-cards');
        cards.append(...ready().map(specialCard));
        return [box, make('h2', '', 'The bookie’s ready-made parlays'), cards];
      }
      case 'decks':
        return [scouting(true)];
    }
  }

  /* ---------------------------------------------------------------- deck scouting */

  /** The mana curves side by side, and the decks in numbers: never a card's name. */
  function scouting(all = false): HTMLElement {
    const at = state!;
    const box = make('section', 'bz-panel bz-scouting');
    box.append(make('h2', '', 'Deck scouting'));
    const decks = at.names.map((_, s) => at.scouts[s]?.deck ?? null);
    if (!decks.some(Boolean)) {
      box.append(make('p', 'bz-about', 'No deck has been looked at yet.'));
      return box;
    }
    const legend = make('div', 'bz-legend');
    legend.append(...at.names.flatMap((_, s) => (decks[s] ? [make('span', `bz-seat-${s}`, who(s))] : [])));
    const most = Math.max(1, ...decks.flatMap((d) => d?.curve ?? []));
    const chart = make('div', 'bz-curve');
    chart.setAttribute('role', 'img');
    chart.setAttribute('aria-label', 'Cards at each mana value, by player. The same numbers are in the table on the Decks page.');
    for (let cost = 0; cost < CURVE; cost++) {
      const group = make('div', 'bz-cost');
      const bars = make('div', 'bz-bars');
      decks.forEach((d, s) => {
        if (!d) return;
        const bar = make('span', `bz-column bz-seat-${s}`);
        const has = d.curve[cost] ?? 0;
        bar.setAttribute('style', `--at: ${Math.round((has / most) * 100)}%`);
        bar.dataset.say = `${at.names[s]}: ${has}`;
        bars.append(bar);
      });
      group.append(bars, make('small', '', cost === CURVE - 1 ? `${cost}+` : String(cost)));
      chart.append(group);
    }
    const sheet = make('table', 'bz-table');
    const row = (cells: readonly string[], s?: number): HTMLTableRowElement => {
      const tr = make('tr', s === undefined ? '' : `bz-seat-${s}`);
      tr.append(...cells.map((text, i) => make(s === undefined || i === 0 ? 'th' : 'td', '', text)));
      return tr;
    };
    sheet.append(row(['Player', 'Avg mana', 'Lands', 'Creatures', 'Games', 'Win rate']));
    at.names.forEach((_, s) => {
      const d = decks[s];
      const form = at.scouts[s]?.form;
      sheet.append(row([who(s), d ? d.average.toFixed(1) : '–', d ? String(d.lands) : '–', d ? String(d.creatures) : '–', form ? String(form.deckGames) : '–', form?.deckGames ? rate(form.deckWins, form.deckGames) : '–'], s));
    });
    box.append(make('p', 'bz-about', 'Cards at each mana cost. Games and win rate are with this deck.'), legend, chart, wide(sheet));
    if (!all) return box;
    const more = make('table', 'bz-table');
    more.append(row(['What is in it', ...at.names.map((_, s) => who(s))]));
    const line = (label: string, of: (d: NonNullable<Scout['deck']>) => number): void => {
      const tr = make('tr');
      tr.append(make('th', '', label), ...decks.map((d) => make('td', '', d ? String(of(d)) : '–')));
      more.append(tr);
    };
    for (const [trait, label] of SCOUTED) line(label, (d) => d.traits[trait] ?? 0);
    for (let cost = 0; cost < CURVE; cost++) line(`Cost ${cost}${cost === CURVE - 1 ? ' or more' : ''}`, (d) => d.curve[cost] ?? 0);
    box.append(wide(more));
    return box;
  }
  /** A table that scrolls by itself where it does not fit. */
  function wide(sheet: HTMLElement): HTMLElement {
    const box = make('div', 'bz-wide');
    box.append(sheet);
    return box;
  }

  /* ---------------------------------------------------------------- the slip */

  const quote = (legs: readonly WagerPick[]) => quoteParlay(legs, table(), profile().matches);

  async function placeAll(): Promise<void> {
    const at = state;
    if (!at || busy || !canBet()) return;
    busy = true;
    const mine = called;
    const amount = stake;
    try {
      if (parlay()) {
        const came = await act({ k: 'parlayPlace', room: at.room, amount, picks, table: table() });
        note = came.ok ? `Parlay placed: ${n(amount)} Pizza Rolls riding.` : (came.reason ?? 'That did not go through.');
        if (came.ok) picks = [];
      } else {
        note = '';
        for (const pick of [...picks]) {
          const came = await act({ k: 'wagerPlace', room: at.room, amount, ...pick, ...table() });
          if (mine !== called) return;
          if (!came.ok) {
            note = came.reason ?? 'That did not go through.';
            break;
          }
          picks = picks.filter((p) => p !== pick);
        }
        if (!note) note = 'Placed. Good luck, chum.';
      }
    } finally {
      busy = false;
    }
    if (state) draw();
  }

  /** What the stake comes to, without redrawing the box it is typed in. */
  let restake: () => void = () => {};

  function slipOf(): HTMLElement[] {
    const at = state!;
    const out: HTMLElement[] = [make('h2', '', 'Bet slip')];
    if (!hasSportsbook(profile())) {
      out.push(make('p', 'bz-about', 'Betting opens with your first finished game. Until then, have a look around and lock in when you are ready.'));
      return out;
    }
    const modes = make('div', 'bz-modes');
    for (const [id, label] of [['parlay', 'Parlay'], ['single', 'Singles']] as const) {
      const choice = button('bz-mode', `${label} (${picks.length})`, () => {
        mode = id;
        note = '';
        draw();
      });
      choice.setAttribute('aria-pressed', String(mode === id));
      modes.append(choice);
    }
    out.push(modes);
    const said = make('p', 'bz-said', note);
    said.setAttribute('aria-live', 'polite');
    if (!picks.length) out.push(make('p', 'bz-about bz-empty', canBet() ? 'Click any odds to put a pick here.' : 'Your slip is empty.'));
    const odds = picks.map(oddsOf);
    picks.forEach((pick, i) => {
      const line = make('div', 'bz-leg');
      const words = make('span');
      words.append(make('b', '', describePick(legOf(pick, table()))), make('small', '', `${percent(odds[i]!)} · ${sayTimes(timesFor(odds[i]!))}`));
      const drop = button('bz-x', '✕', () => {
        picks = picks.filter((p) => p !== pick);
        note = '';
        draw();
      });
      drop.setAttribute('aria-label', `Take off the slip: ${describePick(legOf(pick, table()))}`);
      line.append(words, drop);
      out.push(line);
    });
    if (picks.length) {
      const all = parlay() ? quote(picks) : null;
      if (all) {
        if (all.reason) out.push(make('p', 'bz-warn', (picks.flatMap((a, i) => picks.slice(0, i).map((b) => clash(a, b, at.startingLife, at.names.length))).find(Boolean) ?? all.reason)));
        else {
          const sum = make('div', 'bz-sum');
          sum.append(make('span', '', 'Combined pay'), make('b', '', sayTimes(all.times)), make('span', '', 'Chance they all come in'), make('b', '', longShot(all.p)));
          out.push(sum);
          if (all.linked) out.push(make('p', 'bz-about', 'Some of these picks go together, so the pay is lower than the odds multiplied.'));
        }
      }
      if (mode === 'parlay' && picks.length === 1) out.push(make('p', 'bz-about', 'Add another pick to make it a parlay.'));
      const row = make('div', 'bz-stake');
      const input = make('input');
      input.type = 'number';
      input.min = '1';
      input.step = '1';
      input.value = stake ? String(stake) : '';
      input.setAttribute('aria-label', parlay() ? 'Pizza Rolls to stake' : 'Pizza Rolls to stake on each');
      const pays = make('b');
      const go = button('bz-place', '', () => void placeAll());
      restake = () => {
        const total = parlay() ? stake : stake * picks.length;
        const back = parlay() ? (all && !all.reason ? wagerPays({ amount: stake, times: all.times }) : 0) : odds.reduce((a, p) => a + wagerPays({ amount: stake, times: timesFor(p) }), 0);
        pays.textContent = `${n(back)} Pizza Rolls`;
        go.textContent = parlay() ? 'Place parlay' : picks.length === 1 ? 'Place bet' : `Place ${picks.length} bets · ${n(total)}`;
        go.disabled = !canBet() || stake < 1 || total > profile().rolls || (parlay() && !!all?.reason) || placed().length + (parlay() ? 1 : picks.length) > WAGERS_OPEN;
      };
      const set = (value: number): void => {
        stake = Math.max(0, Math.min(profile().rolls, Math.floor(value) || 0));
        input.value = stake ? String(stake) : '';
        restake();
      };
      input.addEventListener('input', () => {
        stake = Math.max(0, Math.floor(Number(input.value)) || 0);
        restake();
      });
      row.append(input, ...QUICK_STAKES.map((more) => button('bz-chip', `+${more}`, () => set(stake + more))), button('bz-chip', 'All in', () => set(Math.floor(profile().rolls / (parlay() ? 1 : picks.length)))));
      const win = make('div', 'bz-win');
      win.append(make('span', '', parlay() || picks.length === 1 ? 'Pays if it wins' : 'Pays if they all win'), pays);
      restake();
      out.push(make('span', 'bz-small', !parlay() && picks.length > 1 ? 'Stake on each' : 'Stake'), row, win, go, button('bz-clear', 'Clear the slip', () => {
        picks = [];
        note = '';
        draw();
      }));
    }
    out.push(said);
    const bets = placed();
    if (bets.length) {
      out.push(make('h3', 'bz-riding', `Riding (${bets.length})`));
      for (const w of bets) {
        const line = make('div', 'bz-leg placed');
        const words = make('span');
        words.append(make('b', '', describeWager(w)), make('small', '', `${n(w.amount)} at ${sayTimes(w.times)} · pays ${n(wagerPays(w))}`));
        const drop = button('bz-x', '✕', () => void act({ k: 'wagerCancel', id: w.id }).then(() => state && draw()));
        drop.disabled = !canBet();
        drop.setAttribute('aria-label', `Take back: ${describeWager(w)}`);
        line.append(words, drop);
        out.push(line);
      }
    }
    if (at.mine < 0) out.push(make('p', 'bz-about', 'You are watching, so nobody waits for you: your bets lock when the game starts.'));
    return [...out, ...testRefill()];
  }

  /** One pick on its own is a plain bet, whichever way the slip stands. */
  const parlay = (): boolean => mode === 'parlay' && picks.length > 1;

  const ready = (): ReturnType<typeof specials> => specials(table(), profile().matches, state!.rules);

  function specialCard(s: ReturnType<typeof specials>[number]): HTMLElement {
    const odds = quote(s.picks);
    const el = button('bz-special', '', () => {
      if (!canBet()) return;
      picks = [...s.picks];
      mode = 'parlay';
      note = `${s.name} is on your slip. Set a stake and place it.`;
      warned = false;
      draw();
    });
    el.disabled = !canBet();
    el.append(make('b', '', s.name), make('span', '', s.about), make('strong', '', sayTimes(odds.times)), make('small', '', longShot(odds.p)));
    return el;
  }

  /* ---------------------------------------------------------------- the way out */

  function lockIn(): void {
    if (picks.length && !warned && hasSportsbook(profile())) {
      warned = true;
      note = `Your slip still has ${picks.length === 1 ? 'a pick' : `${picks.length} picks`} you have not placed. Place or clear ${picks.length === 1 ? 'it' : 'them'}, or lock in again to go without.`;
      return draw();
    }
    say({ t: 'bookie', op: 'lock' });
  }

  async function skip(): Promise<void> {
    const at = state;
    if (!at) return;
    called += 1;
    const mine = called;
    picks = [];
    note = '';
    showKnight(at.names[at.mine] ?? 'You');
    // All at once: the game may start, and lock what is left, while the first is being saved.
    await Promise.all(placed().filter((w) => !w.locked).map((w) => act({ k: 'wagerCancel', id: w.id })));
    // Left meanwhile: it would be said in whatever room the player is in by now.
    if (mine === called) say({ t: 'bookie', op: 'skip' });
  }

  function drawBar(): void {
    const at = state!;
    const people = at.names.flatMap((_, s) => (at.bots.includes(s) ? [] : [s]));
    const inNow = people.filter((s) => at.zone.locked.includes(s) || at.zone.skipped.includes(s)).length;
    part(count, [people.length, inNow], () => [
      make('b', '', `${inNow} of ${people.length} locked in`),
      make('span', '', 'The game starts when everyone has locked in, or when time runs out.'),
    ]);
    const mine = done();
    part(ways, [at.mine, mine, at.connected], () => {
      if (at.mine < 0) return [];
      const buttons = mine === null
        ? [button('bz-way knight', 'Play without betting', () => void skip()), button('bz-way lock', 'Lock in my bets', lockIn)]
        : [button('bz-way', 'Change my mind', () => say({ t: 'bookie', op: 'unlock' }))];
      for (const b of buttons) b.disabled = !at.connected;
      return mine === null ? buttons : [make('span', 'bz-done', mine === 'locked' ? 'You are locked in.' : 'You refused to gamble.'), ...buttons];
    });
  }

  /* ---------------------------------------------------------------- drawing */

  let couldBet = false;
  function tick(): void {
    if (!state) return;
    const ms = left();
    const s = Math.ceil(ms / 1000);
    clock.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    closes.classList.toggle('hurry', ms <= HURRY_MS);
    heckleAbout(done() ?? (ms <= HURRY_MS ? 'hurry' : tab));
    if (couldBet !== canBet()) draw();
  }

  function drawBoard(): void {
    if (!state) return;
    for (const b of tabs.children) b.setAttribute('aria-pressed', String(!search && (b as HTMLElement).dataset.tab === tab));
    part(board, [book(), tab, seat, foe, statKind, search, [...open], picks, mode], boardOf);
  }

  function draw(): void {
    const at = state;
    if (!at) return;
    couldBet = canBet();
    purse.textContent = n(profile().rolls);
    part(players, [book(), seat, at.seats, at.zone.locked, at.zone.skipped, at.bots], () => at.names.map((_, s) => playerCard(s)));
    drawBoard();
    const typing = slip.contains(document.activeElement ?? null) && document.activeElement?.tagName.toLowerCase() === 'input';
    part(slip, [book(), picks, mode, note, placed(), profile().rolls], slipOf);
    if (typing) slip.querySelector('input')?.focus({ preventScroll: true });
    part(offers, [book()], () => [make('h2', '', 'The bookie’s specials'), ...ready().slice(0, 5).map(specialCard)]);
    drawBar();
    back.hidden = at.mine < 0;
    tick();
  }

  for (const [id, label] of TABS) {
    const choice = button('bz-tab', label, () => {
      tab = id;
      search = find.value = '';
      draw();
    });
    choice.dataset.tab = id;
    tabs.append(choice);
  }
  const ticking = setInterval(tick, 250);
  const unhear = onProfile(draw);

  return {
    element,
    update(next) {
      // A table of other people: what was picked was about somebody else.
      if (state && JSON.stringify(state.names) !== JSON.stringify(next.names)) picks = [];
      state = next;
      if (!started) {
        started = true;
        seat = 0;
        foe = 1;
        exactLife = Math.max(1, Math.round(next.startingLife / 2));
        if (!next.rules) statKind = 'life';
      }
      chat.update(next.log, next.names);
      draw();
    },
    destroy() {
      clearInterval(ticking);
      unhear();
      chat.destroy();
      called += 1;
      state = null;
    },
  };
}
