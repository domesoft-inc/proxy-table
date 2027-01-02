// The challenge catalogue, how a board is dealt from it for a deck, and how a game moves it on.
import { MANA, countedOf, manaTotal, scoreOf, type Mana, type MatchStats } from './stats.js';

/** What the board needs to know about the equipped deck. */
export interface DeckProfile {
  name: string;
  /** The deck's id among the player's own decks, put in by their own app when it knows it. The server never sets it. */
  id?: string;
  /** Distinct nonland cards. */
  cards: string[];
  colors: Mana[];
  /** How many cards of each counted type it holds. */
  types: Partial<Record<CardKind, number>>;
}

export type CardKind = 'creature' | 'instant' | 'sorcery' | 'artifact' | 'enchantment' | 'planeswalker';
const KINDS: readonly CardKind[] = ['creature', 'instant', 'sorcery', 'artifact', 'enchantment', 'planeswalker'];

/** single: in one game. total: over many. win: in a game you win. */
export type Shape = 'single' | 'total' | 'win';

export interface Template {
  id: string;
  /** A stat name, `mana-W`, `card`, `lean` (win casting few spells), `fast` (win early), `score`, `wins`. */
  metric: string;
  shape: Shape;
  target: number;
  /** A second thing to do in the same game. */
  also?: { metric: string; target: number };
  xp: number;
}

export interface Challenge {
  key: string;
  template: string;
  /** For `card` challenges: the card from the deck. */
  card?: string;
  progress: number;
  /** The second count of a two-part challenge. */
  progress2?: number;
}

export const MAX_XP = 1_000_000;
/** The effort that is worth the most there is. */
const TOP_EFFORT = 26_000;
const CURVE = Math.log(MAX_XP / 50) / Math.log(TOP_EFFORT / 50);
/** Effort to XP: the easiest stay at 50, and it climbs ever faster to the cap. */
function tidy(effort: number): number {
  const xp = 50 * (Math.max(50, effort) / 50) ** CURVE;
  const step = xp < 10_000 ? 25 : 500;
  return Math.min(MAX_XP, Math.round(xp / step) * step);
}

/** Metric: its words, and what an ordinary game gives. */
const METRICS: Record<string, { one: string; many: string; verb: string; typical: number }> = {
  damage: { one: 'damage', many: 'damage', verb: 'Deal', typical: 20 },
  hits: { one: 'time', many: 'times', verb: 'Deal damage', typical: 8 },
  draws: { one: 'card', many: 'cards', verb: 'Draw', typical: 10 },
  exiled: { one: 'card', many: 'cards', verb: 'Have exiled', typical: 2 },
  graveyard: { one: 'card', many: 'cards', verb: 'Send to your graveyard', typical: 8 },
  recurred: { one: 'card', many: 'cards', verb: 'Bring back from your graveyard', typical: 1.5 },
  spells: { one: 'spell', many: 'spells', verb: 'Cast', typical: 8 },
  lands: { one: 'land', many: 'lands', verb: 'Play', typical: 6 },
  turns: { one: 'turn', many: 'turns', verb: 'Play through', typical: 9 },
  mana: { one: 'mana', many: 'mana', verb: 'Generate', typical: 30 },
  'mana-W': { one: 'white mana', many: 'white mana', verb: 'Generate', typical: 12 },
  'mana-U': { one: 'blue mana', many: 'blue mana', verb: 'Generate', typical: 12 },
  'mana-B': { one: 'black mana', many: 'black mana', verb: 'Generate', typical: 12 },
  'mana-R': { one: 'red mana', many: 'red mana', verb: 'Generate', typical: 12 },
  'mana-G': { one: 'green mana', many: 'green mana', verb: 'Generate', typical: 12 },
  'mana-C': { one: 'colorless mana', many: 'colorless mana', verb: 'Generate', typical: 8 },
  creature: { one: 'creature spell', many: 'creature spells', verb: 'Cast', typical: 5 },
  instant: { one: 'instant', many: 'instants', verb: 'Cast', typical: 2 },
  sorcery: { one: 'sorcery', many: 'sorceries', verb: 'Cast', typical: 2 },
  artifact: { one: 'artifact spell', many: 'artifact spells', verb: 'Cast', typical: 2 },
  enchantment: { one: 'enchantment', many: 'enchantments', verb: 'Cast', typical: 2 },
  planeswalker: { one: 'planeswalker', many: 'planeswalkers', verb: 'Cast', typical: 0.7 },
};

