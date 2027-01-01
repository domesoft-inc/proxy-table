// Phase 10 in four editions: the classic game, Masters (pick your phase, save a card), Flip (two-sided
// cards) and Twist (a board, three discard piles and twist phases), to 10 phases or on to 50.
import { best, choose2, int, pick, range, shuffle, who, type Random, type TableGame } from './game.js';

export type Edition = 'classic' | 'masters' | 'flip' | 'twist';
/** Number 0 is any number, colour -1 any colour. */
export interface Face { n: number; c: number; k?: 'skip' | 'flip' }
/** A part of a phase: a set, a run, one colour, or a run of one colour, and how many cards. */
export type Part = `${'s' | 'r' | 'c' | 'f'}${number}`;
export interface Group {
  by: number;
  t: string;
  cards: Face[];
  /** A set's number, or a run's ends. */
  n: number;
  low: number;
  high: number;
  colour: number;
}
const parts = (text: string): Part[][] => text.split(',').map((p) => p.trim().split(' ') as Part[]);
const CLASSIC = parts('s3 s3, s3 r4, s4 r4, r7, r8, r9, s4 s4, c7, s5 s2, s5 s3, s3 s3 s3, r4 r4, s4 r5, c8, s5 r4, s2 s2 s2 s2, f5, s4 s4 s2, r10, s5 s5, c4 r4, s3 r6, s3 s3 r3, f6, s2 r8, c9, r5 r5, s4 s3 s3, f4 r4, s6 s4, s2 s2 r5, f4 s4, c5 s4, s6 r4, s5 r5, f4 f4, s3 s2 s2 s2, f7, c10, s5 s3 s2, s2 s2 s2 s2 s2, f5 s4, r6 r4, s7, f5 r5, c5 c5, f6 s4, f8, s6 s3, s7 s3');
const FLIP = parts('f2 f2, f2 s2, f2 s3, f3 s2, f4 s2, f3 f3, f3 s3, f5 s2, f2 s4, f3 s2 s2, f3 f3 s2, f5 s3, f4 f4, f6 s2, f3 s5, f4 s4, f5 f3, f7, f6 s3, f5 s5, f3 f3 f3, f4 s3 s3, f6 f3, f8, f4 s5, f5 f4, f7 s2, f3 f3 s4, f6 s4, f5 f5, s3 s3 f2, f6 f2, f4 f2 s3, s6 f2, f7 f2, s4 s4 f2, f5 s2 s2, f4 f4 s2, f8 s2, s5 f5, f3 f2 f2, f5 f2 s2, s6 f3, f6 s2 s2, f4 f3 s3, f9, s7 f3, f7 s3, s5 s3 f2, f10');
export const TWISTS = parts('s3 s3 s3, s2 s2 s2 s2, s5 r4, s3 s3 r3, s3 r6, r4 r4, c4 r4, f5, c8, c9');
export const phaseList = (ed: Edition, total: number): readonly Part[][] => (ed === 'flip' ? FLIP : CLASSIC).slice(0, total);
const PART: Record<string, string> = { s: 'set of', r: 'run of', f: 'colour run of', c: 'of one colour' };
/** In words: "2 sets of 3". */
export function phaseWords(phase: readonly Part[]): string {
  const many = new Map<Part, number>();
  for (const p of phase) many.set(p, (many.get(p) ?? 0) + 1);
  return [...many].map(([p, n]) => {
    const size = p.slice(1);
    if (p[0] === 'c') return `${size} cards of one colour${n > 1 ? ', twice' : ''}`;
    return `${n} ${n > 1 ? PART[p[0]!]!.replace(/(set|run) of/, '$1s of') : PART[p[0]!]} ${size}`;
  }).join(' + ');
}
/** The Twist board: each phase a place, and a twist after every second one. Above 0 a phase, 0 a twist. */
export const twistBoard = (total: number): number[] => range(total).flatMap((i) => (i % 2 && i < total - 1 ? [i + 1, 0] : [i + 1]));

