// "The owner of target permanent shuffles it into their library, then reveals the top card of
// their library. If it's a permanent card, they put it onto the battlefield." (CR 701.24, 701.20):
//  - the first clause, alone or going on with ", then reveals the top card of their library"
//    (that owner reveals: PlayerRef ownerOfIt);
//  - "they put it onto the battlefield" of a card a player revealed from their own library: it
//    enters under its owner's control, who is that player.
import type { StepIR } from '../../ir.js';
import { SAME_AIM } from '../../ir.js';
import { alt, lit, map, number, opt, punct, seq, word, type P } from './kit.js';
import { target } from './target.js';

type Steps = StepIR[];

const into: P<Steps> = map(
  seq(lit('the owner of'), target, word('shuffles'), word('it'), lit('into their library'),
    opt(seq(opt(punct(',')), opt(word('then')), word('reveals'), lit('the top card of their library')))),
  ([, what, , , , reveals]): Steps | null => {
    // One permanent: "it".
    if (what.t !== 'target' || what.req.max !== 1 || what.req.what !== 'object') return null;
    return [{ op: 'shuffleInto', what }, ...(reveals ? [{ op: 'look' as const, who: 'ownerOfIt' as const, zone: 'library' as const, n: 1, reveal: true as const }] : [])];
  });

/** "The owner of up to one target creature draws two cards, then shuffles that creature into their library." */
const drawsFirst: P<Steps> = map(
  seq(lit('the owner of'), target, word('draws'), alt(map(lit('a card'), () => 1), map(seq(number, word('cards')), ([n]) => n)), punct(','), word('then'), lit('shuffles that (creature|permanent) into their library')),
  ([, what, , n]): Steps | null => (what.t !== 'target' || what.req.max !== 1 || what.req.what !== 'object' ? null
    : [{ op: 'aim', what }, { op: 'draw', who: 'ownerOfIt', n }, { op: 'shuffleInto', what: { ...what, i: SAME_AIM } }]));

const revealedTheirs = lit('reveals the top card of their library');
const theyPutWords: P<Steps> = map(seq(word('they'), word('put'), word('it'), lit('onto the battlefield'), opt(word('tapped'))),
  ([, , , , tapped]): Steps => [{ op: 'move', what: { t: 'it' }, to: 'battlefield', under: 'owner', ...(tapped ? { tapped: true as const } : {}) }]);
/** Only after a player revealed the top card of their own library earlier in the effect: "they" own "it". */
const theyPut: P<Steps> = (t, i, c) => {
  for (let j = 0; j < i; j++) if (revealedTheirs(t, j, c)) return theyPutWords(t, i, c);
  return null;
};

/** "The owner of target permanent puts it on their choice of the top or bottom of their library", "target creature's owner puts it on the top or bottom of their library", "... into their library second from the top or on the bottom" (CR 401.4). */
const tucks: P<Steps> = map(
  seq(alt(map(seq(lit('the owner of'), target), ([, r]) => r), map(seq(target, lit("'s owner")), ([r]) => r)), alt(
    map(seq(lit('puts it on'), opt(lit('their choice of')), lit('the top or bottom of their library')), () => ({})),
    map(lit('puts it into their library second from the top or on the bottom'), () => ({ second: true as const })))),
  ([what, where]): Steps | null => (what.t !== 'target' || what.req.max !== 1 || what.req.what !== 'object' ? null : [{ op: 'ownerTucks', what, ...where }]));

/** "Its owner shuffles it into their library", of what the sentence is about (CR 701.24). */
const ownIn: P<Steps> = alt(map(lit('its owner shuffles it into their library'), (): Steps => [{ op: 'shuffleInto', what: { t: 'it' } }]),
  // "~'s owner shuffles him into their library".
  map(seq(lit('~'), word("'s"), lit('owner shuffles'), alt(lit('~'), word('it', 'him', 'her', 'them')), lit('into their library')), (): Steps => [{ op: 'shuffleInto', what: { t: 'self' } }]));

export const shuffleIntoClauses: P<Steps>[] = [alt(tucks, ownIn, into, drawsFirst, theyPut)];
