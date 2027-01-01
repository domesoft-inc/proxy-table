// The games at the casino's open tables, by their kind.
import { CHECKERS, CONNECT4, GO, OTHELLO } from './boards.js';
import { CHESS } from './chess.js';
import { CORNERSTONES } from './corners.js';
import { BACKGAMMON, DOMINOES, YAHTZEE } from './dice.js';
import type { Options, TableGame } from './game.js';
import { GIZMO } from './gizmo.js';
import { GUESTS } from './guests.js';
import { MANCALA } from './mancala.js';
import { MONOPOLY } from './monopoly.js';
import { PHASE10 } from './phase10.js';
import { DRAW, HOLDEM, OMAHA, STUD } from './poker.js';
import { CANDYLAND, CHINESE, TROUBLE } from './race.js';
import { HIPPOS, ICEBREAK, ISPY, JENGA, OPERATION } from './steady.js';
import { ISLES } from './isles.js';
import { LIFE } from './life.js';
import { RAILS } from './rails.js';
import { TOWER } from './tower.js';
import { UNO } from './uno.js';
import { WORDS } from './words.js';

export * from './boards.js';
export * from './chess.js';
export * from './corners.js';
export * from './dice.js';
export * from './game.js';
export * from './gizmo.js';
export * from './guests.js';
export * from './hands.js';
export * from './mancala.js';
export * from './monopoly.js';
export * from './phase10.js';
export * from './poker.js';
export * from './protocol.js';
export * from './race.js';
export * from './steady.js';
export * from './isles.js';
export { ACROSS, ISLES_MAPS, PIPS, YIELDS, lay as layIsles, shapeOf, type IslesMap, type Shape } from './islesMap.js';
export * from './life.js';
export { LIVES, type LifeId } from './lifeBook.js';
export * from './railMaps.js';
export * from './rails.js';
export * from './tower.js';
export * from './uno.js';
export * from './words.js';
export { SUBJECTS } from './quizBook.js';

const ALL = [HOLDEM, OMAHA, STUD, DRAW, UNO, PHASE10, MONOPOLY, CONNECT4, CHESS, CHECKERS, CHINESE, GO, OTHELLO, BACKGAMMON, DOMINOES, YAHTZEE, TROUBLE, CANDYLAND, JENGA, ICEBREAK, OPERATION, HIPPOS, ISPY, MANCALA, CORNERSTONES, GUESTS, GIZMO, WORDS, TOWER, RAILS, LIFE, ISLES] as const;
export type TableKind = 'holdem' | 'omaha' | 'stud' | 'draw' | 'uno' | 'phase10' | 'monopoly' | 'connect4' | 'chess' | 'checkers' | 'chinese' | 'go' | 'othello' | 'backgammon' | 'dominoes' | 'yahtzee' | 'trouble' | 'candyland' | 'jenga' | 'icebreak' | 'operation' | 'hippos' | 'ispy' | 'mancala' | 'corners' | 'guests' | 'gizmo' | 'words' | 'quiz' | 'rails' | 'life' | 'isles';
export const TABLE_GAMES = Object.fromEntries(ALL.map((g) => [g.kind, g])) as Record<TableKind, TableGame>;
export const isTableGame = (kind: string): kind is TableKind => Object.hasOwn(TABLE_GAMES, kind);

/** The options of a game, each as asked for or as it comes; null for one that is none of its choices. */
export function cleanOptions(game: TableGame, raw: unknown): Options | null {
  const asked = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const out: Options = {};
  for (const { id, choices } of game.options) {
    const choice = asked[id] === undefined ? choices[0]! : choices.find((c) => c.value === asked[id]);
    if (!choice) return null;
    out[id] = choice.value;
  }
  return out;
}