interface Card { light: Face; dark?: Face }
function deckOf(ed: Edition, random: Random): Card[] {
  const numbers = range(2).flatMap(() => range(4).flatMap((c) => range(12).map((n) => ({ light: { n: n + 1, c } }))));
  if (ed !== 'flip') return [...numbers, ...range(8).map(() => ({ light: { n: 0, c: -1 } })), ...range(ed === 'masters' ? 2 : 4).map(() => ({ light: { n: -1, c: -1, k: 'skip' as const } }))];
  const light: Card[] = [...numbers, ...range(4).map((c) => ({ light: { n: 0, c } })), ...range(4).map(() => ({ light: { n: -1, c: -1, k: 'flip' as const } }))];
  const dark: Face[] = shuffle([...range(7).flatMap(() => range(12).map((n) => ({ n: n + 1, c: -1 }))), ...range(12).map(() => ({ n: 0, c: -1 })), ...range(8).map(() => ({ n: -1, c: -1, k: 'flip' as const }))], random);
  return light.map((card, i) => ({ ...card, dark: dark[i]! }));
}
export interface PhaseState {
  ed: Edition;
  total: number;
  cards: Card[];
  dark: boolean;
  hands: number[][];
  deck: number[];
  piles: number[][];
  saved: number[][];
  /** Saved a card in this hand. */
  kept: boolean[];
  /** Phases done, by their number. */
  done: number[][];
  /** The one tried in this hand; null while it is not chosen. */
  now: ({ parts: Part[]; n: number; twist?: boolean } | null)[];
  /** Twist: where on the board. */
  at: number[];
  laid: boolean[];
  skip: boolean[];
  skipped: number[];
  scores: number[];
  groups: Group[];
  turn: number;
  dealer: number;
  drew: boolean;
  hand: number;
  /** After a hand: what each got. */
  tally: { out: number; got: number[]; made: boolean[] } | null;
  won: number[] | null;
  said: string;
}
export type PhaseMove =
  | { do: 'choose'; n: number }
  | { do: 'draw'; from: 'deck' | number } | { do: 'saved'; card: number }
  | { do: 'lay' } | { do: 'hit'; card: number; group: number; low?: boolean }
  | { do: 'discard'; card: number; pile?: number; to?: number } | { do: 'save'; card: number };

export const faceOf = (s: PhaseState, card: number): Face => (s.dark ? s.cards[card]!.dark! : s.cards[card]!.light);
const points = (f: Face, ed: Edition): number => (f.k ? 15 : f.n === 0 ? (ed === 'flip' ? 20 : 25) : f.n < 10 ? 5 : 10);
/** The groups of a phase out of these cards, `spare` more wild cards given; cards are places in `faces`, -1 a spare. */
export function solve(faces: readonly Face[], phase: readonly Part[], spare = 0): { t: string; cards: number[]; n: number; low: number; high: number; colour: number }[] | null {
  const all = range(faces.length).filter((i) => !faces[i]!.k);
  let left = 3000;
  const wildest = (list: number[]): number[] => [...list].sort((a, b) => Number(faces[a]!.n === 0) - Number(faces[b]!.n === 0) || Number(faces[a]!.c < 0) - Number(faces[b]!.c < 0));
  function* ways(part: Part, free: number[], more: number, last: boolean): Generator<{ cards: number[]; spare: number; n: number; low: number; high: number; colour: number }> {
    const t = part[0]!;
    const size = Number(part.slice(1));
    const wilds = free.filter((i) => faces[i]!.n === 0);
    if (t === 's') {
      for (let n = 1; n <= 12; n++) {
        const all = free.filter((i) => faces[i]!.n === n);
        const need = Math.max(0, size - all.length);
        if (!all.length || need > wilds.length + more) continue;
        // Which of too many is taken matters to a group of one colour that follows.
        for (const own of last || all.length <= size ? [all.slice(0, size)] : choose2(all, size, 60)) yield { cards: [...own, ...wilds.slice(0, need)], spare: Math.max(0, need - wilds.length), n, low: 0, high: 0, colour: -1 };
      }
    } else if (t === 'c') {
      for (let c = 0; c < 4; c++) {
        const fit = wildest(free.filter((i) => faces[i]!.c === c || faces[i]!.c < 0));
        const have = Math.min(size, fit.length);
        if (size - have > more) continue;
        for (const cards of last || have < size ? [fit.slice(0, have)] : choose2(fit, have, 260)) yield { cards, spare: size - have, n: 0, low: 0, high: 0, colour: c };
      }
    } else for (let c = t === 'f' ? 0 : -1; c < (t === 'f' ? 4 : 0); c++) for (let low = 1; low + size <= 13; low++) {
      const cards: number[] = [];
      const jokers = wilds.filter((i) => c < 0 || faces[i]!.c < 0 || faces[i]!.c === c);
      let gaps = 0;
      let used = 0;
      let natural = 0;
      for (let n = low; n < low + size; n++) {
        const own = free.filter((i) => faces[i]!.n === n && (c < 0 || faces[i]!.c === c || faces[i]!.c < 0));
        const it = own.find((i) => faces[i]!.c < 0 === false) ?? own[0];
        if (it !== undefined) {
          cards.push(it);
          natural++;
        } else if (used < jokers.length) cards.push(jokers[used++]!);
        else {
          cards.push(-1);
          gaps++;
        }
      }
      if (gaps <= more && natural) yield { cards, spare: gaps, n: 0, low, high: low + size - 1, colour: c };
    }
  }
  const go = (k: number, free: number[], more: number): ReturnType<typeof solve> => {
    if (k === phase.length) return [];
    for (const way of ways(phase[k]!, free, more, k === phase.length - 1)) {
      if (--left < 0) return null;
      const rest = go(k + 1, free.filter((i) => !way.cards.includes(i)), more - way.spare);
      if (rest) return [{ t: phase[k]![0]!, ...way }, ...rest];
    }
    return null;
  };
  return go(0, all, spare);
}
/** How many cards a hand is short of a phase. */
export function short(faces: readonly Face[], phase: readonly Part[]): number {
  const size = phase.reduce((sum, p) => sum + Number(p.slice(1)), 0);
  for (let k = 0; k < size; k++) if (solve(faces, phase, k)) return k;
  return size;
}
/** Where a card goes on a group: at its low end, its high end or simply on it; null where it does not. */
export function fits(g: Group, f: Face, low = false): 'low' | 'high' | 'on' | null {
  if (f.k) return null;
  const colour = g.colour < 0 || f.c < 0 || f.c === g.colour;
  if (g.t === 's') return f.n === 0 || f.n === g.n ? 'on' : null;
  if (g.t === 'c') return colour ? 'on' : null;
  if (g.t === 'f' && !colour) return null;
  if (g.low > 1 && (f.n === g.low - 1 || (f.n === 0 && (low || g.high === 12)))) return 'low';
  return g.high < 12 && (f.n === g.high + 1 || f.n === 0) ? 'high' : null;
}