/** `n` distinct whole numbers from `from` to `to`, closer together at the low end. */
function ladder(from: number, to: number, n: number): number[] {
  const out = new Set<number>();
  for (let i = 0; i < n; i++) out.add(Math.max(1, Math.round(from + (to - from) * (i / (n - 1)) ** 1.6)));
  return [...out];
}

function build(): Template[] {
  const out: Template[] = [];
  const ids = new Set<string>();
  const add = (metric: string, shape: Shape, target: number, xp: number, also?: Template['also']): void => {
    const id = `${metric}-${shape}-${target}${also ? `+${also.metric}-${also.target}` : ''}`;
    if (ids.has(id)) return;
    ids.add(id);
    out.push(also ? { id, metric, shape, target, also, xp: tidy(xp) } : { id, metric, shape, target, xp: tidy(xp) });
  };
  for (const [metric, { typical }] of Object.entries(METRICS)) {
    for (const n of ladder(Math.max(1, typical * 0.4), Math.max(6, typical * 3.5), 24)) add(metric, 'single', n, 70 * (n / typical) ** 2.4);
    for (const n of ladder(Math.max(2, typical * 1.5), Math.max(30, typical * 45), 30)) add(metric, 'total', n, 110 * (n / typical));
    for (const n of ladder(Math.max(1, typical * 0.3), Math.max(5, typical * 2.5), 16)) add(metric, 'win', n, 140 + 130 * (n / typical) ** 2.4);
  }
  for (let n = 1; n <= 12; n++) {
    add('card', 'total', n, 90 * n + 20);
    if (n <= 4) add('card', 'single', n, 120 * n ** 2.2);
    if (n <= 4) add('card', 'win', n, 250 * n ** 2);
  }
  for (let n = 1; n <= 12; n++) add('lean', 'win', n, 1400 - n * 100);
  for (let n = 4; n <= 14; n++) add('fast', 'win', n, 5200 - (n - 4) * 470);
  for (let n = 20; n <= 90; n += 5) add('score', 'single', n, 60 + 2400 * (n / 90) ** 3);
  for (let n = 1; n <= 30; n++) add('wins', 'total', n, 180 * n);

  // Two things in the same game: every sensible pair, five sizes of each.
  const names = Object.keys(METRICS);
  const sizes = (metric: string): number[] => {
    let last = 0;
    return [0.4, 0.7, 1, 1.5, 2.2].map((k) => (last = Math.max(last + 1, Math.round(METRICS[metric]!.typical * k))));
  };
  for (const [i, a] of names.entries()) {
    for (const b of names.slice(i + 1)) {
      if (overlaps(a, b)) continue;
      for (const x of sizes(a)) {
        for (const y of sizes(b)) {
          const effort = (x / METRICS[a]!.typical) ** 2.4 + (y / METRICS[b]!.typical) ** 2.4;
          add(a, 'single', x, 90 * effort, { metric: b, target: y });
          add(a, 'win', x, 150 + 140 * effort, { metric: b, target: y });
        }
      }
    }
  }

  // Two things over many games: the long hauls.
  const haul = (metric: string): number[] => {
    let last = 0;
    return [3, 6, 12, 25, 50, 100, 200].map((k) => (last = Math.max(last + 1, Math.round(METRICS[metric]!.typical * k))));
  };
  for (const [i, a] of names.entries()) {
    for (const b of names.slice(i + 1)) {
      if (overlaps(a, b)) continue;
      for (const x of haul(a)) {
        for (const y of haul(b)) add(a, 'total', x, 66 * (x / METRICS[a]!.typical + y / METRICS[b]!.typical), { metric: b, target: y });
      }
    }
  }
  return out;
}

