// Spellwright: words laid crosswise on a board of runes. The game has its own board, its own letters and
// their worth, and a word is either in the word list or it cannot be laid.
import { LEVEL, best, int, range, shuffle, whole, who, type TableGame } from './game.js';
import { PACKED, RUDE } from './wordList.js';

// ---- the words, as a tree of letters
// A node is four numbers: its letter, whether a word ends there, the next beside it, the first below.
let tree: Int32Array | null = null;
const rude = new Set<string>();
function unpack(list: string, each: (word: string) => void): void {
  let word = '';
  for (const [, shared, rest] of list.matchAll(/([A-P])([a-z]*)/g)) each((word = word.slice(0, shared!.charCodeAt(0) - 65) + rest));
}
function wordTree(): Int32Array {
  if (tree) return tree;
  const all: string[] = [];
  unpack(PACKED, (w) => all.push(w));
  unpack(RUDE, (w) => {
    all.push(w);
    rude.add(w);
  });
  all.sort();
  const nodes = new Int32Array((PACKED.length + RUDE.length + 2) * 4);
  let used = 1;
  // The last node on each level of the word before.
  const path = [0];
  let was = '';
  for (const w of all) {
    let k = 0;
    while (k < was.length && was[k] === w[k]) k++;
    for (; k < w.length; k++) {
      const node = used++;
      nodes[node * 4] = w.charCodeAt(k) - 97;
      const beside = path.length > k + 1 ? path[k + 1]! : 0;
      if (beside) nodes[beside * 4 + 2] = node;
      else nodes[path[k]! * 4 + 3] = node;
      path.length = k + 1;
      path.push(node);
    }
    path.length = w.length + 1;
    nodes[path[w.length]! * 4 + 1] = 1;
    was = w;
  }
  return (tree = nodes.slice(0, used * 4));
}
const below = (t: Int32Array, node: number, letter: number): number => {
  let at = t[node * 4 + 3]!;
  while (at && t[at * 4] !== letter) at = t[at * 4 + 2]!;
  return at;
};
export function isWord(word: string): boolean {
  const t = wordTree();
  let node = 0;
  for (const c of word) if (!(node = below(t, node, c.charCodeAt(0) - 97))) return false;
  return !!word && t[node * 4 + 1] === 1;
}

// ---- the board
/** A letter's worth, and how many of it there are. */
export const LETTERS: Readonly<Record<string, readonly [worth: number, many: number]>> = {
  a: [1, 9], b: [4, 2], c: [3, 3], d: [2, 4], e: [1, 12], f: [4, 2], g: [3, 3], h: [3, 3], i: [1, 8], j: [9, 1], k: [5, 2], l: [2, 5], m: [3, 3],
  n: [1, 6], o: [1, 7], p: [3, 3], q: [10, 1], r: [1, 6], s: [1, 5], t: [1, 6], u: [2, 4], v: [5, 2], w: [4, 2], x: [8, 1], y: [4, 2], z: [9, 1], '?': [0, 2],
};
export const RACK = 7;
export const SWEEP = 40;
/** What a square does: 2 and 3 to the letter on it, 4 and 5 twice and three times to the word. */
export type Rune = 0 | 2 | 3 | 4 | 5;
const RUNES: Record<string, readonly string[]> = {
  // A quarter of each board, its middle at the lower right; the other three mirror it.
  star: ['5...2...', '.4.....3', '..3...2.', '...4.3..', '2...2...', '...3.4..', '..2...2.', '.3.....4'],
  ring: ['..3...5.', '.5...2..', '3..4...2', '...2..3.', '..4.3...', '.2.....4', '5..3..2.', '..2..4.4'],
  paths: ['4..2...5', '.3...4..', '..2...3.', '2..3...2', '...4.2..', '.4..2..3', '..3...2.', '5..2.3.4'],
};
const quarter = (rows: readonly string[], wide: number, x: number, y: number): Rune => {
  const half = (wide - 1) / 2;
  const [a, b] = [half - Math.abs(x - half), half - Math.abs(y - half)];
  const size = rows.length;
  // A bigger board goes on with the same pattern outwards, a smaller one leaves the edge off.
  const at = (v: number): number => (((size - 1 - (half - v)) % size) + size) % size;
  const c = rows[at(b)]![at(a)]!;
  return c === '.' ? 0 : (Number(c) as Rune);
};
const laidOut = new Map<string, readonly Rune[]>();
export function runesOf(board: string, wide: number): readonly Rune[] {
  const key = `${board} ${wide}`;
  let made = laidOut.get(key);
  if (!made) laidOut.set(key, (made = range(wide * wide).map((i) => quarter(RUNES[board] ?? RUNES.star!, wide, i % wide, Math.floor(i / wide)))));
  return made;
}