function dealHand(s: PhaseState, random: Random): void {
  const size = s.hands.length;
  const away = new Set(s.saved.flat());
  s.hand += 1;
  s.dark = false;
  s.deck = shuffle(range(s.cards.length).filter((c) => !away.has(c)), random);
  s.hands = range(size).map(() => s.deck.splice(-10));
  s.piles = range(s.ed === 'twist' ? 3 : 1).map(() => [s.deck.pop()!]);
  Object.assign(s, { kept: range(size).map(() => false), laid: range(size).map(() => false), skip: range(size).map(() => false), skipped: [], groups: [], drew: false, tally: null });
  // No pile of Twist starts with a skip.
  if (s.ed === 'twist') for (const pile of s.piles) while (faceOf(s, pile.at(-1)!).k) pile.push(s.deck.pop()!);
  s.turn = (s.dealer + 1) % size;
  const list = phaseList(s.ed, s.total);
  s.now = range(size).map((i) => {
    if (s.ed === 'masters') return null;
    if (s.ed === 'twist') {
      const n = twistBoard(s.total)[s.at[i]!]!;
      return n ? { parts: list[n - 1]!, n } : null;
    }
    const n = s.done[i]!.length + 1;
    return { parts: list[n - 1]!, n };
  });
  const top = faceOf(s, s.piles[0]!.at(-1)!);
  // A skip turned up first is for the first player.
  if (s.ed !== 'twist' && top.k === 'skip') s.turn = (s.turn + 1) % size;
  s.said = `Hand ${s.hand}`;
}
function endHand(s: PhaseState, out: number): void {
  const got = s.hands.map((h) => h.reduce((sum, c) => sum + points(faceOf(s, c), s.ed), 0));
  s.tally = { out, got, made: [...s.laid] };
  s.said = `${who(out)} went out`;
  const board = twistBoard(s.total);
  const past: number[] = [];
  s.hands.forEach((_, i) => {
    s.scores[i]! += got[i]!;
    if (s.ed === 'twist') {
      const twist = s.now[i]?.twist;
      const last = s.at[i] === board.length - 1;
      const by = s.laid[i] ? (i === out ? 3 : 2) * (twist ? 2 : 1) : twist ? -1 : last ? 0 : 1;
      s.at[i] = Math.max(0, s.at[i]! + by);
      if (s.at[i]! >= board.length) past.push(i);
      // Nobody is carried over the last phase without having made one.
      if (!s.laid[i]) s.at[i] = Math.min(s.at[i]!, board.length - 1);
    } else if (s.laid[i]) {
      s.done[i]!.push(s.now[i]!.n);
      if (s.done[i]!.length >= s.total) past.push(i);
    }
  });
  if (!past.length) return;
  if (s.ed === 'twist' && past.includes(out)) s.won = [out];
  else {
    const worth = (i: number): number => (s.ed === 'twist' ? got[i]! : s.scores[i]!);
    const least = Math.min(...past.map(worth));
    s.won = past.filter((i) => worth(i) === least);
  }
}
function passOn(s: PhaseState): void {
  s.drew = false;
  const size = s.hands.length;
  s.turn = (s.turn + 1) % size;
  for (let k = 0; k < size && s.skip[s.turn]; k++) {
    s.skip[s.turn] = false;
    s.turn = (s.turn + 1) % size;
  }
}
/** What can be picked in the hand about to start: phase numbers; 0 is a twist card. */
export function phaseChoices(s: Pick<PhaseState, 'ed' | 'total' | 'done' | 'at' | 'now'>, seat: number): number[] {
  if (s.now[seat]) return [];
  if (s.ed === 'masters') return range(s.total).map((i) => i + 1).filter((n) => !s.done[seat]!.includes(n));
  const board = twistBoard(s.total);
  return [board[s.at[seat]! - 1]!, board[s.at[seat]! + 1]!, 0];
}
const choosing = (s: PhaseState): number[] => (s.ed === 'masters' || s.ed === 'twist' ? range(s.hands.length).filter((i) => !s.now[i]) : []);

