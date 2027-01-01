// Two piles, and cards another player chooses among (CR 701.33, 608.2d):
//  - "Reveal the top five cards of your library and separate them into two piles. An opponent chooses one of those piles. Put that pile into your hand and the other into your graveyard."
//  - "Separate all permanents target player controls into two piles. That player sacrifices all permanents in the pile of their choice."
//  - "Reveal the top three cards of your library. An opponent chooses one of them. Put that card into your graveyard and the rest into your hand."
//  - "Search your library for three cards and reveal them. Target opponent chooses one. Put that card into your hand and the rest into your graveyard. Then shuffle."
// (Piles an opponent makes are in aside.ts.)
import type { ObjectFilter, PileFate, PlayerRef, Quantity, Ref, StepIR } from '../../ir.js';
import { filterPhrase, sortFilter } from './filter.js';
import type { P } from './kit.js';
import { alt, lit, map, number, opt, punct, seq, word } from './kit.js';
import { cardOnly, differentNames, found } from './library.js';
import { bareSearch } from './filter.js';
import { objectRef } from './target.js';

type Steps = StepIR[];
const sentence = seq(punct('.'), opt(word('then')), opt(punct(',')));

/** "An opponent": you say which, as it resolves; "target opponent" is a target (compile.ts numbers it). */
const chooser: P<{ steps: Steps; who: PlayerRef }> = alt<P<{ steps: Steps; who: PlayerRef }>[]>(
  map(lit('an opponent'), () => ({ steps: [{ op: 'choosePlayer' as const, from: 'opponent' as const }], who: 'thatPlayer' as const })),
  map(lit('target opponent'), () => ({ steps: [], who: 'targetOpponent' as const })),
);

const topCards: P<Quantity> = map(seq(lit('reveal the top'), alt<P<Quantity>[]>(map(lit('x plus one'), (): Quantity => ({ minus: [{ x: true }, -1] })), map(word('x'), (): Quantity => ({ x: true })), number), lit('cards of your library')), ([, n]) => n);
const reveal = (n: Quantity): StepIR => ({ op: 'look', who: 'you', zone: 'library', n, reveal: true });

/** Where cards go. */
const place: P<PileFate> = alt<P<PileFate>[]>(
  map(lit('into your hand'), () => 'hand' as const),
  map(lit('into your graveyard'), () => 'graveyard' as const),
  map(lit('onto the battlefield'), () => 'battlefield' as const),
);

const madeByYou: P<Steps> = map(
  seq(alt<P<StepIR>[]>(map(topCards, reveal), map(seq(word('exile'), objectRef), ([, what]): StepIR | null => (what.t === 'target' && what.req.filter?.zone === 'graveyard' && what.req.filter.controller === 'you' ? { op: 'exile', what } : null))),
    lit('and separate them into two piles'), sentence, chooser, lit('chooses one of those piles'), sentence, lit('put that pile'), place, lit('and the other'), place),
  ([first, , , foe, , , , one, , other]): Steps | null => (one === other ? null : [first, ...foe.steps, { op: 'piles', maker: 'you', who: foe.who, one, other }]));
/** "Look at the top four cards of your library and separate them into a face-down pile and a face-up pile. An opponent chooses one of the piles ...": what is in the first is a secret of whoever made it. */
const halfHidden: P<Steps> = map(
  seq(lit('look at the top'), number, lit('cards of your library and separate them into a face-down pile and a face-up pile'), sentence, chooser, lit('chooses one of (the|those) piles'), sentence, lit('put that pile'), place, lit('and the other'), place),
  ([, n, , , foe, , , , one, , other]): Steps | null => (one === other ? null : [{ op: 'look', who: 'you', zone: 'library', n }, ...foe.steps, { op: 'piles', maker: 'you', secret: true, who: foe.who, one, other }]));

