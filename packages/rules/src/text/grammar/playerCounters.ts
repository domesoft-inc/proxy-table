// Counters players have (CR 122.1, 122.1f): "target opponent gets a poison counter", "you get an
// experience counter", "each opponent loses all counters", "target player loses all rad counters".
import type { PlayerRef, Quantity, Ref, StepIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, map, opt, punct, seq, word } from './kit.js';
import { player } from './player.js';
import { energyRun } from './cost.js';
import { count, energySymbol, equalTo, forEach, thatMany } from './quantity.js';

type Steps = StepIR[];
/** Whose counters: a target player is a target of the instruction (CR 115.1). */
const whoGets: P<Ref> = map(player, (p: PlayerRef): Ref => (p === 'targetPlayer' || p === 'targetOpponent'
  ? { t: 'target', i: 0, req: { what: 'player', players: p === 'targetOpponent' ? 'opponent' : 'any', min: 1, max: 1, text: p === 'targetOpponent' ? 'target opponent' : 'target player' } }
  : { t: 'player', p }));
/** The kinds of counter the rules and the cards put on players. */
const kind: P<string> = word('poison', 'experience', 'rad', 'energy', 'ticket');
const counterWord = word('counter', 'counters');

/** "{E}{E}", "that many {E}", "an amount of {E} equal to its mana value": how many energy counters (CR 107.14). */
const energy: P<Quantity> = alt<P<Quantity>[]>(
  map(seq(thatMany, energySymbol), ([n]) => n),
  map(seq(lit('an amount of'), energySymbol, equalTo), ([, , n]) => n),
  map(seq(energyRun, forEach), ([n, each]) => (n === 1 ? each : typeof n === 'number' ? { times: n, of: each } : null)),
  energyRun,
);

export const playerCounters: P<Steps> = alt<P<Steps>[]>(
  // Only a player has energy, so "... and get {E}{E}" is you.
  map(seq(opt(whoGets), word('get', 'gets'), energy), ([on, verb, n]): Steps | null => (on === undefined && verb !== 'get' ? null : [{ op: 'counters', kind: 'energy', n, on: on ?? { t: 'player', p: 'you' } }])),
  map(seq(whoGets, word('get', 'gets'), count, kind, counterWord), ([on, , n, k]): Steps => [{ op: 'counters', kind: k, n, on }]),
  // "You get half X rad counters, rounded up" (CR 107.3): the way to round stands at the end.
  map(seq(whoGets, word('get', 'gets'), lit('half x'), kind, counterWord, punct(','), word('rounded'), word('up', 'down')), ([on, , , k, , , , way]): Steps => [{ op: 'counters', kind: k, n: { half: { x: true }, ...(way === 'up' ? { up: true as const } : {}) }, on }]),
  // "That player gets that many poison counters" (CR 122.1).
  map(seq(whoGets, word('get', 'gets'), thatMany, kind, counterWord), ([on, , n, k]): Steps => [{ op: 'counters', kind: k, n, on }]),
  map(seq(whoGets, word('lose', 'loses'), lit('all'), opt(kind), counterWord), ([on, , , k]): Steps => [{ op: 'counters', kind: k ?? '*', n: 0, on, remove: true, all: true }]),
);
