// The match history: one record for each finished game, kept in the player's profile.
import type { ResultPlayer } from '../protocol.js';
import { isPlayerId } from './people.js';
import { MANA, noStats, type MatchStats } from './stats.js';

export const HISTORY_KEPT = 100;

export interface MatchRecord {
  /** The game's id. */
  id: string;
  /** When it was paid into the profile, in milliseconds since 1970. */
  at: number;
  /** How long it lasted; 0 when unknown. */
  seconds: number;
  outcome: 'win' | 'loss' | 'draw';
  players: number;
  place: number;
  /** The name of the player's own deck; '' when unknown. */
  deck: string;
  /**
   * The id of that deck among the player's own decks, which tells it from another of the same name
   * and outlives a rename. Absent for a deck played from the card folder, and in games saved before
   * ids were kept: those are matched by name.
   */
  deckId?: string;
  /** Everyone at the table as the game ended. */
  table: ResultPlayer[];
  /** From the receipt: match score, XP and Pizza Rolls earned. */
  score: number;
  xp: number;
  rolls: number;
  stats: MatchStats;
  /** The card of the match; absent in games saved before there was one. */
  mvp?: { name: string; headline: string };
}

const record = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.floor(v) : 0);
const count = (v: unknown): number => Math.max(0, num(v));
const text = (v: unknown): string => (typeof v === 'string' ? v : '');

function statsOf(v: unknown): MatchStats {
  const s = record(v);
  const out = noStats();
  for (const key of Object.keys(out) as (keyof MatchStats)[]) {
    if (key !== 'mana' && key !== 'played') out[key] = count(s[key]);
  }
  for (const colour of MANA) out.mana[colour] = count(record(s.mana)[colour]);
  out.played = Object.fromEntries(Object.entries(record(s.played)).map(([name, n]) => [name, count(n)] as const).filter(([, n]) => n > 0));
  return out;
}

const playerOf = (v: unknown): ResultPlayer[] => {
  const p = record(v);
  if (typeof p.name !== 'string') return [];
  return [{ name: p.name, ...(isPlayerId(p.playerId) ? { playerId: p.playerId } : {}), deck: text(p.deck), life: num(p.life), won: p.won === true, you: p.you === true }];
};

function matchOf(v: unknown): MatchRecord[] {
  const m = record(v);
  if (typeof m.id !== 'string') return [];
  const outcome = m.outcome === 'win' || m.outcome === 'draw' ? m.outcome : 'loss';
  const players = Math.max(2, count(m.players));
  return [{
    id: m.id,
    at: count(m.at),
    seconds: count(m.seconds),
    outcome,
    players,
    place: count(m.place) || (outcome === 'win' ? 1 : players),
    deck: text(m.deck),
    ...(text(m.deckId) ? { deckId: text(m.deckId) } : {}),
    table: Array.isArray(m.table) ? m.table.flatMap(playerOf) : [],
    score: count(m.score),
    xp: count(m.xp),
    rolls: count(m.rolls),
    stats: statsOf(m.stats),
    ...(text(record(m.mvp).name) ? { mvp: { name: text(record(m.mvp).name), headline: text(record(m.mvp).headline) } } : {}),
  }];
}

/** The history from whatever was stored, oldest first: what is not a match is left out. */
export const normalizeMatches = (v: unknown): MatchRecord[] => (Array.isArray(v) ? v.flatMap(matchOf).slice(-HISTORY_KEPT) : []);
