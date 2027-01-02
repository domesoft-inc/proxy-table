// Sentences about what was lost, shown or exiled just before, read together because the second speaks of the first: life
// lost that is drawn or paid for in cards (CR 119.3), and one card of each opponent's chosen among those exiled (CR 608.2d).
import type { PlayerRef, Quantity, Ref, StepIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lazy, lit, map, opt, punct, seq, word } from './kit.js';
import { counterKind } from './counterWords.js';
import { exiledFor } from './exiledPlay.js';
import { filterPhrase, sortFilter } from './filter.js';
import { cardOnly } from './library.js';
import { amount, whereX } from './quantity.js';

type Steps = StepIR[];
const IT: Ref = { t: 'it' };
const dot = seq(punct('.'), opt(word('then')), opt(punct(',')));
const LOST: Quantity = { result: 'lifeLost' };
const AMOUNT = JSON.stringify({ bound: 'amount' } satisfies Quantity);

/** Whether this instruction is one in which the life lost can only be yours. */
const yourLife = (s: StepIR | undefined): boolean => s !== undefined && ((s.op === 'loseLife' && s.who === 'you') || (s.op === 'exchangeLife' && s.who === 'you' && !('both' in s.with)));

/** "You may exchange life totals with target opponent. If you lost life this way, draw that many cards" (CR 701.12c, 608.2c). */
const ifLost = lit('if you lost life this way');
export const ifYouLostLife = (clause: P<Steps>): P<Steps> => {
  const pair = lostThen(clause);
  // Looked for first: a sentence that may begin with anything would otherwise be read once more for every text.
  return (t, i, c) => (t.some((_, k) => k > i && ifLost(t, k, c) !== null) ? pair(t, i, c) : null);
};
const lostThen = (clause: P<Steps>): P<Steps> => map(
  seq(opt(lit('you may')), clause, dot, ifLost, opt(punct(',')), clause),
  ([may, first, , , , then]): Steps | null => {
    if (first.length !== 1 || !yourLife(first[0]) || then.some((s) => s.op === 'manual')) return null;
    const told = JSON.parse(JSON.stringify(then).replaceAll(AMOUNT, JSON.stringify(LOST))) as Steps;
    const paid: StepIR = { op: 'if', cond: { c: 'compare', a: LOST, cmp: '>=', b: 1 }, then: { steps: told } };
    // (Declined, nothing was lost this way, whatever was lost before.)
    return may ? [{ op: 'may', who: 'you', body: { steps: first }, ifYouDo: { steps: [paid] } }] : [...first, paid];
  });

/** "For each 1 life you lost, exile a permanent you control or a card from your hand or graveyard": as many things out of the three places together. */
const exileForEach: P<Steps> = map(
  seq(opt(seq(lit('for each 1 life you lost'), punct(','))), lit('exile a permanent you control or a card from your hand or graveyard')),
  ([each]): Steps => [{ op: 'chooses', who: 'you', filter: { zone: 'hand' }, n: each ? { bound: 'amount' } : 1, orYard: true, orBoard: true }, { op: 'exile', what: IT }]);

const isX = (n: Quantity): boolean => typeof n === 'object' && 'x' in n;
/** "Each opponent exiles the top X cards of their library, where X is ...". */
const eachExiles: P<{ who: PlayerRef; n: Quantity }> = map(
  seq(alt(map(lit('each opponent'), () => 'eachOpponent' as const), map(lit('each player'), () => 'eachPlayer' as const)), word('exiles'),
    alt<P<Quantity>[]>(map(lit('the top card'), () => 1), map(seq(lit('the top'), amount, word('cards')), ([, n]) => n)), lit('of their library'), opt(whereX)),
  ([who, , n, , x]) => (x !== undefined && !isX(n) ? null : { who, n: x ?? n }));
/** "For each opponent, choose a land card that player owns exiled this way. You may play the chosen cards for as long as they remain exiled" (CR 608.2d, 611.2a). */
const oneOfEach: P<Steps> = map(
  seq(eachExiles, dot, lit('for each'), word('opponent', 'player'), punct(','), word('choose'), word('a', 'an'), filterPhrase, opt(lit('that player owns')), lit('exiled this way'), dot,
    lit('you may'), word('play', 'cast'), alt(lit('the chosen cards'), lit('those cards')), exiledFor),
  ([{ who, n }, , , whose, , , , f, , , , , verb, , dur]): Steps | null => {
    const { controller, zone: _zone, ...said } = f.f;
    const filter = f.plural || (whose === 'opponent') !== (who === 'eachOpponent') || (controller !== undefined && controller !== 'thatPlayer') ? null : cardOnly(sortFilter(said));
    return filter === null || dur === 'untilYourNextUpkeep' ? null : [
      { op: 'impulse', who: 'you', n, of: { t: 'player', p: who }, dur: 'untilEOT', now: true },
      { op: 'chooses', who, by: 'you', filter, n: 1, among: true },
      { op: 'mayCast', what: IT, dur, ...(verb === 'play' ? { play: true as const } : {}) },
    ];
  });

/** "Remove a counter from a creature you control" (CR 122.1, 608.2d): one that has such a counter, chosen as it is done. */
export const removeFromYours: P<Steps> = map(
  seq(lit('remove a'), opt(counterKind), lit('counter from'), word('a', 'an', 'another'), filterPhrase),
  ([, kind, , which, f]): Steps | null => {
    const { zone, controller, ...said } = f.f;
    if (f.plural || controller !== 'you' || (zone !== undefined && zone !== 'battlefield') || said.counters !== undefined) return null;
    return [
      { op: 'chooses', who: 'you', filter: sortFilter({ ...said, ...(which === 'another' ? { other: true as const } : {}), counters: { kind: kind ?? '*' } }), n: 1 },
      { op: 'takeCounters', from: IT, ...(kind !== undefined ? { kind } : {}), n: 1 },
    ];
  });

export const paidInCards: P<Steps> = alt<P<Steps>[]>(exileForEach, lazy(() => oneOfEach));
