// The four poker tables: Texas Hold'em, Omaha, seven-card stud and five-card draw, played for Pizza
// Rolls one hand after another. Chairs may be empty; the computer fills some of them if asked to.
import { int, range, shuffle, whole, who, type Random, type TableGame } from './game.js';
import { bestHand, nameOfHand, rankOf } from './hands.js';

export const POKER_CHAIRS = 6;
const SMALL = 5;
const BIG = 10;
const BOT_CHIPS = 1000;
const SHOW_MS = 6500;

export type PokerKind = 'holdem' | 'omaha' | 'stud' | 'draw';
export interface PokerSeat {
  bot: boolean;
  chips: number;
  cards: number[];
  /** Cards that lie face up for all. */
  up: boolean[];
  /** In this round of bets, and in the whole hand. */
  bet: number;
  put: number;
  /** In the hand: dealt cards and not folded. */
  live: boolean;
  acted: boolean;
  /** How many cards were changed. */
  drew: number | null;
  said: string;
  won: number;
  /** What the hand came to, once shown. */
  hand: string;
}
export interface PokerState {
  kind: PokerKind;
  hand: number;
  phase: 'wait' | 'bet' | 'draw' | 'deal' | 'show';
  /** 0 is before the first cards on the board, or the third card at stud. */
  street: number;
  deck: number[];
  gone: number[];
  board: number[];
  p: (PokerSeat | null)[];
  button: number;
  turn: number | null;
  high: number;
  raise: number;
  /** Cards are turned up at the end. */
  shown: boolean;
  bots: number;
  /** Put in by those whose chairs others have taken since. */
  dead: number;
  /** The same, by who put it in: a side pot takes no more of it than the others put in. */
  deadPuts: number[];
  said: string;
}
export type PokerMove = { do: 'fold' | 'call' } | { do: 'raise'; to: number } | { do: 'draw'; cards: number[] } | { do: 'more'; chips: number };

const STREETS: Record<PokerKind, number> = { holdem: 4, omaha: 4, stud: 5, draw: 2 };
const fresh = (chips: number, bot: boolean): PokerSeat => ({ bot, chips, cards: [], up: [], bet: 0, put: 0, live: false, acted: true, drew: null, said: '', won: 0, hand: '' });
const live = (s: PokerState): number[] => range(POKER_CHAIRS).filter((i) => s.p[i]?.live);
const canAct = (s: PokerState): number[] => live(s).filter((i) => s.p[i]!.chips > 0);
export const pokerPot = (s: Pick<PokerState, 'p' | 'dead'>): number => s.p.reduce((sum, p) => sum + (p?.put ?? 0), s.dead);
/** The next of `list` after seat `from`, going round. */
const after = (from: number, list: readonly number[]): number => list.find((i) => i > from) ?? list[0]!;
const top = (s: PokerState): number => {
  if (!s.deck.length) [s.deck, s.gone] = [s.gone, []];
  return s.deck.pop()!;
};
function put(p: PokerSeat, amount: number): void {
  const real = Math.min(p.chips, amount);
  p.chips -= real;
  p.bet += real;
  p.put += real;
}
const give = (s: PokerState, seat: number, up: boolean): void => {
  s.p[seat]!.cards.push(top(s));
  s.p[seat]!.up.push(up);
};
/** What a raise may bring the bet to: the least, and the most. */
export function raiseLimits(s: Pick<PokerState, 'kind' | 'street' | 'p' | 'dead' | 'high' | 'raise'>, seat: number): { least: number; most: number } {
  const me = s.p[seat]!;
  const all = me.bet + me.chips;
  if (s.kind === 'stud') {
    // Fixed bets: small for the first two rounds, then big.
    const to = (Math.floor(s.high / (s.street < 2 ? BIG : BIG * 2)) + 1) * (s.street < 2 ? BIG : BIG * 2);
    return { least: Math.min(all, to), most: Math.min(all, to) };
  }
  const least = Math.min(all, s.high + s.raise);
  const pot = pokerPot(s);
  const most = s.kind === 'omaha' ? Math.min(all, s.high + pot + (s.high - me.bet)) : all;
  return { least, most: Math.max(least, most) };
}

