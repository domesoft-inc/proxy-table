// Instructions of a sentence or a few that loyalty abilities and a handful of spells print: many spells cast at once out of a graveyard,
// a hand or exile, cards put down as artifact creatures, a search of every player's library, and what follows creatures tapped for it.
import type { EffectIR, ObjectFilter, Quantity, Ref, StepIR } from '../../ir.js';
import type { P } from './kit.js';
import { SAID_BEFORE } from '../../ir.js';
import { alt, lazy, lit, map, number, opt, punct, seq, tok, word } from './kit.js';
import { filterPhrase, sortFilter } from './filter.js';
import { cardOnly } from './library.js';
import { eitherPay, unlessEither } from './offers.js';
import { theirAcross, theirClauses } from './theirTurn.js';
import { that } from './referents.js';
import { target } from './target.js';

type Steps = StepIR[];
const IT: Ref = { t: 'it' };
const dot = seq(punct('.'), opt(word('then')), opt(punct(',')));
const unpaid = lit('without paying (its|their) mana (cost|costs)');
/** "Instant and/or sorcery cards", "red spells": what a card or spell is, and nothing of where it lies. */
const bare = (f: ObjectFilter): ObjectFilter => { const { zone: _z, controller: _c, ...rest } = f; return sortFilter(rest); };
const only = (f: ObjectFilter): { only?: ObjectFilter } => (Object.keys(bare(f)).length > 0 ? { only: bare(f) } : {});

/** "Cast any number of red instant and/or sorcery cards from your graveyard without paying their mana costs": one after the other (CR 608.2g). */
const castsYard: P<Steps> = map(seq(opt(lit('you may')), lit('cast any number of'), filterPhrase, unpaid), ([, , f]): Steps | null =>
  (!f.plural || f.f.zone !== 'graveyard' || f.f.controller !== 'you' ? null : [{ op: 'castNow', what: { t: 'each', filter: { zone: 'graveyard', controller: 'you' } }, free: true, optional: true, any: true, ...only(f.f) }]));
/** "You may cast up to three spells from among face-up cards your opponents own from exile without paying their mana costs." */
const castsExiled: P<Steps> = map(seq(opt(lit('you may')), lit('cast up to'), number, filterPhrase, lit('from among face-up cards your opponents own from exile'), unpaid), ([, , max, f]): Steps | null =>
  (!f.plural || f.f.zone !== 'stack' || f.f.controller !== undefined ? null : [{ op: 'castNow', what: { t: 'each', filter: { zone: 'exile', faceDown: false, not: { owner: 'you' } } }, free: true, optional: true, any: true, max, ...only(f.f) }]));
/** "Until end of turn, you may cast spells from your hand without paying their mana costs" (CR 118.9, 611.2c). */
const freeHand: P<Steps> = map(seq(lit('until end of turn'), punct(','), lit('you may cast'), filterPhrase, unpaid), ([, , , f]): Steps | null =>
  (!f.plural || f.f.zone !== 'hand' ? null : [{ op: 'playerRule', who: 'you', rule: { k: 'altCostOf', who: 'you', spells: bare(f.f), cost: { parts: [] }, from: ['hand'] }, dur: 'untilEOT' }]));
/** "Put up to two creature cards from graveyards onto the battlefield under your control": of any graveyards. */
const raisesSome: P<Steps> = map(seq(lit('put up to'), number, filterPhrase, lit('onto the battlefield under your control')), ([, n, f]): Steps | null =>
  (!f.plural || f.f.zone !== 'graveyard' || f.f.controller !== undefined ? null : [{ op: 'chooses', who: 'you', filter: sortFilter({ ...f.f, controller: 'any' }), n, upTo: true, any: true }, { op: 'move', what: IT, to: 'battlefield', under: 'you' }]));
/** "Until end of turn, you may look at face-down creatures you don't control any time" (CR 708.5). */
const looksUnder: P<Steps> = map(seq(lit('until end of turn'), punct(','), lit("you may look at face-down creatures you don't control any time")), (): Steps => [{ op: 'playerRule', who: 'you', rule: { k: 'lookAtFaceDown' }, dur: 'untilEOT' }]);
/** "For each player, ~ deals 1 damage to that player unless they pay {B} or {3}": each decides for themselves, before anything happens (CR 101.4). */
const burnsEach: P<Steps> = map(seq(lit('for each'), word('player', 'opponent'), punct(','), lit('~ deals'), number, lit('damage to that player'), unlessEither), ([, who, , , n, , { two }]) =>
  [eitherPay(who === 'player' ? 'eachPlayer' : 'eachOpponent', two, { each: true, otherwise: { steps: [{ op: 'damage', n, to: { t: 'bound', name: 'player' } }] } })]);
