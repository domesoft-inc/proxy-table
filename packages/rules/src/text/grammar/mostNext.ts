// Wordings of the most played cards that stand in no other file, each read in general, after mostPlayed.ts and playedNext.ts.
import type { PileFate, StepIR } from '../../ir.js';
import { filterPhrase, sortFilter } from './filter.js';
import type { P } from './kit.js';
import { alt, lazy, lit, map, number, opt, punct, seq, word } from './kit.js';
import { HELD } from './mostPlayed.js';
import { target } from './target.js';

type Steps = StepIR[];
const IT = { t: 'it' as const };
const dot = punct('.');
const comma = opt(punct(','));

const into: P<PileFate> = map(seq(word('into'), word('your'), word('hand', 'graveyard')), ([, , w]) => w as PileFate);
/** "Choose an opponent. They look at the top four cards of your library and separate them into a face-down pile and a face-up pile. Put one pile into your hand and the other into your graveyard" (CR 701.33). */
const theyPile: P<Steps> = map(seq(alt(seq(lit('choose an opponent'), dot, lit('they look')), lit('an opponent looks')), lit('at the top'), number, lit('cards of your library and'), word('separate', 'separates'),
  lit('them into a face-down pile and a face-up pile'), dot, lit('put one pile'), into, lit('and the other'), into), ([, , n, , , , , , one, , other]): Steps | null =>
  (one === other ? null : [{ op: 'choosePlayer', from: 'opponent' }, { op: 'look', who: 'you', zone: 'library', n, by: 'thatPlayer' }, { op: 'piles', secret: true, one, other }]));

/** "Each player exiles all but the bottom six cards of their library face down": nobody may look at them (CR 406.3). */
const allButBottom: P<Steps> = map(seq(alt(map(lit('each player exiles'), () => 'eachPlayer' as const), map(lit('each opponent exiles'), () => 'eachOpponent' as const)), lit('all but the bottom'),
  alt(map(word('card'), () => 1), map(seq(number, word('cards')), ([n]) => n)), lit('of their library'), opt(lit('face down'))), ([who, , n, , down]): Steps =>
  [{ op: 'eachDoes', who, body: { steps: [{ op: 'exile', what: { t: 'top', who: 'thatPlayer', n: { minus: [{ cards: 'library', of: 'thatPlayer' }, n] } }, ...(down ? { faceDown: true as const } : {}) }] } }]);

/** "The owner of target creature shuffles it into their library. Then that player discovers X, where X is its mana value" (CR 701.57a): what it was as it left (CR 608.2h). */
const ownerDiscovers: P<Steps> = map(seq(lit('the owner of'), lazy(() => target), lit('shuffles it into their library'), dot, opt(word('then')), lit('that player discovers'),
  alt(map(seq(word('x'), comma, lit('where x is its mana value')), () => 'mv' as const), number)), ([, what, , , , , n]): Steps | null =>
  (what.t !== 'target' || what.req.what !== 'object' || what.req.max !== 1 || (what.req.filter?.zone ?? 'battlefield') !== 'battlefield' ? null : [{ op: 'aim', what }, { op: 'eachDoes', who: 'ownerOfIt', body: { steps: [
    { op: 'hold', what: IT }, { op: 'shuffleInto', what: IT }, { op: 'discover', n: n === 'mv' ? { stat: 'manaValue', of: { t: 'bound', name: HELD } } : n, who: 'thatPlayer' }] } }]));

/** "Exile the bottom card of each opponent's library face down. For as long as those cards remain exiled, you may look at them, you may cast permanent spells from among them, and you may spend mana as though ..." (CR 406.3, 609.4b). */
const bottomsToCast: P<Steps> = map(seq(lit("exile the bottom card of each opponent's library face down"), dot, lit('for as long as those cards remain exiled'), comma, lit('you may look at them'), comma, lit('you may cast'), filterPhrase,
  lit('from among them'), comma, lit('and you may spend mana as though it were mana of any color to cast those spells')), ([, , , , , , , f]): Steps | null =>
  (f.f.zone !== undefined && f.f.zone !== 'stack' ? null : [{ op: 'impulse', who: 'you', n: 1, of: { t: 'player', p: 'eachOpponent' }, end: 'bottom', dur: 'permanent', faceDown: true, castOnly: true, anyMana: 'color',
    only: sortFilter((({ zone: _z, ...rest }) => rest)(f.f)) }]));

/** "They exile the top card of their library. They may play it this turn": the player spoken of, with their own cards. */
const theirTop = alt(map(lit('the top card'), () => 1), map(seq(lit('the top'), number, word('cards')), ([, n]) => n));
const theyMay = seq(lit('they may play'), alt(word('it', 'them'), lit('that card'), lit('those cards')), lit('this turn'));
const they = alt(word('they'), lit('that player'));
const impulseOfTheirs = (n: number): StepIR => ({ op: 'impulse', who: 'thatPlayer', n, dur: 'untilEOT' });
const theyPlay: P<Steps> = map(seq(they, word('exile', 'exiles'), theirTop, lit('of their library'), dot, theyMay), ([, , n]): Steps => [impulseOfTheirs(n)]);
/** "The next time they would draw a card this turn, instead they exile the top card of their library. They may play it this turn" (CR 614.1a, 614.11): one draw of that player's. */
const nextDrawn: P<Steps> = map(seq(lit('the next time'), they, lit('would draw a card this turn'), comma, opt(word('instead')), they, word('exile', 'exiles'), theirTop, lit('of their library'), opt(word('instead')), dot, theyMay), ([, , , , a, , , n, , b]): Steps | null =>
  ((a === undefined) === (b === undefined) ? null : [{ op: 'replace', rep: { event: 'draw', match: { drawer: 'thatPlayer' }, apply: { k: 'instead', effect: { steps: [impulseOfTheirs(n)] } } }, dur: 'untilEOT', once: true }]));

export const nextMost: P<Steps> = alt<P<Steps>[]>(theyPile, allButBottom, ownerDiscovers, bottomsToCast, theyPlay, nextDrawn);