function startHand(s: PokerState, random: Random): void {
  const humans = s.p.filter((p) => p && !p.bot).length;
  // The computer's players come and go between hands.
  for (const i of range(POKER_CHAIRS)) if (s.p[i]?.bot && s.p[i]!.chips < BIG) s.p[i] = null;
  const wanted = humans ? Math.min(POKER_CHAIRS - humans, s.bots) : 0;
  const bots = (): number[] => range(POKER_CHAIRS).filter((i) => s.p[i]?.bot);
  while (bots().length > wanted) s.p[bots().at(-1)!] = null;
  const empty = shuffle(range(POKER_CHAIRS).filter((i) => !s.p[i]), random);
  while (bots().length < wanted) s.p[empty.pop()!] = fresh(BOT_CHIPS, true);
  const inIt = range(POKER_CHAIRS).filter((i) => s.p[i] && s.p[i]!.chips > 0);
  for (const i of range(POKER_CHAIRS)) if (s.p[i]) s.p[i] = { ...fresh(s.p[i]!.chips, s.p[i]!.bot), live: inIt.includes(i) };
  s.board = [];
  s.gone = [];
  s.dead = 0;
  s.deadPuts = [];
  s.shown = false;
  s.street = 0;
  s.turn = null;
  if (inIt.length < 2) {
    s.phase = 'wait';
    s.said = 'Waiting for another player.';
    return;
  }
  s.hand += 1;
  s.deck = shuffle(range(52), random);
  s.button = after(s.button, inIt);
  s.phase = 'bet';
  s.said = '';
  s.raise = BIG;
  for (const i of inIt) s.p[i]!.acted = false;
  if (s.kind === 'stud') {
    for (const i of inIt) {
      put(s.p[i]!, 2);
      s.p[i]!.bet = 0;
      give(s, i, false);
      give(s, i, false);
      give(s, i, true);
    }
    // The lowest card showing has to open.
    const first = [...inIt].sort((a, b) => rankOf(s.p[a]!.cards[2]!) - rankOf(s.p[b]!.cards[2]!) || s.p[a]!.cards[2]! - s.p[b]!.cards[2]!)[0]!;
    put(s.p[first]!, SMALL);
    s.p[first]!.said = `Brings in ${s.p[first]!.bet}`;
    s.high = SMALL;
    s.turn = first;
    return next(s, random);
  }
  const order = [...inIt.filter((i) => i > s.button), ...inIt.filter((i) => i <= s.button)];
  const small = inIt.length === 2 ? s.button : order[0]!;
  const big = after(small, inIt);
  put(s.p[small]!, SMALL);
  put(s.p[big]!, BIG);
  s.p[small]!.said = 'Small blind';
  s.p[big]!.said = 'Big blind';
  s.high = BIG;
  for (let k = 0; k < ({ holdem: 2, omaha: 4, draw: 5 } as const)[s.kind]; k++) for (const i of order) give(s, i, false);
  s.turn = big;
  next(s, random);
}

/** Who acts first once cards have come. */
function opener(s: PokerState): number {
  const can = canAct(s);
  if (s.kind !== 'stud') return after(s.button, can);
  // The best cards showing.
  const showing = (i: number): number => {
    const ranks = s.p[i]!.cards.filter((_, k) => s.p[i]!.up[k]).map(rankOf);
    const groups = [...new Set(ranks)].map((r) => [ranks.filter((x) => x === r).length, r] as const).sort((a, b) => b[0] - a[0] || b[1] - a[1]);
    return groups.reduce((sum, [many, r], k) => sum + (many * 20 + r) / 200 ** k, 0);
  };
  return [...can].sort((a, b) => showing(b) - showing(a))[0]!;
}

