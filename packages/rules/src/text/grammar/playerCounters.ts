// Counters players have (CR 122.1, 122.1f): "target opponent gets a poison counter", "you get an
// experience counter", "each opponent loses all counters", "target player loses all rad counters".
import type { PlayerRef, Ref, StepIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, map, opt, seq, word } from './kit.js';
import { player } from './player.js';
import { count, energy, equalTo, forEach, thatMany, withForEach } from './quantity.js';

type Steps = StepIR[];
/** Whose counters: a target player is a target of the instruction (CR 115.1). */
const whoGets: P<Ref> = map(player, (p: PlayerRef): Ref => (p === 'targetPlayer' || p === 'targetOpponent'
  ? { t: 'target', i: 0, req: { what: 'player', players: p === 'targetOpponent' ? 'opponent' : 'any', min: 1, max: 1, text: p === 'targetOpponent' ? 'target opponent' : 'target player' } }
  : { t: 'player', p }));
/** The kinds of counter the rules and the cards put on players. */
const kind: P<string> = word('poison', 'experience', 'rad', 'energy', 'ticket');
const counterWord = word('counter', 'counters');

export const playerCounters: P<Steps> = alt<P<Steps>[]>(
  map(seq(whoGets, word('get', 'gets'), count, kind, counterWord), ([on, , n, k]): Steps => [{ op: 'counters', kind: k, n, on }]),
  // "You get {E}{E}", "you get X {E}" (CR 107.14).
  map(seq(whoGets, word('get', 'gets'), energy, opt(forEach)), ([on, , n, each]): Steps | null => {
    const all = withForEach(n, each);
    return all === null ? null : [{ op: 'counters', kind: 'energy', n: all, on }];
  }),
  // "You gain 3 life and get {E}{E}{E}": still you.
  map(seq(word('get'), energy), ([, n]): Steps => [{ op: 'counters', kind: 'energy', n, on: { t: 'player', p: 'you' } }]),
  map(seq(whoGets, word('get', 'gets'), thatMany, alt(lit('{E}'), seq(kind, counterWord))), ([on, , n, k]): Steps => [{ op: 'counters', kind: typeof k === 'string' ? 'energy' : k[0], n, on }]),
  map(seq(whoGets, word('get', 'gets'), lit('an amount of {E}'), equalTo), ([on, , , n]): Steps => [{ op: 'counters', kind: 'energy', n, on }]),
  map(seq(whoGets, word('lose', 'loses'), lit('all'), opt(kind), counterWord), ([on, , , k]): Steps => [{ op: 'counters', kind: k ?? '*', n: 0, on, remove: true, all: true }]),
);