function act(s: PhaseState, seat: number, m: PhaseMove, random: Random): string | void {
  if (s.tally) return 'The next hand is about to start.';
  const hand = s.hands[seat]!;
  if (m?.do === 'choose') {
    if (!phaseChoices(s, seat).includes(m.n)) return 'That phase cannot be picked.';
    s.now[seat] = m.n ? { parts: phaseList(s.ed, s.total)[m.n - 1]!, n: m.n } : { parts: pick(TWISTS, random), n: 0, twist: true };
    return;
  }
  if (choosing(s).length) return 'Everyone picks a phase first.';
  if (s.turn !== seat) return 'It is not your turn.';
  if (m?.do === 'draw' || m?.do === 'saved') {
    if (s.drew) return 'You have drawn already.';
    if (m.do === 'saved') {
      if (!s.saved[seat]!.includes(m.card)) return 'That card is not in your save pile.';
      s.saved[seat] = s.saved[seat]!.filter((c) => c !== m.card);
      hand.push(m.card);
    } else if (m.from === 'deck') {
      if (!s.deck.length) {
        s.deck = shuffle(s.piles.flatMap((p) => p.splice(0, Math.max(0, p.length - 1))), random);
        if (!s.deck.length) return 'There are no cards left to draw.';
      }
      hand.push(s.deck.pop()!);
    } else {
      const pile = s.piles[m.from];
      const top = pile?.at(-1);
      if (top === undefined) return 'That pile is empty.';
      if (faceOf(s, top).k) return `A ${faceOf(s, top).k} card cannot be taken.`;
      hand.push(pile!.pop()!);
    }
    s.drew = true;
    return;
  }
  if (!s.drew) return 'Draw a card first.';
  if (m?.do === 'lay') {
    if (s.laid[seat]) return 'Your phase is down already.';
    const got = solve(hand.map((c) => faceOf(s, c)), s.now[seat]!.parts);
    if (!got) return 'You do not have the phase yet.';
    for (const { cards, ...g } of got) s.groups.push({ by: seat, t: g.t, n: g.n, low: g.low, high: g.high, colour: g.colour, cards: cards.map((k) => faceOf(s, hand[k]!)) });
    const used = new Set(got.flatMap((g) => g.cards));
    s.hands[seat] = hand.filter((_, k) => !used.has(k));
    s.laid[seat] = true;
    s.said = `${who(seat)} lays down ${s.now[seat]!.twist ? 'a twist phase' : `phase ${s.now[seat]!.n}`}`;
    if (!s.hands[seat]!.length) endHand(s, seat);
    return;
  }
  if (!hand.includes((m as { card: number })?.card)) return 'That is not a move.';
  const { card } = m as { card: number };
  const face = faceOf(s, card);
  if (m.do === 'hit') {
    if (!s.laid[seat]) return 'Lay your own phase down first.';
    const g = s.groups[m.group];
    const where = g && fits(g, face, m.low);
    if (!where) return 'That card does not fit there.';
    if (where === 'low') {
      g!.low -= 1;
      g!.cards.unshift(face);
    } else {
      if (where === 'high') g!.high += 1;
      g!.cards.push(face);
    }
    if (g!.t === 'f' && g!.colour < 0 && face.c >= 0) g!.colour = face.c;
    s.hands[seat] = hand.filter((c) => c !== card);
    if (!s.hands[seat]!.length) endHand(s, seat);
    return;
  }
  if (m.do === 'save') {
    if (s.ed !== 'masters') return 'Only Masters has a save pile.';
    if (s.kept[seat]) return 'One card a hand can be saved.';
    s.kept[seat] = true;
    s.saved[seat]!.push(card);
    s.said = `${who(seat)} saves a card`;
  } else if (m.do === 'discard') {
    if (face.k === 'skip') {
      const others = range(s.hands.length).filter((i) => i !== seat && !s.skip[i] && !(s.ed === 'twist' && s.skipped.includes(i)));
      const to = others.length === 1 ? others[0] : m.to;
      if (others.length && (to === undefined || !others.includes(to))) return 'Pick who is skipped.';
      if (others.length) {
        s.skip[to!] = true;
        s.skipped.push(to!);
        s.said = `${who(seat)} skips ${who(to!)}`;
      }
      // Under the pile, so that it covers nothing.
      s.piles[0]!.unshift(card);
    } else {
      const pile = s.piles[m.pile ?? 0];
      if (!pile) return 'Pick a pile.';
      const empty = s.piles.findIndex((p) => !p.length);
      if (empty >= 0 && s.piles[m.pile ?? 0]!.length) return 'The empty pile comes first.';
      if (face.k === 'flip') {
        s.said = 'Everything flips!';
      } else s.said = '';
      pile.push(card);
    }
  } else return 'That is not a move.';
  s.hands[seat] = hand.filter((c) => c !== card);
  if (!s.hands[seat]!.length) return endHand(s, seat);
  if (face.k === 'flip' && m.do === 'discard') {
    s.dark = !s.dark;
    for (const pile of s.piles) pile.reverse();
    s.deck.reverse();
  }
  // A round of the table later the same player may be skipped again.
  if (s.turn === s.dealer) s.skipped = [];
  passOn(s);
}