export type Spell = 'echo' | 'conjure' | 'haste';
export const SPELLS: Readonly<Record<Spell, { name: string; does: string }>> = {
  echo: { name: 'Echo', does: 'This turn counts twice.' },
  conjure: { name: 'Conjure', does: 'One of your tiles turns blank: it can be any letter.' },
  haste: { name: 'Haste', does: 'After this word you have another turn.' },
};
export interface Tile { at: number; letter: string; wild?: boolean }
export interface WordsState {
  wide: number;
  board: string;
  /** Square by square: '.' is empty, a capital a blank tile standing for that letter. */
  cells: string;
  bag: string[];
  racks: string[][];
  scores: number[];
  spells: Spell[][];
  turn: number;
  /** Turns in a row in which nothing was laid. */
  idle: number;
  last: number[];
  lately: { seat: number; words: string[]; points: number } | null;
  count: number;
  over: boolean;
  level: number;
  said: string;
}
const worth = (c: string): number => (c >= 'a' ? LETTERS[c]![0] : 0);
export interface Laid { words: string[]; points: number }
/** What the tiles are worth where they lie, or why they cannot lie there. */
export function weigh(s: Pick<WordsState, 'wide' | 'board' | 'cells'>, tiles: readonly Tile[]): Laid | string {
  const { wide, cells } = s;
  if (!tiles.length) return 'Lay at least one tile.';
  const runes = runesOf(s.board, wide);
  const put = new Map<number, string>();
  for (const t of tiles) {
    if (!whole(t.at, 0, cells.length - 1) || cells[t.at] !== '.' || put.has(t.at)) return 'That square is taken.';
    put.set(t.at, t.wild ? t.letter.toUpperCase() : t.letter);
  }
  const get = (i: number): string => put.get(i) ?? cells[i]!;
  const xs = tiles.map((t) => t.at % wide);
  const ys = tiles.map((t) => Math.floor(t.at / wide));
  const flat = ys.every((y) => y === ys[0]);
  if (!flat && !xs.every((x) => x === xs[0])) return 'All your tiles go in one line.';
  const fresh = !/[^.]/.test(cells);
  const middle = (cells.length - 1) / 2;
  if (fresh && !put.has(middle)) return 'The first word goes over the middle.';
  if (fresh && tiles.length < 2) return 'The first word has two letters or more.';
  /** The whole word through a square, one way or the other. */
  const through = (i: number, across: boolean): number[] => {
    const step = across ? 1 : wide;
    const room = (k: number): boolean => (across ? Math.floor(k / wide) === Math.floor(i / wide) : true) && k >= 0 && k < cells.length && get(k) !== '.';
    let from = i;
    while (room(from - step)) from -= step;
    const out = [];
    for (let k = from; room(k); k += step) out.push(k);
    return out;
  };
  const main = through(tiles[0]!.at, flat);
  if (tiles.some((t) => !main.includes(t.at))) return 'There is a gap between your tiles.';
  const lines = [main, ...tiles.map((t) => through(t.at, !flat))].filter((l) => l.length > 1);
  if (!fresh && !lines.some((l) => l.some((i) => !put.has(i)))) return 'It has to join what lies there.';
  const words = lines.map((l) => l.map(get).join('').toLowerCase());
  const bad = words.filter((w) => !isWord(w));
  if (bad.length) return `${bad.map((w) => `“${w}”`).join(' and ')} ${bad.length > 1 ? 'are' : 'is'} not in the word list.`;
  let points = tiles.length === RACK ? SWEEP : 0;
  for (const l of lines) {
    let sum = 0;
    let times = 1;
    for (const i of l) {
      const rune = put.has(i) ? runes[i]! : 0;
      sum += worth(get(i)) * (rune === 2 || rune === 3 ? rune : 1);
      if (rune > 3) times *= rune - 2;
    }
    points += sum * times;
  }
  return { words, points };
}

