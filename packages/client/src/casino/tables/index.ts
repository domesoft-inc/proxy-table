// The games at the open tables, by kind.
import { CHESS_SET, CHECKERS_SET, CONNECT4_SET, GO_SET, OTHELLO_SET } from './boards.js';
import { CORNERS_SET } from './corners.js';
import { BACKGAMMON_SET, DOMINOES_SET, YAHTZEE_SET } from './dice.js';
import { GIZMO_SET } from './gizmo.js';
import { GUESTS_SET } from './guests.js';
import { ISPY_SET } from './ispy/book.js';
import { MANCALA_SET } from './mancala.js';
import { MONOPOLY_SET } from './monopoly.js';
import { PHASE10_SET } from './phase10.js';
import { POKER_SETS } from './poker.js';
import { CANDYLAND_SET, CHINESE_SET, TROUBLE_SET } from './race.js';
import type { TableSet } from './set.js';
import { HIPPOS_SET, ICEBREAK_SET, JENGA_SET } from './steady.js';
import { OPERATION_SET } from './operation.js';
import { ISLES_SET } from './isles.js';
import { LIFE_SET } from './life.js';
import { RAILS_SET } from './rails.js';
import { TOWER_SET } from './tower.js';
import { UNO_SET } from './uno.js';
import { WORDS_SET } from './words.js';

export const TABLES: ReadonlyMap<string, TableSet> = new Map([
  ...POKER_SETS, UNO_SET, PHASE10_SET, MONOPOLY_SET, CONNECT4_SET, CHESS_SET, CHECKERS_SET, CHINESE_SET, GO_SET, OTHELLO_SET, BACKGAMMON_SET, DOMINOES_SET, YAHTZEE_SET, TROUBLE_SET, CANDYLAND_SET, JENGA_SET, ICEBREAK_SET, OPERATION_SET, HIPPOS_SET, ISPY_SET, MANCALA_SET, CORNERS_SET, GUESTS_SET, GIZMO_SET, WORDS_SET, TOWER_SET, RAILS_SET, LIFE_SET, ISLES_SET,
].map((set) => [set.kind, set as TableSet]));