function botMove(s: PhaseState, seat: number, random: Random): PhaseMove {
  const hand = s.hands[seat]!;
  const faces = hand.map((c) => faceOf(s, c));
  const list = phaseList(s.ed, s.total);
  const can = phaseChoices(s, seat);
  if (can.length) return { do: 'choose', n: best(can.filter((n) => n).slice(0, 14), (n) => -short(faces, list[n - 1]!) * 10 + n / 20, random)! };
  const phase = s.now[seat]!.parts;
  if (!s.drew) {
    const now = s.laid[seat] ? 0 : short(faces, phase);
    for (const [i, pile] of s.piles.entries()) {
      const top = pile.at(-1);
      if (top === undefined) continue;
      const f = faceOf(s, top);
      if (f.k) continue;
      if (s.laid[seat] ? s.groups.some((g) => fits(g, f)) : f.n === 0 || short([...faces, f], phase) < now) return { do: 'draw', from: i };
    }
    const kept = s.saved[seat]!.find((c) => !s.laid[seat] && short([...faces, faceOf(s, c)], phase) < now);
    return kept !== undefined ? { do: 'saved', card: kept } : { do: 'draw', from: 'deck' };
  }
  if (!s.laid[seat] && solve(faces, phase)) return { do: 'lay' };
  if (s.laid[seat] && hand.length > 0) for (const card of hand) {
    const group = s.groups.findIndex((g) => fits(g, faceOf(s, card)));
    if (group >= 0) return { do: 'hit', card, group };
  }
  const others = range(s.hands.length).filter((i) => i !== seat);
  const skip = hand.find((c) => faceOf(s, c).k === 'skip');
  const to = best(others.filter((i) => !s.skip[i] && !s.skipped.includes(i)), (i) => (s.laid[i] ? 20 : 0) - s.hands[i]!.length, random) ?? others[0];
  const empty = s.piles.findIndex((p) => !p.length);
  const pile = empty >= 0 ? empty : int(random, s.piles.length);
  if (skip !== undefined) return { do: 'discard', card: skip, to };
  // What is missed least; once the phase is down, what costs most.
  const card = best(hand, (c) => {
    const f = faceOf(s, c);
    if (s.laid[seat]) return points(f, s.ed);
    if (f.k) return -3;
    const rest = hand.filter((x) => x !== c).map((x) => faceOf(s, x));
    return -short(rest, phase) * 20 + (f.n === 0 ? -15 : f.n / 12) - rest.filter((x) => x.n === f.n).length;
  }, random)!;
  return { do: 'discard', card, pile };
}
const say = (f: Face): Face => ({ n: f.n, c: f.c, ...(f.k ? { k: f.k } : {}) });
export const PHASE10: TableGame<PhaseState> = {
  kind: 'phase10',
  name: 'Phase 10',
  seats: [2, 3, 4, 5, 6],
  options: [
    { id: 'ed', label: 'Edition', choices: [{ value: 'classic', label: 'Classic' }, { value: 'masters', label: 'Masters' }, { value: 'flip', label: 'Flip' }, { value: 'twist', label: 'Twist' }] },
    { id: 'total', label: 'Phases', choices: [10, 20, 30, 40, 50].map((n) => ({ value: n, label: String(n) })) },
  ],
  deal(players, o, random) {
    const each = <T>(make: () => T): T[] => range(players).map(make);
    const s = { ed: o.ed, total: Number(o.total), cards: deckOf(o.ed as Edition, random), dark: false, saved: each(() => []), done: each(() => []), at: each(() => 0), scores: each(() => 0), hands: each(() => []), dealer: int(random, players), hand: 0, won: null } as unknown as PhaseState;
    dealHand(s, random);
    return s;
  },
  turn: (s) => (s.tally ? [] : choosing(s).length ? choosing(s) : [s.turn]),
  play: act,
  bot: botMove,
  see: (s, seat) => ({
    ed: s.ed, total: s.total, dark: s.dark, hand: s.hand, turn: s.turn, drew: s.drew, tally: s.tally, said: s.said, scores: s.scores, done: s.done, at: s.at, laid: s.laid, skip: s.skip, groups: s.groups, choosing: choosing(s).length > 0,
    // The others' choice is theirs to tell until it is laid down.
    now: s.now.map((n, i) => n && (i === seat || (s.ed !== 'twist' && s.ed !== 'masters') || s.laid[i] ? n : { n: n.twist ? 0 : n.n, parts: null })),
    can: seat === null || s.tally ? [] : phaseChoices(s, seat),
    mine: seat === null ? [] : s.hands[seat]!.map((id) => ({ id, ...say(faceOf(s, id)) })),
    saved: seat === null ? [] : s.saved[seat]!.map((id) => ({ id, ...say(faceOf(s, id)) })),
    kept: seat !== null && s.kept[seat], counts: s.hands.map((h) => h.length), savedCounts: s.saved.map((h) => h.length),
    // Flip's cards show the others their other side.
    backs: s.ed === 'flip' ? s.hands.map((h, i) => (i === seat ? [] : h.map((c) => say(s.dark ? s.cards[c]!.light : s.cards[c]!.dark!)))) : null,
    deck: s.deck.length, deckBack: s.ed === 'flip' && s.deck.length ? say(s.dark ? s.cards[s.deck.at(-1)!]!.light : s.cards[s.deck.at(-1)!]!.dark!) : null,
    piles: s.piles.map((p) => ({ many: p.length, top: p.length ? say(faceOf(s, p.at(-1)!)) : null })),
    ready: seat !== null && seat === s.turn && s.drew && !s.laid[seat] && !s.tally && !!solve(s.hands[seat]!.map((c) => faceOf(s, c)), s.now[seat]?.parts ?? ['s12']),
  }),
  over: (s) => s.won,
  auto: (s) => (s.tally ? 9000 : null),
  step(s, random) {
    s.dealer = (s.dealer + 1) % s.hands.length;
    dealHand(s, random);
  },
  pace: 1100,
  clock: 75,
};