/** Pairs where one count is already part of the other. */
function overlaps(a: string, b: string): boolean {
  const within = (whole: string, part: string): boolean => (whole === 'mana' && part.startsWith('mana-')) || (whole === 'spells' && (KINDS as readonly string[]).includes(part));
  return within(a, b) || within(b, a);
}

export const TEMPLATES: readonly Template[] = build();
const BY_ID = new Map(TEMPLATES.map((t) => [t.id, t]));
export const templateOf = (c: Challenge): Template | undefined => BY_ID.get(c.template);

export function textOf(c: Challenge): string {
  const t = templateOf(c);
  if (!t) return 'Unknown challenge';
  if (t.also) return `${phrase(t.metric, t.target)} and ${phrase(t.also.metric, t.also.target).toLowerCase()} ${t.shape === 'win' ? 'in a game you win' : t.shape === 'total' ? 'across your games' : 'in one game'}`;
  const n = t.target.toLocaleString('en-US');
  const where = t.shape === 'single' ? ' in one game' : t.shape === 'win' ? ' in a game you win' : '';
  const times = t.target === 1 ? 'time' : 'times';
  if (t.metric === 'card') return `Play ${c.card} ${n} ${times}${where}`;
  if (t.metric === 'lean') return `Win a game casting no more than ${n} ${t.target === 1 ? 'spell' : 'spells'}`;
  if (t.metric === 'fast') return `Win a game by turn ${n}`;
  if (t.metric === 'score') return `Reach a match score of ${n} in one game`;
  if (t.metric === 'wins') return `Win ${n} ${t.target === 1 ? 'game' : 'games'}`;
  return `${phrase(t.metric, t.target)}${where}`;
}

/** "Draw 8 cards". */
function phrase(metric: string, target: number): string {
  const n = target.toLocaleString('en-US');
  const m = METRICS[metric]!;
  const unit = target === 1 ? m.one : m.many;
  if (metric === 'hits') return `Deal damage ${n} ${target === 1 ? 'time' : 'times'}`;
  if (metric === 'exiled') return `Have ${n} of your cards exiled`;
  if (metric === 'graveyard') return `Send ${n} ${unit} to your graveyard`;
  if (metric === 'recurred') return `Bring ${n} ${unit} back from your graveyard`;
  return `${m.verb} ${n} ${unit}`;
}

/** Whether this deck can do it at all. */
export function fits(t: Template, deck: DeckProfile | null): boolean {
  if (t.also) return fits({ ...t, metric: t.metric, also: undefined } as Template, deck) && fits({ ...t, metric: t.also.metric, target: t.also.target, also: undefined } as Template, deck);
  if (t.metric === 'card') return !!deck && deck.cards.length > 0;
  if (t.metric.startsWith('mana-')) return !!deck && deck.colors.includes(t.metric.slice(5) as Mana);
  if ((KINDS as readonly string[]).includes(t.metric)) {
    const held = deck?.types[t.metric as CardKind] ?? 0;
    return held > 0 && (t.shape === 'total' || t.target <= held);
  }
  return true;
}

export const BOARD_SIZE = 3;
/** The most the board ever holds. */
const BOARD_MAX = 10;
/** How many challenges the board holds: the first three, and one more for every ten levels, up to ten in all. */
export const boardSize = (level: number): number => Math.min(BOARD_MAX, BOARD_SIZE + Math.floor(level / 10));
/** The most a challenge dealt at this level is worth: 1,000 up to level 10, another 1,000 for every ten levels after. */
export const capFor = (level: number): number => Math.min(MAX_XP, Math.max(1, Math.ceil(level / 10)) * 1000);
/** The share of that cap each slot on the board is dealt from: one quick, one middling, one hard. */
const BANDS: readonly (readonly [number, number])[] = [[0, 0.25], [0.25, 0.6], [0.6, 1]];
const metricsOf = (t: Template | undefined): string[] => (t ? [t.metric, ...(t.also ? [t.also.metric] : [])] : []);

