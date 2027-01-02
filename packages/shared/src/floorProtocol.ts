// Walking the casino floor together: who is there and where, in metres (casino/floor/plan.ts in the
// client has the plan), and what the machine they play at shows. Nothing here decides anything about a
// game.

import type { ScoreCard } from './progress/scores.js';

export interface FloorWalker {
  /** Given by the server, good for as long as they are there. */
  id: number;
  name: string;
  /** Which figure is theirs, by a number that stays with their profile. Absent from an older client: then it goes by the name. */
  look?: number;
  x: number;
  z: number;
  /** At a game: their own chair there, or no chair at all. Otherwise one that they leave to whom it belongs. */
  place?: 'own' | 'stands';
  /** Which way they look, in radians: 0 is away from the door, growing to the left. */
  yaw: number;
  /** The game they stand at and play, by its kind, or null while they walk. */
  game: string | null;
}

/**
 * What a machine shows while someone plays at it, for those who look over their shoulder. `look` is the
 * client's own JSON (floor/play.ts): the server passes it on unread, so a new game needs no new server.
 */
export interface FloorShow {
  /** Which machine: its number in the plan. */
  station: number;
  look: string;
}
/** The longest `look`: the largest minefield, one letter a place, and some. */
export const FLOOR_LOOK_MAX = 14_000;

export type FloorClientMsg =
  | { t: 'floor'; a: 'enter'; name: string; look?: number; x: number; z: number; yaw: number }
  | { t: 'floor'; a: 'at'; x: number; z: number; yaw: number; game?: string | null; place?: FloorWalker['place'] }
  /** Your numbers for the monitors beside the machines (progress/scores.ts). */
  | { t: 'floor'; a: 'scores'; scores: ScoreCard }
  /** What your machine shows now; null when you leave it. */
  | { t: 'floor'; a: 'show'; show: FloorShow | null }
  /** Spins the roulette wheel of a machine for everyone who plays there. */
  | { t: 'floor'; a: 'spin'; station: number }
  /** Puts a video on one of the hall's TVs for everyone; without `n`, on the first. */
  | { t: 'floor'; a: 'tv'; n?: number; video: { v: string; title: string } }
  /** Turns the TV off if `v` is still what is on. */
  | { t: 'floor'; a: 'tvOff'; n?: number; v: string };

/** What a YouTube video is known by. */
export const VIDEO_ID = /^[\w-]{11}$/;
/** How many TVs there are. */
export const FLOOR_TVS = 2;
/** What is on the TV: who put it on, and how many seconds ago. */
export interface FloorVideo { v: string; title: string; by: string; s: number }

/** How long the others at a roulette table have for their last bets. */
export const LAST_BETS_MS = 8000;

export type FloorServerMsg =
  /** You are in: your own number, and everyone already there. */
  | { t: 'floorIn'; you: number; walkers: FloorWalker[] }
  /** Someone came in, moved, or sat down to a game. */
  | { t: 'floorAt'; walker: FloorWalker }
  /** What the machine someone plays at shows, or that they left it. */
  | { t: 'floorShow'; id: number; show: FloorShow | null }
  /** Somebody's numbers for the monitors. */
  | { t: 'floorScores'; id: number; scores: ScoreCard }
  /** Someone at your table spun: `ms` until no more bets. */
  | { t: 'floorBets'; station: number; ms: number }
  /** The number the ball falls on. */
  | { t: 'floorSpun'; station: number; at: number }
  /** What is on a TV now, the first where `n` is absent; null when it is off. */
  | { t: 'floorTv'; n?: number; video: FloorVideo | null }
  | { t: 'floorOut'; id: number }
  | { t: 'floorError'; text: string };
