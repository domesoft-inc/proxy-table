// The casino's games: what the board lists and what stands on the floor.
import { bestOf, isArcade, type CasinoGame } from '@proxytable/shared';
import { profile } from '../progress/profile.js';
import { openAirHockey } from './airHockey.js';
import { openArcade } from './arcade.js';
import { openBattleship } from './battleship.js';
import { openBilliards } from './billiards.js';
import { openBlackjack } from './blackjack.js';
import { openHiLo } from './hilo.js';
import { openMarbles } from './marbles.js';
import { openMinesweeper } from './minesweeper.js';
import { openOgre } from './ogre.js';
import { openClaw } from './claw.js';
import { openPoker } from './poker.js';
import { openRoulette } from './roulette.js';
import { openPlinko } from './plinko.js';
import { n } from './room.js';
import { openScratch } from './scratch.js';
import { openSlots } from './slots.js';
import { played } from './stats.js';
import { openTicTacToe } from './tictactoe.js';
import { openWheel } from './wheel.js';
import billiardsArt from './art/billiards.svg';
import blackjackArt from './art/blackjack-table.svg';
import slotsArt from './art/slot-machine.svg';
import tttArt from './art/tictactoe.svg';
import hiloArt from './art/hilo.svg';
import marblesArt from './art/marbles.svg';
import airHockeyArt from './art/airhockey.svg';
import battleshipArt from './art/battleship.svg';
import minesArt from './art/mines.svg';
import plinkoArt from './art/plinko.svg';
import scratchArt from './art/scratch.svg';
import ogreArt from './art/ogre/menu.svg';
import clawArt from './art/claw.svg';
import pokerArt from './art/poker.svg';
import rouletteArt from './art/roulette.svg';
import wheelArt from './art/wheel.svg';
import fishingArt from './art/arcade/fishing.svg';
import carsArt from './art/arcade/cars.svg';
import bikesArt from './art/arcade/bikes.svg';
import kartsArt from './art/arcade/karts.svg';
import hoopsArt from './art/arcade/hoops.svg';
import gridironArt from './art/arcade/gridiron.svg';
import alleyArt from './art/arcade/alley.svg';
import pusherArt from './art/arcade/pusher.svg';
import bonkArt from './art/arcade/bonk.svg';
import haloArt from './art/arcade/halo.svg';
import hammerArt from './art/arcade/hammer.svg';
import towerArt from './art/arcade/tower.svg';
import cryptArt from './art/arcade/crypt.svg';
import stepsArt from './art/arcade/steps.svg';
import crossingArt from './art/arcade/crossing.svg';
import swarmArt from './art/arcade/swarm.svg';
import horsesArt from './art/arcade/horses.svg';
import holdemTableArt from './art/tables/holdem.svg';
import omahaTableArt from './art/tables/omaha.svg';
import studTableArt from './art/tables/stud.svg';
import drawTableArt from './art/tables/draw.svg';
import unoTableArt from './art/tables/uno.svg';
import phase10TableArt from './art/tables/phase10.svg';
import monopolyTableArt from './art/tables/monopoly.svg';
import chessTableArt from './art/tables/chess.svg';
import checkersTableArt from './art/tables/checkers.svg';
import chineseTableArt from './art/tables/chinese.svg';
import connect4TableArt from './art/tables/connect4.svg';
import goTableArt from './art/tables/go.svg';
import othelloTableArt from './art/tables/othello.svg';
import backgammonTableArt from './art/tables/backgammon.svg';
import dominoesTableArt from './art/tables/dominoes.svg';
import yahtzeeTableArt from './art/tables/yahtzee.svg';
import troubleTableArt from './art/tables/trouble.svg';
import candylandTableArt from './art/tables/candyland.svg';
import jengaTableArt from './art/tables/jenga.svg';
import icebreakTableArt from './art/tables/icebreak.svg';
import operationTableArt from './art/tables/operation.svg';
import hipposTableArt from './art/tables/hippos.svg';
import islesTableArt from './art/tables/isles.svg';
import lifeTableArt from './art/tables/life.svg';
import railsTableArt from './art/tables/rails.svg';
import wordsTableArt from './art/tables/words.svg';
import quizTableArt from './art/tables/quiz.svg';
import mancalaTableArt from './art/tables/mancala.svg';
import cornersTableArt from './art/tables/corners.svg';
import guestsTableArt from './art/tables/guests.svg';
import gizmoTableArt from './art/tables/gizmo.svg';
import ispyTableArt from './art/tables/ispy.svg';

