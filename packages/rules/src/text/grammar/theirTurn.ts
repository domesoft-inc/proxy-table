// What the player whose turn it is does with what is theirs, in a sentence or a few: creatures chosen and paid for one by one, a card
// revealed or exiled that is put onto the battlefield or cast, and whole hands exiled for a while (CR 118.12, 406.3, 608.2g).
import type { CostIR, ObjectFilter, Ref, StepIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, map, number, opt, punct, seq, word } from './kit.js';
import { filterPhrase, sortFilter } from './filter.js';
import { manaRun } from './cost.js';

type Steps = StepIR[];
const IT: Ref = { t: 'it' };
const dot = punct('.');
const they = alt(lit('the player'), lit('that player'), word('they'));
/** "If the player does", "if they do". */
const ifSo = seq(lit('if (they|the|that)'), opt(word('player')), word('do', 'does'), punct(','));

/** What that player controls of a description that says so in its own words: "tapped creatures they control". */
const theirs = (f: ObjectFilter): ObjectFilter | null => {
  const { controller, zone, ...rest } = f;
  return (controller !== undefined && controller !== 'thatPlayer') || (zone !== undefined && zone !== 'battlefield') ? null : sortFilter(rest);
};
/** "That player may choose any number of tapped blue creatures they control and pay {4} for each creature chosen this way. If the player does, untap those creatures" (CR 608.2d, 118.12). */
const paysForEach: P<Steps> = map(
  seq(lit('that player may choose any number of'), filterPhrase, opt(lit('they control')), lit('and pay'), manaRun, lit('for each creature chosen this way'), dot, ifSo, lit('untap those creatures')),
  ([, f, said, , mana]): Steps | null => {
    const filter = f.plural && (said !== undefined || f.f.controller === 'thatPlayer') ? theirs(f.f) : null;
    const cost: CostIR = { mana, parts: [] };
    return filter === null ? null : [{ op: 'chooses', who: 'thatPlayer', filter, n: 99, upTo: true }, { op: 'pay', who: 'thatPlayer', cost, perThem: true, then: { steps: [{ op: 'untap', what: IT }] } }];
  });
/** "Each player exiles all cards from their hand face down and draws seven cards. At the beginning of the next end step, each player discards their hand and returns to their hand each card they exiled this way" (CR 406.3, 603.7). */
const handsAway: P<Steps> = map(
  seq(lit('each player exiles all cards from their hand face down and draws'), number, word('cards'), dot, lit('at the beginning of the next end step'), punct(','), lit('each player discards their hand and returns to their hand each card they exiled this way')),
  ([, n]): Steps => [{ op: 'exile', what: { t: 'each', filter: { controller: 'any', zone: 'hand' } }, faceDown: true }, 
    // (Made before the cards are drawn: "each card they exiled this way" is what was just exiled.)
    { op: 'delayed', when: { ev: 'step', step: 'end', whose: 'each' }, body: { steps: [{ op: 'discard', who: 'eachPlayer', n: 0, all: true, keepIt: true }, { op: 'returnToHand', what: IT }] } }, { op: 'draw', who: 'eachPlayer', n }]);
export const theirAcross: P<Steps> = alt<P<Steps>[]>(paysForEach, handsAway);

/** "The player may put it onto the battlefield", "the player puts it onto the battlefield": the card just revealed or exiled, their own. */
const putsIt: P<Steps> = map(seq(they, alt(map(lit('may put'), () => true), map(word('puts', 'put'), () => false)), lit('it onto the battlefield')), ([, may]): Steps => {
  const move: StepIR = { op: 'move', what: IT, to: 'battlefield', under: 'owner' };
  return may ? [{ op: 'may', who: 'thatPlayer', body: { steps: [move] } }] : [move];
});
/** "The player casts it without paying its mana cost if able": they must, where a spell could be cast so (CR 608.2g, 118.9). */
const castsIt: P<Steps> = map(seq(they, word('casts', 'cast'), lit('it without paying its mana cost if able')), (): Steps => [{ op: 'castNow', what: IT, free: true, by: 'thatPlayer' }]);
const youCastIt: P<Steps> = map(lit('cast it without paying its mana cost if able'), (): Steps => [{ op: 'castNow', what: IT, free: true }]);
export const theirClauses: P<Steps>[] = [putsIt, castsIt, youCastIt];
