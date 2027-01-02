// What the Bookie Zone shows of each player: what their deck is made of, in numbers and never by
// card, and how their earlier games went. Each player's own app makes it; the odds lean on it. Pure.
import { LIMITS } from '../protocol.js';
import type { AdvancedStats } from './advanced.js';
import { MARKETS, TRAITS, WAGER_STATS, figureOf, rangesFor, type Trait, type WagerStat } from './markets.js';

export interface DeckScout {
  name: string;
  /** Commanders included. */
  cards: number;
  lands: number;
  creatures: number;
  /** Average mana value of the cards that are not lands. */
  average: number;
  /** How many of those cost 0, 1, 2, and so on; the last is that or more. */
  curve: number[];
  colors: string[];
  traits: Partial<Record<Trait, number>>;
}

export interface FormScout {
  games: number;
  wins: number;
  /** The same with this deck. */
  deckGames: number;
  deckWins: number;
  /** The latest games, newest last. */
  last: ('W' | 'L' | 'D')[];
  /** The life they ended on, newest last. */
  lives: number[];
  /** For each bet, how many games fell in each of its ranges. A game with this deck counts twice. */
  seen: Record<string, number[]>;
  /** The games counted and what they add up to. */
  sums: Record<string, [games: number, sum: number]>;
}

export interface Scout {
  deck: DeckScout | null;
  form: FormScout;
}

export const CURVE = 7;
/** Most letters a scouting report may have on its way through the server. */
export const SCOUT_LETTERS = 40_000;
const LIVES = 40;

/** The part of a card that is looked at. */
export interface ScoutCard {
  typeLine: string;
  text: string;
  cmc: number;
  manaCost: string;
  colors: readonly string[];
}