export interface Choice {
  name: string;
  /** Its row on the board, and what the last game played is remembered by. */
  kind: string;
  /** The room behind it: `cs-<room>-room` in the styles. */
  room: string;
  art: string;
  about: string;
  /** Whose running totals to show, where the game keeps any. */
  stats?: CasinoGame;
  /** The picture has a background of its own, so it hangs in a frame instead of standing on the floor. */
  framed?: boolean;
  open(root: HTMLElement, onClose: () => void): void;
}

/** The board's sections, from top to bottom. */
export const BOARD: readonly { title: string; games: readonly Choice[] }[] = [
  {
    title: 'Try your luck',
    games: [
      { name: 'Pizza Roll Slots', kind: 'slots', room: 'slots', art: slotsArt, about: 'Three reels. Line them up.', stats: 'slots', open: openSlots },
      { name: 'Ogre Stomp', kind: 'ogre', room: 'ogre', art: ogreArt, about: 'Five reels, a wheel and an ogre.', stats: 'slots', open: openOgre },
      { name: 'Roulette', kind: 'roulette', room: 'roulette', art: rouletteArt, about: 'Chips down, one ball for the table.', stats: 'roulette', open: openRoulette },
      { name: 'Claw Machine', kind: 'claw', room: 'claw', art: clawArt, about: 'Capsules with cosmetics in them.', stats: 'claw', open: openClaw },
      { name: 'Plinko', kind: 'plinko', room: 'plinko', art: plinkoArt, about: 'Drop a ball, watch it bounce.', stats: 'plinko', open: openPlinko },
      { name: 'Wheel of Fortune', kind: 'wheel', room: 'wheel', art: wheelArt, about: 'At least 50 a spin.', stats: 'wheel', open: openWheel },
      { name: 'Scratch cards', kind: 'scratch', room: 'scratch', art: scratchArt, about: 'Won by playing Magic.', stats: 'scratch', open: openScratch },
      { name: 'Marble Race', kind: 'marbles', room: 'marbles', art: marblesArt, about: 'Back a marble.', stats: 'marbles', framed: true, open: openMarbles },
      { name: 'Gravy Downs', kind: 'horses', room: 'arcade', art: horsesArt, about: 'Bet on a horse, watch it run.', stats: 'horses', framed: true, open: openArcade('horses') },
    ],
  },
  {
    title: 'Use your head',
    games: [
      { name: 'Blackjack', kind: 'blackjack', room: 'blackjack', art: blackjackArt, about: 'Beat the dealer to 21.', stats: 'blackjack', open: openBlackjack },
      { name: 'Video Poker', kind: 'poker', room: 'poker', art: pokerArt, about: 'Jacks or better.', stats: 'poker', open: openPoker },
      { name: 'Higher or lower', kind: 'hilo', room: 'hilo', art: hiloArt, about: 'Keep going or cash out.', stats: 'hilo', open: openHiLo },
      { name: 'Minesweeper', kind: 'mines', room: 'mines', art: minesArt, about: 'Clear the field.', stats: 'mines', framed: true, open: openMinesweeper },
    ],
  },
  {
    title: 'Card tables',
    games: [
      { name: 'Texas Hold’em', kind: 'holdem', room: 'arcade', art: holdemTableArt, about: 'Two cards each, five for everyone.', stats: 'holdem', framed: true, open: openArcade('holdem') },
      { name: 'Omaha', kind: 'omaha', room: 'arcade', art: omahaTableArt, about: 'Four cards, and you must use two.', stats: 'omaha', framed: true, open: openArcade('omaha') },
      { name: 'Seven-Card Stud', kind: 'stud', room: 'arcade', art: studTableArt, about: 'Four of your cards are for all to see.', stats: 'stud', framed: true, open: openArcade('stud') },
      { name: 'Five-Card Draw', kind: 'draw', room: 'arcade', art: drawTableArt, about: 'Change what you do not like.', stats: 'draw', framed: true, open: openArcade('draw') },
      { name: 'Uno', kind: 'uno', room: 'arcade', art: unoTableArt, about: '2 to 8 play. No buy-in.', framed: true, open: openArcade('uno') },
      { name: 'Phase 10', kind: 'phase10', room: 'arcade', art: phase10TableArt, about: 'Masters, Flip and Twist too. No buy-in.', framed: true, open: openArcade('phase10') },
    ],
  },
  {
    title: 'Board games',
    games: [
      { name: 'Monopoly', kind: 'monopoly', room: 'arcade', art: monopolyTableArt, about: 'Buy, build, trade. 2 to 8 play.', framed: true, open: openArcade('monopoly') },
      { name: 'Chess', kind: 'chess', room: 'arcade', art: chessTableArt, about: 'Two play.', framed: true, open: openArcade('chess') },
      { name: 'Checkers', kind: 'checkers', room: 'arcade', art: checkersTableArt, about: 'Jump, and jump again.', framed: true, open: openArcade('checkers') },
      { name: 'Chinese Checkers', kind: 'chinese', room: 'arcade', art: chineseTableArt, about: 'Across the star. 2 to 6 play.', framed: true, open: openArcade('chinese') },
      { name: 'Connect 4', kind: 'connect4', room: 'arcade', art: connect4TableArt, about: 'Four in a row.', framed: true, open: openArcade('connect4') },
      { name: 'Go', kind: 'go', room: 'arcade', art: goTableArt, about: 'Small, middle or full board.', framed: true, open: openArcade('go') },
      { name: 'Othello', kind: 'othello', room: 'arcade', art: othelloTableArt, about: 'Turn them to your colour.', framed: true, open: openArcade('othello') },
      { name: 'Backgammon', kind: 'backgammon', room: 'arcade', art: backgammonTableArt, about: 'Dice, men and a doubling cube.', framed: true, open: openArcade('backgammon') },
      { name: 'Dominoes', kind: 'dominoes', room: 'arcade', art: dominoesTableArt, about: 'Draw, block or all fives.', framed: true, open: openArcade('dominoes') },
      { name: 'Yahtzee', kind: 'yahtzee', room: 'arcade', art: yahtzeeTableArt, about: 'Three rolls, thirteen lines.', framed: true, open: openArcade('yahtzee') },
      { name: 'Trouble', kind: 'trouble', room: 'arcade', art: troubleTableArt, about: 'Pop the bubble, send them home.', framed: true, open: openArcade('trouble') },
      { name: 'Candyland', kind: 'candyland', room: 'arcade', art: candylandTableArt, about: 'Draw a card, follow the colours.', framed: true, open: openArcade('candyland') },
      { name: 'Jenga', kind: 'jenga', room: 'arcade', art: jengaTableArt, about: 'Draw a block out. Do not breathe.', framed: true, open: openArcade('jenga') },
      { name: 'Break the Ice', kind: 'icebreak', room: 'arcade', art: icebreakTableArt, about: 'Tap the ice, spare the bear.', framed: true, open: openArcade('icebreak') },
      { name: 'Operation', kind: 'operation', room: 'arcade', art: operationTableArt, about: 'A steady hand, or BZZZT.', framed: true, open: openArcade('operation') },
      { name: 'Hungry Hungry Hippos', kind: 'hippos', room: 'arcade', art: hipposTableArt, about: 'Chomp as fast as you can.', framed: true, open: openArcade('hippos') },
      { name: 'Hearth & Harbour', kind: 'isles', room: 'arcade', art: islesTableArt, about: 'Settle the isles, trade and sail. Four maps, two add-ons.', framed: true, open: openArcade('isles') },
      { name: 'Fortune’s Road', kind: 'life', room: 'arcade', art: lifeTableArt, about: 'Spin, drive, and see what becomes of you.', framed: true, open: openArcade('life') },
      { name: 'Steamways', kind: 'rails', room: 'arcade', art: railsTableArt, about: 'Lay track from city to city. Four maps.', framed: true, open: openArcade('rails') },
      { name: 'Spellwright', kind: 'words', room: 'arcade', art: wordsTableArt, about: 'Crossing words on a board of runes.', framed: true, open: openArcade('words') },
      { name: 'The Quizzard’s Tower', kind: 'quiz', room: 'arcade', art: quizTableArt, about: 'Climb by knowing things.', framed: true, open: openArcade('quiz') },
      { name: 'Mancala', kind: 'mancala', room: 'arcade', art: mancalaTableArt, about: 'Sow stones round the board, three ways.', framed: true, open: openArcade('mancala') },
      { name: 'Cornerstones', kind: 'corners', room: 'arcade', art: cornersTableArt, about: 'Corner to corner, never side by side.', framed: true, open: openArcade('corners') },
      { name: 'Mystery Guest', kind: 'guests', room: 'arcade', art: guestsTableArt, about: 'Ask, and turn them down.', framed: true, open: openArcade('guests') },
      { name: 'The Gizmo', kind: 'gizmo', room: 'arcade', art: gizmoTableArt, about: 'Work what it shouts for, fast.', framed: true, open: openArcade('gizmo') },
      { name: 'I Spy', kind: 'ispy', room: 'arcade', art: ispyTableArt, about: 'Five picture books to search.', framed: true, open: openArcade('ispy') },
    ],
  },
  {
    title: 'The arcade',
    games: [
      { name: 'Lantern Lagoon', kind: 'fishing', room: 'arcade', art: fishingArt, about: 'Fish by lamplight, three at a time.', stats: 'fishing', framed: true, open: openArcade('fishing') },
      { name: 'Redline Harbor', kind: 'cars', room: 'arcade', art: carsArt, about: 'Race cars through the docks at night.', stats: 'cars', framed: true, open: openArcade('cars') },
      { name: 'Canyon Howl', kind: 'bikes', room: 'arcade', art: bikesArt, about: 'Motorbikes, cliffs and a slipstream.', stats: 'bikes', framed: true, open: openArcade('bikes') },
      { name: 'Crust Cup', kind: 'karts', room: 'arcade', art: kartsArt, about: 'Karts on a kitchen table, with tricks.', stats: 'karts', framed: true, open: openArcade('karts') },
      { name: 'Buzzer Beater', kind: 'hoops', room: 'arcade', art: hoopsArt, about: 'NBA night: 45 seconds of hoops.', stats: 'hoops', framed: true, open: openArcade('hoops') },
      { name: 'Hail Mary Heat', kind: 'gridiron', room: 'arcade', art: gridironArt, about: 'Throw footballs through moving rings.', stats: 'gridiron', framed: true, open: openArcade('gridiron') },
      { name: 'Lucky Lane', kind: 'alley', room: 'arcade', art: alleyArt, about: 'Nine balls up the ramp.', stats: 'alley', framed: true, open: openArcade('alley') },
      { name: 'Dragon’s Hoard', kind: 'pusher', room: 'arcade', art: pusherArt, about: 'A Skyrim coin pusher.', stats: 'pusher', framed: true, open: openArcade('pusher') },
      { name: 'Goblin Bonk', kind: 'bonk', room: 'arcade', art: bonkArt, about: 'Goblins pop up. Bonk them.', stats: 'bonk', framed: true, open: openArcade('bonk') },
      { name: 'Mana Halo', kind: 'halo', room: 'arcade', art: haloArt, about: 'Stop the light. Magic’s five colours.', stats: 'halo', framed: true, open: openArcade('halo') },
      { name: 'Ogre’s Bell', kind: 'hammer', room: 'arcade', art: hammerArt, about: 'Three swings to ring it.', stats: 'hammer', framed: true, open: openArcade('hammer') },
      { name: 'Tilt Tower', kind: 'tower', room: 'arcade', art: towerArt, about: 'Stack floor on floor.', stats: 'tower', framed: true, open: openArcade('tower') },
      { name: 'Dragon Barrow', kind: 'crypt', room: 'arcade', art: cryptArt, about: 'A shooting gallery in a Skyrim tomb.', stats: 'crypt', framed: true, open: openArcade('crypt') },
      { name: 'Step Riot', kind: 'steps', room: 'arcade', art: stepsArt, about: 'Dance to the arrows.', stats: 'steps', framed: true, open: openArcade('steps') },
      { name: 'Raccoon Rush', kind: 'crossing', room: 'arcade', art: crossingArt, about: 'Cross the road, grab the slices.', stats: 'crossing', framed: true, open: openArcade('crossing') },
      { name: 'Star Skirmish', kind: 'swarm', room: 'arcade', art: swarmArt, about: 'Hold off the armada.', stats: 'swarm', framed: true, open: openArcade('swarm') },
    ],
  },
  {
    title: 'Face a rival',
    games: [
      { name: 'Billiards', kind: 'billiards', room: 'billiards', art: billiardsArt, about: '8-ball for 2 to 4.', open: openBilliards },
      { name: 'Battleship', kind: 'battleship', room: 'battleship', art: battleshipArt, about: 'Friend or computer.', framed: true, open: openBattleship },
      { name: 'Air Hockey', kind: 'airhockey', room: 'airhockey', art: airHockeyArt, about: 'Friend or computer.', framed: true, open: openAirHockey },
      { name: 'Tic-Tac-Toe', kind: 'ttt', room: 'ttt', art: tttArt, about: 'Friend or computer.', framed: true, open: openTicTacToe },
    ],
  },
];

/** Your history with a game in a line, or nothing where there is none. */
export function recordOf(game: Pick<Choice, 'stats'>): string {
  const totals = game.stats && profile().casinoStats?.[game.stats];
  if (!game.stats || !totals?.plays) return '';
  const net = totals.gained - totals.spent;
  const count = `${played(game.stats)}: ${n(totals.plays)}`;
  const best = isArcade(game.stats) ? bestOf(game.stats, totals) : 0;
  if (best) return `${count} · Your best: ${n(best)}`;
  // Only where something was staked is there an up or a down.
  return totals.spent ? `${count} · ${net < 0 ? 'Down' : 'Up'} ${n(Math.abs(net))} Pizza Rolls` : count;
}
