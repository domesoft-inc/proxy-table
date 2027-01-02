// The Quizzard's Tower: a winding stair, a question for every stretch of it, and doors that want to know
// something of their own. Dare more and you climb further, or slip further.
import { LEVEL, best, int, pick, range, shuffle, whole, who, type Random, type TableGame } from './game.js';
import { SUBJECTS } from './quizBook.js';

export interface Question { ask: string; right: string; wrong: string[] }
const book = new Map<string, Question[][]>();
/** The questions of a subject, by how hard they are: 1 to 3. */
export function questionsOf(subject: string): Question[][] {
  let made = book.get(subject);
  if (!made) book.set(subject, (made = [[], ...SUBJECTS[subject]!.text.trim().split(/\n\s*\n/).map((part) => part.split('\n').map((line) => {
    const [ask, right, ...wrong] = line.trim().split('|');
    return { ask: ask!, right: right!, wrong };
  }))]));
  return made;
}
/** A door to every tenth floor; the one to the top floor is the last. */
export const DOOR = 10;
/** On these floors, counted from the door below, a bell rings a question for everyone. */
export const BELL = 5;
/** How many floors an easy question is worth: in a high tower they go by faster. */
export const strideOf = (top: number): number => (top >= 100 ? 3 : top >= 50 ? 2 : 1);
/** Several packs in one choice. */
const SETS: Readonly<Record<string, { label: string; subjects: readonly string[] }>> = {
  four: { label: 'Magic, Elder Scrolls, NBA and America', subjects: ['magic', 'scrolls', 'hoops', 'america'] },
  times: { label: 'The decades and the internet', subjects: ['eighties', 'nineties', 'noughties', 'tens', 'internet'] },
};
/** How long an answer stays to be read. */
const SHOW_MS = 4200;
export interface TowerState {
  /** The top floor. Whoever gets there has won. */
  top: number;
  subjects: string[];
  /** What each door asks about, the one at the top last. */
  doors: string[];
  /** The floor each is on. */
  at: number[];
  /** Where each was when the question came. */
  was: number[];
  /** The floor of the last door behind each. */
  safe: number[];
  phase: 'pick' | 'ask' | 'bell' | 'show' | 'over';
  turn: number;
  /** What there is to choose from. */
  offer: string[];
  q: { subject: string; level: number; ask: string; choices: string[]; right: number; door: boolean; n: number } | null;
  /** When everyone answers: what each said, -1 for nothing yet. */
  told: number[];
  answer: number | null;
  /** Rang when the last move ended on a bell: its question comes next. */
  ring: boolean;
  /** By player and subject: right and wrong so far. */
  know: Record<string, [number, number]>[];
  used: string[];
  n: number;
  won: number | null;
  level: number;
  said: string;
}
/** The door in front of a player, where they stand right before one. */
export const doorAt = (s: Pick<TowerState, 'at' | 'top'>, seat: number): number | null => {
  const next = s.at[seat]! + 1;
  return next % DOOR === 0 ? next / DOOR - 1 : null;
};
/** Up by so many floors, and no further than the next door. */
function climb(s: TowerState, seat: number, floors: number): void {
  const was = s.at[seat]!;
  s.at[seat] = Math.min(was + floors, (Math.floor(was / DOOR) + 1) * DOOR - 1);
}
function offers(s: TowerState, random: Random): void {
  const door = doorAt(s, s.turn);
  if (door === null) s.offer = shuffle(s.subjects, random).slice(0, 3);
  else if (s.at[s.turn] === s.top - 1) {
    // At the very top the tower asks what you know least of.
    const know = s.know[s.turn]!;
    s.offer = [best(s.subjects, (x) => (know[x]?.[1] ?? 0) * 2 - (know[x]?.[0] ?? 0), random)!];
  } else s.offer = [s.doors[door]!];
  s.phase = 'pick';
  s.q = null;
  s.answer = null;
}
function put(s: TowerState, subject: string, level: number, door: boolean, random: Random): void {
  const fresh = (from: number): number[] => range(questionsOf(subject)[from]!.length).filter((i) => !s.used.includes(`${subject}${from}-${i}`));
  // Nothing is asked twice before the whole pack is used up: what is nearest to as hard comes first.
  let from = [level, level === 3 ? 2 : level + 1, level === 1 ? 3 : 1].find((l) => fresh(l).length);
  if (!from) {
    s.used = s.used.filter((u) => !new RegExp(`^${subject}[1-3]-`).test(u));
    from = level;
  }
  const i = pick(fresh(from), random);
  s.used.push(`${subject}${from}-${i}`);
  const { ask, right, wrong } = questionsOf(subject)[from]![i]!;
  const choices = shuffle([right, ...wrong], random);
  s.q = { subject, level, ask, choices, right: choices.indexOf(right), door, n: ++s.n };
  s.answer = null;
  s.was = [...s.at];
}
const learn = (s: TowerState, seat: number, subject: string, right: boolean): void => void ((s.know[seat]![subject] ??= [0, 0])[right ? 0 : 1] += 1);
export const TOWER: TableGame<TowerState> = {
  kind: 'quiz',
  name: 'The Quizzard’s Tower',
  seats: [1, 2, 3, 4, 5, 6],
  options: [
    { id: 'pack', label: 'Question packs', choices: [{ value: 'all', label: 'Every pack' }, ...Object.entries(SETS).map(([value, { label }]) => ({ value, label })), ...Object.entries(SUBJECTS).map(([value, { pack }]) => ({ value, label: `Only ${pack}` }))] },
    { id: 'top', label: 'Tower', choices: [{ value: 30, label: '30 floors' }, { value: 20, label: '20 floors' }, { value: 50, label: '50 floors' }, { value: 100, label: '100 floors' }] },
    LEVEL,
  ],
  deal(players, o, random) {
    const pack = String(o.pack);
    const subjects = pack === 'all' ? Object.keys(SUBJECTS) : SETS[pack]?.subjects.slice() ?? [pack];
    const top = Number(o.top);
    const s: TowerState = {
      top, subjects, doors: [], at: range(players).map(() => 0), was: range(players).map(() => 0), safe: range(players).map(() => 0), phase: 'pick', turn: int(random, players), offer: [], q: null, told: range(players).map(() => -1),
      answer: null, ring: false, know: range(players).map(() => ({})), used: [], n: 0, won: null, level: Number(o.level), said: '',
    };
    const mixed = shuffle(subjects, random);
    s.doors = range(top / DOOR).map((i) => mixed[i % mixed.length]!);
    offers(s, random);
    return s;
  },
  turn: (s) => (s.phase === 'bell' ? range(s.at.length).filter((i) => s.told[i]! < 0) : s.phase === 'pick' || s.phase === 'ask' ? [s.turn] : []),
  play(s, seat, m, random) {
    if (!this.turn(s).includes(seat)) return 'It is not your turn.';
    if (s.phase === 'pick') {
      if (!s.offer.includes(m?.subject) || !whole(m?.level, 1, 3)) return 'Pick a subject, and how much you dare.';
      put(s, m.subject, m.level, doorAt(s, seat) !== null, random);
      s.phase = 'ask';
      s.said = '';
      return;
    }
    if (!whole(m?.answer, -1, 3)) return 'Pick an answer.';
    const q = s.q!;
    const right = m.answer === q.right;
    learn(s, seat, q.subject, right);
    if (s.phase === 'bell') {
      s.told[seat] = m.answer < 0 ? 9 : m.answer;
      if (s.told.some((a) => a < 0)) return;
      const knew = range(s.at.length).filter((i) => s.told[i] === q.right);
      // No bell carries anyone through a door.
      for (const i of knew) climb(s, i, strideOf(s.top));
      s.said = knew.length ? `${knew.map(who).join(', ')} ${knew.length > 1 ? 'climb' : 'climbs'} ${strideOf(s.top) > 1 ? `${strideOf(s.top)} floors` : 'a floor'}` : 'Nobody knew';
      s.phase = 'show';
      return;
    }
    s.answer = m.answer;
    s.phase = 'show';
    const was = s.at[seat]!;
    if (right) {
      if (was === s.top - 1) {
        s.at[seat] = s.top;
        s.won = seat;
        s.phase = 'over';
        s.said = `${who(seat)} has conquered the tower`;
        return;
      }
      if (q.door) s.at[seat] = s.safe[seat] = was + 1;
      climb(s, seat, q.level * strideOf(s.top) - (q.door ? 1 : 0));
      const bell = Math.floor(s.at[seat]! / DOOR) * DOOR + BELL;
      s.said = `${who(seat)} is right and climbs ${s.at[seat]! - was}`;
      s.ring = s.at.length > 1 && was < bell && s.at[seat]! >= bell;
    } else {
      s.at[seat] = Math.max(s.safe[seat]!, was - (q.level - 1) * strideOf(s.top));
      s.said = s.at[seat] === was ? `${who(seat)} is wrong` : `${who(seat)} is wrong and slips back ${was - s.at[seat]!}`;
    }
  },
  auto: (s) => (s.phase === 'show' ? SHOW_MS + (s.n % 2) * 0.25 : null),
  step(s, random) {
    if (s.ring) {
      s.ring = false;
      s.told = s.at.map(() => -1);
      put(s, pick(s.subjects, random), 1 + int(random, 2), false, random);
      s.phase = 'bell';
      s.said = 'The bell rings: everyone answers!';
      return;
    }
    s.turn = (s.turn + 1) % s.at.length;
    s.said = '';
    offers(s, random);
  },
  bot(s, seat, random) {
    const skill = [0, 0.42, 0.62, 0.84][s.level]!;
    if (s.phase === 'pick') return { subject: pick(s.offer, random), level: random() < skill * 0.5 ? 3 : random() < 0.5 ? 2 : 1 };
    return { answer: random() < skill - (s.q!.level - 1) * 0.1 ? s.q!.right : int(random, 4) };
  },
  late: (s) => (s.phase === 'pick' ? null : { answer: -1 }),
  see({ level: _, used: __, ...s }, seat) {
    const open = s.phase === 'ask' || s.phase === 'bell';
    return { ...s, q: s.q && open ? { ...s.q, right: -1 } : s.q, told: s.phase === 'bell' ? s.told.map((a, i) => (i === seat || a < 0 ? a : 8)) : s.told };
  },
  over: (s) => (s.won === null ? null : [s.won]),
  pace: 2400,
  clock: 45,
};
export type TowerView = Omit<TowerState, 'level' | 'used'>;
