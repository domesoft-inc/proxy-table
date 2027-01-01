// Uno, for two to eight, with the house rules people argue about as options.
import { best, int, pick, range, shuffle, who, type Random, type TableGame } from './game.js';

/** 0 to 9 are numbers. */
export const SKIP = 10;
export const REVERSE = 11;
export const DRAW2 = 12;
export const WILD = 13;
export const WILD4 = 14;
/** Every card by its number in the deck; colour -1 is a wild one. */
export const UNO_CARDS: readonly { colour: number; kind: number }[] = [
  ...range(4).flatMap((colour) => [0, ...range(12).flatMap((k) => [k + 1, k + 1])].map((kind) => ({ colour, kind }))),
  ...range(4).flatMap(() => [{ colour: -1, kind: WILD }, { colour: -1, kind: WILD4 }]),
];
const points = (card: number): number => {
  const { kind } = UNO_CARDS[card]!;
  return kind < 10 ? kind : kind < WILD ? 20 : 50;
};
export interface UnoState {
  hands: number[][];
  deck: number[];
  pile: number[];
  colour: number;
  turn: number;
  way: 1 | -1;
  /** Cards the next player has to take, and what kind they may be passed on with. */
  owed: number;
  /** A Draw Four that may be challenged: who played it, and whether they had the colour. */
  doubt: { by: number; guilty: boolean } | null;
  /** The card just drawn, which may still be played. */
  drew: number | null;
  /** One card left and it was not said. */
  silent: number | null;
  /** Said "Uno" for the card about to be played. */
  calls: boolean[];
  scores: number[];
  stack: boolean;
  until: boolean;
  swap: boolean;
  target: number;
  /** Who won the round just played. */
  round: { by: number; points: number } | null;
  said: string;
  won: number | null;
}
export type UnoMove = { do: 'play'; card: number; colour?: number; with?: number } | { do: 'draw' | 'keep' | 'uno' | 'catch' | 'doubt' };