const artifactSize: P<{ power: number; toughness: number }> = tok((tk) => (tk.k === 'pt' && /^\d+$/.test(tk.p) && /^\d+$/.test(tk.t) ? { power: Number(tk.p), toughness: Number(tk.t) } : null));
/** "Put any number of cards from your hand onto the battlefield face down. They're 5/5 artifact creatures" (CR 708.2a). */
const putsDown: P<Steps> = map(seq(lit("put any number of cards from your hand onto the battlefield face down"), dot, lit("they're"), artifactSize, lit('artifact creatures')), ([, , , size]): Steps =>
  [{ op: 'chooses', who: 'you', filter: { zone: 'hand' }, n: 99, upTo: true }, { op: 'move', what: IT, to: 'battlefield', under: 'you', faceDown: { types: ['artifact'], subtypes: [], ...size } }]);
/** "For each player, search that player's library for a nonland card and exile it, then that player shuffles. You may cast those cards without paying their mana costs" (CR 608.2g, 701.23). */
const oneOfEach: P<Steps> = map(seq(lit("for each player , search that player's library for"), word('a', 'an'), filterPhrase, lit('and exile it'), punct(','), lit('then that player shuffles'), dot, lit('you may cast those cards'), unpaid), ([, , f]): Steps | null => {
  const filter = f.plural ? null : cardOnly(f.f);
  return filter === null ? null : [{ op: 'eachDoes', who: 'eachPlayer', body: { steps: [{ op: 'searchTheirs', who: 'thatPlayer', filter, n: 1, to: 'exile' }] } },
    { op: 'castNow', what: { t: 'result', of: 'exiled' }, free: true, optional: true, any: true }];
});
/** "Search your graveyard and library for any number of red instant and/or sorcery cards, exile them, then shuffle. You may cast them this turn." */
const gathers: P<Steps> = map(seq(lit('search your (graveyard|library) and (library|graveyard) for any number of'), filterPhrase, punct(','), lit('exile them , then shuffle'), dot, lit('you may cast them this turn')), ([, f]): Steps | null => {
  const filter = f.plural ? cardOnly(f.f) : null;
  return filter === null ? null : [{ op: 'search', who: 'you', filter, to: 'exile', n: 0, anyNumber: true, zones: ['graveyard', 'library'] }, { op: 'mayCast', what: IT, dur: 'untilEOT' }];
});
/** "Each creature target opponent controls phases out. Until the end of your next turn, they can't phase in" (CR 702.26). */
const phasedLong: P<Steps> = map(seq(word('each'), filterPhrase, lit('phases out'), dot, lit("until the end of your next turn , they can't phase in")), ([, f]): Steps | null =>
  (f.plural || (f.f.zone ?? 'battlefield') !== 'battlefield' ? null : [{ op: 'phaseOut', what: { t: 'each', filter: f.f }, until: 'endOfYourNextTurn' }]));
const phasedTheirs: P<Steps> = map(seq(word('each'), filterPhrase, lit('target opponent controls phases out'), dot, lit("until the end of your next turn , they can't phase in")), ([, f]): Steps | null =>
  (f.plural || (f.f.zone ?? 'battlefield') !== 'battlefield' || f.f.controller !== undefined ? null
    : [{ op: 'phaseOut', what: { t: 'each', filter: f.f, of: { t: 'target', i: 0, req: { what: 'player', players: 'opponent', min: 1, max: 1, text: 'target opponent' } } }, until: 'endOfYourNextTurn' }]));

const TAPPED: Quantity = { bound: 'amount' };
/** "Tap any number of untapped creatures you control. When you do, shuffle target nonland permanent an opponent controls with mana value X or less into its owner's library, where X is the number of creatures tapped this way" (CR 603.12). */
const tapsToShuffle: P<Steps> = map(seq(lit('tap any number of untapped creatures you control'), dot, lit('when you do , shuffle'), lazy(() => target), lit("into its owner's library , where X is the number of creatures tapped this way")), ([, , , what]): Steps | null => {
  const { manaValueX, ...filter } = what.t === 'target' && what.req.what === 'object' ? what.req.filter ?? {} : {} as ObjectFilter;
  return what.t !== 'target' || manaValueX !== '<=' ? null : [{ op: 'may', who: 'you', body: { steps: [{ op: 'chooses', who: 'you', filter: { types: ['creature'], tapped: false }, n: 99, upTo: true }, { op: 'tap', what: IT }] },
    whenYouDo: { steps: [{ op: 'shuffleInto', what: { ...what, req: { ...what.req, filter: sortFilter({ ...filter, manaValueVs: { cmp: '<=', n: TAPPED } }) } } }] }, tally: 'tapped' }];
});

const sameOne = (r: Ref): Ref | null => (r.t === 'target' && r.req.max === 1 ? { ...r, i: SAID_BEFORE } : null);
/** "Tap target creature you control and target creature of an opponent's choice they control. Those creatures fight each other" (CR 701.14). */
const tapsAndFight: P<Steps> = map(seq(word('tap'), target, word('and'), target, dot, lit('those creatures fight each other')), ([, a, , b]): Steps | null => {
  const [x, y] = [sameOne(a), sameOne(b)];
  return x === null || y === null ? null : [{ op: 'tap', what: a }, { op: 'tap', what: b }, { op: 'fight', a: x, b: y }];
});

