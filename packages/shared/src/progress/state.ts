// The player's progress: level, streak, chests waiting, the challenge board. Pure: every function
// changes the profile it is given. The player's own app keeps the profile.
import { CHEST_THEMES, type ChestTheme } from './catalog.js';
import { advance, boardSize, capFor, deal, fits, templateOf, textOf, type Challenge, type DeckProfile } from './challenges.js';
import { costOf } from './levels.js';
import type { AdvancedStats } from './advanced.js';
import { bonusesFor, type Bonus } from './bonus.js';
import { wasPlayed } from './wagers.js';
import { factorsOf, joinedIn, placementOf, scoreOf, type Factor, type MatchStats, type Placement, type Unearned } from './stats.js';

export const BOARD_LEVEL = 2;
export const REFRESHES = 3;
export const REFRESH_WINDOW_MS = 12 * 60 * 60 * 1000;

export interface Progress {
  /** The locked screens already handed over (UNLOCKS). */
  unlocked?: UnlockId[];
  level: number;
  /** XP into the next level. */
  xp: number;
  streak: number;
  games: number;
  /** Chest ids waiting to be opened. */
  chests: string[];
  /** Drafts waiting to be picked: three chest ids each. */
  drafts: string[][];
  /** Drafts earned beyond DRAFTS_KEPT: dealt one by one as the others are picked. */
  owed?: number;
  /**
   * An id for each waiting draft, at its position: what tells two offers of the same chests apart.
   * Absent when no draft waits; a profile saved before there were ids is given them when read.
   */
  draftIds?: string[];
  board: Challenge[];
  refresh: { left: number; since: number | null };
  deck: DeckProfile | null;
}

export const freshProgress = (): Progress => ({ level: 0, xp: 0, streak: 0, games: 0, chests: [], drafts: [], board: [], refresh: { left: REFRESHES, since: null }, deck: null });
/** Swaps out challenges dealt before rewards were tiered by level. */
export function capBoard(p: Progress, random: () => number = Math.random): void {
  const cap = capFor(p.level);
  p.board.forEach((c, slot) => {
    if ((templateOf(c)?.xp ?? 0) > cap) p.board[slot] = deal(slot, p.board, p.deck, random, p.level);
  });
}
/** The store opens at level 1. */
export const hasStoreKey = (p: Progress): boolean => p.level >= 1;
/** The casino is not shown before this level. */
export const CASINO_LEVEL = 10;

/**
 * What stays hidden until a level. Each arrives as a drop with the first game finished at that level or
 * later, so someone already past it gets it with their next game. A new locked screen is a line here.
 */
export const UNLOCKS = [
  { id: 'sportsbook', level: 1 },
  { id: 'casino', level: CASINO_LEVEL },
] as const;
export type UnlockId = (typeof UNLOCKS)[number]['id'];

/** Hands over whatever the level has earned and was not yet given; returns what that was. */
function unlock(p: Progress): UnlockId[] {
  const due = UNLOCKS.filter((u) => p.level >= u.level && !p.unlocked?.includes(u.id)).map((u) => u.id);
  if (due.length) p.unlocked = [...(p.unlocked ?? []), ...due];
  return due;
}

export const hasSportsbook = (p: Progress): boolean => !!p.unlocked?.includes('sportsbook');
export const hasCasino = (p: Progress): boolean => !!p.unlocked?.includes('casino');

const FIRST_CHEST = 'chest-universal';
const DRAFT_THEMES: readonly ChestTheme[] = CHEST_THEMES.map((t) => t.id).filter((t) => t !== 'universal');

/** Three different themes to choose between; what is inside is down to the spin. */
export function draft(random: () => number = Math.random): string[] {
  const left = [...DRAFT_THEMES];
  return Array.from({ length: 3 }, () => `chest-${left.splice(Math.floor(random() * left.length), 1)[0]}`);
}

/**
 * Makes sure every waiting draft has its id, and returns them (the profile's own list). One without
 * gets `make(position)`, changed until no other draft has it.
 */
export function nameDrafts(p: Progress, make: (at: number) => string = (at) => `saved-${at}`, saved: readonly unknown[] = p.draftIds ?? []): string[] {
  const ids: string[] = [];
  p.drafts.forEach((_, at) => {
    const kept = saved[at];
    let id = typeof kept === 'string' && kept !== '' ? kept : make(at);
    while (ids.includes(id)) id += '+';
    ids.push(id);
  });
  if (ids.length > 0) p.draftIds = ids;
  else delete p.draftIds;
  return ids;
}