const on = (s: UnoState, from: number, by = 1): number => (((from + s.way * by) % s.hands.length) + s.hands.length) % s.hands.length;
export function unoFits(s: Pick<UnoState, 'pile' | 'colour' | 'owed' | 'stack' | 'doubt'>, card: number): boolean {
  const { colour, kind } = UNO_CARDS[card]!;
  const top = UNO_CARDS[s.pile.at(-1)!]!;
  if (s.owed) return s.stack && kind === top.kind;
  return colour < 0 || colour === s.colour || kind === top.kind;
}
function take(s: UnoState, seat: number, many: number, random: Random): number[] {
  const got: number[] = [];
  for (let i = 0; i < many; i++) {
    if (!s.deck.length) {
      s.deck = shuffle(s.pile.slice(0, -1), random);
      s.pile = s.pile.slice(-1);
    }
    const card = s.deck.pop();
    if (card === undefined) break;
    got.push(card);
  }
  s.hands[seat]!.push(...got);
  return got;
}
function dealRound(s: UnoState, first: number, random: Random): void {
  s.deck = shuffle(range(UNO_CARDS.length), random);
  s.hands = s.hands.map(() => s.deck.splice(-7));
  Object.assign(s, { way: 1, owed: 0, doubt: null, drew: null, silent: null, round: null, calls: s.hands.map(() => false), turn: first });
  // The first card is a plain one.
  const at = s.deck.findIndex((c) => UNO_CARDS[c]!.kind < 10);
  s.pile = s.deck.splice(at, 1);
  s.colour = UNO_CARDS[s.pile[0]!]!.colour;
}
function act(s: UnoState, seat: number, m: UnoMove, random: Random): string | void {
  const hand = s.hands[seat]!;
  if (s.round) return 'The next round is about to start.';
  if (m?.do === 'catch') {
    if (s.silent === null || s.silent === seat) return 'There is nobody to catch.';
    take(s, s.silent, 2, random);
    s.said = `${who(seat)} caught ${who(s.silent)}: two cards`;
    s.silent = null;
    return;
  }
  if (m?.do === 'uno') {
    if (s.silent === seat) s.silent = null;
    else if (hand.length !== 2 || s.turn !== seat) return 'Say it when you are down to your last card.';
    s.calls[seat] = true;
    s.said = `${who(seat)}: Uno!`;
    return;
  }
  if (s.turn !== seat) return 'It is not your turn.';
  if (m?.do === 'doubt') {
    if (!s.doubt) return 'There is nothing to challenge.';
    const { by, guilty } = s.doubt;
    // What was stacked before it goes along: the one caught had to take that instead.
    const n = guilty ? s.owed : s.owed + 2;
    take(s, guilty ? by : seat, n, random);
    s.said = guilty ? `${who(by)} had the colour and takes ${n}` : `${who(by)} played fair: ${who(seat)} takes ${n}`;
    Object.assign(s, { doubt: null, owed: 0, silent: null });
    if (!guilty) s.turn = on(s, seat);
    return;
  }
  if (m?.do === 'draw') {
    if (s.drew !== null) return 'You have drawn already.';
    s.silent = null;
    if (s.owed) {
      take(s, seat, s.owed, random);
      s.said = `${who(seat)} takes ${s.owed}`;
      Object.assign(s, { owed: 0, doubt: null, turn: on(s, seat) });
      return;
    }
    let got = take(s, seat, 1, random);
    while (s.until && got.length && !unoFits(s, got[0]!)) got = take(s, seat, 1, random);
    s.calls[seat] = false;
    s.said = `${who(seat)} draws`;
    if (got.length && unoFits(s, got[0]!)) s.drew = got[0]!;
    else s.turn = on(s, seat);
    return;
  }
  if (m?.do === 'keep') {
    if (s.drew === null) return 'Draw a card first.';
    Object.assign(s, { drew: null, turn: on(s, seat) });
    return;
  }
  if (m?.do !== 'play' || !hand.includes(m.card)) return 'That is not a move.';
  const { card } = m;
  const { colour, kind } = UNO_CARDS[card]!;
  if (s.drew !== null && card !== s.drew) return 'Only the card you just drew.';
  if (!unoFits(s, card)) return s.owed ? `You have to take ${s.owed}.` : 'That card does not fit.';
  if (colour < 0 && ![0, 1, 2, 3].includes(m.colour as number)) return 'Pick a colour.';
  const swapping = s.swap && kind === 7 && hand.length > 1;
  if (swapping && !(Number.isInteger(m.with) && m.with !== seat && s.hands[m.with!])) return 'Pick whose hand you take.';
  const guilty = hand.some((c) => UNO_CARDS[c]!.colour === s.colour);
  s.hands[seat] = hand.filter((c) => c !== card);
  s.pile.push(card);
  s.colour = colour < 0 ? m.colour! : colour;
  Object.assign(s, { drew: null, doubt: null, silent: null });
  s.said = '';
  if (kind === DRAW2) s.owed += 2;
  if (kind === WILD4) {
    s.owed += 4;
    s.doubt = { by: seat, guilty };
  }
  if (!s.hands[seat]!.length) {
    // A last Draw card still has to be taken.
    if (s.owed) take(s, on(s, seat), s.owed, random);
    const won = s.hands.flat().reduce((sum, c) => sum + points(c), 0);
    s.scores[seat]! += won;
    s.owed = 0;
    s.doubt = null;
    s.round = { by: seat, points: won };
    s.said = `${who(seat)} is out and gets ${won} points`;
    if (!s.target || s.scores[seat]! >= s.target) s.won = seat;
    return;
  }
  if (kind === REVERSE) s.way = -s.way as 1 | -1;
  if (swapping) {
    [s.hands[seat], s.hands[m.with!]] = [s.hands[m.with!]!, s.hands[seat]!];
    s.said = `${who(seat)} swaps hands with ${who(m.with!)}`;
  }
  if (s.swap && kind === 0) {
    const before = s.hands;
    s.hands = before.map((_, i) => before[on(s, i, -1)]!);
    s.said = 'Every hand moves on one place';
  }
  if (s.hands[seat]!.length === 1 && !s.calls[seat] && !swapping && !(s.swap && kind === 0)) s.silent = seat;
  s.calls[seat] = false;
  const skips = kind === SKIP || (kind === REVERSE && s.hands.length === 2);
  if (skips) s.said = `${who(on(s, seat))} is skipped`;
  s.turn = on(s, seat, skips ? 2 : 1);
}
export const UNO: TableGame<UnoState> = {
  kind: 'uno',
  name: 'Uno',
  seats: [2, 3, 4, 5, 6, 7, 8],
  options: [
    { id: 'target', label: 'Play', choices: [{ value: 0, label: 'One round' }, { value: 200, label: 'To 200' }, { value: 500, label: 'To 500' }] },
    { id: 'stack', label: 'Stack draw cards', choices: [{ value: 0, label: 'No' }, { value: 1, label: 'Yes' }] },
    { id: 'until', label: 'Draw until one fits', choices: [{ value: 0, label: 'No' }, { value: 1, label: 'Yes' }] },
    { id: 'swap', label: '7 swaps, 0 passes on', choices: [{ value: 0, label: 'No' }, { value: 1, label: 'Yes' }] },
  ],
  deal(players, o, random) {
    const s = { hands: range(players).map(() => []), scores: range(players).map(() => 0), stack: !!o.stack, until: !!o.until, swap: !!o.swap, target: Number(o.target), won: null, said: '' } as unknown as UnoState;
    dealRound(s, int(random, players), random);
    return s;
  },
  turn: (s) => (s.round ? [] : [s.turn]),
  play: act,
  bot(s, seat, random) {
    const hand = s.hands[seat]!;
    if (s.silent !== null && s.silent !== seat && random() < 0.5) return { do: 'catch' };
    const fits = (s.drew !== null ? [s.drew] : hand).filter((c) => unoFits(s, c));
    if (s.doubt && random() < 0.25) return { do: 'doubt' };
    if (!fits.length) return { do: s.drew !== null ? 'keep' : 'draw' };
    if (hand.length === 2 && !s.calls[seat] && random() < 0.9) return { do: 'uno' };
    const many = range(4).map((c) => hand.filter((x) => UNO_CARDS[x]!.colour === c).length);
    const next = s.hands[on(s, seat)]!.length;
    const card = best(fits, (c) => {
      const { colour, kind } = UNO_CARDS[c]!;
      // Wild ones last, and what hurts when the next player is nearly out.
      return (colour < 0 ? -12 : many[colour]! * 2) + (kind >= SKIP && kind !== WILD ? (next < 3 ? 14 : 2) : 0) + points(c) / 20;
    }, random)!;
    const colour = many.some((m) => m) ? many.indexOf(Math.max(...many)) : int(random, 4);
    const others = range(s.hands.length).filter((i) => i !== seat);
    const least = Math.min(...others.map((i) => s.hands[i]!.length));
    return { do: 'play', card, colour, with: pick(others.filter((i) => s.hands[i]!.length === least), random) };
  },
  see: (s, seat) => ({
    hand: seat === null ? [] : s.hands[seat], counts: s.hands.map((h) => h.length), top: s.pile.slice(-4), deck: s.deck.length, colour: s.colour, turn: s.turn, way: s.way, owed: s.owed,
    doubt: s.doubt && { by: s.doubt.by }, drew: seat === s.turn ? s.drew : null, silent: s.silent, calls: s.calls, scores: s.scores, target: s.target, swap: s.swap, round: s.round, said: s.said,
    can: seat === s.turn && !s.round ? s.hands[seat]!.filter((c) => (s.drew === null || c === s.drew) && unoFits(s, c)) : [],
  }),
  over: (s) => (s.won === null ? null : [s.won]),
  auto: (s) => (s.round ? 7000 : null),
  step: (s, random) => dealRound(s, (s.round!.by + 1) % s.hands.length, random),
  pace: 1300,
  clock: 60,
};
