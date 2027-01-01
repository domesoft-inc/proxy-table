// Wordings of played cards that stand in no other file: what is turned face down as something, and what follows it.
import type { StepIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lazy, lit, map, many, number, opt, punct, seq, tok, word } from './kit.js';
import { CHOSEN_VALUE } from './chanceWords.js';
import { mostAcross, mostClauses } from './mostPlayed.js';
import { objectRef } from './target.js';
import { subtype } from './vocab.js';

type Steps = StepIR[];

const counterWord: P<string> = tok((tk) => (tk.k === 'pt' ? tk.p + '/' + tk.t : tk.k === 'word' && !['counter', 'counters'].includes(tk.w) && tk.n === undefined ? tk.w : null));
const twoTwo = tok((tk) => (tk.k === 'pt' && tk.p === '2' && tk.t === '2' ? true as const : null));
/** "Turn target creature face down. It's a 2/2 Cyberman artifact creature" (CR 708.2a): what it is for as long as it lies face down. */
const downAs: P<Steps> = map(seq(word('turn'), lazy(() => objectRef), lit('face down'), punct('.'), alt(lit("it's a"), lit("they're")), twoTwo, many(subtype, undefined, 1), opt(word('artifact')), word('creature', 'creatures')),
  ([, what, , , , , kinds, artifact]) => (what.t !== 'target' || what.req.what !== 'object' || (what.req.filter?.zone ?? 'battlefield') !== 'battlefield' ? null
    : [{ op: 'turnFace', what, up: false, as: { types: artifact ? ['artifact'] : [], subtypes: kinds.map((k) => k.subtype) } }]));

/** "Copy any number of target instant spells. You may choose new targets for the copies" (CR 707.10c): one at a time, as the copies go on the stack. */
const copiesMany: P<Steps> = map(seq(word('copy'), opt(lit('each of')), lazy(() => objectRef), punct('.'), lit('you may choose new targets for the copies')), ([, , what]) =>
  (what.t !== 'target' || what.req.what !== 'object' || what.req.filter?.zone !== 'stack' || what.req.max < 2 ? null : [{ op: 'eachOne', what, body: { steps: [{ op: 'copySpell', what: { t: 'it' }, newTargets: true }] } }]));
/** "Reveal the top three cards of your library. An opponent separates those cards into two piles. Put one pile into your hand and the other on the bottom of your library in any order" (CR 701.33). */
const pilesToBottom: P<Steps> = map(seq(lit('reveal the top'), number, lit('cards of your library'), punct('.'), lit('an opponent separates those cards into two piles'), punct('.'), lit('put one pile into your hand and the other on the bottom of your library in any order')),
  ([, n]) => [{ op: 'look', who: 'you', zone: 'library', n, reveal: true }, { op: 'choosePlayer', from: 'opponent' }, { op: 'piles', one: 'hand', other: 'bottom' }]);
/** "Choose a player. That player adds one mana of any color they choose" (CR 106.4): that player says which. */
const playerAdds: P<Steps> = map(seq(lit('choose a player'), punct('.'), lit('that player adds'), number, lit('mana of any color')), ([, , , n]) =>
  [{ op: 'choosePlayer', from: 'any' }, { op: 'addMana', choices: 'anyColor', n, who: 'thatPlayer' }]);
/** "Put up to three lore counters on it" (CR 107.1c): how many is said as it is done. */
const upToCounters: P<Steps> = map(seq(lit('put up to'), number, counterWord, word('counters'), word('on'), lazy(() => objectRef)), ([, max, kind, , , on]) =>
  (on.t !== 'it' && on.t !== 'self' ? null : [{ op: 'chooseValue', of: 'number', min: 0, max }, { op: 'counters', on, kind, n: { bound: CHOSEN_VALUE } }]));
/** "Reveal the top two cards of your library. An opponent chooses one of them. Put that card into your hand and the other into your graveyard" (CR 608.2d): of an opponent you pick. */
const opponentPicks: P<Steps> = map(seq(lit('reveal the top'), number, lit('cards of your library'), punct('.'), alt(lit('an opponent chooses one of them'), lit('an opponent chooses one of those cards')), punct('.'), lit('put that card into your'), word('hand', 'graveyard'), lit('and the'), word('other', 'others', 'rest'), lit('into your'), word('hand', 'graveyard')),
  ([, n, , , , , , one, , , , other]) => (one === other ? null : [{ op: 'look', who: 'you', zone: 'library', n, reveal: true }, { op: 'choosePlayer', from: 'opponent' }, { op: 'piles', who: 'thatPlayer', pick: { n: 1 }, one: one as 'hand', other: other as 'graveyard' }]));
export const nextClauses: P<Steps>[] = [upToCounters, ...mostClauses];
export const nextAcross: P<Steps> = alt(mostAcross, downAs, copiesMany, pilesToBottom, opponentPicks, playerAdds);