/** Every way to lay tiles from a rack, found along each row and column. */
export function layings(s: Pick<WordsState, 'wide' | 'board' | 'cells'>, rack: readonly string[], each: (tiles: Tile[]) => void): void {
  const t = wordTree();
  const { wide, cells } = s;
  const fresh = !/[^.]/.test(cells);
  const code = (c: string): number => c.toLowerCase().charCodeAt(0) - 97;
  const counts = Array<number>(27).fill(0);
  for (const c of rack) counts[c === '?' ? 26 : code(c)]! += 1;
  for (const across of [true, false]) {
    const step = across ? 1 : wide;
    const side = across ? wide : 1;
    const cell = (line: number, k: number): number => (across ? line * wide + k : k * wide + line);
    // Which letters may stand on a square for the sake of the words across it.
    const fits = (i: number, line: number): number => {
      let from = i;
      let to = i;
      const [low, high] = [line, wide - 1 - line];
      for (let k = 0; k < low && cells[from - side] !== '.'; k++) from -= side;
      for (let k = 0; k < high && cells[to + side] !== '.'; k++) to += side;
      if (from === to) return -1;
      let mask = 0;
      let head = 0;
      for (let k = from; k < i; k += side) if (!(head = below(t, head, code(cells[k]!)))) return 0;
      for (let at = t[head * 4 + 3]!; at; at = t[at * 4 + 2]!) {
        let node = at;
        for (let k = i + side; k <= to && node; k += side) node = below(t, node, code(cells[k]!));
        if (node && t[node * 4 + 1]) mask |= 1 << t[at * 4]!;
      }
      return mask;
    };
    for (let line = 0; line < wide; line++) {
      const may = range(wide).map((k) => (cells[cell(line, k)] === '.' ? fits(cell(line, k), line) : 0));
      const near = range(wide).map((k) => {
        const i = cell(line, k);
        if (cells[i] !== '.') return false;
        return fresh ? i === (cells.length - 1) / 2 : may[k] !== -1 || (k > 0 && cells[i - step] !== '.') || (k < wide - 1 && cells[i + step] !== '.');
      });
      if (!near.includes(true)) continue;
      const tiles: Tile[] = [];
      const go = (k: number, node: number, joined: boolean, length: number): void => {
        const end = k >= wide || cells[cell(line, k)] === '.';
        if (end && joined && tiles.length && length > 1 && t[node * 4 + 1]) each([...tiles]);
        if (k >= wide) return;
        const i = cell(line, k);
        if (cells[i] !== '.') {
          const next = below(t, node, code(cells[i]!));
          if (next) go(k + 1, next, joined || tiles.length > 0, length + 1);
          return;
        }
        if (tiles.length >= rack.length) return;
        for (let at = t[node * 4 + 3]!; at; at = t[at * 4 + 2]!) {
          const c = t[at * 4]!;
          if (!(may[k]! & (1 << c))) continue;
          const from = counts[c] ? c : counts[26] ? 26 : -1;
          if (from < 0) continue;
          counts[from]! -= 1;
          tiles.push({ at: i, letter: String.fromCharCode(97 + c), ...(from === 26 ? { wild: true } : {}) });
          go(k + 1, at, joined || near[k]!, length + 1);
          tiles.pop();
          counts[from]! += 1;
        }
      };
      for (let k = 0; k < wide; k++) {
        // A word begins where nothing stands just before it, and reaches something within the rack.
        if (k > 0 && cells[cell(line, k - 1)] !== '.') continue;
        if (cells[cell(line, k)] !== '.' || near.slice(k, k + rack.length).includes(true)) go(k, 0, cells[cell(line, k)] !== '.', 0);
      }
    }
  }
}
const draw = (s: WordsState, seat: number): void => {
  while (s.racks[seat]!.length < RACK && s.bag.length) s.racks[seat]!.push(s.bag.pop()!);
};
function close(s: WordsState): void {
  const left = s.racks.map((r) => r.reduce((sum, c) => sum + LETTERS[c]![0], 0));
  s.racks.forEach((r, i) => {
    s.scores[i]! -= left[i]!;
    if (!r.length) s.scores[i]! += left.reduce((a, b) => a + b, 0);
  });
  s.over = true;
}
export const WORDS: TableGame<WordsState> = {
  kind: 'words',
  name: 'Spellwright',
  seats: [1, 2, 3, 4],
  options: [
    { id: 'board', label: 'Runes', choices: [{ value: 'star', label: 'Star' }, { value: 'ring', label: 'Rings' }, { value: 'paths', label: 'Crossing paths' }] },
    { id: 'size', label: 'Board', choices: [{ value: 15, label: 'Full (15 by 15)' }, { value: 11, label: 'Quick (11 by 11, half the tiles)' }, { value: 21, label: 'Grand (21 by 21, twice the tiles)' }] },
    { id: 'spells', label: 'Spells add-on', choices: [{ value: 'no', label: 'Off' }, { value: 'yes', label: 'Three spells each' }] },
    LEVEL,
  ],
  deal(players, o, random) {
    const wide = Number(o.size);
    let bag = Object.entries(LETTERS).flatMap(([c, [, many]]) => Array<string>(wide === 21 ? many * 2 : wide === 11 ? Math.ceil(many / 2) : many).fill(c));
    bag = shuffle(bag, random);
    const s: WordsState = {
      wide, board: String(o.board), cells: '.'.repeat(wide * wide), bag, racks: range(players).map(() => []), scores: range(players).map(() => 0), spells: range(players).map(() => (o.spells === 'yes' ? ['echo', 'conjure', 'haste'] : [])),
      turn: int(random, players), idle: 0, last: [], lately: null, count: 0, over: false, level: Number(o.level), said: '',
    };
    for (const i of range(players)) draw(s, i);
    return s;
  },
  turn: (s) => (s.over ? [] : [s.turn]),
  play(s, seat, m, random) {
    if (s.turn !== seat || s.over) return 'It is not your turn.';
    const rack = s.racks[seat]!;
    const next = (): void => void (s.turn = (seat + 1) % s.racks.length);
    if (m?.do === 'conjure') {
      if (!s.spells[seat]!.includes('conjure')) return 'You do not have that spell.';
      const i = rack.indexOf(m.letter);
      if (i < 0 || m.letter === '?') return 'Pick one of your letters.';
      rack[i] = '?';
      s.spells[seat] = s.spells[seat]!.filter((x) => x !== 'conjure');
      s.said = `${who(seat)} conjures a blank`;
      return;
    }
    if (m?.do === 'pass' || m?.do === 'swap') {
      if (m.do === 'swap') {
        if (!Array.isArray(m.letters) || !m.letters.length) return 'Pick the tiles you want to change.';
        if (s.bag.length < RACK) return 'There are too few tiles left in the bag to change any.';
        const keep = [...rack];
        for (const c of m.letters) {
          const i = keep.indexOf(c);
          if (i < 0) return 'You do not have that tile.';
          keep.splice(i, 1);
        }
        s.racks[seat] = keep;
        draw(s, seat);
        s.bag = shuffle([...s.bag, ...(m.letters as string[])], random);
        s.said = `${who(seat)} changes ${m.letters.length} ${m.letters.length > 1 ? 'tiles' : 'tile'}`;
      } else s.said = `${who(seat)} passes`;
      s.last = [];
      s.idle += 1;
      next();
      if (s.idle >= s.racks.length * 2) close(s);
      return;
    }
    if (m?.do !== 'lay' || !Array.isArray(m.tiles) || m.tiles.length > RACK) return 'Lay a word, change tiles, or pass.';
    const keep = [...rack];
    const tiles: Tile[] = [];
    for (const t of m.tiles) {
      if (typeof t?.letter !== 'string' || !/^[a-z]$/.test(t.letter)) return 'Say which letter the blank is.';
      const i = keep.indexOf(t.wild ? '?' : t.letter);
      if (i < 0) return 'You do not have that tile.';
      keep.splice(i, 1);
      tiles.push({ at: t.at, letter: t.letter, ...(t.wild ? { wild: true } : {}) });
    }
    const spell = m.spell as Spell | undefined;
    if (spell && (spell === 'conjure' || !s.spells[seat]!.includes(spell))) return 'You do not have that spell.';
    const got = weigh(s, tiles);
    if (typeof got === 'string') return got;
    const points = got.points * (spell === 'echo' ? 2 : 1);
    const cells = [...s.cells];
    for (const t of tiles) cells[t.at] = t.wild ? t.letter.toUpperCase() : t.letter;
    s.cells = cells.join('');
    s.racks[seat] = keep;
    draw(s, seat);
    s.scores[seat]! += points;
    s.last = tiles.map((t) => t.at);
    s.lately = { seat, words: got.words, points };
    s.count += 1;
    s.idle = 0;
    if (spell) s.spells[seat] = s.spells[seat]!.filter((x) => x !== spell);
    s.said = `${who(seat)}: ${got.words[0]!.toUpperCase()} for ${points}${spell ? ` with ${SPELLS[spell].name}` : ''}${tiles.length === RACK ? ', all seven!' : ''}`;
    if (!s.racks[seat]!.length) return close(s);
    if (spell !== 'haste') next();
  },
  bot(s, seat, random) {
    const rack = s.racks[seat]!;
    const found: { tiles: Tile[]; points: number; words: string[] }[] = [];
    layings(s, rack, (tiles) => {
      const got = weigh(s, tiles);
      if (typeof got !== 'string' && !got.words.some((w) => rude.has(w))) found.push({ tiles, ...got });
    });
    if (!found.length) return s.bag.length >= RACK ? { do: 'swap', letters: [...rack] } : { do: 'pass' };
    const top = best(found, ({ tiles, points, words }) => {
      if (s.level === 1) return -Math.abs(points - 11) - (words[0]!.length > 5 ? 8 : 0) + random() * 6;
      // A good letter kept is worth something too.
      const spent = tiles.reduce((sum, t) => sum + (t.wild ? 14 : t.letter === 's' ? 4 : 0), 0);
      return points - (s.level === 3 && s.bag.length ? spent : 0) + (s.level === 2 ? random() * 9 - (points > 34 ? 10 : 0) : 0);
    }, random)!;
    const spell = s.spells[seat]!.includes('echo') && top.points >= (s.bag.length < 20 ? 18 : 30) ? 'echo' : s.spells[seat]!.includes('haste') && s.bag.length < 50 && top.tiles.length < 6 ? 'haste' : undefined;
    return { do: 'lay', tiles: top.tiles, ...(spell ? { spell } : {}) };
  },
  late: () => ({ do: 'pass' }),
  see({ level: _, bag, racks, ...s }, seat) {
    return { ...s, bag: bag.length, counts: racks.map((r) => r.length), rack: seat === null ? [] : racks[seat]!, ends: s.over ? racks : null };
  },
  over(s) {
    if (!s.over) return null;
    return s.scores.length === 1 ? [] : range(s.scores.length).filter((i) => s.scores[i] === Math.max(...s.scores));
  },
  pace: 2000,
  clock: 180,
};
export interface WordsView extends Omit<WordsState, 'level' | 'bag' | 'racks'> { bag: number; counts: number[]; rack: string[]; ends: string[][] | null }