function finish(s: PokerState): void {
  const left = live(s);
  s.turn = null;
  s.phase = 'show';
  const worth = new Map<number, number>();
  if (left.length > 1) {
    s.shown = true;
    for (const i of left) {
      const { worth: w } = bestHand(s.p[i]!.cards, s.board, s.kind === 'omaha');
      worth.set(i, w);
      s.p[i]!.hand = nameOfHand(w);
    }
  }
  // Each layer of the pot goes to the best hand that paid for all of it.
  const puts = [...s.p.map((p) => p?.put ?? 0), ...s.deadPuts];
  let floor = 0;
  for (const level of [...new Set(left.map((i) => puts[i]!))].sort((a, b) => a - b)) {
    const layer = puts.reduce((sum, v) => sum + Math.max(0, Math.min(v, level) - floor), 0);
    const able = left.filter((i) => puts[i]! >= level);
    const most = Math.max(...able.map((i) => worth.get(i) ?? 0));
    const share = able.filter((i) => (worth.get(i) ?? 0) === most);
    share.forEach((i, k) => (s.p[i]!.won += Math.floor(layer / share.length) + (k < layer % share.length ? 1 : 0)));
    floor = level;
  }
  // What someone who folded had put in above every level left goes with the last of it.
  const over = puts.reduce((sum, v) => sum + Math.max(0, v - floor), 0);
  if (over) s.p[left.find((i) => s.p[i]!.won) ?? left[0]!]!.won += over;
  for (const i of left) s.p[i]!.chips += s.p[i]!.won;
  const won = left.filter((i) => s.p[i]!.won > s.p[i]!.put || (left.length === 1 && s.p[i]!.won));
  s.said = (won.length ? won : left.filter((i) => s.p[i]!.won)).map((i) => `${who(i)} wins ${s.p[i]!.won}${s.p[i]!.hand ? ` with ${s.p[i]!.hand.toLowerCase()}` : ''}`).join(', ');
}

/** After someone acted: the next to act, the next cards, or the end. */
function next(s: PokerState, random: Random): void {
  const left = live(s);
  if (left.length < 2) return finish(s);
  const open = canAct(s).filter((i) => !s.p[i]!.acted || s.p[i]!.bet < s.high);
  // One alone with chips left has nobody to bet against.
  const lonely = canAct(s).length < 2 && open.every((i) => s.p[i]!.bet >= s.high);
  if (open.length && !lonely) {
    s.turn = after(s.turn ?? s.button, open);
    return;
  }
  s.turn = null;
  s.phase = 'deal';
  void random;
}

function newRound(s: PokerState, random: Random): void {
  for (const i of live(s)) Object.assign(s.p[i]!, { bet: 0, acted: false, said: s.p[i]!.chips ? '' : 'All in' });
  for (const p of s.p) if (p && !p.live) p.bet = 0;
  s.high = 0;
  s.raise = BIG;
  s.phase = 'bet';
  if (canAct(s).length < 2) {
    s.phase = 'deal';
    s.turn = null;
    return;
  }
  const first = opener(s);
  // Seat before the first, so that `next` lands on it.
  s.turn = first;
  void random;
}

/** The cards between two rounds of bets. */
function dealOn(s: PokerState, random: Random): void {
  s.street += 1;
  if (s.street >= STREETS[s.kind]) return finish(s);
  if (s.kind === 'holdem' || s.kind === 'omaha') {
    top(s);
    for (let k = 0; k < (s.street === 1 ? 3 : 1); k++) s.board.push(top(s));
  } else if (s.kind === 'stud') {
    const from = s.button;
    const order = [...live(s).filter((i) => i > from), ...live(s).filter((i) => i <= from)];
    for (const i of order) give(s, i, s.street < 4);
  } else {
    s.phase = 'draw';
    for (const i of live(s)) Object.assign(s.p[i]!, { bet: 0, said: '', drew: null });
    s.turn = after(s.button, live(s));
    return;
  }
  newRound(s, random);
}