/** "~'s controller sacrifices it, then draws two cards": whoever that is, not who activated the ability (CR 109.5, 701.21a). */
const itsControllerGivesUp: P<Steps> = map(seq(lit("~ 's controller sacrifices it"), opt(punct(',')), word('and', 'then'), word('draws'), alt(map(lit('a card'), () => 1), map(seq(number, word('cards')), ([n]) => n))), ([, , , , n]): Steps =>
  [{ op: 'sacrifice', what: { t: 'self' }, byController: true }, { op: 'draw', who: 'controllerOfIt', n }]);
/** "The exiled card's owner may cast that card without paying its mana cost" (CR 607.2a, 608.2g). */
const ownerCasts: P<Steps> = map(seq(lit("the exiled card's owner may cast"), alt(lit('that card'), word('it')), unpaid), (): Steps => [{ op: 'castNow', what: { t: 'linked', key: 'exiled' }, free: true, optional: true, by: 'ownersOfExiled' }]);
/** "Return target Aura card from your graveyard to the battlefield attached to a creature you control": the creature is chosen as this is carried out, no target (CR 303.4f, 608.2d). */
const comesAttached: P<Steps> = map(seq(word('return', 'put'), target, alt(lit('to the battlefield'), lit('onto the battlefield')), opt(lit('under your control')), lit('attached to a creature you control')), ([, what, , mine]): Steps | null => {
  const f = what.t === 'target' && what.req.what === 'object' && what.req.max === 1 ? what.req.filter : undefined;
  if (f?.zone !== 'graveyard' || (mine === undefined && f.controller !== 'you' && f.owner !== 'you')) return null;
  return [{ op: 'aim', what }, { op: 'chooses', who: 'you', filter: { types: ['creature'], controller: 'you' }, n: 1, any: true }, { op: 'move', what: { ...what, i: SAID_BEFORE } as Ref, to: 'battlefield', ...(mine ? { under: 'you' as const } : {}), attachTo: IT }];
});
const comesOffIt: EffectIR = { steps: [{ op: 'unattach', from: IT, itself: true }] };
/** "Unattach enchanted Equipment", "unattach it" (CR 701.3d). */
const comesOff: P<Steps> = map(seq(word('unattach'), alt(map(lit('enchanted equipment'), (): Ref => ({ t: 'enchanted' })), map(alt(word('it'), lit('that equipment')), (): Ref => IT))), ([, from]): Steps => [{ op: 'unattach', from, itself: true }]);

/** "You may attach an Equipment you control to that creature. If you do, unattach it at the beginning of the next end step." */
const lentWith: P<Steps> = map(seq(lit('you may attach an equipment you control to that creature'), dot, lit('if you do , unattach it at the beginning of the next end step')), (): Steps => [{ op: 'may', who: 'you',
  body: { steps: [{ op: 'attach', what: { t: 'each', filter: { subtypes: ['Equipment'], controller: 'you' } }, to: that('creature'), pick: 'what', thenWhat: true }] },
  ifYouDo: { steps: [{ op: 'delayed', when: { ev: 'step', step: 'end', whose: 'each' }, body: comesOffIt }] } }]);

/** "Turn the exiled card face up. If it's a creature card, put it onto the battlefield under your control" (CR 406.3, 607.2a). */
const turnsUp: P<Steps> = map(seq(lit('turn the exiled card face up'), dot, lit("if it's"), word('a', 'an'), filterPhrase, punct(','), lit('put it onto the battlefield under your control')), ([, , , , f]): Steps | null => {
  const filter = f.plural ? null : cardOnly(f.f);
  return filter === null ? null : [{ op: 'revealCards', what: { t: 'linked', key: 'exiled' }, up: true }, { op: 'move', what: { t: 'linked', key: 'exiled', only: filter }, to: 'battlefield', under: 'you' }];
});
/** "Cast any number of cards exiled with ~ without paying their mana costs": one after the other (CR 607.2a, 608.2g). */
const castsLinked: P<Steps> = map(seq(opt(lit('you may')), lit('cast any number of'), alt(lit('cards exiled with ~'), lit('spells from among cards exiled with ~')), unpaid), (): Steps =>
  [{ op: 'castNow', what: { t: 'linked', key: 'exiled', all: true }, free: true, optional: true, any: true }]);

/** Those that run over a full stop (effect.ts acrossSentences). */
export const loyalAcross: P<Steps> = alt<P<Steps>[]>(putsDown, oneOfEach, gathers, phasedTheirs, phasedLong, tapsToShuffle, tapsAndFight, lentWith, turnsUp, theirAcross);
/** Single instructions. */
export const loyalClauses: P<Steps>[] = [castsYard, castsExiled, freeHand, raisesSome, itsControllerGivesUp, ownerCasts, comesAttached, comesOff, castsLinked, looksUnder, burnsEach, ...theirClauses];