const COLORS = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green' } as const;
const SAYS: Partial<Record<Trait, RegExp>> = {
  tokens: /\bcreates?\b[^.]*\btokens?\b/i,
  draw: /\bdraws?\b[^.]*\bcards?\b/i,
  lifegain: /\bgains? [^.]*\blife\b|\blifelink\b/i,
  counters: /\bcounters? on\b|\bproliferate\b/i,
  burn: /\bdeals? [^.]*\bdamage to (any target|target player|target opponent|each opponent|each player)/i,
  wipes: /\b(destroy|exile) all\b|\bdamage to each creature\b|\ball creatures get -/i,
  ramp: /\badd \{|\badds? [^.]*\bmana\b|\bsearch your library for [^.]*\bland\b/i,
  treasure: /\btreasure\b/i,
  monarch: /\bmonarch\b/i,
  coin: /\bflips? (a|two|three|\w+) coins?\b/i,
  dice: /\brolls? [^.]*\b(d\d+|dice|die)\b/i,
  flying: /\bflying\b/i,
  mill: /\bmills?\b/i,
  discard: /\bdiscards?\b/i,
  sacrifice: /\bsacrifices?\b/i,
  reanimate: /\bfrom (your|a|any) graveyard\b/i,
  copy: /\bcopy\b|\bcopies\b/i,
  steal: /\bgains? control of\b/i,
  counterspell: /\bcounter (target|up to|that)\b/i,
  poison: /\binfect\b|\btoxic\b|\bpoison counter/i,
  extraturn: /\bextra turn\b/i,
  transform: /\btransform\b/i,
  cycling: /\bcycling\b/i,
  bounce: /\breturn [^.]*\bto (its|their) owner'?s?'? hands?\b/i,
  exile: /\bexiles?\b/i,
  tutor: /\bsearch(es)? (your|their) library\b/i,
};

/** A deck in numbers. `cards` has one entry per copy, commanders included; undefined for a card nobody knows. */
export function scoutDeck(name: string, cards: readonly (ScoutCard | undefined)[], commanders: number, manaValue: (c: ScoutCard) => number = (c) => c.cmc): DeckScout {
  const traits: Partial<Record<Trait, number>> = {};
  const add = (t: Trait): void => void (traits[t] = (traits[t] ?? 0) + 1);
  const curve = Array.from({ length: CURVE }, () => 0);
  const colors = new Set<string>();
  let lands = 0;
  let creatures = 0;
  let mana = 0;
  let spells = 0;
  for (const card of cards) {
    if (!card) continue;
    const type = card.typeLine.toLowerCase();
    for (const [trait, says] of Object.entries(SAYS) as [Trait, RegExp][]) if (says.test(card.text) && !(type.includes('land') && trait === 'ramp')) add(trait);
    if (type.includes('creature')) {
      creatures += 1;
      add('creatures');
    }
    if (type.includes('land')) {
      lands += 1;
      add('lands');
      if (!type.includes('basic')) add('nonbasic');
      continue;
    }
    spells += 1;
    const value = Math.max(0, manaValue(card));
    mana += value;
    curve[Math.min(CURVE - 1, Math.floor(value))]! += 1;
    for (const [word, trait] of [['legendary', 'legends'], ['artifact', 'artifacts'], ['enchantment', 'enchantments'], ['planeswalker', 'walkers'], ['vehicle', 'vehicles'], ['equipment', 'gear'], ['aura', 'gear']] as const) if (type.includes(word)) add(trait);
    if (type.includes('instant') || type.includes('sorcery')) add('instants');
    if (/x/i.test(card.manaCost)) add('xspell');
    for (const c of card.colors) {
      if (!(c in COLORS)) continue;
      colors.add(c);
      add(COLORS[c as keyof typeof COLORS]);
    }
    if (!card.colors.length) add('colorless');
    if (card.colors.length > 1) add('multicolor');
  }
  if (commanders) traits.commander = commanders;
  return { name, cards: cards.length, lands, creatures, average: spells ? Math.round((mana / spells) * 10) / 10 : 0, curve, colors: Object.keys(COLORS).filter((c) => colors.has(c)), traits };
}

/** One earlier game of a player. */
export interface PlayedGame {
  won: boolean;
  draw: boolean;
  /** Played with the deck they have now. */
  sameDeck: boolean;
  life: number | null;
  rounds: number | null;
  seconds: number | null;
  players: number;
  stats?: Partial<Record<WagerStat, number>> | undefined;
  advanced?: AdvancedStats | undefined;
}

export const noForm = (): FormScout => ({ games: 0, wins: 0, deckGames: 0, deckWins: 0, last: [], lives: [], seen: {}, sums: {} });

/** What earlier games, oldest first, say about a player. */
export function scoutForm(games: readonly PlayedGame[]): FormScout {
  const form = noForm();
  for (const game of games) {
    form.games += 1;
    form.wins += game.won ? 1 : 0;
    if (game.sameDeck) {
      form.deckGames += 1;
      form.deckWins += game.won ? 1 : 0;
    }
    form.last.push(game.draw ? 'D' : game.won ? 'W' : 'L');
    if (game.life !== null) form.lives.push(game.life);
    const weight = game.sameDeck ? 2 : 1;
    for (const [kind, market] of MARKETS) {
      // Life is told as it was: its ranges depend on the life this table starts with.
      if ((market.subject !== 'player' && market.subject !== 'table') || kind === 'life' || kind === 'exact' || kind === 'highestLife' || kind === 'lowestLife' || kind === 'turnOrder') continue;
      const value = kind === 'rounds' ? game.rounds : kind === 'clock' ? (game.seconds === null ? null : Math.floor(game.seconds / 60)) : figureOf(kind, game.stats, game.advanced);
      if (value === null) continue;
      const ranges = rangesFor(kind, 40, game.players);
      const at = ranges.findIndex((r) => r.holds(value));
      if (at < 0) continue;
      // A bigger table has more ranges, after those of a smaller one.
      const seen = (form.seen[kind] ??= []);
      while (seen.length < ranges.length) seen.push(0);
      seen[at]! += weight;
      if (!Number.isFinite(value)) continue;
      const sum = (form.sums[kind] ??= [0, 0]);
      sum[0] += weight;
      sum[1] = Math.round((sum[1] + value * weight) * 10) / 10;
    }
  }
  form.last = form.last.slice(-5);
  form.lives = form.lives.slice(-LIVES);
  return form;
}

const record = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
/** More than anyone's games add up to, and little enough that sums of them stay numbers. */
const MOST = 1e9;
const real = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(-MOST, Math.min(MOST, v)) : 0);
const count = (v: unknown): number => Math.max(0, Math.floor(real(v)));
/** Whether there is one count for each range of this bet, at a table of some size. */
const fits = (kind: string, n: number): boolean => n >= rangesFor(kind, 40, 2).length && n <= rangesFor(kind, 40, LIMITS.maxPlayers).length;
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** A report as another player's app sent it: anything out of shape is left out. */
export function normalizeScout(raw: unknown): Scout {
  const r = record(raw);
  const d = record(r.deck);
  const f = record(r.form);
  const games = count(f.games);
  const deckGames = Math.min(games, count(f.deckGames));
  const seen: FormScout['seen'] = {};
  for (const [kind, counts] of Object.entries(record(f.seen))) {
    if (MARKETS.has(kind) && Array.isArray(counts) && fits(kind, counts.length)) seen[kind] = counts.map(count);
  }
  const sums: FormScout['sums'] = {};
  for (const [kind, sum] of Object.entries(record(f.sums))) if (MARKETS.has(kind) && Array.isArray(sum) && count(sum[0]) > 0) sums[kind] = [count(sum[0]), real(sum[1])];
  return {
    deck: typeof d.name !== 'string' ? null : {
      name: d.name.slice(0, 80), cards: count(d.cards), lands: count(d.lands), creatures: count(d.creatures), average: Math.max(0, real(d.average)),
      curve: Array.from({ length: CURVE }, (_, i) => count(list(d.curve)[i])),
      colors: Object.keys(COLORS).filter((c) => list(d.colors).includes(c)),
      traits: Object.fromEntries(TRAITS.flatMap((t) => (count(record(d.traits)[t]) ? [[t, count(record(d.traits)[t])]] : []))),
    },
    form: {
      games, wins: Math.min(games, count(f.wins)), deckGames, deckWins: Math.min(deckGames, count(f.deckWins)),
      last: list(f.last).filter((x): x is 'W' | 'L' | 'D' => x === 'W' || x === 'L' || x === 'D').slice(-5),
      lives: list(f.lives).filter((x): x is number => typeof x === 'number' && Number.isFinite(x)).slice(-LIVES),
      seen, sums,
    },
  };
}

/** The counts every rules game has, out of its match statistics. */
export const wagerStats = (stats: Partial<Record<WagerStat, number>>): Partial<Record<WagerStat, number>> => Object.fromEntries(WAGER_STATS.flatMap((key) => (typeof stats[key] === 'number' ? [[key, stats[key]]] : [])));