function act(s: PokerState, seat: number, m: PokerMove, random: Random): string | void {
  const me = s.p[seat];
  if (!me) return 'You are not in this hand.';
  if (m?.do === 'more') {
    if (me.live && s.phase !== 'show' && s.phase !== 'wait') return 'Wait for the end of the hand.';
    if (!whole(m.chips, 1, 100_000)) return 'That is not an amount.';
    me.chips += m.chips;
    return;
  }
  if (s.turn !== seat) return 'It is not your turn.';
  if (s.phase === 'draw') {
    if (m?.do !== 'draw' || !Array.isArray(m.cards) || new Set(m.cards).size !== m.cards.length || !m.cards.every((k) => whole(k, 0, 4))) return 'Pick the cards to change.';
    for (const k of m.cards) {
      s.gone.push(me.cards[k]!);
      me.cards[k] = -1;
    }
    for (const k of m.cards) me.cards[k] = top(s);
    me.drew = m.cards.length;
    me.said = m.cards.length ? `Takes ${m.cards.length}` : 'Stands pat';
    const rest = live(s).filter((i) => s.p[i]!.drew === null);
    if (rest.length) s.turn = after(seat, rest);
    else newRound(s, random);
    return;
  }
  if (s.phase !== 'bet') return 'Wait a moment.';
  if (m?.do === 'fold') {
    me.live = false;
    me.said = 'Folds';
  } else if (m?.do === 'call') {
    const owed = s.high - me.bet;
    put(me, owed);
    me.said = !owed ? 'Checks' : me.chips ? `Calls ${owed}` : 'All in';
  } else if (m?.do === 'raise') {
    const { least, most } = raiseLimits(s, seat);
    if (!whole(m.to, least, most) || m.to <= s.high) return 'That raise cannot be made.';
    const was = s.high;
    s.raise = Math.max(s.raise, m.to - was);
    s.high = m.to;
    put(me, m.to - me.bet);
    me.said = me.chips ? `${was ? 'Raises to' : 'Bets'} ${m.to}` : 'All in';
    for (const i of live(s)) if (i !== seat) s.p[i]!.acted = false;
  } else return 'That is not a move.';
  me.acted = true;
  next(s, random);
}

/** How often this hand would win against others holding anything. */
function chances(s: PokerState, seat: number, random: Random): number {
  const me = s.p[seat]!;
  const foes = live(s).filter((i) => i !== seat);
  const known = new Set([...me.cards, ...s.board, ...foes.flatMap((i) => s.p[i]!.cards.filter((_, k) => s.p[i]!.up[k]))]);
  const rest = range(52).filter((c) => !known.has(c));
  const size = { holdem: 2, omaha: 4, stud: 7, draw: 5 }[s.kind];
  const runs = s.kind === 'omaha' ? 24 : 50;
  let won = 0;
  for (let r = 0; r < runs; r++) {
    // Only as many as are needed are drawn.
    let used = 0;
    const draw = (): number => {
      const k = used + int(random, rest.length - used);
      [rest[used], rest[k]] = [rest[k]!, rest[used]!];
      return rest[used++]!;
    };
    const board = [...s.board];
    if (s.kind === 'holdem' || s.kind === 'omaha') while (board.length < 5) board.push(draw());
    const fill = (have: number[]): number[] => [...have, ...range(size - have.length).map(draw)];
    const mine = bestHand(fill(me.cards), board, s.kind === 'omaha').worth;
    let part = 1;
    for (const i of foes.slice(0, 3)) {
      const his = bestHand(fill(s.p[i]!.cards.filter((_, k) => s.p[i]!.up[k])), board, s.kind === 'omaha').worth;
      if (his > mine) part = 0;
      else if (his === mine) part *= 0.5;
      if (!part) break;
    }
    won += part;
  }
  return won / runs;
}

/** Which cards to change at draw: keeps pairs and better, four of a flush or a straight. */
export function toChange(cards: readonly number[]): number[] {
  const ranks = cards.map(rankOf);
  if (Math.floor(bestHand(cards, []).worth / 15 ** 5) >= 4) return [];
  const many = ranks.map((r) => ranks.filter((x) => x === r).length);
  for (const suit of range(4)) {
    const same = range(5).filter((k) => Math.floor(cards[k]! / 13) === suit);
    if (same.length === 4 && Math.max(...many) < 3) return range(5).filter((k) => !same.includes(k));
  }
  if (Math.max(...many) > 1) return range(5).filter((k) => many[k] === 1);
  for (const k of range(5)) {
    const four = ranks.filter((_, i) => i !== k).sort((a, b) => a - b);
    if (four[3]! - four[0]! === 3) return [k];
  }
  const high = range(5).sort((a, b) => ranks[b]! - ranks[a]!).slice(0, 2);
  return range(5).filter((k) => !high.includes(k));
}