/** A new challenge for `slot`, unlike the ones already on the board. */
export function deal(slot: number, board: readonly Challenge[], deck: DeckProfile | null, random: () => number = Math.random, level = 1): Challenge {
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
  // Nothing on the board asks for the same thing twice.
  const taken = new Set(board.flatMap((c) => metricsOf(templateOf(c))));
  const cap = capFor(level);
  const [low, high] = BANDS[slot % BANDS.length]!.map((share) => share * cap) as [number, number];
  // Nothing above the cap is ever in the pool.
  const allowed = TEMPLATES.filter((t) => t.xp <= cap && fits(t, deck));
  const unlike = allowed.filter((t) => !metricsOf(t).some((m) => taken.has(m)));
  // A long board can use up everything there is to ask of a deck; then things come round again.
  const fitting = unlike.length ? unlike : allowed;
  const banded = fitting.filter((t) => t.xp >= low && t.xp <= high);
  const wide = banded.length ? banded : fitting;
  // Half single goals and half two-part ones, though the pairs far outnumber the rest.
  const paired = random() < 0.5;
  const kind = wide.filter((t) => !!t.also === paired);
  const from = kind.length ? kind : wide;
  // A metric first, so the ones with long ladders do not crowd out the rest.
  const metric = pick([...new Set(from.map((t) => t.metric))]);
  const t = pick(from.filter((x) => x.metric === metric));
  const card = t.metric === 'card' ? pick(deck!.cards) : undefined;
  const challenge: Challenge = { key: `${t.id}#${Math.floor(random() * 1e9)}`, template: t.id, progress: 0 };
  return card === undefined ? challenge : { ...challenge, card };
}

function valueOf(c: Challenge, t: { metric: string }, s: MatchStats, players: number): number {
  if (t.metric === 'card') return s.played[c.card ?? ''] ?? 0;
  if (t.metric === 'mana') return manaTotal(s);
  if (t.metric.startsWith('mana-')) return s.mana[t.metric.slice(5) as Mana] ?? 0;
  if (t.metric === 'score') return scoreOf(s, players);
  if (t.metric === 'wins') return 1;
  return (s as unknown as Record<string, number>)[t.metric] ?? 0;
}

/** The same for a challenge over many games, which no single game may finish with an endless combo. */
const addedBy = (c: Challenge, t: { metric: string }, s: MatchStats, players: number): number => countedOf(t.metric, valueOf(c, t, s, players), players);

/** The challenge after one game at a table of `players`. */
export function advance(c: Challenge, s: MatchStats, won: boolean, players: number): { challenge: Challenge; done: boolean } {
  const t = templateOf(c);
  if (!t) return { challenge: c, done: false };
  let progress = c.progress;
  let done = false;
  if (t.also && t.shape === 'total') {
    const first = Math.min(c.progress + addedBy(c, t, s, players), t.target);
    const second = Math.min((c.progress2 ?? 0) + addedBy(c, t.also, s, players), t.also.target);
    return { challenge: { ...c, progress: first, progress2: second }, done: first >= t.target && second >= t.also.target };
  }
  if (t.also) {
    if (t.shape === 'win' && !won) return { challenge: c, done: false };
    const first = Math.min(valueOf(c, t, s, players), t.target);
    const second = Math.min(valueOf(c, t.also, s, players), t.also.target);
    // Both in one game; what is shown is the closest any one game has come.
    const better = first / t.target + second / t.also.target > c.progress / t.target + (c.progress2 ?? 0) / t.also.target;
    return { challenge: better ? { ...c, progress: first, progress2: second } : c, done: first >= t.target && second >= t.also.target };
  }
  if (t.metric === 'lean' || t.metric === 'fast') {
    done = won && (t.metric === 'lean' ? s.spells <= t.target : s.turns > 0 && s.turns <= t.target);
    if (done) progress = t.target;
  } else if (t.shape === 'win' && !won) {
    // Only a win counts.
  } else if (t.metric === 'wins') {
    if (won) progress += 1;
    done = progress >= t.target;
  } else {
    progress = t.shape === 'total' ? progress + addedBy(c, t, s, players) : Math.max(progress, valueOf(c, t, s, players));
    done = progress >= t.target;
  }
  return { challenge: { ...c, progress: Math.min(progress, t.target) }, done };
}

export const MANA_COLORS = MANA;