/** The most drafts written out at once: a long streak can be worth a great many. The rest are `owed`. */
const DRAFTS_KEPT = 500;
/** The most levels told one by one. */
const LEVELS_TOLD = 1000;

export const draftsWaiting = (p: Progress): number => p.drafts.length + (p.owed ?? 0);

/** One level reached, and what came with it. */
export interface LevelUp {
  level: number;
  storeKey?: true;
  /** The challenge board grew by one here. */
  newChallenge?: true;
  chest?: string;
  draft?: string[];
}

/** Every second level brings a pick of three chests. */
export const bringsPick = (level: number): boolean => level > 1 && level % 2 === 0;

/** All the levels of a payment, also those it has too many of to list: how many, the last, and the chest picks. */
export function climbOf(r: Pick<Receipt, 'levels' | 'reached'>): { levels: number; to: number; picks: number } {
  if (!r.levels.length) return { levels: 0, to: 0, picks: 0 };
  const from = r.levels[0]!.level;
  const to = r.reached ?? r.levels.at(-1)!.level;
  return { levels: to - from + 1, to, picks: Math.floor(to / 2) - Math.floor((from - 1) / 2) };
}

function fillBoard(p: Progress, random: () => number): void {
  if (p.level < BOARD_LEVEL) return;
  p.board = p.board.filter((c) => templateOf(c));
  while (p.board.length < boardSize(p.level)) p.board.push(deal(p.board.length, p.board, p.deck, random, p.level));
}

function addXp(p: Progress, amount: number, random: () => number): LevelUp[] {
  const ups: LevelUp[] = [];
  if (!Number.isFinite(amount) || amount <= 0) return ups;
  p.xp += Math.floor(amount);
  while (p.xp >= costOf(p.level + 1)) {
    p.xp -= costOf(p.level + 1);
    p.level += 1;
    const up: LevelUp = { level: p.level };
    if (p.level === 1) {
      up.storeKey = true;
      up.chest = FIRST_CHEST;
      p.chests.push(FIRST_CHEST);
    } else if (bringsPick(p.level)) {
      if (p.drafts.length < DRAFTS_KEPT) {
        up.draft = draft(random);
        p.drafts.push(up.draft);
      } else p.owed = (p.owed ?? 0) + 1;
    }
    if (boardSize(p.level) > boardSize(p.level - 1)) up.newChallenge = true;
    if (ups.length < LEVELS_TOLD) ups.push(up);
  }
  fillBoard(p, random);
  // Last, so that everything dealt above comes out as it did before drafts had ids.
  nameDrafts(p, () => `${p.level}-${Math.floor(random() * 1e9) || 0}`);
  return ups;
}

/** XP from outside a game (the testing screen). */
export function grantXp(p: Progress, amount: number, random: () => number = Math.random): LevelUp[] {
  const levels = addXp(p, amount, random);
  unlock(p);
  return levels;
}

export interface Receipt {
  won: boolean;
  draw: boolean;
  factors: Factor[];
  score: number;
  rolls: number;
  placement: Placement;
  baseXp: number;
  streak: number;
  multiplier: number;
  matchXp: number;
  challenges: { text: string; xp: number }[];
  /** What stood out in the game (bonus.ts); absent when nothing did, and where nothing was counted. */
  bonuses?: Bonus[];
  /** Extra XP that made sure the first game reached level 1. */
  welcomeXp: number;
  totalXp: number;
  levels: LevelUp[];
  /** The level it ended on, when there were too many to list them all. */
  reached?: number;
  /** The locked screens this game opened. */
  unlocks?: UnlockId[];
  /** Scratch cards dropped. */
  cards?: number;
  /** Why it did not pay as usual. */
  unearned?: Unearned;
}