function botMove(s: PokerState, seat: number, random: Random): PokerMove {
  const me = s.p[seat]!;
  if (s.phase === 'draw') return { do: 'draw', cards: toChange(me.cards) };
  const win = chances(s, seat, random);
  const owed = Math.min(me.chips, s.high - me.bet);
  const pot = pokerPot(s);
  const need = owed / (pot + owed || 1);
  const fair = 1 / live(s).length;
  const mood = random();
  const { least, most } = raiseLimits(s, seat);
  const strong = win > fair + 0.22 || (win > 0.78 && mood < 0.9);
  if (most > s.high && canAct(s).length > 1 && ((strong && mood < 0.7) || (!owed && mood < 0.1))) {
    const to = Math.round((s.high + pot * (0.4 + random() * 0.5)) / SMALL) * SMALL;
    // Three raises are enough for anyone but the nuts.
    if (s.high < BIG * 12 || win > 0.8) return { do: 'raise', to: Math.max(least, Math.min(most, to)) };
  }
  if (!owed) return { do: 'call' };
  return win > need + 0.03 + (owed > me.chips / 3 ? 0.08 : 0) || (owed <= BIG && mood < 0.75) ? { do: 'call' } : { do: 'fold' };
}

const poker = (kind: PokerKind, name: string): TableGame<PokerState> => ({
  kind,
  name,
  seats: [POKER_CHAIRS],
  options: [{ id: 'bots', label: 'Computer players', choices: [0, 1, 2, 3, 4, 5].map((n) => ({ value: n, label: n ? String(n) : 'None' })) }],
  deal: (_, options) => ({
    kind, hand: 0, phase: 'wait', street: 0, deck: [], gone: [], board: [], p: Array<null>(POKER_CHAIRS).fill(null), button: 0, turn: null, high: 0, raise: BIG, dead: 0, deadPuts: [], shown: false, bots: Number(options.bots), said: '',
  }),
  turn: (s) => (s.turn === null ? [] : [s.turn]),
  play: act,
  bot: botMove,
  // Nobody's chips are bet for them.
  late: (s, seat) => (s.phase === 'draw' ? { do: 'draw', cards: [] } : { do: s.high > s.p[seat]!.bet ? 'fold' : 'call' }),
  see: (s, seat) => ({
    kind, hand: s.hand, phase: s.phase, street: s.street, board: s.board, button: s.button, high: s.high, raise: s.raise, dead: s.dead, shown: s.shown, said: s.said,
    p: s.p.map((p, i) => p && { ...p, cards: p.cards.map((c, k) => (i === seat || p.up[k] || (s.shown && p.live) ? c : null)) }),
  }),
  over: () => null,
  auto: (s) => {
    if (s.phase === 'show') return SHOW_MS;
    if (s.phase === 'deal') return 900;
    return s.phase === 'wait' && s.p.filter((p) => p && (p.bot || p.chips > 0)).length + s.bots > 1 && s.p.some((p) => p && !p.bot && p.chips > 0) ? 1200 : null;
  },
  step(s, random) {
    if (s.phase === 'deal') dealOn(s, random);
    else startHand(s, random);
  },
  pace: 1300,
  clock: 45,
  cash: {
    join(s, seat, chips) {
      // Whatever the computer had there is out of the hand.
      if (s.p[seat]) this.quit(s, seat);
      const put = s.phase !== 'show' && s.phase !== 'wait' ? s.p[seat]?.put ?? 0 : 0;
      if (put) s.deadPuts.push(put);
      s.dead += put;
      s.p[seat] = fresh(chips, false);
    },
    quit(s, seat) {
      const had = s.p[seat];
      if (!had) return;
      const mine = s.turn === seat;
      had.live = false;
      had.chips = 0;
      const on = s.phase === 'bet' || s.phase === 'draw' || s.phase === 'deal';
      if (!on || !had.put) s.p[seat] = null;
      if (!on) return;
      if (live(s).length < 2) finish(s);
      else if (mine && s.phase === 'draw') {
        const rest = live(s).filter((i) => s.p[i]!.drew === null);
        if (rest.length) s.turn = after(seat, rest);
        else newRound(s, Math.random);
      } else if (mine) next(s, Math.random);
      if (s.p[seat]) Object.assign(s.p[seat], { bot: true, said: 'Left' });
    },
    isBot: (s, seat) => !!s.p[seat]?.bot,
    configure: (s, options) => void (s.bots = Number(options.bots)),
    least: 100,
    most: 5000,
  },
});
export const HOLDEM = poker('holdem', 'Texas Hold’em');
export const OMAHA = poker('omaha', 'Omaha');
export const STUD = poker('stud', 'Seven-Card Stud');
export const DRAW = poker('draw', 'Five-Card Draw');