/** "Two of those cards", "one of them", "a creature card from among them". */
const some: P<{ n: number; filter?: ObjectFilter }> = alt<P<{ n: number; filter?: ObjectFilter }>[]>(
  map(seq(number, lit('of (them|those) '.trim()), opt(word('cards'))), ([n]) => ({ n })),
  map(seq(word('a', 'an'), filterPhrase, lit('from among them')), ([, f]) => { const filter = f.plural ? null : cardOnly(f.f); return filter === null ? null : { n: 1, filter }; }),
  map(word('one'), () => ({ n: 1 })),
);
/** "Put that card into your hand and the rest into your graveyard", "shuffle the chosen cards into your library and put the rest into your hand". */
const goes: P<{ one: PileFate; other: PileFate }> = alt<P<{ one: PileFate; other: PileFate }>[]>(
  map(seq(word('put'), alt(lit('that card'), lit('the chosen cards')), place, lit('and the rest'), place), ([, , one, , other]) => (one === other ? null : { one, other })),
  map(seq(word('shuffle'), alt(lit('that card'), lit('the chosen cards')), lit('into your library and put the rest'), place), ([, , , other]) => ({ one: 'library' as const, other })),
);
const chosenFrom: P<Steps> = map(seq(topCards, sentence, chooser, word('chooses'), some, sentence, goes), ([n, , foe, , pick, , to]): Steps | null =>
  (to.one === 'library' ? null : [reveal(n), ...foe.steps, { op: 'piles', who: foe.who, pick, ...to }]));

/** The cards are shown and stay in the library until it is said where they go; the shuffle is the last instruction (CR 701.23, 701.24). */
const chosenFound: P<Steps> = map(
  seq(lit('search your library for'), found, filterPhrase, opt(differentNames), alt(lit('and reveal them'), lit(', reveal them')), sentence, chooser, word('chooses'), some, sentence, goes, opt(seq(sentence, word('shuffle')))),
  ([, n, f, differ, , , foe, , pick, , to, after]): Steps | null => {
    if (typeof n.n !== 'number' || n.n < 2 || !f.plural || pick.filter !== undefined || pick.n >= n.n || (after === undefined && to.one !== 'library')) return null;
    const { zone, controller, ...filter } = f.f;
    if ((zone !== undefined && zone !== 'library') || controller !== undefined) return null;
    return [{ op: 'search', who: 'you', filter: sortFilter(filter), to: 'library', n: n.n, reveal: true, hold: true, ...(differ !== undefined ? { differentNames: true as const } : {}), ...bareSearch(filter, n.upTo) },
      ...foe.steps, { op: 'piles', who: foe.who, pick, ...to }, { op: 'shuffle', who: 'you' }];
  });

const theirs: P<{ filter: ObjectFilter; players: 'any' | 'opponent' }> = map(seq(lit('separate all'), filterPhrase, alt(map(lit('target player controls'), () => 'any' as const), map(lit('target opponent controls'), () => 'opponent' as const)), lit('into two piles')),
  ([, f, players]) => (!f.plural || (f.f.zone !== undefined && f.f.zone !== 'battlefield') || f.f.controller !== undefined ? null : { filter: f.f, players }));
const things = lit('(permanents|creatures|lands|artifacts)');
const ofTheirs: P<Steps> = map(seq(theirs, sentence, alt<P<PileFate>[]>(
  // ("Of their choice" is dropped before the text is read, sameWords.ts: whoever sacrifices chooses.)
  map(seq(lit('that player sacrifices all'), things, lit('in the pile'), opt(lit('of their choice'))), () => 'sacrifice' as const),
  map(seq(lit('destroy all'), things, lit("in the pile of that player's choice"), sentence, lit("they can't be regenerated")), () => 'destroyForGood' as const),
  map(seq(lit('destroy all'), things, lit("in the pile of that player's choice")), () => 'destroy' as const),
)), ([{ filter, players }, , one]): Steps => {
  const of: Ref = { t: 'each', filter, of: { t: 'target', i: 0, req: { what: 'player', players, min: 1, max: 1, text: players === 'any' ? 'target player' : 'target opponent' } } };
  return [{ op: 'piles', maker: 'you', who: 'thatPlayer', of, one, other: 'stays' }];
});
const ofYourYard: P<Steps> = map(seq(lit('separate all'), filterPhrase, lit('into two piles'), sentence, lit("exile the pile of an opponent's choice and return the other to the battlefield")), ([, f]): Steps | null =>
  (!f.plural || f.f.zone !== 'graveyard' || f.f.controller !== 'you' ? null : [{ op: 'choosePlayer', from: 'opponent' }, { op: 'piles', maker: 'you', who: 'thatPlayer', of: { t: 'each', filter: f.f }, one: 'exile', other: 'battlefield' }]));

export const pilesAcross: P<Steps> = alt(madeByYou, halfHidden, chosenFrom, chosenFound, ofTheirs, ofYourYard);