/** Pays out a finished game: rolls, XP, streak, challenges and any levels. */
export function finishGame(p: Progress & { rolls: number }, stats: MatchStats, result: { won: boolean; draw?: boolean; players?: number; place?: number; advanced?: AdvancedStats; unearned?: Unearned }, random: () => number = Math.random): Receipt {
  const { unearned } = result;
  const won = result.won && !result.draw && !unearned;
  const nothing = unearned === 'idle' || unearned === 'short';
  // A streak is neither fed nor broken by a game that was not decided by playing.
  if (!unearned) p.streak = won ? p.streak + 1 : 0;
  p.games += 1;
  const multiplier = unearned ? 1 : Math.max(1, p.streak);
  const players = result.players ?? 2;
  const earnedPlace = placementOf(stats, { players, place: won ? 1 : unearned ? players : (result.place ?? players) });
  const placement = nothing ? { ...earnedPlace, xp: 0, rolls: 0 } : earnedPlace;
  const score = nothing ? 0 : scoreOf(stats, players);
  const baseXp = placement.xp + score;
  const matchXp = baseXp * multiplier;
  const rolls = placement.rolls + score;

  // Challenges move on first: replacements must not be credited with this same game.
  const done: { text: string; xp: number }[] = [];
  const finished: number[] = [];
  if (!nothing) p.board = p.board.map((c, slot) => {
    const next = advance(c, stats, won, players);
    if (next.done) {
      finished.push(slot);
      done.push({ text: textOf(c), xp: templateOf(c)!.xp });
    }
    return next.challenge;
  });
  for (const slot of finished) p.board[slot] = deal(slot, p.board, p.deck, random, p.level);

  const bonuses = result.advanced && !unearned && wasPlayed(stats.turns) && joinedIn(stats) ? bonusesFor(result.advanced, { won, rounds: placement.rounds }) : [];
  const earned = matchXp + done.reduce((n, c) => n + c.xp, 0) + bonuses.reduce((n, b) => n + b.xp, 0);
  const welcomeXp = p.level === 0 && !nothing ? Math.max(0, costOf(1) - p.xp - earned) : 0;
  const before = p.level;
  const levels = addXp(p, earned + welcomeXp, random);
  p.rolls += rolls;
  const unlocks = unlock(p);
  return { ...(unlocks.length ? { unlocks } : {}), won: result.won && !result.draw, draw: !!result.draw, factors: factorsOf(stats, players), score, rolls, placement, ...(unearned ? { unearned } : {}), baseXp, streak: p.streak, multiplier, matchXp, challenges: done, ...(bonuses.length ? { bonuses } : {}), welcomeXp, totalXp: earned + welcomeXp, levels, ...(p.level - before > levels.length ? { reached: p.level } : {}) };
}

/** Takes draft `index` and keeps one of its chests. */
export function pickDraft(p: Progress, index: number, chestId: string, random: () => number = Math.random): boolean {
  if (!p.drafts[index]?.includes(chestId)) return false;
  const ids = nameDrafts(p);
  p.drafts.splice(index, 1);
  ids.splice(index, 1);
  if (p.owed) {
    p.drafts.push(draft(random));
    nameDrafts(p, () => `owed-${p.owed}`);
    if (--p.owed === 0) delete p.owed;
  }
  if (p.drafts.length === 0) delete p.draftIds;
  p.chests.push(chestId);
  return true;
}

/** Removes one waiting chest, as it is opened. */
export function takeChest(p: Progress, chestId: string): boolean {
  const at = p.chests.indexOf(chestId);
  if (at < 0) return false;
  p.chests.splice(at, 1);
  return true;
}

export function refreshesLeft(p: Progress, now = Date.now()): { left: number; resetsAt: number | null } {
  const { left, since } = p.refresh;
  if (since === null || now - since >= REFRESH_WINDOW_MS) return { left: REFRESHES, resetsAt: null };
  return { left, resetsAt: since + REFRESH_WINDOW_MS };
}

/** Swaps one challenge for another, if a refresh is left. */
export function refreshChallenge(p: Progress, key: string, now = Date.now(), random: () => number = Math.random): boolean {
  const { left, resetsAt } = refreshesLeft(p, now);
  const slot = p.board.findIndex((c) => c.key === key);
  if (slot < 0 || left <= 0) return false;
  p.board[slot] = deal(slot, p.board, p.deck, random, p.level);
  p.refresh = { left: left - 1, since: resetsAt === null ? now : resetsAt - REFRESH_WINDOW_MS };
  return true;
}

/** The equipped deck. Challenges the new deck cannot do are dealt again, free. */
export function setDeck(p: Progress, deck: DeckProfile, random: () => number = Math.random): void {
  if (JSON.stringify(p.deck) === JSON.stringify(deck)) return;
  p.deck = deck;
  p.board.forEach((c, slot) => {
    const t = templateOf(c);
    const stale = !t || !fits(t, deck) || (t.metric === 'card' && !deck.cards.includes(c.card!));
    if (stale) p.board[slot] = deal(slot, p.board, deck, random, p.level);
  });
  fillBoard(p, random);
}
