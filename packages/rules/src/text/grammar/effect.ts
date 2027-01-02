// Effect clauses: what a spell or ability does (CR 608.2c, 701). A sentence is a chain of
// clauses joined by ", then", "and", "," and the full stop; effectBody reads a whole effect and
// keeps every part it cannot read as a manual step with its words verbatim (docs section 3.1).
import { allButOne, becomesNamed, chosenBecome, copiesAll, phasedCounters } from './laterPlayed.js';
import { afterTheirCounters, blighted, copyGains, exchangeAnd, lifeForSpell, receivedIt, withTheirCounters } from './mostPlayed.js';
import { chosenNamesakes, offEachOf, sacrificesAndAttaches } from './mostNext.js';
import { lifeBecomes } from './lifeBecomes.js';
import { clone } from '../../clone.js';
import type { AbilityIR, ConditionIR, CostIR, Duration, ObjectFilter, PlayerRef, Quantity, Ref, EffectIR, ResultOf, StepIR, TriggerIR, TargetReq } from '../../ir.js';
import { keywordAbility, SAID_BEFORE, SAME_PLAYERS } from '../../ir.js';
import type { Token } from '../lexer.js';
import { lex, sliceText } from '../lexer.js';
import type { P, ParseCtx } from './kit.js';
import { many, ahead, alt, end, lazy, lit, longest, map, not, number, opt, punct, remembered, seq, tok, whole, word } from './kit.js';
import { landPermission, loyaltyTwiceNow, nextTurnBan, playerSteps } from './playerRules.js';
import { counterKind, forEachCounter } from './counterWords.js';
import { delayedThisTurn, nextCastThisTurn, watchedFor, watchedThisTurn } from './triggerEvents.js';
import { counted, saidOfPlayer } from './otherPlayers.js';
import { condition, effectCondition, effectIf, unless, ordinal } from './condition.js';
import { behold } from './behold.js';
import { commanderBack, commanderIn, commandersIn, goadedWhile, selfFromCommand } from './commandZone.js';
import { actionClauses } from './keywordDeeds.js';
import type { CostSymbol } from '@proxytable/shared';
import { cost, manaRun, manaSymbol } from './cost.js';
import { chosenKindMore, counterMoves } from './counterMoves.js';
import { excessSentence, spillsOver } from './excess.js';
import { cantRegenerate, neverRegenerated } from './noRegeneration.js';
import { lastingLonger, saidOfThisTurn, untilNextLead } from './untilNextTurn.js';
import { durationFirst } from './durationFirst.js';
import { forEachDo, forEachFirst, ofEachOne } from './forEachFirst.js';
import { targetsIn } from './saidBefore.js';
import { duration } from './duration.js';
import { sortFilter, filterPhrase } from './filter.js';
import type { KeywordRead } from './keyword.js';
import { keywordItems } from './keyword.js';
import { addChosenMana, addMana, restriction } from './mana.js';
import { LATER } from './filterMore.js';
import { untils } from './untils.js';
import { searchMore, searchMoreAcross } from './searchMore.js';
import { searchTheirs } from './searchTheirs.js';
import { andUncounterable, whenManaSpent } from './manaSpentOn.js';
import { player } from './player.js';
import { halfOfTheirs } from './halves.js';
import { playerCounters } from './playerCounters.js';
import { amount, count, energySymbol, equalTo, forEach, quantityPhrase, thatMany, whereX, withForEach, ptChange } from './quantity.js';
import { ANY_NUMBER, damageRecipient, eachRef, itRef, objectRef, severalTargets, target, withAttached, withExtreme, phraseText } from './target.js';
import { carriedSubject, discardsHand, given, playerSacrifices, search, shuffle, goesOn, takenForYou } from './thirdPerson.js';
import { amountOfTheirOwn, ofTheirOwn, xOfTheirOwn, inTurn, TOLD } from './inTurn.js';
import { otherMay, toldTo } from './otherMay.js';
import { shuffleIntoClauses } from './shuffleInto.js';
import { becomeCopyClauses, copyIfFound, foundOne } from './becomeCopy.js';
import { amass, choiceOfToken, severalTokens, eitherToken, empowerJace, madeAura, poolToken, saidName, tokenPhrase } from './token.js';
import { ifYouDid, joinTokenFollowers, tokenHaving } from './namedTokens.js';
import { zoneMoves } from './zoneMove.js';
import { tailClauses } from './tailConditions.js';
import { moreClauses } from './others.js';
import { fewAcross, tailFew } from './tailFew.js';
import { paidAcross, tailLast } from './tailLast.js';
import { moreAcross, tailMore, whenSourceGoes } from './tailMore.js';
import { wholeAcross } from './tailWhole.js';
import { wholeClauses, wholeMore } from './tailWholeMore.js';
import { oneOfSeveral, oneOfTwo, drawnOnes, inTurnsPut, windsUp, tailSpells } from './tailSpells.js';
import { controlClauses } from './control.js';
import { gainsByItsCost, gainsInYard, nextAffinity, nextSpellHas } from './givenKeywords.js';
import { castClauses, castPermission, castsAcross, gainsFlashback, ifYardExile, ownGraveyardCard } from './casts.js';
import { subjectClauses, theyBecomeAcross } from './subjects.js';
import { friendOrFoe } from './friendOrFoe.js';
import { nameClauses, wholeNames } from './tailWholeNames.js';
import { sumClauses, wholeSums } from './tailWholeSums.js';
import { wholeSweep } from './effectSweep.js';
import { loyalAcross, loyalClauses } from './tailLoyal.js';
import { oneOfExiled } from './oneOfExiled.js';
import { choiceSpares } from './choiceSpares.js';
import { secretClauses, secretFirst } from './secretly.js';
import { lastAcross, lastClauses, unlessWorth } from './playedLast.js';
import { combatLater, eachBack, eachCombatThisTurn, playedClauses, watchedEver } from './playedMore.js';
import { eachNames, eachPlayerClauses, exileSacrificeReturn, keepsOfEachKind, toldBefore } from './eachPlayer.js';
import { preventChosen, preventNext, preventThen, redirectNext, shieldGives, shieldTrigger, whatFollows, whenPrevented, whenRegenerated, regeneratedTrigger } from './shields.js';
import { afterGroupPay, forEachWhoDoes, forEachWhoDoesnt, unlessBurned, firstDecides, groupOffer, happensOnce, ifAnyoneDoes, ifNoOneDoes, unlessTogether } from './payments.js';
import { combatClause, combatSentences, noPrevention, noPreventionIf, unpreventable } from './combatRules.js';
import { conditionThisWay, groupThisWay, whenDamagedDies, forEachThisWay, cardsOfTargets, lifeOfTargets, movesThisWay, targetPlayers } from './thisWay.js';
import { foldInstead } from './instead.js';
import type { ActivationRead } from './activateOnly.js';
import { activateOnly, anyoneMay, noMoreThan, whoAndWhen } from './activateOnly.js';
import { comesBackLater, comesBackThen, exiledOne, laterClauses, laterDelayedWhen, untilEotWhenever, untilNextTurnWhenever, untilNextWhenever } from './laterTimes.js';
import { chanceClauses, chanceSentences, rollTable } from './chance.js';
import { cumulativeDone } from './cumulative.js';
import { keywordActions } from './keywordsMore.js';
import { digOf, digs, sinkOf } from './digs.js';
import { changesAimed, changesTarget } from './changeTarget.js';
import { outsideOffer, outsideOrExiled, outsideTold } from './outside.js';
import { afterEither, calledOff, deed, eitherPay, mayEither, offerActions, unlessEither } from './offers.js';
import { reselects, reselectsEach, saidOfThatPlayer, sameIncubated, temptingClauses } from './tempting.js';
import { alsoDeals, spellDeals } from './alsoDeals.js';
import { endsInWideSearch, foundThenCast, foundThenPut, libraryAcross, libraryClauses, maySacrificeSome, orHalves, shuffleIfSearched, topOrElse } from './library.js';
import { handsOut, becomeAcross, becomeClauses, underLeadingDuration } from './become.js';
import { turnClauses, turnSentences } from './turns.js';
import { designationClauses } from './designations.js';
import { asideAcross, exilesTop, castThisWay, whenTurnedUp } from './aside.js';
import { suspendClauses, suspendSentences } from './suspend.js';
import { dealtThisWay, replacementClauses } from './replacement.js';
import { choosesNewTargets, copiesAcross, copyAimed, copyClauses, copyOrElse, foldCopies } from './copies.js';
import { doorWork } from './doors.js';
import { chosenAmong, chosenHowMany } from './library.js';
import { how } from './zoneMove.js';
import { linkClauses } from './linked.js';
import { eachWhoseClauses } from './eachWhose.js';
import { ownWords } from '../settleCast.js';
import { voteClauses } from './voting.js';
import { exiledPlay, playUntilNext } from './exiledPlay.js';
import { auraToToken, raceExile } from './raceExile.js';
import { ifYouLostLife, paidInCards } from './paidInCards.js';
import { clashes, oddOrEven, processOf, repeats } from './clash.js';
import { sharedKeywords } from './sharedKeywords.js';
import { withNames } from './named.js';

type Steps = StepIR[];
const one = (s: StepIR): Steps => [s];

const who: P<PlayerRef> = player;
const cards = word('card', 'cards');
const subjectOr = (p: PlayerRef | undefined): PlayerRef => p ?? 'you';

/** A quantity after the amount: "for each ..." multiplies a plain 1. */
const amountEach: P<Quantity> = map(seq(alt(amount, thatMany), opt(forEach)), ([n, each]) => withForEach(n, each));
const eachAfter = (n: Quantity, each: Quantity): Quantity | null => withForEach(n, each);

const draw: P<Steps> = alt(
  // "Draw three cards, then discard one of them", "draw a card and reveal it. If it isn't a land card, discard it" (CR 608.2c, 701.9).
  map(seq(opt(lit('you')), word('draw'), number, word('cards'), punct(','), lit('then discard one of them')), ([, , n]): Steps => [{ op: 'draw', who: 'you', n, note: true }, { op: 'chooses', who: 'you', filter: {}, n: 1, among: true }, { op: 'discard', who: 'you', n: 1, what: { t: 'it' } }]),
  map(seq(opt(lit('you')), lit('draw a card and reveal it')), (): Steps => [{ op: 'draw', who: 'you', n: 1, note: true }, { op: 'revealCards', what: { t: 'it' } }]),
  map(lit('discard it'), (): Steps => one({ op: 'discard', who: 'you', n: 1, what: { t: 'it' } })),
  // "Target player draws X cards plus an additional card for each time they've cast a commander from the command zone this game" (CR 903.8).
  map(seq(opt(who), word('draw', 'draws'), count, cards, lit('plus an additional card for each time'), alt(map(lit("they've"), () => 'targetPlayer' as const), map(lit("you've"), () => 'you' as const)), lit('cast a commander from the command zone this game')), ([p, , n, , , of]) =>
    ((p ?? 'you') !== of ? null : one({ op: 'draw', who: subjectOr(p), n: { minus: [n, { times: -1, of: { commanderCasts: of } }] } }))),
  // ("draw an additional card" in an ability that answers a draw is a card like any other, CR 121.1.)
  map(seq(opt(who), word('draw', 'draws'), count, opt(word('additional')), cards, opt(forEach)), ([p, , n, , , each]) => {
    const q = withForEach(n, each);
    return q === null ? null : one({ op: 'draw', who: subjectOr(p), n: q });
  }),
  // "Its controller may draw up to two cards" (CR 608.2d); your own "you may draw up to two" the same.
  map(seq(opt(who), word('may'), word('draw'), lit('up to'), number, cards), ([p, , , , n]) => one({ op: 'draw', who: subjectOr(p), n, upTo: true })),
  map(seq(opt(who), word('discard', 'discards'), opt(lit('a number of')), cards, equalTo), ([p, , , , q]) => one({ op: 'discard', who: subjectOr(p), n: q })),
  map(seq(opt(who), word('draw', 'draws'), cards, equalTo), ([p, , , q]) => one({ op: 'draw', who: subjectOr(p), n: q })),
  // "draw that many cards plus one".
  map(seq(opt(who), word('draw', 'draws'), thatMany, cards, word('plus'), number), ([p, , n, , , k]) => one({ op: 'draw', who: subjectOr(p), n: { minus: [n, 0 - k] } })),
  map(seq(opt(who), word('draw', 'draws'), thatMany, cards, word('minus'), number), ([p, , n, , , k]) => one({ op: 'draw', who: subjectOr(p), n: { minus: [n, k] } })),
  // Several players: each says how many (CR 121.1).
  map(seq(who, word('draws'), lit('up to'), count, word('card', 'cards')), ([p, , , n]) => one({ op: 'draw', who: p, n, upTo: true })),
  map(seq(opt(who), word('mill', 'mills'), cards, equalTo), ([p, , , q]) => one({ op: 'mill', who: subjectOr(p), n: q })),
  map(lit('you and another target player each draw a card'), () => [{ op: 'draw', who: 'you', n: 1 }, { op: 'draw', who: 'targetPlayer', n: 1, whoRef: { t: 'target', i: 0, req: { what: 'player', players: 'opponent', min: 1, max: 1, text: 'another target player' } } }] as Steps),
  // "draw that many cards": the number the trigger, or the instruction before, carried.
  map(seq(opt(who), word('draw', 'draws'), thatMany, cards), ([p, , n]) => one({ op: 'draw', who: subjectOr(p), n })),
);

const simplePlayerCards = (verb: string[], op: 'discard' | 'mill'): P<Steps> => alt(
  // "each player discards a card unless they control a Plains" (CR 608.2c).
  ...(op === 'discard' ? [map(seq(who, word(...verb), count, cards, lit('unless they control'), word('a', 'an'), filterPhrase), ([p, , n, , , , f]) =>
    (p === 'you' || f.f.controller !== undefined || (f.f.zone !== undefined && f.f.zone !== 'battlefield') ? null : one({ op: 'discard' as const, who: p, n, unlessControls: f.f })))] : []),
  // "mill a card for each past vote": before the shorter reading.
  ...(op === 'mill' ? [map(seq(opt(who), word(...verb), count, cards, forEach), ([p, , n, , each]) => { const q = withForEach(n, each); return q === null ? null : one({ op, who: subjectOr(p), n: q }); })] : []),
  // "discards a card for each poison counter they have".
  map(seq(opt(who), word(...verb), count, cards, forEach), ([p, , n, , each]) => (n !== 1 ? null : one({ op, who: subjectOr(p), n: each }))),
  map(seq(opt(who), word(...verb), alt(count, thatMany), cards), ([p, , n]) => one({ op, who: subjectOr(p), n })),
  ...(op === 'mill' ? [map(seq(opt(who), word(...verb), word('double'), count, cards), ([p, , , n]) => one({ op: 'mill' as const, who: subjectOr(p), n: { times: 2, of: n } }))] : []),
  // "discard your hand": every card in it.
  ...(op === 'discard' ? [
    map(seq(opt(word('you')), word('discard'), lit('your hand')), () => one({ op, who: 'you', n: { cards: 'hand', of: 'you' } })),
    discardsHand,
    // "Discard one or more land cards."
    map(seq(opt(who), word(...verb), lit('one or more'), alt(map(word('cards'), () => undefined), map(filterPhrase, (f) => {
      const { zone, ...filter } = f.f;
      return !f.plural || (zone !== undefined && zone !== 'hand') || filter.controller !== undefined || Object.keys(filter).length === 0 ? null : filter;
    }))), ([p, , , filter]) => one({ op, who: subjectOr(p), n: ANY_NUMBER, upTo: true as const, some: true as const, ...(filter ? { filter } : {}) })),
    // "discard up to two cards", "discard any number of cards" (CR 608.2d).
    map(seq(opt(who), word(...verb), alt(map(seq(lit('up to'), number), ([, n]) => n), map(lit('any number of'), () => ANY_NUMBER)), word('cards')), ([p, , n]) => one({ op, who: subjectOr(p), n, upTo: true as const })),
    // "discard a black card", "discards two land cards": only cards that fit (CR 701.9).
    map(seq(opt(who), word(...verb), count, filterPhrase), ([p, , n, f]) => {
      const { zone, ...filter } = f.f;
      if ((zone !== undefined && zone !== 'hand') || filter.controller !== undefined || Object.keys(filter).length === 0) return null;
      return one({ op, who: subjectOr(p), n, filter });
    }),
  ] : []),
);

/** "discard a card unless you waterbend {2}" (CR 701.67, 118.12a). */
const discardUnlessBend: P<Steps> = map(seq(word('discard'), count, word('card', 'cards'), lit('unless you'), cost), ([, n, , , c]) =>
  (c.waterbend ? one({ op: 'pay', who: 'you', cost: c, otherwise: { steps: [{ op: 'discard', who: 'you', n }] } }) : null));

const scry: P<Steps> = map(seq(opt(who), word('scry', 'scries', 'surveil', 'surveils'), amount), ([p, w, n]) =>
  one({ op: w.startsWith('scr') ? 'scry' : 'surveil', who: subjectOr(p), n }));

const life = (verbs: string[], op: 'gainLife' | 'loseLife'): P<Steps> => longest(
  map(seq(opt(who), word(...verbs), amountEach, word('life')), ([p, , n]) => one({ op, who: subjectOr(p), n })),
  map(seq(opt(who), word(...verbs), word('life'), equalTo), ([p, , , n]) => one({ op, who: subjectOr(p), n })),
  // "You gain life and draw cards equal to its power", "draw cards and lose life equal to ...": one amount for both.
  map(seq(opt(lit('you')), word(...verbs), lit('life and draw cards'), equalTo), ([, , , n]): Steps => [{ op, who: 'you', n }, { op: 'draw', who: 'you', n }]),
  map(seq(opt(lit('you')), lit('draw cards and'), word(...verbs), word('life'), equalTo), ([, , , , n]): Steps => [{ op: 'draw', who: 'you', n }, { op, who: 'you', n }]),
  // "you gain life equal to the damage dealt": the amount the damage event carried (CR 120.3), as "that much" is.
  map(seq(opt(who), word(...verbs), word('life'), lit('equal to the damage dealt')), ([p]) => one({ op, who: subjectOr(p), n: { bound: 'amount' } })),
  map(seq(opt(who), word(...verbs), word('life'), lit('for each'), filterPhrase), ([p, , , , f]) => one({ op, who: subjectOr(p), n: { count: f.f } })),
  // "loses 2 life for each Rat you control": the amount times the count.
  map(seq(opt(who), word(...verbs), amount, word('life'), forEach), ([p, , n, , each]) => { const q = eachAfter(n, each); return q === null ? null : one({ op, who: subjectOr(p), n: q }); }),
);

/** Who deals the damage: "~" (the source itself, left out of the IR), "it", a target. */
const damageSource: P<Ref> = remembered(alt<P<Ref>[]>(
  map(lit('~'), () => ({ t: 'self' as const })), itRef, target,
  map(lit('enchanted creature'), () => ({ t: 'enchanted' as const })), map(lit('equipped creature'), () => ({ t: 'equipped' as const })),
  // "each Dragon you control deals 1 damage to that creature": every one of them is a source of its own (CR 120.1).
  eachRef,
));

/** The source is left out when it is the ability's own source. */
const withFrom = (s: StepIR & { op: 'damage' }, from: Ref | undefined): StepIR => (from && from.t !== 'self' ? { ...s, to: from.t === 'target' ? otherThanIt(s.to) : s.to, from } : s);
/** "Target creature deals damage ... to each other creature": other than that creature, not than the source of the ability. */
function otherThanIt(to: Ref): Ref {
  if (to.t !== 'each' || !to.filter.other) return to;
  const { other: _other, ...rest } = to.filter;
  return { ...to, filter: sortFilter({ ...rest, notRef: { t: 'it' } }) };
}

/** A second recipient after "and": a whole group, so that "... to it and you gain 1 life" is never read as damage to you. */
const damageGroup: P<Ref> = alt<P<Ref>[]>(
  map(lit('each opponent'), () => ({ t: 'player' as const, p: 'eachOpponent' as const })),
  map(lit('each player'), () => ({ t: 'player' as const, p: 'eachPlayer' as const })),
  eachRef,
);

/** ", 2 damage to another target", "and 2 damage to you": one more amount with a recipient of its own. */
const moreDamage: P<{ n: Quantity; to: Ref }> = map(seq(alt(seq(punct(','), opt(word('and'))), word('and')), amount, word('damage'), word('to'), damageRecipient), ([, n, , , to]) => ({ n, to }));
/** One instruction for each amount, dealt at the same time (withNext). */
function damageInParts(from: Ref | undefined, parts: readonly { n: Quantity; to: Ref }[]): Steps | null {
  // What is damaged first is "it" for the next: a target as the source would be lost; a source that is "it" is kept, and then nothing else can be "it".
  const its = from?.t === 'it';
  if (from?.t === 'target' || from?.t === 'each' || (its && parts.slice(1).some(({ to }) => aboutIt(to)))) return null;
  // "Each other creature" is other than the target (others.ts), not than the source.
  if (parts.some(({ to }, i) => i > 0 && to.t === 'each' && to.filter.other)) return null;
  // Of several players or things "its controller" would be nobody in particular.
  if (parts.some(({ to }, i) => i > 0 && aboutIt(to) && !(parts[i - 1]?.to.t === 'target' && i === 1))) return null;
  return parts.map(({ n, to }, i) => withFrom({ op: 'damage', n, to, ...(i < parts.length - 1 ? { withNext: true as const, ...(its ? { keepIt: true as const } : {}) } : {}) }, from));
}
const aboutIt = (r: Ref): boolean => (r.t === 'it' && !r.itself) || (r.t === 'player' && (r.p === 'controllerOfIt' || r.p === 'ownerOfIt'));

/** "To each opponent and each creature they control", "to target player and each creature that player controls": the player first, then what is theirs. */
const playerAndTheirs: P<[Ref, Ref]> = map(seq(damageRecipient, word('and'), word('each'), filterPhrase, opt(lit('they control'))), ([to, , , f, they]): [Ref, Ref] | null => {
  const player = to.t === 'player' ? to.p : to.t === 'target' && to.req.what === 'player' && to.req.min === 1 && to.req.max === 1 ? 'target' : null;
  const { controller, ...what } = f.f;
  if (f.plural || what.other || (what.zone !== undefined && what.zone !== 'battlefield') || (they ? controller !== undefined : controller !== 'thatPlayer')) return null;
  // "Each opponent ... they control" is what any of them controls; "that player" of several would be nobody in particular.
  if (player === 'eachOpponent') return they ? [to, { t: 'each', filter: sortFilter({ ...what, controller: 'opponent' }) }] : null;
  return player === 'target' || player === 'thatPlayer' ? [to, { t: 'each', filter: sortFilter({ ...what, controller: 'thatPlayer' }) }] : null;
});

/** "To target player or planeswalker and each creature that player or that permanent's controller controls": one event (CR 120.3, 608.2c; text/settleCopies.ts). */
const eitherAndTheirs: P<[Ref, Ref]> = map(seq(damageRecipient, word('and'), eachRef), ([to, , also]): [Ref, Ref] | null =>
  (to.t === 'target' && to.req.what === 'any' && to.req.max === 1 && also.t === 'each' && also.of?.t === 'player' && also.of.p === 'thatOrController' ? [to, also] : null));

const damage: P<Steps> = longest(
  map(seq(opt(damageSource), word('deal', 'deals'), alt(map(seq(amount, word('damage')), ([n]) => n), map(seq(word('damage'), equalTo), ([, n]) => n)), word('to'), alt(playerAndTheirs, eitherAndTheirs)), ([from, , n, , [to, also]]): Steps | null =>
    (from !== undefined && from.t !== 'self' && from.t !== 'it' ? null
      : [withFrom({ op: 'damage', n, to, withNext: true, ...(from?.t === 'it' ? { keepIt: true as const } : {}) }, from), withFrom({ op: 'damage', n, to: also }, from)])),
  // "~ deals 3 damage to a random opponent": the generator chooses which (rng.ts), and it is no target.
  map(seq(damageSource, word('deal', 'deals'), alt(map(seq(amount, word('damage')), ([n]) => n), map(seq(word('damage'), equalTo), ([, n]) => n)), lit('to a random opponent')), ([from, , n]): Steps | null =>
    (from.t === 'each' ? null : [{ op: 'choosePlayer', from: 'opponent', random: true }, { op: 'damage', n, to: { t: 'player', p: 'thatPlayer' }, ...(from.t === 'self' ? {} : { from }) }])),
  // "~ deals 7 damage to a creature an opponent controls chosen at random": no target; the generator chooses as this happens (CR 608.2d).
  map(seq(lit('~ deals'), amount, lit('damage to'), word('a', 'an'), filterPhrase, lit('chosen at random')), ([, n, , , f]): Steps | null =>
    (f.plural || (f.f.zone ?? 'battlefield') !== 'battlefield' || /"t":/.test(JSON.stringify(n)) ? null : [{ op: 'chooses', who: 'you', filter: f.f, n: 1, any: true, random: true }, { op: 'damage', n, to: { t: 'it' } }])),
  // "each creature deals damage equal to its power to another creature chosen at random".
  map(seq(damageSource, word('deal', 'deals'), word('damage'), equalTo, word('to'), lit('another creature chosen at random')),
    ([from, , , n]) => (from.t !== 'each' ? null : one({ op: 'damage', n, from, to: { t: 'each', filter: { types: ['creature'] } }, random: true }))),
  map(seq(opt(damageSource), word('deal', 'deals'), amountEach, word('damage'), word('to'), damageRecipient),
    ([from, , n, , , to]) => one(withFrom({ op: 'damage', n, to }, from))),
  // "deals 4 damage to any target and 3 damage to each of up to two other targets", "... to target creature and 2 damage to that
  // creature's controller", "1 damage to any target, 2 damage to another target, and 3 damage to a third target": each amount to its own (CR 115.3, 120.1).
  map(seq(opt(damageSource), word('deal', 'deals'), amount, word('damage'), word('to'), damageRecipient, many(moreDamage, undefined, 1)),
    ([from, , n, , , to, more]): Steps | null => damageInParts(from, [{ n, to }, ...more])),
  // "~ deals damage equal to its power to you and any target": to you first, and the same to the target (CR 120.1).
  map(seq(opt(lit('~')), word('deal', 'deals'), alt(map(seq(amount, word('damage')), ([n]) => n), map(seq(word('damage'), equalTo), ([, n]) => n)), lit('to you and'), ahead(seq(opt(word('up', 'to', 'one')), word('any', 'target'))), target), ([, , n, , , to]): Steps =>
    [{ op: 'damage', n, to: { t: 'player', p: 'you' }, withNext: true }, { op: 'damage', n, to }]),
  // "deals 4 damage to each creature you don't control and each opponent": the same damage to both (CR 120.1).
  // Never with a target in it: "and" between targets may divide or repeat, which is not read.
  map(seq(opt(damageSource), word('deal', 'deals'), amount, word('damage'), word('to'), damageRecipient, word('and'), damageGroup, not(lit('they control'))),
  // With "it" as the source the first half is marked, so that what it damages is not "it" for the second (ir.ts keepIt).
    ([from, , n, , , to, , also]) => (to.t === 'target' || from?.t === 'target' ? null : [withFrom({ op: 'damage', n, to, withNext: true, ...(from?.t === 'it' ? { keepIt: true as const } : {}) }, from), withFrom({ op: 'damage', n, to: also }, from)])),
  map(seq(opt(damageSource), word('deal', 'deals'), amount, word('damage'), word('to'), damageRecipient, forEach),
    ([from, , n, , , to, each]) => { const q = eachAfter(n, each); return q === null ? null : one(withFrom({ op: 'damage', n: q, to }, from)); }),
  // "Target creature you control deals damage equal to its power to each other creature and each opponent": the same creature deals both.
  map(seq(target, word('deals'), lit('damage equal to its power to'), damageRecipient, word('and'), damageGroup), ([from, , , to, , also]): Steps | null =>
    (to.t !== 'each' ? null : [{ op: 'damage', n: { stat: 'power', of: { t: 'it' } }, from, to: otherThanIt(to), withNext: true, keepIt: true }, { op: 'damage', n: { stat: 'power', of: { t: 'it' } }, from: { t: 'it' }, to: also }])),
  map(seq(opt(damageSource), word('deal', 'deals'), word('damage'), equalTo, word('to'), damageRecipient),
    ([from, , , n, , to]) => one(withFrom({ op: 'damage', n, to }, from))),
  map(seq(opt(damageSource), word('deal', 'deals'), word('damage'), word('to'), damageRecipient, equalTo),
    ([from, , , , to, n]) => one(withFrom({ op: 'damage', n, to }, from))),
);

/** "each opponent gets a poison counter" (CR 122.1f): counters of a player. */
const poison: P<Steps> = map(seq(opt(who), word('get', 'gets'), count, word('poison'), word('counter', 'counters'), opt(forEach)), ([p, , n, , , each]) => {
  const q = withForEach(n, each);
  // Never an order with nobody named: "... and gets a poison counter" goes on with the player before.
  return q === null || p === undefined ? null : one({ op: 'counters', kind: 'poison', n: q, on: { t: 'player', p } });
});

const create: P<Steps> = alt(
  // "its controller creates ...", "each opponent creates ...": the token is theirs (CR 111.2).
  // (Tried second: "create Brass Lantern", a token card of the pool by its name alone.)
  // "For each opponent, create a ... token that's tapped and attacking that player or a planeswalker they control."
  map(seq(lit('for each opponent'), punct(','), word('create'), tokenPhrase, alt(map(lit('that player or a planeswalker they control'), () => false), map(lit('that player'), () => true))), ([, , , r, playerOnly]) =>
    (r.attacking && !r.attackingPlayer ? one({ op: 'token', ...r, eachOpponent: true, ...(playerOnly ? { attackingPlayer: true as const } : {}) }) : null)),
  map(seq(lit('for each opponent'), punct(','), opt(word('you')), word('create'), tokenPhrase), ([, , , , r]) => {
    const { attackingWho, ...rest } = r;
    return attackingWho === 'thatPlayer' && !r.attachTo ? one({ op: 'token', ...rest, eachOpponent: true, attackingPlayer: true as const }) : null;
  }),
  // "For each opponent, you create a 1/1 white Soldier creature token.": as many as there are opponents, all yours.
  map(seq(lit('for each opponent'), punct(','), lit('you create'), tokenPhrase), ([, , , r]) =>
    (r.attacking || r.blocking || r.attachTo || r.spec.copyOf || typeof r.n !== 'number' ? null : one({ op: 'token', spec: r.spec, n: r.n === 1 ? { players: 'opponents' } : { times: r.n, of: { players: 'opponents' } }, ...(r.tapped ? { tapped: true as const } : {}) }))),
  // "For each hatchling counter on it, create a 1/1 ... token" (CR 122.1, 608.2h).
  map(seq(forEachCounter, punct(','), word('create'), tokenPhrase), ([each, , , r]) => {
    const n = withForEach(r.n, each);
    return n === null || r.attacking || r.blocking || r.attachTo ? null : one({ op: 'token', spec: r.spec, n, ...(r.tapped ? { tapped: true as const } : {}) });
  }),
  amass, empowerJace, lazy(() => theirChoice),
  eitherToken, choiceOfToken,
  // "For each creature exiled this way, its controller creates a 2/2 green Boar creature token": each player as many as were theirs (CR 608.2h).
  map(seq(forEachThisWay, opt(punct(',')), lit('its controller creates'), tokenPhrase, not(goesOn)), ([each, , , r]) => {
    if (typeof each !== 'object' || !('result' in each) || each.by !== undefined || each.types || each.filter?.controller !== undefined || r.n !== 1 || r.attacking || r.blocking || r.attachTo || r.spec.copyOf) return null;
    return one({ op: 'eachDoes', who: 'eachPlayer', body: { steps: [{ op: 'token', spec: r.spec, n: { ...each, filter: sortFilter({ ...(each.filter ?? {}), controller: 'thatPlayer' }) }, under: 'thatPlayer', ...(r.tapped ? { tapped: true as const } : {}) }] } });
  }),
  // "For each opponent, create two ... tokens that attack that opponent this turn if able" (CR 508.1d): each group has its own player to attack.
  map(seq(lit('for each opponent'), punct(','), word('create'), tokenPhrase, lit('that (attack|attacks) that opponent this turn if able')), ([, , , r]) => (r.attacking || r.blocking || r.attachTo || r.spec.copyOf ? null
    : one({ op: 'eachDoes', who: 'eachOpponent', body: { steps: [{ op: 'token', spec: r.spec, n: r.n, ...(r.tapped ? { tapped: true as const } : {}) }, { op: 'combatRule', what: { t: 'it' }, rule: { k: 'mustAttackYou', who: 'thatPlayer' }, dur: 'untilEOT' }] } }))),
  // "For each opponent you attacked this turn, create a tapped and attacking ... token": the count said first.
  map(seq(forEach, punct(','), word('create'), tokenPhrase), ([each, , , r]) => {
    const n = r.spec.copyOf || r.blocking || r.attachTo || r.attackingPlayer ? null : withForEach(r.n, each);
    return n === null ? null : one({ op: 'token', spec: r.spec, n, ...(r.tapped ? { tapped: true as const } : {}), ...(r.attacking ? { attacking: true as const } : {}) });
  }),
  lazy(() => aimAtTwo),
  // Any other instruction with its count said first.
  lazy(() => forEachFirst(clause)),
  lazy(() => aimAtTarget),
  lazy(() => aimBeside),
  map(seq(opt(who), word('create', 'creates'), alt(tokenPhrase, poolToken)), ([p, , r]) => {
    const s: StepIR = { op: 'token', spec: r.spec, n: r.n, ...(p !== undefined && p !== 'you' ? { under: p } : {}), ...(r.tapped ? { tapped: true as const } : {}), ...(r.attacking ? { attacking: true as const } : {}),
      ...(r.attackingPlayer ? { attackingPlayer: true as const } : {}), ...(r.attackingWho ? { attackingWho: r.attackingWho } : {}), ...(r.attachTo ? { attachTo: r.attachTo } : {}), ...(r.blocking ? { blocking: r.blocking } : {}) };
    return one(s);
  }),
  // "a token that's a copy of target creature" (CR 707.2, 111.10).
  map(seq(word('create', 'creates'), lit("a token that's a copy of"), objectRef), ([, , r]) =>
    one({ op: 'token', spec: { colors: [], supertypes: [], types: [], subtypes: [], abilities: [], copyOf: r }, n: 1 })),
  map(seq(who, word('creates'), lit("a token that's a copy of"), objectRef), ([p, , , r]) => (p === 'you' ? null :
    one({ op: 'token', spec: { colors: [], supertypes: [], types: [], subtypes: [], abilities: [], copyOf: r }, n: 1, under: p }))),
  // "That creature's controller creates a token that's a copy of that creature": theirs (CR 111.2).
  map(seq(alt(lit('its controller'), lit("that (creature's|permanent's) controller")), lit("creates a token that's a copy of"), itRef, ahead(alt(punct('.'), end))), ([, , r]) =>
    one({ op: 'token', spec: { colors: [], supertypes: [], types: [], subtypes: [], abilities: [], copyOf: r }, n: 1, under: 'controllerOfIt' })),
  // "Each player other than its controller creates a token that's a copy of it": of what was just exiled, as it last was (CR 608.2h).
  map(lit("each player other than its controller creates a token that's a copy of it"), () =>
    one({ op: 'token', spec: { colors: [], supertypes: [], types: [], subtypes: [], abilities: [], copyOf: { t: 'it' } }, n: 1, under: 'eachButControllerOfIt' })),
  map(lit('flip a coin'), () => one({ op: 'flip' })),
  // "Its controller investigates": that player creates the Clue (CR 701.16a).
  map(seq(who, word('investigates')), ([p]) => (p === 'you' ? null : one({ op: 'token', spec: { colors: [], supertypes: [], types: ['artifact'], subtypes: ['Clue'], abilities: [], predefined: 'Clue' }, investigate: true, n: 1, under: p }))),
  // "Investigate twice", "investigate once for each opponent who ..." (CR 701.16a).
  // (processOf says what the process is.)
  map(seq(lit('repeat this process'), opt(word('once'))), ([, once]) => one({ op: 'again', ...(once ? { once: true as const } : {}) })),
  map(seq(word('investigate'), alt(map(word('twice'), () => 2 as Quantity), map(seq(count, word('times')), ([n]) => n), map(seq(word('once'), forEach), ([, n]) => n), map(lit('that many times'), () => ({ bound: 'amount' }) as Quantity), forEach)), ([, n]) => one({ op: 'token', spec: { colors: [], supertypes: [], types: ['artifact'], subtypes: ['Clue'], abilities: [], predefined: 'Clue' }, investigate: true, n })),
  map(lit('proliferate twice'), (): Steps => [{ op: 'proliferate' }, { op: 'proliferate' }]),
  map(seq(word('proliferate'), amount, word('times')), ([, n]) => one({ op: 'proliferate', n })),
  map(word('proliferate'), () => one({ op: 'proliferate' })),
  // CR 701.53a: an Incubator token with that many +1/+1 counters.
  map(word('investigate'), () => one({ op: 'token', spec: { colors: [], supertypes: [], types: ['artifact'], subtypes: ['Clue'], abilities: [], predefined: 'Clue' }, investigate: true, n: 1 })),
);

/** "each of them": what the instruction before was about. */
// The noun is noted so that settleThat judges it: with nothing named before, or after the things were
// destroyed or moved away, nobody can say what gets the counter (CR 608.2c).
const onWhat: P<Ref> = alt<P<Ref>[]>(
  map(lit('each of them'), (): Ref => ({ t: 'it', noun: 'permanent', each: true })),
  map(lit('each of those creatures'), (): Ref => ({ t: 'it', noun: 'creature', each: true })),
  objectRef,
);
const onChosen = (f: ObjectFilter, kind: string, n: Quantity): Steps => {
  const { controller: _c, ...filter } = f;
  // "On a creature": anybody's.
  return [{ op: 'chooses', who: 'you', filter: sortFilter(filter), n: 1, ...(f.controller === undefined ? { any: true as const } : {}) }, { op: 'counters', kind, n, on: { t: 'it' } }];
};
const counters: P<Steps> = alt(
  // "Put a +1/+1 counter on that creature and a plan counter on ~": the second on a permanent said by itself, never "it".
  map(seq(word('put'), count, counterKind, word('counter', 'counters'), word('on'), objectRef, word('and'), count, counterKind, word('counter', 'counters'), word('on'), objectRef), ([, n, kind, , , on, , m, also, , , too]) =>
    (on.t === 'it' && too.t === 'self' || on.t === 'self' && (too.t === 'target' || too.t === 'each') || on.t === 'target' && too.t === 'self' ? [{ op: 'counters' as const, kind, n, on }, { op: 'counters' as const, kind: also, n: m, on: too }] : null)),
  // "Put two +1/+1 counters and a trample counter on that creature": both on the same one.
  map(seq(word('put'), many(map(seq(count, counterKind, word('counter', 'counters')), ([n, kind]) => ({ n, kind })), alt(seq(punct(','), opt(word('and'))), word('and')), 2), word('on'), onWhat), ([, all, , on]): Steps =>
    all.map(({ n, kind }, i) => ({ op: 'counters' as const, kind, n, on: i > 0 && on.t === 'target' ? { t: 'it' as const } : on }))),
  // "Put a shield counter on a creature you control": which one is chosen as it is done, no target (CR 608.2d). "Blight 2" (CR 701.68a).
  map(seq(word('put'), count, counterKind, word('counter', 'counters'), word('on'), alt(word('a', 'an'), word('another')), filterPhrase), ([, n, kind, , , another, f]) =>
    (f.plural || (f.f.controller !== 'you' && f.f.controller !== undefined) || f.f.zone !== undefined ? null : onChosen(another === 'another' ? { ...f.f, other: true } : f.f, kind, n))),
  // "Put two +1/+1 counters on up to one creature": no target, and it may be none (CR 608.2d).
  map(seq(word('put'), count, counterKind, word('counter', 'counters'), word('on'), lit('up to one'), filterPhrase), ([, n, kind, , , , f]): Steps | null => {
    if (f.plural || (f.f.controller !== 'you' && f.f.controller !== undefined) || f.f.zone !== undefined) return null;
    const [pick, ...put] = onChosen(f.f, kind, n);
    return pick?.op === 'chooses' ? [{ ...pick, upTo: true }, ...put] : null;
  }),
  // "Tap up to three target creatures. Put a stun counter on one of them": which, is chosen as this happens (CR 608.2d).
  map(seq(word('put'), count, counterKind, word('counter', 'counters'), lit('on one of them')), ([, n, kind]) => one({ op: 'counters', kind, n, on: { t: 'oneOf', of: { t: 'it' } } })),
  // "Put a +1/+1 counter on each of up to two Soldiers you control": which ones is chosen as it is done (CR 608.2d).
  map(seq(word('put'), count, counterKind, word('counter', 'counters'), lit('on each of up to'), number, filterPhrase), ([, n, kind, , , most, f]): Steps | null => {
    if (!f.plural || f.f.controller !== 'you' || f.f.zone !== undefined) return null;
    const { controller: _c, ...filter } = f.f;
    return [{ op: 'chooses', who: 'you', filter: sortFilter(filter), n: most, upTo: true }, { op: 'counters', kind, n, on: { t: 'it' } }];
  }),
  // "Put your choice of a +1/+1 counter or two charge counters on ..." (CR 608.2d).
  map(seq(lit('put your choice of'), count, counterKind, word('counter', 'counters'), word('or'), count, counterKind, word('counter', 'counters'), word('on'), objectRef), ([, n, kind, , , m, other, , , on]) =>
    (typeof n !== 'number' || typeof m !== 'number' || kind === other ? null : one({ op: 'counters', kind, n, on, kinds: [kind, other], amounts: [n, m] }))),
  // "Put a number of +1/+1 counters equal to ~'s power on up to one other target creature."
  // "Target player puts a +1/+1 counter on each creature they control": theirs, and they put them.
  map(seq(word('target'), word('player', 'opponent'), word('puts'), count, counterKind, word('counter', 'counters'), lit('on each'), filterPhrase, lit('they control')), ([, who, , n, kind, , , f]) => {
    if (f.plural || f.f.controller !== undefined || f.f.zone !== undefined) return null;
    const of = { t: 'target' as const, i: 0, req: { what: 'player' as const, players: who === 'opponent' ? 'opponent' as const : 'any' as const, min: 1, max: 1, text: 'target ' + who } };
    return one({ op: 'counters', kind, n, on: { t: 'each', filter: f.f, of }, byThem: true });
  }),
  map(seq(lit('put a number of'), counterKind, word('counters'), equalTo, word('on'), objectRef), ([, kind, , n, , on]) => one({ op: 'counters', kind, n, on })),
  // "Put a number of +1/+1 counters on each other creature you control equal to that creature's toughness."
  map(seq(lit('put a number of'), counterKind, word('counters'), word('on'), objectRef, lit('equal to the damage dealt')), ([, kind, , , on]) => one({ op: 'counters', kind, n: { bound: 'amount' }, on })),
  map(seq(lit('put a number of'), counterKind, word('counters'), word('on'), objectRef, lit('equal to'), alt(lit("that creature's"), word('its')), word('power', 'toughness')), ([, kind, , , on, , , own]) =>
    (on.t === 'each' ? one({ op: 'counters', kind, n: 0, on, own: own as 'power' | 'toughness' }) : null)),
  map(seq(word('blight'), amount), ([, n]) => onChosen({ types: ['creature'], controller: 'you' }, '-1/-1', n)),
  // "Put a -1/-1 counter on target creature, two -1/-1 counters on another target creature, and three -1/-1 counters on a third target creature."
  map(seq(word('put'), count, counterKind, word('counter', 'counters'), word('on'), target, many(map(seq(alt(seq(punct(','), opt(word('and'))), word('and')), count, counterKind, word('counter', 'counters'), word('on'), target), ([, n, kind, , , on]): StepIR => ({ op: 'counters', kind, n, on })), undefined, 1)),
    ([, n, kind, , , on, rest]): Steps => [{ op: 'counters', kind, n, on }, ...rest]),
  map(seq(word('move'), alt(map(word('a', 'one'), () => false), map(lit('all'), () => true)), opt(counterKind), word('counter', 'counters'), word('from'), objectRef, word('onto', 'to'), objectRef), ([, all, kind, , , from, , to]) =>
    (from.t === 'each' || to.t === 'each' ? null : one({ op: 'moveCounters', from, to, ...(kind !== undefined ? { kind } : {}), ...(all ? { all: true as const } : {}) }))),
  // "You get an experience counter" (CR 122.1).
  map(seq(opt(who), word('get', 'gets'), count, counterKind, word('counter', 'counters'), opt(forEach)), ([p, , n, kind, , each]) => {
    const q = withForEach(n, each);
    return q === null || kind === 'poison' || (p !== undefined && p !== 'you') ? null : one({ op: 'counters', kind, n: q, on: { t: 'player', p: 'you' } });
  }),
  map(seq(lit('move any number of'), counterKind, word('counters'), lit('from ~ onto other creatures')), ([, kind]) => one({ op: 'spreadCounters', from: { t: 'self' }, kind, onto: { types: ['creature'], other: true } })),
  map(seq(word('put'), thatMany, counterKind, word('counter', 'counters'), word('on'), objectRef), ([, n, kind, , , on]) => one({ op: 'counters', kind, n, on })),
  map(seq(word('put'), count, counterKind, word('counter', 'counters'), word('on'), onWhat, opt(forEach)), ([, n, kind, , , on, each]) => {
    const q = withForEach(n, each);
    return q === null ? null : one({ op: 'counters', kind, n: q, on });
  }),
  map(seq(lit('remove all'), opt(counterKind), word('counters'), word('from'), objectRef), ([, kind, , , on]) =>
    one({ op: 'counters', kind: kind ?? '*', n: 0, on, remove: true, all: true })),
  map(seq(word('remove'), count, counterKind, word('counter', 'counters'), word('from'), objectRef), ([, n, kind, , , on]) =>
    one({ op: 'counters', kind, n, on, remove: true })),
);

const aReplacement = lazy(() => alt(...replacementClauses));
/** "up to two target creatures each get ...": the word adds nothing. */
const each_ = opt(word('each'));
/** An ability is given to an object; what a player gains (protection, hexproof) is a rule about that player (playerRules.ts, CR 113.3, 702.16j). */
const canHave = (what: Ref): boolean => what.t !== 'target' || what.req.what === 'object';

// "Target creature becomes a Treasure artifact with '...' and loses all other card types and abilities" (CR 205.1a, 613.1d, 613.1f): its supertypes stay.
const becomesTreasure: P<Steps> = map(seq(objectRef, word('becomes'), lit('a treasure artifact with'), lazy(() => quotedAbilities), lit('and loses all other card types and abilities')), ([what, , , abilities]): Steps =>
  one({ op: 'become', what, dur: 'permanent', mods: [
    { layer: '4', modify: { k: 'setTypes', supertypes: null, types: ['artifact'], subtypes: ['Treasure'] } },
    { layer: '6', modify: { k: 'removeAbilities', which: 'all' } },
    { layer: '6', modify: { k: 'addAbilities', abilities } },
  ] }));

const quoted: P<string> = tok((tk) => (tk.k === 'quote' ? tk.text : null));

/** A quoted ability, read. */
const quotedAbilities: P<AbilityIR[]> = (t, i, c) => {
  const r = quoted(t, i, c);
  if (!r) return null;
  const nested = c.compileQuoted(r.v);
  return nested.length === 0 ? null : { v: nested, i: r.i };
};

type KeepMana = { keep: 'untilEOT' | 'untilEndOfCombat'; they?: true };
/** The mana added just before in these steps, kept (CR 500.5): "add {W}{W}{W} and you gain 3 life", "you may sacrifice a creature. If you do, add ..."; null when there is none, or it is another player's than the words say. */
function keptMana(steps: readonly StepIR[], how: KeepMana): Steps | null {
  const last = steps[steps.length - 1];
  if (!last) return null;
  const put = (s: StepIR): Steps => [...steps.slice(0, -1), s];
  if (last.op === 'addMana') return last.keep || last.toChosen || (last.who !== undefined) !== (how.they === true) ? null : put({ ...last, keep: how.keep });
  if (last.op === 'gainLife' && last.who === 'you') { const before = keptMana(steps.slice(0, -1), how); return before && [...before, last]; }
  if (last.op === 'may' && last.ifYouDo && !last.ifYouDont && !last.whenYouDo) { const then = keptMana(last.ifYouDo.steps, how); return then && put({ ...last, ifYouDo: { ...last.ifYouDo, steps: then } }); }
  // Of the mana a won coin flip added ("If you win the flip, add {C}{C}. Until end of turn, you don't lose this mana ...").
  if (last.op === 'flip' && last.win && !last.lose) { const win = keptMana(last.win.steps, how); return win && put({ ...last, win: { ...last.win, steps: win } }); }
  return null;
}
/** "You don't lose this mana until end of turn" (CR 500.5). */
const keepMana: P<KeepMana> = map(alt(
  seq(alt(lit("you don't lose this mana"), lit('you do not lose this mana')), alt(lit('until end of turn'), lit('until the end of turn'), lit('until the end of the current turn'), lit('until the end of the turn'), lit('as steps and phases end this turn'))),
  seq(lit('until end of turn'), opt(punct(',')), lit("you don't lose this mana as steps and phases end")),
  map(seq(lit('until end of turn'), punct(','), lit("they don't lose this mana as steps and phases end")), () => 'they' as const),
  map(seq(lit('until end of combat'), punct(','), lit("you don't lose this mana as steps end")), () => 'combat' as const),
), (said) => ({ keep: said === 'combat' ? 'untilEndOfCombat' as const : 'untilEOT' as const, ...(said === 'they' ? { they: true as const } : {}) }));

/** A granted keyword as an ability (CR 702), parameters kept. */
export function kwAbility(k: KeywordRead): AbilityIR {
  const { kw, ...extra } = k;
  return keywordAbility(kw, extra);
}

/** What "gains" or "has" grants: keywords, a quoted ability, or both. */
export const granted: P<AbilityIR[]> = (t, i, c) => {
  const r = alt<P<AbilityIR[] | null>[]>(
    map(seq(keywordItems, opt(punct(',')), word('and'), quoted), ([ks, , , q]) => {
      const nested = c.compileQuoted(q);
      return nested.length === 0 ? null : [...ks.map(kwAbility), ...nested];
    }),
    map(keywordItems, (ks) => ks.map(kwAbility)),
    map(quoted, (q) => {
      const nested = c.compileQuoted(q);
      return nested.length === 0 ? null : nested;
    }),
  )(t, i, c);
  return r && r.v ? { v: r.v, i: r.i } : null;
};

/** "for each artifact you control" or "for each +1/+1 counter on it". */
const anyForEach: P<Quantity> = alt(forEachCounter, forEach);

const pump: P<Steps> = longest(
  map(seq(objectRef, each_, word('get', 'gets', 'gain', 'gains'), ptChange, alt(seq(punct(','), word('and')), word('and'), punct(',')), opt(word('gain', 'gains', 'has', 'have')), granted, duration), ([what, , , [p, tg], , , abilities, dur]) =>
    [{ op: 'pump', what, p, t: tg, dur }, { op: 'grant', what: { t: 'it' }, abilities, dur }] as Steps),
  map(seq(objectRef, each_, word('get', 'gets', 'gain', 'gains'), ptChange, duration), ([what, , , [p, tg], dur]) => one({ op: 'pump', what, p, t: tg, dur })),
  // "gets +1/+1 until end of turn for each artifact you control".
  // Also counted in counters: "it gets -0/-2 until end of turn for each +1/+1 counter on it".
  map(seq(objectRef, each_, word('get', 'gets'), ptChange, alt(seq(duration, anyForEach), map(seq(anyForEach, duration), ([each, dur]) => [dur, each] as [Duration, Quantity]))), ([what, , , [p, tg], [dur, each]]) => {
    const mul = (q: Quantity): Quantity | null => (typeof q !== 'number' ? null : q === 0 ? 0 : q === 1 ? each : { times: q, of: each });
    const pp = mul(p);
    const tt = mul(tg);
    return pp === null || tt === null ? null : one({ op: 'pump', what, p: pp, t: tt, dur });
  }),
  // "Until end of turn, target creature gains "..." and gets +2/+2."
  map(seq(duration, punct(','), objectRef, each_, word('gain', 'gains'), granted, opt(punct(',')), word('and'), word('get', 'gets'), ptChange), ([dur, , what, , , abilities, , , , [p, tg]]) =>
    [{ op: 'grant', what, abilities, dur }, { op: 'pump', what: { t: 'it' }, p, t: tg, dur }] as Steps),
  map(seq(duration, punct(','), objectRef, each_, word('get', 'gets'), ptChange, opt(seq(word('and'), word('gain', 'gains'), granted))), ([dur, , what, , , [p, tg], more]) =>
    (more ? [{ op: 'pump', what, p, t: tg, dur }, { op: 'grant', what: { t: 'it' }, abilities: more[2], dur }] : [{ op: 'pump', what, p, t: tg, dur }]) as Steps),
  map(seq(duration, punct(','), objectRef, each_, word('gain', 'gains'), granted), ([dur, , what, , , abilities]) => (canHave(what) ? one({ op: 'grant', what, abilities, dur }) : null)),
  map(seq(objectRef, each_, word('gain', 'gains'), granted, duration), ([what, , , abilities, dur]) => (canHave(what) ? one({ op: 'grant', what, abilities, dur }) : null)),
  // "~ gains "{T}: Add {G}."" with no duration: from then on (CR 611.2a). Only said of the card itself.
  map(seq(lit('~'), word('gains'), quotedAbilities), ([, , abilities]) => one({ op: 'grant', what: { t: 'self' }, abilities, dur: 'permanent' })),
  // "Whenever you cast a Dragon creature spell ..., it gains "When this creature dies, exile it."": the spell, and the permanent it becomes (CR 400.7a).
  // "It gains haste and "When ~ dies, ..."": a keyword with it, for good.
  map(seq(word('it'), word('gains'), granted), ([, , abilities]) => (abilities.length > 1 && abilities.some((a) => a.kind !== 'keyword') ? one({ op: 'grant', what: { t: 'it' }, abilities, dur: 'permanent' }) : null)),
  // "It gains riot": of a spell, for the permanent it becomes (CR 702.136, 400.7a).
  map(seq(lit('it gains riot'), ahead(alt(punct('.'), end))), () => one({ op: 'grant', what: { t: 'it' }, abilities: [keywordAbility('riot')], dur: 'permanent' })),
  map(seq(word('it'), word('gains'), quotedAbilities), ([, , abilities]) => one({ op: 'grant', what: { t: 'it' }, abilities, dur: 'permanent' })),
);

/** "Exile one of them from your graveyard": one of the cards of the event that is there (effects/pick.ts). */
const exileOneFromGraveyard: P<Steps> = map(lit('exile one of (them|those) from your graveyard'), () => one({ op: 'exile', what: { t: 'oneOf', of: { t: 'it' }, only: { zone: 'graveyard' } } }));
/** "exile that card from your graveyard": the card the event or the instruction before was about, if it is still there. */
const exileFromGraveyard: P<Steps> = alt(map(lit('put that card from a graveyard onto the battlefield under your control'), () => one({ op: 'move', what: { t: 'it' }, to: 'battlefield', under: 'you', from: 'graveyard' })), map(seq(word('exile'), alt(lit('that card'), word('it')), lit('from your graveyard')), () => one({ op: 'exile', what: { t: 'it' }, from: 'graveyard' })));

const verbRef = (verb: string, op: 'destroy' | 'exile' | 'tap' | 'untap' | 'counter'): P<Steps> =>
  map(seq(word(verb), alt(withAttached, severalTargets, objectRef)), ([, what]) => one({ op, what }));
/** "Return target creature and target land to their owners' hands": together (CR 608.2f). */
/**
 * "Return to your hand all creature cards in your graveyard that were put there from the battlefield this turn", "put onto the
 * battlefield under your control ...": where it goes said first. Read with the words in the usual order, whole or not at all.
 */
const placeFirst = seq(word('return', 'returns', 'put', 'puts'), alt(
  lit('to (your|their) hand'), lit("to its owner's hand"),
  seq(lit('(to|onto) the battlefield'), opt(word('tapped')), opt(alt(lit('under your control'), lit("under its owner's control"), lit("under their owners' control"))))));
const whereFirst: P<Steps> = (t, i, c) => {
  const from = player(t, i, c)?.i ?? i;
  const r = placeFirst(t, from, c);
  const next = r && t[r.i];
  if (!r || next?.k !== 'word' || !['all', 'each', 'target', 'up', 'any', 'a', 'an', 'another'].includes(next.w)) return null;
  let stop = r.i;
  while (stop < t.length && !((t[stop] as Token).k === 'punct' && (t[stop] as Token & { p: string }).p === '.')) stop++;
  // The things end where they are read to an end; what no reference reads by itself ("... in their graveyard") with the sentence.
  for (const to of [objectRef(t, r.i, c)?.i, stop]) {
    const turned = to === undefined ? null : clause([...t.slice(0, from + 1), ...t.slice(r.i, to), ...t.slice(from + 1, r.i), ...t.slice(to)], i, c);
    if (turned && turned.i === to) return turned;
  }
  return null;
};
const returnBoth: P<Steps> = map(seq(word('return'), alt(withAttached, severalTargets), alt(lit("to their owners' hands"), lit("to their owner's hand"))), ([, what]) => one({ op: 'returnToHand', what }));

/** "that player untaps all nonland permanents they control" (CR 701.26b). */
const theyUntap: P<Steps> = map(seq(player, lit('untaps all'), filterPhrase, lit('they control')), ([p, , f]) =>
  (p !== 'thatPlayer' || !f.plural || f.f.controller !== undefined || (f.f.zone ?? 'battlefield') !== 'battlefield' ? null : one({ op: 'untap', what: { t: 'each', filter: sortFilter({ ...f.f, controller: 'thatPlayer' as const }) } })));

/** "sacrifice ~", "sacrifice it", "sacrifice equipped creature": only what you control leaves (CR 701.21a). */
const sacrificedByIts: P<Steps> = map(seq(word('sacrifice'), objectRef, lit('by its controller')), ([, what]) => one({ op: 'sacrifice', what, byController: true }));
const sacrifice: P<Steps> = map(seq(word('sacrifice'), alt<P<Ref>[]>(
  map(lit('~'), () => ({ t: 'self' as const })), itRef,
  map(lit('enchanted (creature|permanent|land|artifact)'), () => ({ t: 'enchanted' as const })), map(lit('equipped creature'), () => ({ t: 'equipped' as const })),
)), ([, what]) => one({ op: 'sacrifice', what }));

/** "tap or untap target permanent": which of the two is chosen as the effect resolves (CR 608.2d, 701.26). */
const tapOrUntap: P<Steps> = map(seq(lit('tap or untap'), objectRef), ([, what]) => one({ op: 'tap', what, orUntap: true }));

/** "For each creature your opponents control, create a 4/4 ... token. Each of those tokens fights a different one of those creatures." (CR 701.14): the tokens just made, and the creatures they were counted by. */
const tokensFight: P<Steps> = map(
  seq(lazy(() => clause), punct('.'), lit('each of those tokens fights a different one of those creatures')),
  ([made]): Steps | null => {
    const s = made.length === 1 ? made[0] : undefined;
    const by = s?.op === 'token' && !s.under && typeof s.n === 'object' && 'count' in s.n ? s.n.count : null;
    return by === null || by.controller !== 'opponent' || JSON.stringify(by.types) !== '["creature"]' ? null : [...made, { op: 'fight', a: { t: 'it' }, b: { t: 'each', filter: by }, each: true }];
  },
);
const fight: P<Steps> = alt<P<Steps>[]>(
  // "~ and target creature fight each other", "target creature you control and target creature an opponent controls fight each other" (CR 701.14a).
  map(seq(alt(severalTargets, objectRef), lit('fight each other')), ([both]) => (both.t === 'several' && both.of.length === 2 ? one({ op: 'fight', a: both.of[0] as Ref, b: both.of[1] as Ref }) : null)),
  // "Choose target creature you control and target creature an opponent controls. ... the chosen creatures fight each other."
  map(lit('(the|those) chosen creatures fight each other'), () => one({ op: 'fight', a: { t: 'it' }, b: { t: 'it' }, pair: true })),
  map(seq(objectRef, word('fights', 'fight'), objectRef), ([a, , b]) => one({ op: 'fight', a, b })),
);

/** "Each player gains control of all creatures they own" (CR 108.3, 613.1b): everything of the kind goes to its owner. */
const toOwners: P<Steps> = map(seq(lit('each player gains control of all'), filterPhrase, lit('they own')), ([, f]) =>
  (f.plural && f.f.controller === undefined && (f.f.zone ?? 'battlefield') === 'battlefield' ? one({ op: 'control', what: { t: 'each', filter: f.f }, dur: 'permanent', toOwner: true }) : null));
const control: P<Steps> = map(seq(lit('gain control of'), objectRef, opt(duration)), ([, what, dur]) => one({ op: 'control', what, dur: dur ?? 'permanent' }));

const attach: P<Steps> = alt<P<Steps>[]>(
  map(seq(word('attach'), objectRef, word('to'), objectRef), ([, what, , to]) => one({ op: 'attach', what, to })),
  // "attach an Equipment you control to ~", "attach it to a creature you control": one of them, chosen as this is carried out (CR 608.2d).
  // "attach an Equipment that was attached to ~ to that creature", said after ~ has left (Ref wasAttached).
  map(seq(word('attach'), word('a', 'an'), filterPhrase, lit('that was attached to'), alt(word('it'), lit('~')), word('to'), objectRef), ([, , f, , , , to]) => (f.plural || f.f.zone !== undefined || to.t === 'each' ? null : one({ op: 'attach', what: { t: 'wasAttached', filter: f.f }, to, pick: 'what' }))),
  map(seq(word('attach'), word('a', 'an'), filterPhrase, word('to'), objectRef), ([, , f, , to]) => (f.plural || (f.f.zone ?? 'battlefield') !== 'battlefield' ? null : one({ op: 'attach', what: { t: 'each', filter: f.f }, to, pick: 'what' }))),
  // "Attach any number of Auras and Equipment you control to target creature you control".
  map(seq(lit('attach any number of'), not(word('target')), filterPhrase, word('to'), objectRef), ([, , f, , to]) =>
    (!f.f.subtypes?.every((s) => s === 'Aura' || s === 'Equipment') || (f.f.zone ?? 'battlefield') !== 'battlefield' || to.t === 'each' || to.t === 'several' || (to.t === 'target' && to.req.max !== 1) ? null : one({ op: 'attach', what: { t: 'each', filter: f.f }, to, pick: 'what', any: true }))),
  // "Attach target Aura attached to a creature to another creature": chosen as it resolves, and not the one it is on (CR 608.2d, 701.3).
  // "Attach one of them to a Samurai you control": which one, and to what, are chosen as this is carried out (CR 608.2d).
  map(seq(word('attach'), lit('one of them to'), word('a', 'an'), filterPhrase), ([, , , f]) => (f.plural || (f.f.zone ?? 'battlefield') !== 'battlefield' ? null : one({ op: 'attach', what: { t: 'oneOf', of: { t: 'it' } }, to: { t: 'each', filter: f.f }, pick: 'to' }))),
  map(seq(word('attach'), target, word('to'), word('another'), filterPhrase, opt(lit('it can enchant'))), ([, what, , , f]) =>
    (f.plural || (f.f.zone ?? 'battlefield') !== 'battlefield' || what.t !== 'target' || what.req.max !== 1 || what.req.filter?.attachedTo === undefined ? null : one({ op: 'attach', what, to: { t: 'each', filter: f.f }, pick: 'to', elsewhere: true }))),
  map(seq(lit('attach (it|~) to a player')), (): Steps => [{ op: 'choosePlayer', from: 'any' }, { op: 'attach', what: { t: 'self' }, to: { t: 'player', p: 'thatPlayer' } }]),
  map(seq(word('attach'), objectRef, word('to'), word('a', 'an'), filterPhrase), ([, what, , , f]) => (f.plural || (f.f.zone ?? 'battlefield') !== 'battlefield' ? null : one({ op: 'attach', what, to: { t: 'each', filter: f.f }, pick: 'to' }))),
);

/** "~ phases out", "those permanents phase out", "it and up to one target creature you control phase out" (CR 702.26). "Until your next turn" is when a phased-out permanent of yours comes back anyway (CR 502.1), so it is read only of your own. */
const phasesOut: P<Steps> = alt(
  map(seq(objectRef, lit('(phases|phase) out until ~ leaves the battlefield'), punct(','), lit('tapped as it phases in')), ([what]): Steps => one({ op: 'phaseOut', what, until: 'sourceLeaves' })),
  map(seq(objectRef, lit('(phases|phase) out until ~ leaves the battlefield')), ([what]): Steps => one({ op: 'phaseOut', what, until: 'sourceLeaves', untapped: true })),
  map(seq(objectRef, lit('(phases|phase) out'), opt(lit('until your next turn'))), ([what, , until]) => {
    const yours = what.t === 'self' || (what.t === 'target' && what.req.what === 'object' && what.req.filter?.controller === 'you') || (what.t === 'each' && what.filter.controller === 'you');
    return until !== undefined && !yours ? null : one({ op: 'phaseOut', what });
  }),
  map(seq(alt<P<Ref>[]>(map(lit('~'), () => ({ t: 'self' as const })), itRef), word('and'), target, lit('phase out')), ([a, , b]): Steps => [{ op: 'phaseOut', what: a }, { op: 'phaseOut', what: b }]),
);

/** "Destroy all Auras and Equipment attached to target creature": the creature is the target, what is on it is not (CR 115.1). */
const strips: P<Steps> = map(seq(word('destroy', 'return'), word('all'), filterPhrase, lit('attached to'), target, opt(lit("to their (owners'|owner's) hands"))), ([verb, , f, , to, home]): Steps | null =>
  ((verb === 'return') !== (home !== undefined) || (!f.plural && f.f.subtypes?.join() !== 'Equipment') || f.f.attachedTo || to.t !== 'target' || to.req.what !== 'object' || to.req.max !== 1 || to.req.min !== 1 ? null : [{ op: 'aim', what: to }, { op: verb === 'return' ? 'returnToHand' : 'destroy', what: { t: 'each', filter: { ...f.f, attachedTo: 'that' } } }]));
const unattachAll: P<Steps> = alt(
  map(seq(lit('unattach all equipment from'), objectRef), ([, from]) => one({ op: 'unattach', from })),
  map(lit('unattach ~'), () => one({ op: 'unattach', from: { t: 'self' }, itself: true })),
);

/** A printed +N/+N: an X in it is not read here. */
const fixedPt = tok((tk) => (tk.k === 'pt' && /^[+-]\d+$/.test(tk.p) && /^[+-]\d+$/.test(tk.t) ? [Number(tk.p), Number(tk.t)] : null));
// "Exile target Equipment, or creatures ... get -3/-0": the one target is optional, and without it the other thing is done.
// The other thing is read where it is a pump of its own, or any other one instruction.
const otherThing: P<Steps> = alt<P<Steps>[]>(
  map(seq(filterPhrase, word('get', 'gets'), fixedPt, lit('until end of turn')), ([f, , [p, t]]) =>
    one({ op: 'pump', what: { t: 'each', filter: f.f }, p: (p as number) + 0, t: (t as number) + 0, dur: 'untilEOT' })),
  lazy(() => clause),
);
// (The target is spelled out: a general target phrase would take "or creatures ..." as more of what may be targeted.)
const exileTargetOr: P<Steps> = map(seq(lit('exile target equipment'), punct(','), word('or'), otherThing), ([, , , rest]): Steps | null => {
  if (rest === null) return null;
  const what: Ref = { t: 'target', i: 0, req: { what: 'object', filter: { subtypes: ['Equipment'] }, min: 0, max: 1, text: 'target Equipment' } };
  return one({ op: 'if', cond: { c: 'targeted', i: 0 }, then: { steps: [{ op: 'exile', what }] }, otherwise: { steps: rest } });
});

const poisonLines: P<Steps> = alt<P<Steps>[]>(
  map(lit("that source's controller gets a poison counter"), () => one({ op: 'counters', kind: 'poison', n: 1, on: { t: 'player', p: 'controllerOfSource' } })),
  map(seq(lit('if target player has fewer than'), number, lit('poison counters'), punct(','), lit('they get a number of poison counters equal to the difference')), ([, n]) => one({ op: 'counters', kind: 'poison', n: { poisonShortOf: n }, on: { t: 'target', i: 0, req: { what: 'player', players: 'any', min: 1, max: 1, text: 'target player' } } })),
  map(lit('counter target spell if its controller is poisoned'), () => {
    const what: Ref = { t: 'target', i: 0, req: { what: 'object', filter: { zone: 'stack' }, min: 1, max: 1, text: 'target spell' } };
    return one({ op: 'if', cond: { c: 'controllerPoisoned', what }, then: { steps: [{ op: 'counter', what }] } });
  }),
  map(seq(lit('each creature your opponents control gets'), fixedPt, lit('until end of turn for each poison counter its controller has')), ([, pt]) => {
    const [p, t] = pt as number[];
    return one({ op: 'pump', what: { t: 'each', filter: { types: ['creature'], controller: 'opponent' } }, p: p as number, t: t as number, dur: 'untilEOT', perPoison: true });
  }),
  map(seq(lit('if x is'), number, lit('or more'), punct(','), lit('destroy all other creatures')), ([, n]) =>
    one({ op: 'if', cond: { c: 'compare', a: { x: true }, cmp: '>=', b: n }, then: { steps: [{ op: 'destroy', what: { t: 'each', filter: { types: ['creature'] } }, spareThem: true }] } })),
);

/** "For each opponent who can't, you gain 4 life", "... put two +1/+1 counters on ~": so many times over, for all of them at once (CR 608.2c). */
const forEachWhoCannot: P<Steps> = map(seq(lit("for each opponent who can't"), punct(','), lazy(() => clause)), ([, , steps]): Steps | null => {
  const s = steps.length === 1 ? steps[0] : undefined;
  const mine = s && (((s.op === 'gainLife' || s.op === 'draw') && s.who === 'you') || (s.op === 'counters' && s.on.t === 'self') || (s.op === 'token' && !s.under && !s.attacking && !s.also));
  if (!mine || !('n' in s) || typeof s.n !== 'number') return null;
  return [{ ...s, n: s.n === 1 ? { opponentsWhoCouldNot: true } : { times: s.n, of: { opponentsWhoCouldNot: true } } } as StepIR];
});
const handLines: P<Steps> = alt<P<Steps>[]>(
  map(lit("for each opponent who can't, you draw a card"), () => one({ op: 'draw', who: 'you', n: { opponentsWhoCouldNot: true } })),
  // "discards two cards unless they discard a nonland card": the one card is offered first (CR 118.12a).
  map(seq(lit('each opponent discards'), count, cards, lit('unless they discard'), word('a', 'an'), filterPhrase), ([, n, , , , f]) => (f.plural ? null
    : one({ op: 'pay', who: 'eachOpponent', each: true, cost: { parts: [{ k: 'discard', what: { t: 'choose', filter: { ...f.f, zone: 'hand' } }, n: 1 }] }, otherwise: { steps: [{ op: 'discard', who: 'thatPlayer', n }] } }))),
  map(seq(lit('each opponent loses'), number, lit('life unless they discard'), count, cards), ([, life, , n]) =>
    one({ op: 'pay', who: 'eachOpponent', each: true, cost: { parts: [{ k: 'discard', what: { t: 'choose', filter: { zone: 'hand' } }, n }] }, otherwise: { steps: [{ op: 'loseLife', who: 'thatPlayer', n: life }] } })),
);

// Its ability works from hand (compile.ts).
const putSelfIn: P<Steps> = map(seq(lit('put ~ from your hand onto the battlefield'), opt(lit('tapped')), opt(lit('and attacking'))), ([, tapped, attacking]) =>
  (attacking && !tapped ? null : one({ op: 'move', what: { t: 'self' }, to: 'battlefield', ...(tapped ? { tapped: true as const } : {}), ...(attacking ? { attacking: true as const } : {}) })));

const goad: P<Steps> = map(seq(word('goad'), objectRef), ([, what]) => one({ op: 'goad', what }));

/** Two sentences, one instruction. */
const manaAcross: P<Steps> = alt(
  // "Choose a color. Add one mana of that color for each charge counter on ~"; "Add an amount of mana of that color equal to ...": all of it of one colour (CR 106.1b).
  map(seq(lit('choose a color'), punct('.'), lit('add one mana of that color'), forEach), ([, , , n]) => one({ op: 'addMana', choices: 'anyColor', n })),
  map(seq(lit('choose a color'), punct('.'), lit('add an amount of mana of that color equal to'), quantityPhrase), ([, , , n]) => one({ op: 'addMana', choices: 'anyColor', n })),
);
const manaStep: P<Steps> = alt(
  // "Add {R} for each charge counter on ~": the amount counted in counters (CR 106.1, 608.2h).
  map(seq(addMana, forEachCounter), ([s, each]) => (s.op === 'addMana' && s.n === 1 && Array.isArray(s.choices) && !s.combination ? one({ ...s, n: each, ...(s.choices.length > 1 ? { combination: true as const } : {}) }) : null)),
  map(addMana, one),
  map(addChosenMana, one),
);

/** One player, never a group: who may be told to choose. */
const CHOOSERS: readonly PlayerRef[] = ['you', 'thatPlayer', 'targetPlayer', 'targetOpponent', 'defendingPlayer', 'controllerOfIt', 'ownerOfIt'];

/** "Return a nonland card of an opponent's choice from your graveyard to your hand": you say which opponent, and they choose among your cards (CR 608.2d). */
const theirChoice: P<Steps> = map(seq(word('return'), word('a', 'an'), filterPhrase, lit("of an opponent's choice from your graveyard to your hand")), ([, , f]) =>
  (f.plural || f.f.zone !== undefined || f.f.controller !== undefined ? null : [
    { op: 'choosePlayer', from: 'opponent' }, { op: 'chooses', who: 'thatPlayer', filter: sortFilter({ ...f.f, controller: 'you', zone: 'graveyard' }), n: 1, any: true }, { op: 'returnToHand', what: { t: 'it' } }]));

const targetsEach = lazy(() => seq(targetPlayers, word('each')));
/** "Any number of target opponents each sacrifice a creature and lose 3 life": what follows "and" is theirs too (effect.ts chain). */
/**
 * "Any number of target players each create a 2/2 Zombie", "... each mill cards equal to the number of cards in their graveyard":
 * read as told to one target player, then said of all of them (CR 601.2c, 608.2c). An amount of "that target's" own is one
 * number there and not one for each, so it is only read where the reader has made turns of it (StepIR eachDoes).
 */
const eachOfTargets: P<Steps> = (t, i, c) => {
  const group = targetsEach(t, i, c);
  const verb = group && t[group.i];
  const told = verb?.k === 'word' ? TOLD[verb.w] : undefined;
  if (!group || !verb || told === undefined) return null;
  const [who] = group.v;
  const said = lex(who.other ? 'target opponent' : 'target player').map((tk) => ({ ...tk, from: verb.from, to: verb.from }));
  // "Each discard their hands": one hand each.
  const rest = t.slice(group.i + 1).map((tk, k) => (k === 1 && tk.k === 'word' && tk.w === 'hands' ? { ...tk, w: 'hand', raw: 'hand' } : tk));
  const to = i + said.length;
  const toks = [...t.slice(0, i), ...said, { ...verb, w: told, raw: told } as Token, ...rest];
  const whoRef: Ref = { t: 'target', i: 0, req: { what: 'player', players: who.other ? 'opponent' : 'any', min: who.min, max: who.max, text: who.text } };
  const whole = (body: readonly Token[]): Steps | null => { const r0 = clause(body, 0, c); return r0 && r0.i === body.length ? r0.v : null; };
  const own = amountOfTheirOwn(toks, i, c, whole);
  if (own?.length === 1 && own[0]?.op === 'eachDoes') return { v: [{ ...own[0], whoRef }], i: t.length };
  const r = clause(toks, i, c);
  const step = r?.v.length === 1 ? r.v[0] : undefined;
  if (!r || !step || r.i <= to) return null;
  const { who: actor, under, whoRef: _w, underRef: _u, ...more } = step as unknown as Record<string, unknown>;
  const aimed = (p: unknown): p is 'targetPlayer' | 'targetOpponent' => p === 'targetPlayer' || p === 'targetOpponent';
  const over = r.i - to + group.i;
  if ((!aimed(actor) && !aimed(under)) || /"t":"target"/.test(JSON.stringify(more))) return null;
  if (!/"target(Player|Opponent)"/.test(JSON.stringify(more))) return { v: [{ ...step, [aimed(actor) ? 'whoRef' : 'underRef']: whoRef } as StepIR], i: over };
  // "Their hand": the amount is each one's own, worked out as that player's turn comes.
  if (!aimed(actor) || step.op === 'eachDoes') return null;
  const { whoRef: _own, ...theirs } = step as unknown as Record<string, unknown>;
  const body = JSON.parse(JSON.stringify(theirs).replace(/"target(Player|Opponent)"/g, '"thatPlayer"')) as StepIR;
  return { v: [{ op: 'eachDoes', who: actor, whoRef, body: { steps: [body] } }], i: over };
};
const sacrificeOfTargets: P<Steps> = map(seq(targetPlayers, opt(word('each')), word('sacrifice'), given), ([t, , , g]): Steps | null =>
  (g.filter.controller !== undefined && g.filter.controller !== 'thatPlayer' ? null : [{ op: 'playerSacrifices', who: t.other ? 'targetOpponent' : 'targetPlayer', whoRef: { t: 'target', i: 0, req: { what: 'player', players: t.other ? 'opponent' : 'any', min: t.min, max: t.max, text: t.text } }, ...g }]));

/**
 * Choices made as the effect resolves (CR 608.2d), none of them a target (CR 115.1):
 * "choose an opponent" / "choose another player" / "choose a player" (what follows says "that
 * player"), and "target opponent chooses a creature they control" (what follows says "it").
 */
const choices: P<Steps> = alt(
  map(seq(opt(word('you')), word('choose'), alt(lit('an opponent'), lit('a player')), lit('at random'), opt(lit("that ~ didn't attack during your last combat"))), ([, , who, , last]) =>
    one({ op: 'choosePlayer', from: who === 'a player' ? 'any' : 'opponent', random: true, ...(last === undefined ? {} : { notAttacked: true as const }) })),
  // Of a spell just cast (CR 702.88a).
  map(seq(objectRef, lit("can't be countered")), ([what]): Steps | null => ((what.t === 'it' && what.noun === 'spell') || (what.t === 'target' && what.req.what === 'object' && what.req.filter?.zone === 'stack') ? [{ op: 'uncounterable', what }] : null)),
  map(seq(objectRef, lit('gains rebound')), ([what]): Steps | null => (what.t === 'it' ? [{ op: 'grantRebound', what }] : null)),
  // "Put a +1/+1 counter on a creature you control": one of yours, chosen as this happens (CR 608.2d), no target.
  map(seq(lit('put'), count, tok((tk) => (tk.k === 'pt' && tk.p === '+1' && tk.t === '+1' ? '+1/+1' : null)), word('counter', 'counters'), word('on'), word('a', 'an'), filterPhrase), ([, n, kind, , , , f]): Steps | null =>
    (f.f.controller !== 'you' || (f.f.zone !== undefined && f.f.zone !== 'battlefield') || f.plural ? null : [{ op: 'chooses', who: 'you', filter: (({ controller: _c, ...rest }) => rest)(f.f), n: 1 }, { op: 'counters', kind, n, on: { t: 'it' } }])),
  // "Put two cards from your hand on top of your library in any order": the last one chosen ends on top.
  map(seq(lit('put'), count, word('card', 'cards'), lit('from your hand on'), alt(map(lit('top of'), () => 'top' as const), map(lit('the bottom of'), () => 'bottom' as const)), lit('your library'), opt(lit('in any order'))), ([, n, , , pos]): Steps =>
    [{ op: 'chooses', who: 'you', filter: { zone: 'hand' }, n }, { op: 'move', what: { t: 'it' }, to: 'library', pos }]),
  map(seq(opt(word('you')), lit('choose an opponent with the most life among your opponents')), () => one({ op: 'choosePlayer', from: 'opponent', mostLife: true })),
  map(seq(opt(word('you')), word('choose'), alt(lit('an opponent'), lit('another player'))), () => one({ op: 'choosePlayer', from: 'opponent' })),
  map(seq(opt(word('you')), word('choose'), lit('a player with the most life or tied for most life')), () => one({ op: 'choosePlayer', from: 'any', mostLife: true })),
  // Only after "if a player has more ... than each other player" (sameWords.ts): there is one, and nobody is tied with them.
  map(seq(lit('choose the one player'), alt<P<Quantity>[]>(map(lit('with the most life'), () => ({ lifeOf: 'thatPlayer' as const })), map(lit('who has the most cards in hand'), () => ({ cards: 'hand' as const, of: 'thatPlayer' as const })),
    map(seq(lit('who controls the most'), counted), ([, f]) => ({ count: sortFilter({ ...f, controller: 'thatPlayer' }) })))), ([, most]) => one({ op: 'choosePlayer', from: 'any', most })),
  map(seq(lit('reveal the top card of your library to counter'), alt(lit('that spell'), lit('it')), lit('if their mana values match')), () => one({ op: 'counter', what: { t: 'it' }, ifTopMatches: true })),
  map(lit('return ~ to the battlefield attached to that creature'), () => one({ op: 'move', what: { t: 'self' }, to: 'battlefield', attachTo: { t: 'it' } })),
  map(seq(lit('return each aura card from your graveyard to the battlefield'), lit('on creatures only')), () => one({ op: 'move', what: { t: 'each', filter: { subtypes: ['Aura'], controller: 'you', zone: 'graveyard' } }, to: 'battlefield', creatureHostsOnly: true })),
  changesTarget,
  map(seq(opt(word('you')), word('choose'), lit('a player')), () => one({ op: 'choosePlayer', from: 'any' })),
  // "Each opponent chooses a creature with the greatest mana value among creatures they control": one of those tied for it.
  map(seq(who, word('chooses'), given), ([p, , g]) => (g.greatest === undefined || (p !== 'eachPlayer' && p !== 'eachOpponent' && p !== 'targetOpponent') ? null : one({ op: 'chooses', who: p, filter: g.filter, n: g.n, greatest: g.greatest, ...(g.greatestOf ? { greatestOf: g.greatestOf } : {}) }))),
  // "Choose a creature with the least power": you choose among those tied for it (CR 608.2d).
  map(seq(opt(word('you')), word('choose'), word('a', 'an'), withExtreme), ([, , , f]) => (f.plural || (f.f.zone === 'hand' || f.f.zone === 'library') ? null : one({ op: 'chooses', who: 'you', filter: f.f, n: 1, any: true }))),
  map(seq(word('destroy'), word('a', 'an'), withExtreme), ([, , f]): Steps | null => (f.plural || (f.f.zone ?? 'battlefield') !== 'battlefield' ? null : [{ op: 'chooses', who: 'you', filter: f.f, n: 1, any: true }, { op: 'destroy', what: { t: 'it' } }])),
  // "Choose a creature at random", whoever controls it.
  map(seq(opt(word('you')), word('choose'), word('a', 'an'), filterPhrase, lit('at random')), ([, , , f]) =>
    (f.plural || (f.f.zone !== undefined && f.f.zone !== 'battlefield') ? null : one({ op: 'chooses', who: 'you', filter: f.f, n: 1, any: true, random: true }))),
  // "Exile an instant or sorcery card at random from your graveyard", "return two creature cards at random from your graveyard to the battlefield".
  map(seq(word('exile', 'return'), count, filterPhrase, lit('at random from your graveyard'), opt(alt(map(lit('to your hand'), () => 'hand' as const), map(lit('to the battlefield'), () => 'battlefield' as const)))), ([verb, n, f, , to]): StepIR[] | null => {
    if ((verb === 'exile') !== (to === undefined) || (f.f.zone !== undefined && f.f.zone !== 'graveyard') || f.f.controller !== undefined) return null;
    const pick: StepIR = { op: 'chooses', who: 'you', filter: sortFilter({ ...f.f, zone: 'graveyard', controller: 'you' }), n, any: true, random: true };
    return [pick, to === undefined ? { op: 'exile', what: { t: 'it' } } : to === 'hand' ? { op: 'returnToHand', what: { t: 'it' } } : { op: 'move', what: { t: 'it' }, to: 'battlefield', under: 'you' }];
  }),
  map(seq(who, word('chooses', 'choose'), count, filterPhrase, opt(alt(map(lit('they control'), () => 'battlefield' as const), map(lit('in their graveyard'), () => 'graveyard' as const)))), ([p, , n, f, where]) => {
    // "Target opponent chooses a creature card in their graveyard" (CR 608.2d): no target.
    if (where === 'graveyard') return !CHOOSERS.includes(p) || p === 'you' || f.plural || f.f.zone !== undefined || f.f.controller !== undefined ? null : one({ op: 'chooses', who: p, filter: sortFilter({ ...f.f, zone: 'graveyard' }), n });
    // "Each player chooses a creature", "each player chooses an artifact you don't control": whoever controls it, as the words say.
    if (p !== 'you' && where === undefined && CHOOSERS.includes(p) && (f.f.zone === undefined || f.f.zone === 'battlefield') && (f.f.controller === undefined || f.f.controller === 'opponent')) return one({ op: 'chooses', who: p, filter: f.f, n, any: true });
    // Their own permanents only: "a creature you control" chosen by somebody else is not read.
    const theirs = f.f.controller === undefined || f.f.controller === 'thatPlayer' || (p === 'you' && f.f.controller === 'you');
    if (!CHOOSERS.includes(p) || !theirs || (f.f.zone !== undefined && f.f.zone !== 'battlefield')) return null;
    const { controller: _c, ...filter } = f.f;
    // "Choose a creature that dealt damage to it": whoever controls it.
    return one({ op: 'chooses', who: p, filter, n, ...(p === 'you' && f.f.controller === undefined && (f.f.dealtDamageTo || f.f.hasDealtDamage?.to) ? { any: true as const } : {}) });
  }),
);

type OneShotRule = Extract<StepIR, { op: 'rule' }>['rule'];
const ruleWords: P<OneShotRule[]> = alt<P<OneShotRule[]>[]>(
  map(lit("can't attack or block"), () => ['cantAttack', 'cantBlock'] as OneShotRule[]),
  map(lit("can't be blocked"), () => ['cantBeBlocked'] as OneShotRule[]),
  map(lit("can't block"), () => ['cantBlock'] as OneShotRule[]),
  map(lit("can't attack"), () => ['cantAttack'] as OneShotRule[]),
  map(lit("can't be sacrificed"), () => ['cantBeSacrificed'] as OneShotRule[]),
);
const nextUntap = alt(
  lit("(doesn't|don't) untap during (its|their) (controller's|controllers') next untap (step|steps)"),
  lit("(does|do) not untap during (its|their) (controller's|controllers') next untap (step|steps)"),
  lit("(doesn't|don't) untap during your next untap step"),
  lit("(don't|doesn't) untap during their next untap step"),
  // After "tap all creatures target player controls": the same step.
  lit("(don't|doesn't) untap during that player's next untap step"),
);

/** "can attack this turn as though it didn't have defender", or with "this turn" last (CR 702.3b). */
const despiteDefender = alt(
  lit("can attack this turn as though (it|they) didn't have defender"),
  lit("can attack as though (it|they) didn't have defender this turn"),
);

/** "If any of those cards remain exiled", "if you haven't cast it": of cards an instruction before exiled. */
const anyExiled = lit('if any of those cards remain exiled');
/** A sentence that begins with what the one before it spoke of, or with whose that is. */
const speaksOn = seq(punct('.'), opt(word('then')), opt(punct(',')), ahead(word('its', 'it', 'that')));

const stillExiled = alt(
  anyExiled, lit('if that card is still exiled'), lit('if that card remains exiled'),
  seq(lit("if you haven't"), word('cast', 'played'), alt(word('it'), lit('that card'), lit('the card'))),
);
/** What a delayed trigger may ask of the board, or of the one creature spoken of ("if it attacked this turn", CR 508.1). */
const ifThen: P<ConditionIR> = alt<P<ConditionIR>[]>(
  map(seq(word('if'), alt(word('it'), lit('that creature')), lit('attacked this turn')), () => ({ c: 'is' as const, what: { t: 'it' as const }, filter: { attackedThisTurn: true as const } })),
  effectIf,
);
const mayUseNone = lit("(its|their) activated abilities can't be activated");
/** "Its activated abilities can't be activated" (CR 602.5; mana abilities are activated abilities too, CR 605.1a): of what was just spoken of. */
const stops = (dur: Extract<StepIR, { op: 'rule' }>['dur']): StepIR => ({ op: 'rule', what: { t: 'it' }, rule: 'cantActivate', dur });

/** A rule change made by a resolving effect (CR 611.2): "target creature can't block this turn". */
const oneShotRule: P<Steps> = alt(
  // "Creatures dealt damage this way can't block this turn", "each creature dealt damage this way attacks this turn if able" (CR 608.2c, 611.2c).
  map(seq(dealtThisWay, ruleWords, duration), ([what, rules, dur]) => rules.map((rule): StepIR => ({ op: 'rule', what, rule, dur }))),
  map(seq(dealtThisWay, lit('(attacks|attack) this'), word('turn', 'combat'), lit('if able')), ([what, , span]) => one({ op: 'rule', what, rule: 'mustAttack', dur: 'untilEOT', ...(span === 'combat' ? { thisCombat: true as const } : {}) })),
  // "That creature can't attack during its controller's next turn" (CR 508.1c): in that turn and no other.
  map(seq(objectRef, lit("can't attack during its controller's next turn")), ([what]) => (what.t === 'each' ? null : one({ op: 'rule', what, rule: 'cantAttack', dur: 'untilEOT', nextTurn: true }))),
  map(seq(word('tap'), dealtThisWay), ([, what]) => one({ op: 'tap', what })),
  map(seq(mayUseNone, duration), ([, dur]) => one(stops(dur))),
  map(seq(lit("that (permanent|creature|artifact)'s activated abilities can't be activated"), duration), ([, dur]) => one(stops(dur))),
  // "Until your next turn, it can't attack or block, and its activated abilities can't be activated."
  map(seq(duration, punct(','), objectRef, ruleWords, opt(punct(',')), word('and'), mayUseNone), ([dur, , what, rules]) =>
    [...rules.map((rule, i): StepIR => ({ op: 'rule', what: i === 0 ? what : { t: 'it' }, rule, dur })), stops(dur)]),
  // "Until your next turn, those creatures can't block."
  map(seq(duration, punct(','), objectRef, ruleWords), ([dur, , what, rules]) =>
    rules.map((rule, i): StepIR => ({ op: 'rule', what: i === 0 ? what : { t: 'it' }, rule, dur }))),
  map(seq(objectRef, ruleWords, duration), ([what, rules, dur]) =>
    rules.map((rule, i): StepIR => ({ op: 'rule', what: i === 0 ? what : { t: 'it' }, rule, dur }))),
  map(seq(alt(objectRef, map(word('they'), (): Ref => ({ t: 'it' }))), nextUntap), ([what]) => one({ op: 'rule', what, rule: 'doesntUntap', dur: 'nextUntap' })),
  map(seq(objectRef, lit("doesn't untap during its controller's next"), number, lit('untap steps')), ([what, , steps]) => (steps < 2 ? null : one({ op: 'rule', what, rule: 'doesntUntap', dur: 'nextUntap', steps }))),
  // "That creature doesn't untap during its controller's untap step for as long as you control ~" (CR 502.3, 611.2b).
  map(seq(alt(objectRef, map(word('they'), (): Ref => ({ t: 'it' }))), alt(lit("(doesn't|don't) untap during (its|their) (controller's|controllers') untap (step|steps)")), duration), ([what, , dur]) =>
    (dur === 'untilEOT' ? null : one({ op: 'rule', what, rule: 'doesntUntap', dur }))),
  // CR 510.1: it deals no combat damage; anything else that deals damage goes on doing so.
  map(seq(objectRef, lit('(assigns|assign) no combat damage this'), word('turn', 'combat')), ([what, , span]) => (what.t === 'player' || (what.t === 'target' && what.req.what !== 'object') ? null : one({ op: 'rule', what, rule: 'assignsNone', dur: 'untilEOT', ...(span === 'combat' ? { thisCombat: true as const } : {}) }))),
  map(seq(objectRef, despiteDefender), ([what]) => one({ op: 'rule', what, rule: 'ignoresDefender', dur: 'untilEOT' })),
  map(seq(objectRef, lit('(attacks|attack) this'), word('turn', 'combat'), lit('if able')), ([what, , span]) => one({ op: 'rule', what, rule: 'mustAttack', dur: 'untilEOT', ...(span === 'combat' ? { thisCombat: true as const } : {}) })),
);

/** Whose library: "target player's", "that player's". */
const someLibrary = alt<P<PlayerRef>[]>(
  map(lit('your library'), () => 'you' as const), map(lit("target player's library"), () => 'targetPlayer' as const), map(lit("target opponent's library"), () => 'targetOpponent' as const), map(lit("that player's library"), () => 'thatPlayer' as const),
);
/**
 * "Cloak the top card of target player's library" (CR 701.58), "manifest the top card of that player's library" (CR 701.40):
 * you get the creature. "Manifest the top two cards of your library", "manifest a card from your hand", "manifest a number of
 * cards from the top of your library equal to ...". "Its controller manifests the top card of their library": that player gets it.
 */
const cloak: P<Steps> = alt<P<Steps>[]>(
  map(seq(opt(word('you')), word('cloak', 'manifest'), alt<P<{ n: Quantity; who: PlayerRef; hand?: true }>[]>(
    map(seq(lit('the top card of'), someLibrary), ([, who]) => ({ n: 1, who })),
    map(seq(lit('the top'), amount, lit('cards of'), someLibrary), ([, n, , who]) => ({ n, who })),
    map(seq(lit('a number of cards from the top of your library'), equalTo), ([, n]) => ({ n, who: 'you' as const })),
    map(seq(alt(map(lit('a card'), () => 1 as Quantity), map(seq(amount, word('cards')), ([n]) => n)), lit('from your hand')), ([n]) => ({ n, who: 'you' as const, hand: true as const })),
  )), ([, verb, { n, who, hand }]): Steps => one({ op: 'cloak', who, ...(verb === 'manifest' ? { manifest: true as const, ...(who === 'you' ? {} : { mine: true as const }) } : {}), ...(n === 1 ? {} : { n }), ...(hand ? { hand } : {}) })),
  map(seq(alt(map(lit('its controller'), () => 'controllerOfIt' as const), map(lit('that player'), () => 'thatPlayer' as const)), lit('manifests the top card of their library')), ([who]) => one({ op: 'cloak', who, manifest: true })),
);
/** "Up to two target players each manifest two cards from their hands. For each card manifested this way, you draw a card." */
const manifestHands: P<Steps> = map(seq(lit('up to'), number, lit('target players each manifest'), amount, lit('cards from their hands'), lazy(() => breakWord), lit('for each card manifested this way'), opt(punct(',')), lit('you draw a card')), ([, max, , n]): Steps => [
  { op: 'cloak', who: 'targetPlayer', whoRef: { t: 'target', i: 0, req: { what: 'player', players: 'any', min: 0, max, text: 'up to ' + max + ' target players' } }, manifest: true, hand: true, n },
  { op: 'draw', who: 'you', n: { result: 'entered' } },
]);
const notTaken: P<{ to: 'graveyard' | 'library'; pos?: 'bottom' }> = map(seq(lit("if you don't put"), alt(word('it'), lit('(the|that) card')), lit('into your hand'), opt(punct(',')), lit('you may put'), alt(word('it'), lit('that card')), alt(
  map(lit('into your graveyard'), () => ({ to: 'graveyard' as const })), map(lit('on the bottom of your library'), () => ({ to: 'library' as const, pos: 'bottom' as const })))), ([, , , , , , to]) => to);
/** The words up to the end of the sentence, a name: capitals, small joining words and commas, nothing else. */
const restOfSentence: P<true> = (t, i) => {
  let at = i;
  while (t[at] && !(t[at]!.k === 'punct' && (t[at] as { p: string }).p === '.')) {
    const tk = t[at] as Token;
    if (tk.k === 'word' ? !(/^[A-Z]/.test(tk.raw) || ['the', 'of', 'and', 'in', 'to'].includes(tk.w)) : !(tk.k === 'self' || (tk.k === 'punct' && tk.p === ','))) return null;
    at++;
  }
  return at > i && t[i]!.k !== 'punct' ? { v: true, i: at } : null;
};
/** "exile them, then meld them into ~" (CR 701.42): what "them" are is the "if" of the ability (compile.ts settleOwnWords). */
const meld: P<Steps> = alt<P<Steps>[]>(
  // "... into Mara, the Whole": what the other side of the source is called, to the end of the sentence.
  map(seq(lit('exile them'), opt(punct(',')), lit('then meld them into'), restOfSentence), () => one({ op: 'meld', names: [] })),
  map(seq(lit('exile them'), opt(punct(',')), lit('then meld them into ~')), () => one({ op: 'meld', names: [] })));
/** "Flip this creature", "flip it" (CR 710.4). */
const flipOver: P<Steps> = map(seq(word('flip'), objectRef), ([, what]) => (what.t === 'self' || what.t === 'it' ? one({ op: 'flipOver', what }) : null));
const transform: P<Steps> = map(seq(word('transform'), objectRef), ([, what]) => one({ op: 'transform', what }));

/** "the top card of your library", "the top three cards of your library". */
const topCards: P<Quantity> = alt(
  map(lit('the top card of your library'), () => 1 as Quantity),
  map(seq(lit('the top'), amount, lit('cards of your library')), ([, n]) => n),
);
const breakWord = alt(punct('.'), seq(punct(','), opt(word('then', 'and'))), word('then', 'and'));
const thoseCards = alt(word('it', 'them'), lit('that card'), lit('those cards'), lit('cards exiled this way'));
const impulseDur: P<'untilEOT' | 'untilYourNextTurn' | 'untilEndOfYourNextTurn'> = alt(
  map(alt(lit('this turn'), lit('until end of turn')), () => 'untilEOT' as const),
  // Through that turn's cleanup step, not only up to its start (CR 611.2b, 514.2).
  map(lit('until the end of your next turn'), () => 'untilEndOfYourNextTurn' as const),
  map(lit('until your next turn'), () => 'untilYourNextTurn' as const),
);

/** "Exile the top card of your library. You may play it this turn." */
const impulse: P<Steps> = alt(
  // "Exile the top X cards of your library, where X is .... You may play those cards until your next end step."
  // (The X stays X here: the sentence's own "where X is" fills it in, effectBody.)
  // In one sentence ("..., where X is ..., then you may play those cards ...") nothing fills it in later: the X is what was said here.
  map(seq(word('exile'), topCards, opt(whereX), alt(map(punct('.'), () => true), map(breakWord, () => false)), lit('you may play'), thoseCards, alt(impulseDur, map(alt(lit('until your next end step'), lit('until the beginning of your next end step')), () => 'untilYourNextEndStep' as const))),
    ([, n, x, ends, , , dur]) => (x !== undefined && !(typeof n === 'object' && 'x' in n) ? null : one({ op: 'impulse', who: 'you', n: x !== undefined && !ends ? x : n, dur }))),
  map(seq(word('exile'), topCards, breakWord, lit('you may play'), thoseCards, impulseDur), ([, n, , , , dur]) => one({ op: 'impulse', who: 'you', n, dur })),
  map(seq(word('exile'), topCards, breakWord, impulseDur, opt(punct(',')), lit('you may play'), thoseCards), ([, n, , dur]) => one({ op: 'impulse', who: 'you', n, dur })),
);

const anyOrder = opt(alt(lit('in any order'), lit('in a random order')));
const restWhere: P<'bottom' | 'top' | 'graveyard' | 'hand'> = alt(
  map(seq(alt(lit('on the bottom'), lit('at the bottom')), opt(lit('of your library')), anyOrder), () => 'bottom' as const),
  map(seq(opt(word('back')), lit('on top of your library'), anyOrder), () => 'top' as const),
  map(lit('into your graveyard'), () => 'graveyard' as const),
  map(lit('into your hand'), () => 'hand' as const),
);
const takeTo: P<'hand' | 'battlefield'> = alt(map(lit('into your hand'), () => 'hand' as const), map(lit('onto the battlefield'), () => 'battlefield' as const));
const theRest = seq(breakWord, opt(word('put')), alt(lit('the rest'), lit('the other'), lit('the others')), opt(lit('of the cards')));
const takeCount: P<Quantity> = alt(map(word('one', 'a', 'an'), () => 1 as Quantity), amount);

const thatOrActive = lazy(() => alt(lit('that player'), lit('the active player')));
/** "That player adds {G}{G}" (CR 106.4): into that player's own pool. */
const theyAdd: P<Steps> = (t, i, c) => {
  const target = lit('target player')(t, i, c);
  const who = target ?? thatOrActive(t, i, c);
  const verb = who ? t[who.i] : undefined;
  if (!who || verb?.k !== 'word' || verb.w !== 'adds') return null;
  const r = addMana(t.map((tk, k) => (k === who.i ? { ...verb, w: 'add', raw: 'add' } : tk)), who.i, c);
  const s = r?.v;
  // "Target player adds one mana of any color": not a mana ability (CR 605.1a), and that player says which color.
  if (target) return r && s?.op === 'addMana' && (s.choices === 'anyColor' || (Array.isArray(s.choices) && s.choices.length === 1)) && !s.combination && !s.restriction ? { v: [{ ...s, who: 'targetPlayer', whoRef: { t: 'target', i: 0, req: { what: 'player', players: 'any', min: 1, max: 1, text: 'target player' } } }], i: r.i } : null;
  return r && s?.op === 'addMana' && (s.choices === 'anyColor' || (Array.isArray(s.choices) && s.choices.length === 1)) && !s.combination && !s.restriction ? { v: [{ ...s, who: 'thatPlayer' }], i: r.i } : null;
};
/** "You and target opponent each create a Treasure token", "you and that player each gain that much life": yours first, then theirs (CR 608.2c). */
const EACH_OF_BOTH: readonly StepIR['op'][] = ['draw', 'gainLife', 'loseLife', 'mill', 'token', 'discard'];
const bothOfYou: P<Steps> = map(seq(lit('you and'), alt(map(lit('that player'), () => 'thatPlayer' as const), map(lit('those players'), () => 'thosePlayers' as const), map(alt(lit('the controller of those creatures'), lit("that creature's controller")), () => 'controllerOfIt' as const), map(lit('target opponent'), () => 'targetOpponent' as const), map(lit('defending player'), () => 'defendingPlayer' as const)), word('each'), lazy(() => clause), opt(seq(alt(word('and'), seq(punct(','), word('then'))), lazy(() => clause)))), ([, other, , steps, more]): Steps | null => {
  // "... each draw a card and lose 1 life": both do the one, then both the other.
  if (more) { const [a, b] = [forBoth(steps, other), forBoth(more[1], other)]; return a && b && [...a, ...b]; }
  return forBoth(steps, other);
});
function forBoth(steps: Steps, other: PlayerRef): Steps | null {
  const [s] = steps;
  if (steps.length !== 1 || !s || !EACH_OF_BOTH.includes(s.op) || /"t":|"thatPlayer"|"controller"/.test(JSON.stringify(s))) return null;
  if (s.op === 'token') return s.under !== undefined || s.attacking || s.blocking || s.attachTo || s.spec.copyOf ? null : [s, { ...s, under: other, withLast: true }];
  return 'who' in s && s.who === 'you' ? [s, { ...s, who: other } as StepIR] : null;
}
/** "You and target opponent each draw two cards" (CR 608.2c). */
const youAndOpponentDraw: P<Steps> = map(seq(lit('you and target opponent each draw'), count, word('cards', 'card')), ([, n]): Steps => [
  { op: 'draw', who: 'you', n },
  { op: 'draw', who: 'targetOpponent', n, whoRef: { t: 'target', i: 0, req: { what: 'player', players: 'opponent', min: 1, max: 1, text: 'target opponent' } } },
]);

/** "Look at the top three cards of your library. Put one of them into your hand and the rest on the bottom." */
const dig: P<Steps> = alt<P<Steps>[]>(
  // "You may look at the top X cards of your library, where X is that creature's power. If you do, put one of those cards on top of your library and the rest on the bottom".
  map(seq(opt(lit('you may')), lit('look at'), topCards, opt(whereX), breakWord, opt(seq(lit('if you do'), opt(punct(',')))), word('put'), word('one'), alt(lit('of those cards'), lit('of them')), opt(word('back')), lit('on top of your library'), theRest, lit('on the bottom of your library'), opt(lit('in any order'))),
    ([may, , n0, x, , did, , , , , , , , order]) => {
      const n = x === undefined ? n0 : typeof n0 === 'object' && 'x' in n0 ? x : null;
      if (n === null || (may === undefined) !== (did === undefined)) return null;
      const step: StepIR = { op: 'dig', who: 'you', n, take: 1, to: 'library', rest: 'bottom', ...(order === undefined ? {} : { order: true as const }) };
      return one(may === undefined ? step : { op: 'may', who: 'you', body: { steps: [step] } });
    }),
  map(seq(lit('look at the top five cards of your library'), breakWord, lit('as many times as you choose'), punct(','), lit('you may pay 1 life'), punct(','), lit('put those cards on the bottom of your library in any order'), punct(','), lit('then look at the top five cards of your library'), breakWord, lit('then shuffle and put the last cards you looked at this way on top in any order')), (): Steps => [{ op: 'vault' }]),
  map(seq(lit('choose a color'), breakWord, lit('another target creature you control gains toxic 1 and hexproof from that color until end of turn'), breakWord, lit("it can't be blocked by creatures of that color this turn")), (): Steps => [{ op: 'colorShield', what: { t: 'target', i: 0, req: { what: 'object', filter: { types: ['creature'], controller: 'you', other: true }, min: 1, max: 1, text: 'another target creature you control' } } }]),
  map(seq(lit("create a token that's a copy of it at the beginning of the next end step"), breakWord, lit('the token enters with half that many'), counterKind, lit('counters on it'), punct(','), lit('rounded down')), ([, , , kind]): Steps | null => (kind === '+1/+1' ? [{ op: 'splitCopy' }] : null)),
  map(seq(lit('put a blight counter on it'), breakWord, lit('then for each blight counter on it'), punct(','), lit('each opponent loses 4 life unless that player sacrifices a nonland permanent of their choice or discards a card')), (): Steps => [{ op: 'counters', kind: 'blight', n: 1, on: { t: 'it' } }, { op: 'blightToll', on: { t: 'it' } }]),
  map(seq(lit('draw a card'), breakWord, lit("then if you've done all four this turn"), punct(','), lit('transform ~')), (): Steps => [{ op: 'draw', who: 'you', n: 1 }, { op: 'transformIfAllBent' }]),
  map(seq(lit('its controller chooses target permanent another player controls that shares a card type with it'), breakWord, lit('exchange control of those permanents')), (): Steps => [{ op: 'exchangeControl', a: { t: 'it' }, b: { t: 'target', i: 0, req: { what: 'object', min: 1, max: 1, ofItsController: true, text: 'target permanent another player controls that shares a card type with it' } } }]),
  map(lit('return enchanted creature card to the battlefield under your control and attach ~ to it'), (): Steps => [{ op: 'animate' }]),
  map(lit('put enchanted creature card onto the battlefield tapped under your control and attach ~ to it'), (): Steps => [{ op: 'animate', tapped: true }]),
  // (sameWordsTriggers.ts writes the two sentences of such a card as this one.)
  map(seq(lit('raise target creature card from a graveyard with ~')), (): Steps => [{ op: 'animate', what: { t: 'target', i: 0, req: { what: 'object', filter: { types: ['creature'], zone: 'graveyard' }, min: 1, max: 1, text: 'target creature card from a graveyard' } } }]),
  map(seq(word('create'), alt(map(seq(lit('~'), punct(',')), () => '~'), lazy(() => saidName)), lit('a legendary 10/10 construct artifact creature token with flying'), punct(','), lit('vigilance'), punct(','), lit('trample'), punct(','), lit('lifelink'), punct(','), lit("and haste that's all colors"), breakWord, lit('when that token leaves the battlefield'), punct(','), lit("return all cards exiled with ~ except ~ to the battlefield tapped under their owners' control")),
    ([, name]): Steps => [{ op: 'token', n: 1, spec: { name, colors: ['W', 'U', 'B', 'R', 'G'], supertypes: ['legendary'], types: ['artifact', 'creature'], subtypes: ['Construct'], power: 10, toughness: 10,
      abilities: (['flying', 'vigilance', 'trample', 'lifelink', 'haste'] as const).map((kw) => keywordAbility(kw)) } }, { op: 'returnPaidWith' }]),
  // Cipher, as sameWords.ts writes it out (CR 702.99a).
  map(lit('you may exile ~ encoded on a creature you control'), (): Steps => [{ op: 'cipher' }]),
  // "Copy the exiled card. If you do, you may cast the copy": one choice, made as the copy is cast.
  map(seq(opt(lit('you may')), lit('copy the exiled card'), breakWord, lit('if you do'), punct(','), lit('you may cast the copy without paying its mana cost')), (): Steps => [{ op: 'castNow', what: { t: 'linked', key: 'exiled' }, free: true, optional: true, copy: true }]),
  // Look deep, show up to two, and where they go depends on the bargain (CR 702.166).
  map(seq(lit('look at the top twenty cards of your library'), breakWord, lit('you may reveal up to two creature cards from among them'), breakWord, lit("if ~ 's additional cost was paid"), punct(','), lit('put the revealed cards onto the battlefield'), breakWord, lit('otherwise'), punct(','), lit('put the revealed cards into your hand'), breakWord, opt(word('then')), word('shuffle')), (): Steps => {
    const dig = (to: 'battlefield' | 'hand'): StepIR => ({ op: 'dig', who: 'you', n: 20, take: 2, filter: { types: ['creature'] }, to, rest: 'bottom', random: true, revealTaken: true });
    return [{ op: 'if', cond: { c: 'extraPaid' }, then: { steps: [dig('battlefield')] }, otherwise: { steps: [dig('hand')] } }, { op: 'shuffle', who: 'you' }];
  }),
  map(seq(lit('choose a player'), breakWord, lit('they put two +1/+1 counters on a creature they control'), breakWord, lit('choose a second player to draw a card'), breakWord, opt(word('then')), lit('choose a third player to create two treasure tokens')), (): Steps => [{ op: 'threeGifts' }]),
  map(seq(lit('each opponent chooses money'), punct(','), lit('friends'), punct(','), lit('or secrets'), breakWord, lit('for each player who chose money'), punct(','), lit('you and that player each create a treasure token'), breakWord, lit('for each player who chose friends'), punct(','), lit('you and that player each create a 1/1 green and white citizen creature token'), breakWord, lit('for each player who chose secrets'), punct(','), lit('you and that player each draw a card')), (): Steps => [{ op: 'threeOffers' }]),
  map(seq(lit('each player reveals their hand'), punct(','), lit('chooses one card of each color from it'), punct(','), opt(word('then')), lit('discards all other nonland cards')), (): Steps => [{ op: 'keepOnePerColor' }]),
  map(seq(lit('search your library for up to four land cards with different names and reveal them'), breakWord, lit('an opponent chooses two of those cards'), breakWord, lit('put the chosen cards into your graveyard and the rest onto the battlefield tapped'), breakWord, word('shuffle')), (): Steps => [{ op: 'opponentSplits' }]),
  map(seq(lit('search your library for a land card and put it onto the battlefield'), breakWord, lit('each opponent may search their library for a land card and put it onto the battlefield'), breakWord, lit('for each opponent who searches a library this way'), punct(','), lit('search your library for a land card and put it onto the battlefield'), breakWord, opt(word('then')), lit('each player who searched a library this way shuffles')), (): Steps => [{ op: 'temptingLands' }]),
  map(seq(lit('for each creature exiled this way'), punct(','), lit('its controller searches their library for a basic land card'), breakWord, lit('those players put those cards onto the battlefield tapped'), breakWord, word('shuffle')), (): Steps => [{ op: 'search', who: 'controllerOfEach', filter: { types: ['land'], supertypes: ['basic'] }, to: 'battlefield', n: 1, tapped: true, shuffle: true }]),
  map(seq(lit('choose up to one target artifact'), punct(','), lit('up to one target creature'), punct(','), lit('and up to one target land'), breakWord, lit('untap the chosen permanents you control'), breakWord, lit("tap the chosen permanents you don't control")),
    () => one({ op: 'tapByControl', each: [{ t: 'target' as const, i: 0, req: { what: 'object' as const, filter: { types: ['artifact' as const] }, min: 0, max: 1, text: 'up to one target artifact' } }, { t: 'target' as const, i: 1, req: { what: 'object' as const, filter: { types: ['creature' as const] }, min: 0, max: 1, text: 'up to one target creature' } }, { t: 'target' as const, i: 2, req: { what: 'object' as const, filter: { types: ['land' as const] }, min: 0, max: 1, text: 'up to one target land' } }] })),
  // "Look at the top card of your library. If it's a creature card of the chosen type, you may reveal it and put it into your hand.":
  // one card looked at, taken only when it fits and shown only when taken; otherwise it stays where it is (CR 701.20).
  map(seq(lit('look at the top card of your library'), punct('.'), alt(lit("if it's"), lit('if it is')), word('a', 'an'), filterPhrase, punct(','), lit('you may reveal it and put it into your hand')),
    ([, , , , f]) => (f.plural ? null : one({ op: 'dig', who: 'you', n: 1, take: 1, filter: cardFilter(f.f), to: 'hand', rest: 'top', revealTaken: true }))),
  map(seq(alt(lit('look at'), word('reveal')), topCards, breakWord, word('put'), takeCount, opt(lit('of them')), takeTo, theRest, restWhere, not(seq(punct('.'), word('if')))),
    ([head, n, , , take, , to, , rest]) => one({ op: 'dig', who: 'you', n, take, to, rest: rest as 'bottom', ...(head === 'reveal' ? { reveal: true as const } : {}) })),
  // ("If ..., put two of them into your hand instead" after it, and "of those cards": digs.ts.)
  // "You may put one of them into your hand": any card fits (an empty filter), and taking none is allowed (CR 608.2d).
  map(seq(lit('look at'), topCards, breakWord, lit('you may put one of them'), takeTo, theRest, restWhere),
    ([, n, , , to, , rest]) => one({ op: 'dig', who: 'you', n, take: 1, filter: {}, to, rest: rest as 'bottom' })),
  map(seq(alt(lit('look at'), word('reveal')), topCards, breakWord, lit('you may reveal'), word('a', 'an'), filterPhrase, lit('from among them'), opt(word('and')), word('put'), alt(word('it'), lit('that card')), takeTo, theRest, restWhere),
    ([head, n, , , , f, , , , , to, , rest]) => one({ op: 'dig', who: 'you', n, take: 1, filter: cardFilter(f.f), to, rest: rest as 'bottom', ...(head === 'reveal' ? { reveal: true as const } : { revealTaken: true as const }) })),
  // "Put up to two land cards from among them onto the battlefield tapped and the rest on the bottom", and what a shortfall does.
  map(seq(lit('look at'), topCards, breakWord, opt(lit('you may')), lit('put up to'), amount, filterPhrase, lit('from among them onto the battlefield'), opt(word('tapped')), theRest, restWhere,
    opt(seq(breakWord, lit('if you put fewer than'), number, word('lands', 'cards'), lit('onto the battlefield this way'), punct(','), lit('proliferate a number of times equal to the difference')))),
    ([, n, , , , take, f, , tapped, , rest, short]) => (short && short[2] !== take ? null
      : one({ op: 'dig', who: 'you', n, take, filter: cardFilter(f.f), to: 'battlefield', rest: rest as 'bottom', ...(tapped ? { tapped: true as const } : {}), ...(short ? { shortProliferates: true as const } : {}) }))),
  // "Reveal any number of Soldier cards from among them and put them into your hand."
  map(seq(lit('look at'), topCards, breakWord, opt(lit('you may')), lit('reveal any number of'), filterPhrase, lit('from among them'), opt(word('and')), word('put'), word('them'), takeTo, theRest, restWhere),
    ([, n, , , , f, , , , , to, , rest]) => one({ op: 'dig', who: 'you', n, take: n, filter: cardFilter(f.f), to, rest: rest as 'bottom', revealTaken: true })),
  map(seq(alt(lit('look at'), word('reveal')), topCards, breakWord, lit('you may put'), word('a', 'an'), filterPhrase, lit('from among them'), takeTo, theRest, restWhere),
    ([head, n, , , , f, , to, , rest]) => one({ op: 'dig', who: 'you', n, take: 1, filter: cardFilter(f.f), to, rest: rest as 'bottom', ...(head === 'reveal' ? { reveal: true as const } : {}) })),
);

/**
 * "Reveal the top X cards of your library. Put all land cards from among them onto the battlefield
 * tapped and the rest on the bottom", "Look at the top five cards. You may put any number of
 * permanent cards from among them onto the battlefield and the rest into your hand" (CR 701.20,
 * 608.2d): which of them, how they enter, and the rest. Without "you may", "a land card" is taken
 * when there is one: that can only be told when the cards are revealed.
 */
const digAmong: P<Steps> = map(
  seq(alt(lit('look at'), word('reveal')), topCards, breakWord, opt(lit('you may')), word('put'),
    alt(map(lit('any number of'), () => 'any' as const), map(word('all'), () => 'all' as const), map(word('a', 'an'), () => 1 as const), map(seq(lit('up to'), number), ([, k]) => ({ upTo: k }))),
    filterPhrase, alt(map(lit('from among them'), () => false), map(lit('revealed this way'), () => true)), takeTo, opt(word('tapped')), opt(lit('and attacking')), theRest, restWhere),
  ([head, n, , may, , which, f, shown, to, tapped, attacking, , rest]): Steps | null => {
    if (attacking !== undefined && tapped === undefined) return null;
    if (f.f.controller !== undefined || (which === 1) === f.plural || (to === rest) || (tapped !== undefined && to !== 'battlefield')) return null;
    const reveal = head === 'reveal';
    if (shown && !reveal) return null;
    if (which === 'all' && (may !== undefined || !reveal)) return null;
    if (which === 1 && may === undefined && !reveal) return null;
    return one({ op: 'dig', who: 'you', n, take: which === 1 ? 1 : typeof which === 'object' ? which.upTo : n, filter: cardFilter(f.f), to, rest, ...(reveal ? { reveal: true as const } : {}),
      ...(tapped !== undefined ? { tapped: true as const } : {}), ...(attacking !== undefined ? { attacking: true as const } : {}), ...(which === 'all' ? { all: true as const } : {}), ...(which === 1 && may === undefined ? { must: true as const } : {}) });
  },
);

const digMore: P<Steps> = alt(digs(defineX), digOf(defineX), sinkOf);

/** "... on the bottom of your library in a random order": nobody knows which of them is where; "in any order": the player says (CR 401.4). */
const inSomeOrder = (p: P<Steps>): P<Steps> => (t, i, c) => {
  const r = p(t, i, c);
  const first = r?.v[0];
  // "You may look at the top four cards. If you do, ...".
  const may = first?.op === 'may' && first.body.steps.length === 1 && first.body.steps[0]?.op === 'dig' ? first : null;
  const s = may ? may.body.steps[0] : first;
  const one = (dug: StepIR): Steps => [may ? { ...may, body: { steps: [dug] } } : dug];
  if (!r || s?.op !== 'dig' || (s.rest !== 'bottom' && s.rest !== 'top')) return r;
  const at = lit('random order')(t, r.i - 2, c);
  if (at && at.i === r.i) return { v: one({ ...s, random: true }), i: r.i };
  const any = lit('any order')(t, r.i - 2, c);
  return any && any.i === r.i ? { v: one({ ...s, order: true }), i: r.i } : r;
};

/** A filter for cards in a library: "creature card" says nothing about a zone. */
function cardFilter(f: NonNullable<Extract<StepIR, { op: 'dig' }>['filter']>): NonNullable<Extract<StepIR, { op: 'dig' }>['filter']> {
  const out = { ...f };
  delete out.zone;
  return out;
}

/** "That player faces a villainous choice — They ..., or ...": two options, each a whole instruction, "they" being who faces it (CR 701.55a). */
function villainous(text: string, t: readonly Token[], s: number, e: number, c: Parameters<P<Steps>>[2]): StepIR | null {
  if (word('then')(t, s, c)) s += 1;
  const head = seq(alt<P<PlayerRef>[]>(map(lit('that player'), () => 'thatPlayer'), map(lit('each opponent'), () => 'eachOpponent'), map(lit('target opponent'), () => 'targetOpponent'), map(lit('defending player'), () => 'defendingPlayer')), lit('faces a villainous choice'), punct('—'))(t, s, c);
  if (!head || head.i >= e) return null;
  for (let u = head.i + 1; u < e; u++) {
    const or = at(t, u, seq(punct(','), word('or')), c);
    if (or === null || or >= e) continue;
    const modes = [t.slice(head.i, u), t.slice(or, e)].map((part) => {
      const said = saidOfThatPlayer(part);
      const steps = chain(text, said, 0, said.length, c);
      if (!steps.some((s) => s.op === 'manual')) return { steps };
      // "They exile cards from the top of their library until they exile a nonland card, then you may cast that card ...": over more than one instruction.
      const once = [...saidOfThatPlayer(part.slice(0, 2)), ...part.slice(2)];
      return { steps: effectBody(text, once, c, 0, once.length).steps };
    });
    if (modes.every((m) => m.steps.length > 0 && !JSON.stringify(m).includes('"op":"manual"'))) return { op: 'modal', who: head.v[0], min: 1, max: 1, modes };
  }
  return null;
}

/** Instructions that run over a full stop; effectBody tries them at the start of each sentence. */
/** "At the beginning of your next upkeep, pay {2}{B}. If you don't, you lose the game." (the Pacts, CR 603.7). */
const pactDebt: P<Steps> = map(
  seq(lit('at the beginning of your next upkeep'), punct(','), word('pay'), cost, punct('.'), lit("if you don't"), punct(','), lit('you lose the game')),
  ([, , , owed]): Steps => [{ op: 'delayed', when: { ev: 'step', step: 'upkeep', whose: 'your' }, body: { steps: [{ op: 'pay', who: 'you', cost: owed, otherwise: { steps: [{ op: 'loseGame', who: 'you' }] } }] } }]);

/** "You and that player each draw that many cards." */
const youAndThatDraw: P<Steps> = map(seq(lit('you and that player each draw'), thatMany, word('cards', 'card')), ([, n]): Steps => [{ op: 'draw', who: 'you', n }, { op: 'draw', who: 'thatPlayer', n }]);


/** "Destroy all green creatures or all white creatures": which of the two is chosen as it resolves (CR 608.2d); it is no modal spell (CR 700.2). */
const allOrAll: P<Steps> = map(
  seq(lit('destroy all'), filterPhrase, lit('or all'), filterPhrase, opt(seq(punct('.'), alt<P<true | ObjectFilter>[]>(map(lit("they can't be regenerated"), () => true as const), map(seq(filterPhrase, lit("destroyed this way can't be regenerated")), ([f]) => (f.plural && (f.f.zone ?? 'battlefield') === 'battlefield' ? f.f : null)))))),
  ([, a, , b, spared]): Steps | null => (!a.plural || !b.plural || (a.f.zone ?? 'battlefield') !== 'battlefield' || (b.f.zone ?? 'battlefield') !== 'battlefield' ? null
    : one({ op: 'modal', who: 'you', min: 1, max: 1, modes: [a, b].map((x) => ({ steps: [{ op: 'destroy' as const, what: { t: 'each' as const, filter: x.f }, ...(spared ? { noRegenerate: spared[1] } : {}) }] })) })));

/** "Search your library for a creature card, reveal it, put it into your hand or graveyard, then shuffle": which of the two is said as it resolves (CR 608.2d). */
const handOrYard: P<Steps> = (t, i, c) => {
  if (!lit('search your library for')(t, i, c)) return null;
  const at = t.findIndex((_tk, k) => k > i && lit('into your hand or graveyard')(t, k, c) !== null);
  const stop = t.findIndex((tk, k) => k > i && tk.k === 'punct' && tk.p === '.');
  if (at < 0 || (stop >= 0 && stop < at)) return null;
  const ways = [[...t.slice(0, at + 3), ...t.slice(at + 5)], [...t.slice(0, at + 2), ...t.slice(at + 4)]].map((toks) => libraryAcross(toks, i, c) ?? clause(toks, i, c));
  const [hand, yard] = ways;
  if (!hand || !yard || hand.i !== yard.i || hand.i <= at) return null;
  const after = seq(opt(punct(',')), opt(word('then')), word('shuffle'))(t, hand.i + 2, c);
  const shuffled = (steps: Steps): EffectIR => ({ steps: after && !steps.some((s) => s.op === 'shuffle') ? [...steps, { op: 'shuffle', who: 'you' }] : steps });
  return { v: [{ op: 'modal', who: 'you', min: 1, max: 1, modes: [shuffled(hand.v), shuffled(yard.v)] }], i: after?.i ?? hand.i + 2 };
};

const wheelHands: P<Steps> = map(seq(lit('each player discards'), alt(seq(alt(lit('all'), lit('each')), lit('the cards in their hand')), lit('all cards from their hand')), punct(','), lit('then draws that many cards'), opt(alt(map(lit('minus one'), () => 1), map(lit('plus one'), () => -1)))), ([, , , , less]) =>
  one({ op: 'wheel', who: 'eachPlayer', less: less ?? 0 }));
// "Each opponent loses 3 life unless they discard a card. If you're the monarch, instead ...": one of the two, as it resolves.
const payOrLose: P<Steps> = map(seq(lit('each opponent loses'), number, lit('life unless they discard'), count, word('card', 'cards')), ([, life, , n]) =>
  one({ op: 'pay', who: 'eachOpponent', each: true, cost: { parts: [{ k: 'discard', what: { t: 'choose', filter: { zone: 'hand' } }, n }] }, otherwise: { steps: [{ op: 'loseLife', who: 'thatPlayer', n: life }] } }));
const asMonarch: P<Steps> = map(seq(payOrLose, punct('.'), lit("if you're the monarch"), punct(','), word('instead'), payOrLose), ([plain, , , , , crowned]) =>
  one({ op: 'if', cond: { c: 'designated', as: 'monarch' }, then: { steps: crowned }, otherwise: { steps: plain } }));
/** "Any number of target players each mill two cards. If you're the monarch, each of those players mills ten cards instead" (CR 608.2c): the same players either way. */
const millsInstead: P<Steps> = map(seq(ahead(lit('any number of target players each mill')), lazy(() => clause), punct('.'), word('if'), lazy(() => condition), punct(','), lit('each of those players mills'), number, lit('cards instead')), ([, plain, , , cond, , , n]) => {
  const s = plain[0];
  if (plain.length !== 1 || s?.op !== 'mill' || s.whoRef?.t !== 'target' || /"t":"(?:it|target)"/.test(JSON.stringify(cond))) return null;
  return one({ op: 'if', cond, then: { steps: [{ ...s, n }] }, otherwise: { steps: [{ ...s, whoRef: { ...s.whoRef, i: SAME_PLAYERS } }] } });
});
// "... then creates that many 2/2 black Zombie creature tokens".
const wheelTokens: P<Steps> = map(seq(lit('each player discards'), alt(lit('all'), lit('each')), lit('the cards in their hand'), punct(','), lit('then creates that many 2/2 black zombie creature tokens')), () =>
  one({ op: 'wheel', who: 'eachPlayer', less: 0, token: { colors: ['B'], supertypes: [], types: ['creature'], subtypes: ['Zombie'], power: 2, toughness: 2, abilities: [] } }));
// "... then returns up to three cards from their graveyard to their hand".
const regrow: P<Steps> = map(seq(lit('each player returns up to'), count, lit('cards from their graveyard to their hand')), ([, n]) =>
  [{ op: 'chooses', who: 'eachPlayer', filter: { zone: 'graveyard' }, n, upTo: true }, { op: 'move', what: { t: 'it' }, to: 'hand' }] as Steps);
const lifeAsCreatures: P<Steps> = map(alt(lit("each player's life total becomes the number of creatures they control"), lit("each player's life total becomes the number of creatures that player controls")), () => [{ op: 'lifeToCreatures' }] as Steps);
const keepOneEach: P<Steps> = map(seq(lit('for each player'), punct(','), lit('choose a creature that player controls'), punct('.'), lit('each player sacrifices all creatures they control not chosen this way')), () => [{ op: 'keepOnly', who: 'eachPlayer', chooser: 'you', kinds: 'creature' }] as Steps);
/** "Choose target creature." (CR 115.1): what follows speaks of it. */
const aimAtTwo: P<Steps> = map(seq(opt(word('you')), word('choose'), severalTargets, ahead(alt(punct('.'), end))), ([, , what]) => (what.t === 'several' && what.of.length === 2 ? one({ op: 'aim', what }) : null));
/** "That player chooses target player who controls more lands than they do and is their opponent" (CR 601.2c): who that is beside the one who chooses. */
const howBeside: P<{ of: Quantity; cmp: '>' | '<' }> = alt(
  map(seq(lit('who controls'), word('more', 'fewer'), filterPhrase, lit('than they do')), ([, m, f]) =>
    (!f.plural || f.f.controller !== undefined || (f.f.zone ?? 'battlefield') !== 'battlefield' ? null : { of: { count: sortFilter({ ...f.f, controller: 'thatPlayer' }) } as Quantity, cmp: m === 'more' ? '>' as const : '<' as const })),
  map(seq(lit('who has'), word('more', 'fewer'), lit('cards in hand than they do')), ([, m]) => ({ of: { cards: 'hand', of: 'thatPlayer' } as Quantity, cmp: m === 'more' ? '>' as const : '<' as const })),
  map(seq(lit('who has'), word('more', 'less'), lit('life than they do')), ([, m]) => ({ of: { lifeOf: 'thatPlayer' } as Quantity, cmp: m === 'more' ? '>' as const : '<' as const })),
  map(seq(lit('whose graveyard has'), word('more', 'fewer'), word('creature', 'land'), lit('cards in it than their graveyard does')), ([, m, type]) =>
    ({ of: { count: { types: [type as 'creature' | 'land'], controller: 'thatPlayer', zone: 'graveyard' } } as Quantity, cmp: m === 'more' ? '>' as const : '<' as const })),
);
const besideThem = seq(lit('that player chooses target player'), howBeside, lit('and is their opponent'), ahead(alt(punct('.'), end)));
const aimBeside: P<Steps> = (t, i, c) => {
  const r = besideThem(t, i, c);
  return r && { v: one({ op: 'aim', what: { t: 'target', i: 0, req: { what: 'player', players: 'any', chosenBy: 'thatPlayer', beside: r.v[1], min: 1, max: 1, text: 'target opponent of theirs ' + phraseText(t, i + 5, r.i - 4) } } }), i: r.i };
};
const aimAtTarget: P<Steps> = map(seq(opt(word('you')), word('choose'), target, ahead(alt(punct('.'), end))), ([, , what]) => one({ op: 'aim', what }));

/** "Look at the top three cards of your library. Put one of them into your hand, put one of them on the bottom of your library, and exile one of them. You may play the exiled card this turn." */
const dealPlace: P<'hand' | 'top' | 'bottom' | 'graveyard' | 'exile'> = alt(
  map(seq(opt(word('put')), word('one'), opt(alt(lit('of them'), lit('of those cards'))), alt<P<'hand' | 'top' | 'bottom' | 'graveyard'>[]>(map(lit('into your hand'), () => 'hand' as const), map(lit('on top of your library'), () => 'top' as const), map(lit('on the bottom of your library'), () => 'bottom' as const), map(lit('into your graveyard'), () => 'graveyard' as const))), ([, , , z]) => z),
  map(seq(lit('exile one'), opt(lit('of them'))), () => 'exile' as const),
);
const dealsOut: P<Steps> = map(
  seq(lit('look at'), topCards, punct('.'), many(dealPlace, alt(seq(punct(','), opt(word('and'))), word('and')), 3), opt(seq(punct('.'), lit('you may play the exiled card this turn')))),
  ([, n, , to, play]) => {
    if (n !== to.length || new Set(to).size !== to.length || (play !== undefined && to[to.length - 1] !== 'exile')) return null;
    return [{ op: 'dealOut', n, to }, ...(play ? [{ op: 'mayCast' as const, what: { t: 'it' as const }, dur: 'untilEOT' as const, play: true as const }] : [])];
  });

/** "If target player has fewer than nine poison counters, they get a number of poison counters equal to the difference" (CR 115.1: the player is the target, whatever they have). */
const poisonUpTo: P<Steps> = map(seq(lit('if target player has fewer than'), number, lit('poison counters'), punct(','), lit('they get a number of poison counters equal to the difference')), ([, n]) => [
  { op: 'counters', kind: 'poison', on: { t: 'target', i: 0, req: { what: 'player', players: 'any', min: 1, max: 1, text: 'target player' } }, n: { minus: [n, { poison: 'targetPlayer' }] } },
]);
const acrossSentences: P<Steps> = alt(becomesNamed(lazy(() => granted)), lazy(() => moreAcross), lazy(() => fewAcross), lazy(() => paidAcross), lazy(() => wholeAcross), lazy(() => wholeMore), lazy(() => wholeNames), lazy(() => wholeSums), lazy(() => wholeSweep), lazy(() => loyalAcross), secretFirst, lastAcross, eachBack, lazy(() => oneOfTwo), lazy(() => oneOfSeveral), lazy(() => changesAimed), lazy(() => windsUp), lazy(() => drawnOnes), lazy(() => inTurnsPut), outsideOrExiled, topOrElse, handOrYard, chosenKindMore, lazy(() => copyAimed), lazy(() => manifestHands), foundThenPut, foundThenCast, eachNames, (t, i, c) => friendOrFoe(t, i, c), allOrAll, choiceSpares, oneOfExiled, searchTheirs, searchMoreAcross, preventThen, keepOneEach, regrow, wheelTokens, asMonarch, millsInstead, wheelHands, pactDebt, youAndThatDraw, sharedKeywords, clashes(lazy(() => clause)), exchangeAnd(lazy(() => clause)), sacrificesAndAttaches(lazy(() => clause)), offEachOf(lazy(() => clause)), chosenNamesakes(lazy(() => clause)), blighted(lazy(() => granted)), chosenBecome(lazy(() => granted)), copyGains(lazy(() => granted)), oddOrEven(lazy(() => clause)), raceExile, paidInCards, ifYouLostLife(lazy(() => clause)), auraToToken(lazy(() => create)), poisonUpTo, gainsFlashback, lazy(() => gainsByItsCost), keepsOfEachKind, exileSacrificeReturn, dealsOut, handsOut, youAndOpponentDraw, manaAcross, castsAcross, playUntilNext, impulse, exiledPlay, inSomeOrder(dig), inSomeOrder(digAmong), lazy(() => digMore), untils, combatSentences, chanceSentences, libraryAcross, becomeAcross, lazy(() => theyBecomeAcross), copiesAcross, lazy(() => turnSentences), lazy(() => copyOrElse), lazy(() => tokensFight), suspendSentences, reselects, reselectsEach, asideAcross);

/**
 * The steps of a keyword action, copied for one time it is done. Each time names targets of its own
 * (CR 115.1), so the marks that tell printed phrases apart (quantity.ts, "target player controls")
 * are made different for each time and stay alike within it. Quoted abilities are finished already.
 */
function doneAt(steps: readonly StepIR[], time: number): StepIR[] {
  const copy = (v: unknown, key = ''): unknown => {
    if (Array.isArray(v)) return key === 'abilities' ? clone(v) : v.map((x) => copy(x));
    if (typeof v !== 'object' || v === null) return v;
    const out = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, copy(x, k)]));
    const of = out.of as Ref | undefined;
    // More than any text has words, so that no two marks meet, also in an action that does another.
    if (out.count !== undefined && typeof of === 'object' && of.t === 'target') out.of = { ...of, i: -((Math.abs(of.i) + 1) * 4096 + time) };
    return out;
  };
  return copy(steps) as StepIR[];
}

/** An invented keyword action the cards explain in reminder text: "loot", "recruit twice". */
const actionWord: P<Steps> = (toks, i, c) => {
  const tk = toks[i];
  if (!c.action || !tk || tk.k !== 'word') return null;
  const steps = c.action(tk.w);
  if (!steps) return null;
  const twice = toks[i + 1];
  const again = twice !== undefined && twice.k === 'word' && twice.w === 'twice';
  return { v: again ? [...doneAt(steps, 2 * i), ...doneAt(steps, 2 * i + 1)] : doneAt(steps, 2 * i), i: i + (again ? 2 : 1) };
};

const THIS_TURN = lit('this turn');
const preventSide: P<'to' | 'by' | 'both'> = alt<P<'to' | 'by' | 'both'>[]>(
  map(alt(lit('to and dealt by'), lit('to and by'), lit('by and dealt to')), () => 'both' as const),
  map(word('to'), () => 'to' as const), map(word('by'), () => 'by' as const),
);
/** "red sources", "black or red sources", "non-Human sources": whatever the damage comes from, a permanent, a spell or a card elsewhere (CR 609.7). */
const kindOfSources: P<ObjectFilter> = (t, i, c) => {
  const at = t.findIndex((tk, k) => k > i && k <= i + 4 && tk.k === 'word' && tk.w === 'sources');
  if (at < 0) return null;
  const f = filterPhrase([...t.slice(0, at), { ...(t[at] as Token & { k: 'word' }), w: 'permanents', raw: 'permanents' }], i, c);
  if (!f || f.i !== at + 1 || !f.v.plural || f.v.f.controller !== undefined) return null;
  const { zone: _permanents, ...kind } = f.v.f;
  return Object.keys(kind).length > 0 ? { v: kind, i: f.i } : null;
};
/** "by sources you don't control", "by creatures with power 3 or less": which damage is prevented (CR 609.7). */
const preventSources: P<ObjectFilter> = alt<P<ObjectFilter>[]>(
  map(alt(lit("by sources you don't control"), lit('by sources your opponents control'), lit('by sources an opponent controls')), () => ({ controller: 'opponent' as const })),
  map(seq(word('by'), kindOfSources), ([, f]) => f),
  map(seq(word('by'), filterPhrase), ([, f]) => (f.plural && f.f.zone === undefined ? f.f : null)),
);
/** The damage prevented by "to you", or to one thing by certain sources; the time is said apart. */
const preventTo: P<Pick<Extract<StepIR, { op: 'prevent' }>, 'what' | 'player' | 'side' | 'andPermanents'>> = alt<P<Pick<Extract<StepIR, { op: 'prevent' }>, 'what' | 'player' | 'side' | 'andPermanents'>>[]>(
  map(lit('to you and planeswalkers you control'), () => ({ player: 'you' as const, andPermanents: 'planeswalkers' as const, side: 'to' as const })),
  map(lit('to you'), () => ({ player: 'you' as const, side: 'to' as const })),
  map(lit('to players'), () => ({ player: 'eachPlayer' as const, side: 'to' as const })),
  map(seq(word('to'), objectRef), ([, what]) => ({ what, side: 'to' as const })),
);
/** "Prevent all [combat] damage that would be dealt": how each of these sentences begins. */
const preventLead: P<{ op: 'prevent'; combat?: true }> = map(seq(lit('prevent all'), opt(word('combat')), lit('damage that would be dealt')), ([, combat]) => ({ op: 'prevent' as const, ...(combat ? { combat: true as const } : {}) }));
/** What a sentence that began with "Until end of turn, ..." prevents: its time is said there (CR 611.2). */
export const preventUndated: P<Steps> = map(
  seq(preventLead, preventTo, opt(preventSources)),
  ([lead, to, sources]) => one({ ...lead, ...to, ...(sources ? { sources } : {}) }),
);
/** "Prevent all combat damage that would be dealt this turn [to/by ...]" (CR 615.1): a one-turn effect, so "this turn" must be said. */
const preventAll: P<Steps> = alt(
  map(lit("prevent all damage sources you don't control would deal to you and your planeswalkers this turn and send it back"), () => one({ op: 'prevent', player: 'you', side: 'to', sources: { controller: 'opponent' }, avenge: true })),
  // "... to and dealt by ~ this combat": it ends with the combat phase.
  map(seq(preventLead, preventSide, objectRef, lit('this combat')), ([lead, side, what]) =>
    one({ ...lead, what, side, thisCombat: true as const })),
  map(seq(preventLead, preventTo, THIS_TURN, opt(preventSources)), ([lead, to, , sources]) =>
    (to.what && !sources ? null : one({ ...lead, ...to, ...(sources ? { sources } : {}) }))),
  map(seq(preventLead, THIS_TURN, word('by'), kindOfSources), ([lead, , , sources]) => one({ ...lead, sources })),
  map(seq(preventLead, THIS_TURN, preventSide, objectRef), ([lead, , side, what]) => one({ ...lead, what, side })),
  map(seq(preventLead, preventSide, objectRef, THIS_TURN), ([lead, side, what]) => one({ ...lead, what, side })),
  map(seq(preventLead, THIS_TURN), ([lead]) => one({ ...lead })),
);

/** The targets "that player controls" of a clause said once for each of several players; null when it has none. */
function perController(steps: Steps, onePer: 'opponent' | 'player', anyNumber = false): Steps | null {
  let found = 0;
  let many = false;
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk);
    if (typeof v !== 'object' || v === null) return v;
    const req = v as TargetReq;
    if (req.what === 'object' && req.filter?.controller === 'thatPlayer') {
      // Only one each: other bounds per player are not kept (division.ts).
      if (req.max > 1) { many = true; return req; }
      found++;
      // The printed least stays: "target" is one of each such player's who has a legal one, "up to
      // one target" may be none (CR 601.2c; division.ts counts the players). "For any number of
      // opponents" leaves each of them out or in.
      return { ...req, min: anyNumber ? 0 : req.min, onePer, filter: { ...req.filter, controller: onePer === 'opponent' ? 'opponent' : 'any' }, text: req.text + (anyNumber ? ' (for any number of opponents)' : ' (for each ' + onePer + ')') };
    }
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
  };
  const out = walk(steps) as Steps;
  return found > 0 && !many ? out : null;
}

/** "For each opponent, ...", "for any number of opponents, ...", "for each player, ...": what the clause after it is said once for. */
const forEachOf: P<'opponent' | 'some' | 'player'> = map(seq(alt(map(lit('for each opponent'), () => 'opponent' as const), map(lit('for any number of opponents'), () => 'some' as const), map(lit('for each player'), () => 'player' as const),
  // "For each graveyard with an instant or sorcery card in it, exile target instant or sorcery card from that graveyard": a graveyard with none has no target anyway (CR 601.2c).
  map(seq(lit('for each graveyard with'), word('a', 'an'), filterPhrase, lit('in it')), ([, , f]) => (!f.plural && f.f.controller === undefined ? 'player' as const : null))), punct(',')), ([who]) => who);

/** "Each opponent loses life equal to the life that player lost this turn": an amount of each one's own, which one instruction for all of them cannot have (inTurn.ts reads it). */
const ownAmounts = (steps: Steps): boolean => steps.some((s) => ('who' in s && (s.who === 'eachOpponent' || s.who === 'eachPlayer') || (s.op === 'damage' && s.to.t === 'player' && (s.to.p === 'eachOpponent' || s.to.p === 'eachPlayer')))
  && 'n' in s && JSON.stringify(s.n)?.includes('"thatPlayer"') === true);

/** One clause; the longest reading wins. */
export const clause: P<Steps> = (t, i, c) => { const r = anyClause(t, i, c); return r && ownAmounts(r.v) ? null : r && exceptFor(t, r.i, c) ? withoutThose(r, exceptFor(t, r.i, c)) : r; };
/** "... except for artifacts, lands, and Phyrexians", "... except for creatures you control with flying", "... except for ~". */
const EXCEPT = lit('except for');
const SELF = lit('~');
const exceptFor: P<ObjectFilter[] | '~'> = (t, i, c) => {
  const at = EXCEPT(t, i, c)?.i;
  if (at === undefined) return null;
  const isWord = (k: number, w: string): boolean => { const x = t[k]; return x?.k === 'word' && x.w === w; };
  const isPunct = (k: number, w: string): boolean => { const x = t[k]; return x?.k === 'punct' && x.p === w; };
  let to = at;
  while (to < t.length && !isPunct(to, '.')) to++;
  if (to === at + 1 && SELF(t, at, c)) return { v: '~', i: to };
  const kinds: ObjectFilter[] = [];
  for (let from = at, k = at; k <= to; k++) {
    if (k < to && !isPunct(k, ',') && !isWord(k, 'and')) continue;
    if (k > from) {
      const r = filterPhrase(t.slice(from, k), 0, c);
      if (!r || r.i !== k - from || (r.v.f.zone ?? 'battlefield') !== 'battlefield' || r.v.f.other !== undefined || (!r.v.plural && r.v.f.subtypes === undefined) || isWord(k - 1, 'card') || isWord(k - 1, 'cards')) return null;
      kinds.push(r.v.f);
    } else if (k === to || !isWord(k, 'and')) return null;
    from = k + 1;
  }
  return { v: kinds, i: to };
};
/** An instruction to a whole group on the battlefield, of which these are left out; anything else is not read. */
function withoutThose(r: { v: Steps; i: number }, x: { v: ObjectFilter[] | '~'; i: number } | null): { v: Steps; i: number } | null {
  const [s, ...more] = r.v;
  if (!x || !s || more.length > 0 || (s.op !== 'destroy' && s.op !== 'returnToHand' && s.op !== 'exile' && s.op !== 'damage')) return null;
  const all = s.op === 'damage' ? s.to : s.what;
  if (all.t !== 'each' || all.of !== undefined || all.filter.not !== undefined || (all.filter.zone ?? 'battlefield') !== 'battlefield' || (x.v === '~' && all.filter.other !== undefined)) return null;
  const filter = sortFilter({ ...all.filter, ...(x.v === '~' ? { other: true as const } : { not: x.v.length === 1 ? x.v[0] as ObjectFilter : { anyOf: x.v } }) });
  return { v: [{ ...s, [s.op === 'damage' ? 'to' : 'what']: { ...all, filter } } as StepIR], i: x.i };
}
LATER.clause = clause;
const anyClause: P<Steps> = longest<P<Steps>[]>(
  forEachWhoCannot,
  actionWord, preventAll, movesThisWay, lifeOfTargets, cardsOfTargets, sacrificeOfTargets,
  // The clause is read once, and never a second "for each player, " inside it, which would mean nothing.
  // "For each player, exile up to one target ... that player controls until ~ leaves the battlefield" (CR 610.3).
  map(seq(forEachOf, not(forEachOf), lazy(() => clause), opt(lit('until ~ leaves the battlefield'))), ([who, , steps, until]) => {
    if (until === undefined) return who === 'some' ? perController(steps, 'opponent', true) : perController(steps, who);
    return who === 'player' && steps.length === 1 && steps[0]?.op === 'exile' && !steps[0].until ? perController([{ ...steps[0], until: 'sourceLeaves' }], 'player') : null;
  }),
  // "For each opponent, you may put up to one target creature card from that player's graveyard onto the battlefield": any number of the targets, as it resolves (CR 608.2d).
  map(seq(forEachOf, lit('you may'), lazy(() => clause)), ([who, , steps]) => {
    const only = who === 'opponent' && steps.length === 1 ? steps[0] : undefined;
    return only?.op === 'move' && only.what.t === 'target' && only.what.req.min === 0 && !only.pick ? perController([{ ...only, pick: { n: 99, upTo: true } }], 'opponent') : null;
  }),
  manaStep, theyAdd, bothOfYou, severalTokens, discardUnlessBend, draw, simplePlayerCards(['discard', 'discards'], 'discard'), simplePlayerCards(['mill', 'mills'], 'mill'), scry, exilesTop,

  halfOfTheirs, eachOfTargets, whereFirst, lifeBecomes, life(['gain', 'gains'], 'gainLife'), life(['lose', 'loses'], 'loseLife'), damage, create, counters, pump,
  // "Choose a card at random in your graveyard" (CR 404.2): nobody chooses, and nothing is asked.
  map(lit('choose a card at random in your graveyard'), () => one({ op: 'chooses', who: 'you', filter: { controller: 'you', zone: 'graveyard' }, n: 1, any: true, random: true })),
  // "It gains haste" with no time said: for as long as it is there (CR 611.2a).
  map(seq(alt(lit('it gains haste'), lit('they gain haste')), ahead(alt(punct('.'), end))), () => one({ op: 'grant', what: { t: 'it' }, abilities: [keywordAbility('haste')], dur: 'permanent' })),
  map(seq(lit('that creature gains haste'), ahead(alt(punct('.'), end))), () => one({ op: 'grant', what: { t: 'it', noun: 'creature' }, abilities: [keywordAbility('haste')], dur: 'permanent' })),
  // "That creature gains menace, deathtouch, and haste": several of them, the same.
  map(seq(alt(map(seq(word('it'), word('gains')), () => false), map(seq(word('they'), word('gain')), () => false), map(lit('that creature gains'), () => true)), keywordItems, ahead(alt(punct('.'), end))), ([noun, ks]) =>
    (ks.length < 2 ? null : one({ op: 'grant', what: { t: 'it', ...(noun ? { noun: 'creature' as const } : {}) }, abilities: ks.map(kwAbility), dur: 'permanent' }))),
  // "Gain half X life, rounded down" (CR 107.1a).
  map(seq(opt(word('you')), lit('gain half x life'), punct(','), word('rounded'), word('down', 'up')), ([, , , , way]) => one({ op: 'gainLife', who: 'you', n: { half: { x: true }, ...(way === 'up' ? { up: true as const } : {}) } })),
  map(seq(player, lit('loses half their life'), punct(','), word('rounded'), word('down', 'up')), ([p, , , , way]) => (p !== 'targetPlayer' && p !== 'targetOpponent' ? null : one({ op: 'loseLife', who: p, n: { half: { lifeOf: p }, ...(way === 'up' ? { up: true as const } : {}) } }))),
  map(seq(lit('that player loses half their life'), punct(','), word('rounded'), word('down', 'up')), ([, , , way]) => one({ op: 'loseLife', who: 'thatPlayer', n: { half: { lifeOf: 'thatPlayer' }, ...(way === 'up' ? { up: true as const } : {}) } })),
  map(lit('each opponent loses life equal to the number of creatures attacking them'), () => one({ op: 'loseLife', who: 'eachOpponent', n: 1, perAttacker: true })),
  // "~'s base power and toughness become equal to that creature's power and toughness until end of turn" (CR 613.4b, 608.2h).
  map(seq(lit("~ 's base power"), opt(lit('and toughness')), lit("become equal to that creature's power"), opt(lit('and toughness')), duration), ([, both, , too, dur]) => ((both === undefined) !== (too === undefined) ? null
    : one({ op: 'become', what: { t: 'self' }, mods: [{ layer: '7b', modify: { k: 'setPT', power: { stat: 'power', of: { t: 'it' } }, toughness: both === undefined ? null : { stat: 'toughness', of: { t: 'it' } } } }], dur }))),
  // "You may have the base power and toughness of other creatures you control become equal to ~'s power and toughness until end of turn" (CR 613.4b): its own as this is carried out (CR 608.2h).
  // "... become equal to ~'s power": both are its power.
  map(seq(opt(lit('the')), lit('base power and toughness of'), objectRef, lit("become equal to ~ 's power"), opt(lit('and toughness')), duration), ([, , what, , both, dur]) =>
    one({ op: 'become', what, mods: [{ layer: '7b', modify: { k: 'setPT', power: { stat: 'power', of: { t: 'self' } }, toughness: { stat: both === undefined ? 'power' : 'toughness', of: { t: 'self' } } } }], dur })),
  // "Double the power and toughness of each creature you control until end of turn", "double target creature's power ..." (CR 701.10b).
  map(seq(word('double', 'triple'), lit('the'), alt(map(lit('power and toughness'), () => 'both' as const), map(word('power'), () => 'power' as const), map(word('toughness'), () => 'toughness' as const)), word('of'), objectRef, opt(seq(amount, word('times'))), duration), ([verb, , double, , what, often, dur]) => (often && verb === 'triple' ? null :
    one({ op: 'pump', what, p: 0, t: 0, dur, double, ...(verb === 'triple' ? { triple: true as const } : {}), ...(often ? { doubleTimes: often[0] } : {}) }))),
  map(seq(opt(who), lit('(lose|loses) all unspent mana')), ([p]) => one({ op: 'loseMana', who: subjectOr(p) })),
  map(lit('double the amount of each type of unspent mana you have'), () => one({ op: 'doubleMana' })),
  map(lit('double the number of each kind of counter you have'), () => one({ op: 'doubleCounters', on: { t: 'player', p: 'you' } })),
  map(seq(lit('double the number of each kind of counter on'), objectRef), ([, on]) => one({ op: 'doubleCounters', on })),
  map(seq(lit('double the number of'), counterKind, lit('counters on'), onWhat), ([, kind, , on]) => one({ op: 'doubleCounters', on, kind })),
  // Support N (CR 701.41a).
  map(lit('support x'), () => one({ op: 'counters', kind: '+1/+1', n: 1, on: { t: 'target', i: 0, req: { what: 'object', filter: { types: ['creature'], other: true }, upTo: { x: true }, min: 0, max: 99, text: 'up to X other target creatures' } } })),
  map(seq(word('support'), number), ([, n]) => one({ op: 'counters', kind: '+1/+1', n: 1, on: { t: 'target', i: 0, req: { what: 'object', filter: { types: ['creature'], other: true }, min: 0, max: n, text: 'up to ' + n + ' other target creatures' } } })),
  map(seq(word('regenerate'), objectRef), ([, what]) => one({ op: 'regenerate', what })),
  // "discard up to two cards, then draw that many cards": as many as were discarded (CR 608.2c).
  map(seq(simplePlayerCards(['discard', 'discards'], 'discard'), opt(punct(',')), lit('then draw that many cards'), not(word('plus'))), ([[d]]) =>
    (d?.op === 'discard' && d.who === 'you' && d.upTo ? [d, { op: 'draw', who: 'you', n: { result: 'discarded' } }] : null)),
  map(seq(word('exile'), target, lit('and all tokens that player controls with the same name as that permanent')), ([, what]) => one({ op: 'exile', what, tokensToo: true })),
  map(seq(word('destroy'), target, lit('and all other permanents with the same name as that permanent')), ([, what]) => one({ op: 'destroy', what, andSameName: true })),
  verbRef('destroy', 'destroy'), returnBoth, verbRef('exile', 'exile'), doorWork, exileFromGraveyard, exileOneFromGraveyard, verbRef('tap', 'tap'), verbRef('untap', 'untap'), theyUntap, verbRef('counter', 'counter'), tapOrUntap,
  // Of what targets the permanent or the player the ability triggered for (compile.ts settleTargeter).
  map(seq(word('counter'), lit('that spell or ability')), () => one({ op: 'counter', what: { t: 'bound', name: 'targeter' } })),
  map(seq(objectRef, lit('becomes tapped')), ([what]) => one({ op: 'tap', what })),
  becomesTreasure, zoneMoves, flipOver, sacrificedByIts, sacrifice, fight, control, toOwners, search, shuffle, attach, goad, phasesOut, putSelfIn, handLines, strips, unattachAll, exileTargetOr, playerSacrifices, oneShotRule, playerCounters, poison, poisonLines, transform, choices,
  ...moreClauses,
  ...tailClauses,
  ...tailSpells, ...tailMore, ...tailFew, ...tailLast, ...wholeClauses, ...nameClauses, ...sumClauses, ...loyalClauses,
  ...controlClauses,
  ...castClauses,
  behold,
  // "Sacrifice one of them": of those the event was about (CR 608.2d).
  map(lit('sacrifice one of them'), (): Steps => [{ op: 'chooses', who: 'you', filter: {}, n: 1, among: true }, { op: 'sacrifice', what: { t: 'it' } }]),
  counterMoves,
  copiesAll, phasedCounters, allButOne,
  selfFromCommand, commanderIn, commandersIn, commanderBack, goadedWhile,
  ...copyClauses,   // "copy that spell", a token copy "except ..." (copies.ts)
  ...eachWhoseClauses,   // "destroy each nonland permanent with mana value X whose controller was dealt combat damage by ~ this turn" (eachWhose.ts)
  ...laterClauses,
  ...becomeCopyClauses,   // "~ becomes a copy of that card until end of turn" (becomeCopy.ts)
  ...shuffleIntoClauses,   // "the owner of target permanent shuffles it into their library" (shuffleInto.ts)
  // "~ also gains ...", "They gain ..." (subjects.ts).
  lazy(() => longest(...subjectClauses)),
  // "prevent the next 2 damage that would be dealt to you this turn" (shields.ts).
  preventNext, preventChosen, redirectNext,
  // "each player returns a creature they control to its owner's hand" (eachPlayer.ts).
  ...eachPlayerClauses,
  ...playedClauses,
  ...lastClauses,
  ...secretClauses,
  ...chanceClauses,
  ...keywordActions, cumulativeDone, ...offerActions, outsideTold, ...temptingClauses, alsoDeals, lifeAsCreatures,
  map(lit('each opponent chooses a permanent they control of each permanent type and sacrifices the rest'), () => [{ op: 'keepOnly', who: 'eachOpponent', chooser: 'them', kinds: 'permanentTypes' }] as Steps),
  ...libraryClauses, searchMore,
  // "becomes a 3/3 Elk creature", "loses all abilities", "switch its power and toughness" (become.ts).
  ...becomeClauses,
  ...turnClauses,
  cloak, meld,
  ...actionClauses,   // bolster, manifest dread, suspect (keywordDeeds.ts)
  ...voteClauses,   // "starting with you, each player votes for grace or sorrow" (voting.ts)
  // "you become the monarch", 'you get an emblem with "..."' (designations.ts).
  ...designationClauses,
  // "exile target creature with three time counters on it. If it doesn't have suspend, it gains suspend" (suspend.ts).
  ...suspendClauses,
  lazy(() => nextTurnBan),
  lazy(() => nextSpellHas),
  lazy(() => nextAffinity),
  lazy(() => gainsInYard),
  lazy(() => playerSteps),
  // "Each opponent sacrifices a creature and you return ...": told to you, the same as said to nobody.
  map(seq(word('you'), ahead(word('return', 'add', 'put', 'create', 'exile', 'destroy', 'tap', 'untap')), lazy(() => clause)), ([, , steps]) => steps),
  combatClause,
  // "If that creature would die this turn, exile it instead" (replacement.ts).
  ...replacementClauses,
  // "exile target creature until ~ leaves the battlefield", "put a card exiled with ~ onto the battlefield" (linked.ts).
  ...linkClauses({ objectRef, filterPhrase, how, howMany: chosenHowMany, chosen: chosenAmong }),
  // "Exile the top two cards of your library", and nothing more said of them here (what is "exiled with ~" is links.ts's).
  // Face down: nobody may look at it, not even you (CR 406.3).
  map(seq(word('exile'), topCards, opt(lit('face down'))), ([, n, down]) => one({ op: 'exile', what: { t: 'top', n, who: 'you' }, ...(down !== undefined ? { faceDown: true as const } : {}) })),
);

/** Words between clauses: ", then", "and", ",". Filler words cost nothing (docs section 3.1). */
const joiner = alt(seq(punct(','), opt(word('then', 'and'))), word('then', 'and', 'also'));

const additional: P<{ kind: string; n: number }> = map(seq(count, opt(word('additional')), counterKind, word('counter', 'counters'), lit('on it')), ([n, , kind]) => (typeof n === 'number' ? { kind, n } : null));
/** "It enters with X additional +1/+1 counters on it if it's a creature and X additional charge counters on it if it's a Vehicle" (CR 614.12), of the one card just put onto the battlefield. */
type EntersWith = NonNullable<Extract<StepIR, { op: 'move' }>['entersWith']>;
const entersWithMore: P<EntersWith> = map(seq(lit('it enters with'), many(map(seq(count, word('additional'), counterKind, word('counter', 'counters'), lit('on it'), opt(seq(lit("if it's"), word('a', 'an'), filterPhrase))), ([n, , kind, , , only]) =>
  (only && (only[2].plural || only[2].f.zone !== undefined || only[2].f.controller !== undefined) ? null : { kind, n, ...(only ? { if: only[2].f } : {}) })), word('and'), 1)), ([, list]) => list);
function entersSo(steps: readonly StepIR[], entersWith: EntersWith): StepIR[] | null {
  const last = steps[steps.length - 1];
  if (last?.op === 'may' && !last.ifYouDo && !last.whenYouDo && !last.ifYouDont) {
    const body = entersSo(last.body.steps, entersWith);
    return body && [...steps.slice(0, -1), { ...last, body: { steps: body } }];
  }
  if (last?.op !== 'move' || last.to !== 'battlefield' || last.counters || last.entersWith) return null;
  const chosen = steps[steps.length - 2];
  const single = (last.what.t === 'target' && last.what.req.max === 1) || (last.what.t === 'it' && chosen?.op === 'chooses' && chosen.n === 1);
  return single ? [...steps.slice(0, -1), { ...last, entersWith }] : null;
}
const entersThisWay: P<{ counters: { kind: string; n: number }; countersIf?: ObjectFilter }> = alt<P<{ counters: { kind: string; n: number }; countersIf?: ObjectFilter }>[]>(
  map(seq(lit('each of them enters with'), additional), ([, counters]) => ({ counters })),
  map(seq(word('if'), word('a', 'an'), filterPhrase, lit('enters this way'), punct(','), lit('it enters with'), additional), ([, , f, , , , counters]) =>
    (f.plural || f.f.zone !== undefined || f.f.controller !== undefined ? null : { counters, countersIf: f.f })),
);

/** Whether one of them says of "it" exactly what the other denies ("a land card", "a nonland card"). */
function opposite(a: ConditionIR, b: ConditionIR): boolean {
  if (a.c !== 'is' || b.c !== 'is' || a.what.t !== 'it' || b.what.t !== 'it') return false;
  const denies = (x: ObjectFilter, y: ObjectFilter): boolean => Object.keys(x).length === 1 && x.not !== undefined && JSON.stringify(x.not) === JSON.stringify(y);
  return denies(a.filter, b.filter) || denies(b.filter, a.filter);
}
/** "They gain haste", "the token created this way gains haste until end of turn", 'It has "..."'. */
const theTokens = alt(alt(word('it', 'they'), lit('that token'), lit('those tokens')), alt(lit('the (token|tokens) created this way'), lit('the (token|tokens)')));
const aboutTokens: P<{ has: true; abilities: AbilityIR[] } | { has: false; abilities: AbilityIR[]; dur: Duration }> = alt<P<{ has: true; abilities: AbilityIR[] } | { has: false; abilities: AbilityIR[]; dur: Duration }>[]>(
  map(seq(theTokens, word('has', 'have'), quotedAbilities), ([, , abilities]) => ({ has: true as const, abilities })),
  map(seq(theTokens, word('gain', 'gains'), granted, opt(duration)), ([, , abilities, dur]) => ({ has: false as const, abilities, dur: dur ?? 'permanent' })),
);
/** null when the instruction before created no token, or the words fit another reading better. */
function sayOfTokens(steps: readonly StepIR[], said: NonNullable<ReturnType<typeof aboutTokens>>['v']): StepIR[] | null {
  const last = steps[steps.length - 1];
  if (!last) return null;
  // What the token "has" is part of what it is: a copy of it has it too (CR 111.3, 707.2).
  if (said.has) { const given = tokenHaving(last, said.abilities); return given && [...steps.slice(0, -1), given]; }
  if (last.op === 'may' && !last.ifYouDo && !last.whenYouDo && !last.ifYouDont) {
    const inner = sayOfTokens(last.body.steps, said);
    return inner && [...steps.slice(0, -1), { ...last, body: { steps: inner } }];
  }
  // "You may cast ... If you don't, create ... It gains haste": of the token that branch creates.
  if (last.op === 'if' && !last.otherwise && last.cond.c === 'not' && last.cond.cond.c === 'result' && last.cond.cond.of === 'cast') {
    const inner = sayOfTokens(last.then.steps, said);
    return inner && [...steps.slice(0, -1), { ...last, then: { steps: inner } }];
  }
  // "For each opponent, create two ... tokens that attack that opponent this turn if able. They gain haste": all of them.
  if (last.op === 'eachDoes' && last.body.steps[0]?.op === 'token' && last.body.steps[1]?.op === 'combatRule') return [...steps, { op: 'grant', what: { t: 'it' }, abilities: said.abilities, dur: said.dur }];
  if (last.op !== 'token') return null;   // (populating is creating a token too: keywordsMore.ts)
  return [...steps, { op: 'grant', what: { t: 'it' }, abilities: said.abilities, dur: said.dur }];
}

/** Whether one of these instructions hangs on how often the ability has resolved this turn. */
const asksTimes = (steps: readonly StepIR[]): boolean => steps.some((s) => s.op === 'if' && s.cond.c === 'turnFact' && s.cond.fact.k === 'resolved');

/** What effectBody tells its caller besides the steps. */
export interface EffectRead {
  steps: StepIR[];
  /** "Activate only as a sorcery" (CR 602.5d). */
  sorcery?: true;
  /** "Activate only once each turn" (CR 602.5b); "This ability triggers only once each turn" (CR 603.2h). */
  oncePerTurn?: true;
  /** "Activate only if ..." (CR 602.5b). */
  cond?: ConditionIR;
  /** "Activate only during combat", "only twice each turn" (CR 602.5b; grammar/activateOnly.ts). */
  during?: ActivationRead['during'];
  perTurn?: number;
  /** "Activate only once" (CR 602.5b). */
  onlyOnce?: true;
  /** "Activate only as an instant" (CR 605.3a). */
  asInstant?: true;
  /** "Activate only if this card is in your graveyard" (CR 113.6). */
  inYard?: true; yardToo?: true; suspended?: true;
  /** "Any player may activate this ability" (CR 602.2). */
  who?: 'anyPlayer' | 'anyOpponent';
}

const sorceryOnly = alt(lit('activate only as a sorcery'), lit('activate this ability only any time you could cast a sorcery'), lit('activate only any time you could cast a sorcery'));
const onceEachTurn = alt(lit('activate only once each turn'), lit('activate this ability only once each turn'), lit('this ability triggers only once each turn'), lit('this ability triggers only once per turn'));
const onceAndIf: P<ConditionIR> = map(seq(alt(lit('activate only once each turn and only if'), lit('activate this ability only once each turn and only if')), condition), ([, cnd]) => cnd);
const sorceryAndOnce = alt(lit('activate only as a sorcery and only once each turn'), lit('activate only once each turn and only as a sorcery'));
const activateOnlyIf: P<ConditionIR> = alt(
  map(seq(alt(lit('activate only if'), lit('activate this ability only if')), condition), ([, cnd]) => cnd),
  map(alt(lit('activate only during your turn'), lit('activate this ability only during your turn')), () => ({ c: 'yourTurn' as const })),
);

/** What you just did, as an instruction to "that player" about themselves; null for anything that is not plainly the same. */
function asThatPlayer(s: StepIR): StepIR | null {
  if (s.op === 'token' && s.under === undefined && !s.attachTo && !s.attacking && !s.blocking && typeof s.n === 'number') return { ...s, under: 'thatPlayer' };
  return s.op === 'draw' && s.who === 'you' && typeof s.n === 'number' ? { ...s, who: 'thatPlayer' } : null;
}

/** Who pays in "unless ... pays": one player, never a group. */
const PAYERS: readonly PlayerRef[] = ['you', 'thatPlayer', 'controllerOfIt', 'targetPlayer', 'targetOpponent', 'defendingPlayer', 'thatOrController'];
/** "unless they pay": the player the sentence was about, who must be somebody (compile.ts settles "that player"). */
const payer: P<PlayerRef> = alt(who, map(word('they'), () => 'thatPlayer' as const));
/** "Pay an amount of {E} equal to that card's mana value" (CR 107.14): worked out as it is offered (effects/counterspells.ts). */
const energyCost: P<CostIR> = map(seq(lit('an amount of'), energySymbol, equalTo), ([, , n]): CostIR => ({ parts: [{ k: 'energy', n }] }));
const lifeCost: P<CostIR> = alt<P<CostIR>[]>(map(seq(alt<P<Quantity>[]>(number, thatMany), word('life')), ([n]): CostIR => ({ parts: [{ k: 'life', n }] })),
  map(seq(lit('half your life'), opt(punct(',')), lit('rounded up')), (): CostIR => ({ parts: [{ k: 'life', n: { half: { lifeOf: 'you' }, up: true } }] })));
/** "... unless {U} was spent to cast it", "... unless ~ attacked this turn" (CR 608.2c). */
const unlessSo: P<ConditionIR> = alt(unless,
  // "... unless they control two or more basic lands": the player the event or the instruction is about.
  map(seq(word('unless'), alt(word('they'), lit('that player')), saidOfPlayer), ([, , cond]): ConditionIR => ({ c: 'not', cond: { c: 'forPlayer', who: 'thatPlayer', cond } })),
  map(seq(word('unless'), effectCondition), ([, c]): ConditionIR => ({ c: 'not', cond: c })));
/** "If that spell is countered this way, put it into its owner's hand instead of into that player's graveyard", "if an artifact or creature spell is countered this way, ..." (CR 614.1a, 701.6a). */
const counteredGoes: P<Pick<Extract<StepIR, { op: 'counter' }>, 'to' | 'toOnly' | 'exiles'>> = map(seq(word('if'), alt(map(lit('that spell'), () => undefined), map(seq(word('a', 'an'), filterPhrase), ([, f]) => (f.plural || f.f.zone !== 'stack' || f.f.controller !== undefined ? null : f.f))),
  lit('is countered this way'), punct(','), alt(
    map(seq(word('put'), alt(word('it'), lit('that card')), alt(
      map(lit("on top of its owner's library"), () => 'library' as const),
      map(lit("on the bottom of its owner's library"), () => 'bottom' as const),
      map(lit("on your choice of the top or bottom of its owner's library"), () => 'either' as const),
      map(lit("into its owner's hand"), () => 'hand' as const),
      map(lit('onto the battlefield under your control'), () => 'battlefield' as const),
    ), lit("instead of into (its|that) (owner's|player's) graveyard")), ([, , to]) => ({ to })),
    map(lit("exile it instead of putting it into its owner's graveyard"), () => ({ exiles: true as const })))), ([, of, , , where]) => {
  if (of === undefined) return where;
  const { zone: _z, ...toOnly } = of;
  return Object.keys(toOnly).length === 0 ? null : { ...where, toOnly };
});

/** The objects these steps aim at, one entry for each requirement. */
function aimedObjects(v: unknown, out: TargetReq[] = []): TargetReq[] {
  if (typeof v !== 'object' || v === null) return out;
  const r = v as { t?: unknown; req?: TargetReq };
  if (r.t === 'target' && r.req) { if (r.req.what !== 'player') out.push(r.req); return out; }
  for (const x of Object.values(v)) aimedObjects(x, out);
  return out;
}
const unlessPays: P<{ who: PlayerRef; cost: CostIR; per?: Quantity; they?: true; together?: true }> = alt(
  // "unless all players pay a combined cost of {5}" (payments.ts).
  unlessTogether,
  // "unless you pay {1} for each card in your hand": the payment so many times over.
  map(seq(word('unless'), lit('you pay'), manaRun, forEach), ([, , mana, per]) => ({ who: 'you' as const, cost: { mana, parts: [] }, per })),
  // "unless its controller pays {1} and 1 life": both or nothing.
  map(seq(word('unless'), who, word('pay', 'pays'), lazy(() => manaAndLife)), ([, p, , c]) => (PAYERS.includes(p) ? { who: p, cost: c } : null)),
  map(seq(word('unless'), who, word('pay', 'pays'), cost), ([, p, , c]) => (PAYERS.includes(p) ? { who: p, cost: c } : null)),
  // "unless you pay 1 life".
  map(seq(word('unless'), who, word('pay', 'pays'), alt(lifeCost, energyCost)), ([, p, , c]) => (PAYERS.includes(p) ? { who: p, cost: c } : null)),
  map(seq(word('unless'), lit('they pay'), alt(lifeCost, energyCost)), ([, , c]) => ({ who: 'thatPlayer' as const, cost: c, they: true as const })),
  // "unless you return a land you control to its owner's hand": a cost that is not mana (CR 118.12).
  map(seq(word('unless'), word('you'), ahead(word('return', 'sacrifice', 'discard', 'tap', 'exile', 'remove')), deed), ([, , , c]) => ({ who: 'you' as const, cost: c })),
  // "That player discards two cards unless they discard a land card": the other cost is not mana (CR 118.12a).
  map(seq(word('unless'), payer, ahead(word('discard', 'discards', 'sacrifice', 'sacrifices', 'exile', 'exiles')), deed), ([, p, , c]) =>
    // ("another creature" is other than the one the sentence is about, which a cost cannot say.)
    (PAYERS.includes(p) && !JSON.stringify(c).includes('"other":true') ? { who: p, cost: c, they: true as const } : null)),
  // "Counter target spell unless its controller discards their hand": a whole hand, an empty one too (CR 118.12a).
  map(seq(word('unless'), who, lit('discards their hand')), ([, p]) => (p === 'controllerOfIt' || p === 'thatPlayer' ? { who: p, cost: { parts: [{ k: 'discard' as const, what: { t: 'choose' as const, filter: { zone: 'hand' as const } }, n: 0, all: true as const }] } } : null)),
  map(seq(word('unless'), payer, word('pay'), cost), ([, p, , c]) => (PAYERS.includes(p) ? { who: p, cost: c, they: true as const } : null)),
  map(seq(word('unless'), payer, word('discards', 'discard'), word('a'), word('card')), ([, p]) => (PAYERS.includes(p) ? { who: p, cost: { parts: [{ k: 'discard' as const, what: { t: 'choose' as const, filter: { zone: 'hand' as const } }, n: 1 }] }, they: true as const } : null)),
);
/** "Unless its controller pays {1} for each creature you control", "... pays {2} plus an additional {1} for each Faerie you control": of a spell to be countered (CR 118.12). */
const unlessPaysEach: P<{ cost: CostIR; more: { mana: CostSymbol[]; each: Quantity } }> = alt(
  map(seq(word('unless'), who, word('pays'), manaRun, lit('plus an additional'), manaRun, forEach), ([, p, , mana, , more, each]) => (p === 'controllerOfIt' ? { cost: { mana, parts: [] }, more: { mana: more, each } } : null)),
  map(seq(word('unless'), who, word('pays'), manaRun, forEach), ([, p, , more, each]) => (p === 'controllerOfIt' ? { cost: { mana: [], parts: [] }, more: { mana: more, each } } : null)),
);
/** "Pay X life, where X is ...": only with X defined there (settled as the {X} of a mana cost is, CR 107.3c). */
const xLifeCost: P<CostIR> = map(lit('x life'), (): CostIR => ({ parts: [{ k: 'life', n: { x: true } }] }));
/** "Pay {1} and 3 life": both or nothing (CR 118.12). */
const manaAndLife: P<CostIR> = map(seq(manaRun, word('and'), lifeCost), ([mana, , life]) => (life.parts.some((p) => 'n' in p && typeof p.n !== 'number') ? null : { mana, parts: life.parts }));
const mayPay: P<{ who: PlayerRef; cost: CostIR }> = alt(map(seq(opt(who), lit('may pay'), alt(manaAndLife, cost, energyCost, lifeCost, xLifeCost)), ([p, , c]) => (PAYERS.includes(p ?? 'you') ? { who: p ?? 'you', cost: c } : null)),
  // "You may collect evidence 4" (CR 701.59b): not offered where it cannot be paid.
  map(seq(lit('you may'), ahead(lit('collect evidence')), cost), ([, , c]) => (c.mana === undefined && c.parts.length === 1 ? { who: 'you' as const, cost: c } : null)),
  // "You may put a card an opponent owns from exile into that player's graveyard" (CR 118.12): not offered where there is none.
  map(seq(lit('you may'), ahead(word('put')), cost), ([, , c]) => (c.mana === undefined && c.parts.length === 1 && c.parts[0]?.k === 'toGraveyard' && c.parts[0].opponents ? { who: 'you' as const, cost: c } : null)),
  // "You may remove a counter from ~": of any kind.
  map(seq(lit('you may'), ahead(lit('remove a counter from ~')), cost), ([, , c]) => (c.mana === undefined && c.parts.length === 1 ? { who: 'you' as const, cost: c } : null)),
  // "You may remove three quest counters from among permanents you control": spread as such a cost is (CR 118.12, 122.1).
  map(seq(lit('you may'), ahead(word('remove')), cost), ([, , c]) => (c.mana === undefined && c.parts.length === 1 && c.parts[0]?.k === 'removeCounters' && c.parts[0].among !== undefined ? { who: 'you' as const, cost: c } : null)));
/** "You may pay any amount of {R}", "... any amount of mana": how much is chosen as it is paid (CR 107.3f). */
const mayPayEnergy: P<Extract<StepIR, { op: 'pay' }>> = map(seq(opt(word('you')), lit('may pay'), alt(map(lit('any amount of'), () => 0), map(lit('one or more'), () => 1)), energySymbol), ([, , least]) =>
  ({ op: 'pay' as const, who: 'you' as const, cost: { parts: [{ k: 'energy' as const, n: { x: true as const } }] }, ...(least ? { least: 1 as const } : {}) }));
/** Whether a payment is one of as much as the payer likes. */
const chosenAmount = (l: Extract<StepIR, { op: 'pay' }>): boolean => (l.cost.mana ?? []).some((s) => s.kind === 'x') || energyChosen(l) || l.cost.parts.some((p) => p.k === 'life' && typeof p.n === 'object' && 'x' in p.n) || l.times !== undefined;
const energyChosen = (l: StepIR): boolean => l.op === 'pay' && l.cost.parts.some((p) => p.k === 'energy' && typeof p.n === 'object' && 'x' in p.n);
/**
 * "You may pay any amount of {E}. ~ deals that much damage ...", "... for each {E} paid this way": what follows such a
 * payment counts what was paid, nothing when it was declined. Never with another X about, and never without the payment.
 */
function paidEnergy(steps: StepIR[], text: string): StepIR[] {
  const said = (v: unknown, w: string): boolean => JSON.stringify(v).includes(w);
  // Mana so paid with no "If you do" is counted the same way.
  const at1 = steps.findIndex((s) => energyChosen(s) || (s.op === 'pay' && s.joined === true) || (s.op === 'pay' && s.xIn !== undefined && !s.then && said(steps, '{"bound":"amount"}')));
  if (at1 >= 0 && !said(steps.slice(0, at1), '"x":true')) {
    const put = (s: StepIR, that: boolean): StepIR => JSON.parse((that ? JSON.stringify(s).split('{"bound":"amount"}').join('{"x":true}') : JSON.stringify(s)).split(PAID_ENERGY).join('{"x":true}')) as StepIR;
    const alone = !(steps[at1] as Extract<StepIR, { op: 'pay' }>).then;
    // "Where X is the total amount of mana paid this way" is said of what follows, never of the payment itself.
    const itself = (s: StepIR): StepIR => { if (s.op !== 'pay' || !s.joined) return s; const { x: _x, ...rest } = s; return rest; };
    steps = steps.map((s, i) => (i < at1 ? s : i === at1 ? itself(put(s, false)) : put(s, alone)));
  } else if (at1 >= 0) return [{ op: 'manual', text }];
  return said(steps, PAID_ENERGY) ? [{ op: 'manual', text }] : steps;
}
/** "If you do, reveal the top X cards of your library, put ...": what follows a payment of X that runs over more than a clause, with the X paid in it. */
const ofPaidX = (r: { v: StepIR[]; i: number } | null): { v: StepIR[]; i: number } | null => (r !== null && JSON.stringify(r.v).includes('{"x":true}') && !JSON.stringify(r.v).includes('"bound":"amount"') ? r : null);
const PAID_ENERGY = JSON.stringify({ bound: 'paidEnergy' });
const LIFE_X = { parts: [{ k: 'life' as const, n: { x: true as const } }] };
/** "X can't be greater than the amount of life you gained this turn", after an offer to pay {X} (CR 107.3f). */
const atMost: P<Quantity> = map(seq(alt(lit("x can't be greater than"), lit("x can't be more than")), quantityPhrase), ([, q]) => q);
const whichAmount: P<Extract<StepIR, { op: 'pay' }>> = alt(mayPayEnergy,
  map(seq(opt(word('you')), lit('may pay any amount of life')), () => ({ op: 'pay' as const, who: 'you' as const, cost: LIFE_X })),
  // "You may pay life equal to its power. If you do, put that many ...": that amount, worked out as it is offered.
  map(seq(opt(word('you')), lit('may pay life equal to'), quantityPhrase), ([, , x]) => ({ op: 'pay' as const, who: 'you' as const, cost: LIFE_X, x })),
  map(seq(opt(word('you')), lit('may pay'), manaSymbol, opt(punct(',')), lit('where x is less than or equal to'), quantityPhrase), ([, , s, , , most]) => (s.kind === 'x' ? { op: 'pay' as const, who: 'you' as const, cost: { mana: [s], parts: [] }, most } : null)), map(seq(opt(word('you')), lit('may pay any amount of'), alt(manaSymbol, map(word('mana'), () => null))), ([, , s]) =>
  (s === null ? { op: 'pay' as const, who: 'you' as const, cost: { mana: [{ kind: 'x' as const }], parts: [] } } : s.kind === 'color' ? { op: 'pay' as const, who: 'you' as const, cost: { mana: [{ kind: 'x' as const }], parts: [] }, xIn: s.c } : null)));
/** "Starting with you, each player may pay any amount of mana" (CR 101.4). */
const joinForces: P<Extract<StepIR, { op: 'pay' }>> = map(alt(seq(lit('starting with you'), punct(','), lit('each player may pay any amount of mana')), lit('each player starting with you may pay any amount of mana')), () =>
  ({ op: 'pay' as const, who: 'eachPlayer' as const, cost: { mana: [{ kind: 'x' as const }], parts: [] }, joined: true as const }));
const ONE_OTHER: readonly PlayerRef[] = ['thatPlayer', 'targetPlayer', 'targetOpponent', 'controllerOfIt', 'ownerOfIt', 'defendingPlayer', 'thatOrController'];
const ifTheyDo = seq(alt(lit('if you do'), lit('if you pay'), lit('if they do'), lit('if that player does'), lit('if the player does')), opt(punct(',')));
const ifTheyDont = seq(alt(lit("if you don't"), lit('if you do not'), lit("if they don't"), lit("if that player doesn't"), lit("if the player doesn't")), opt(punct(',')), not(lit('put it onto the battlefield , put')));
/** "Do A or B", as the lists of words write it (sameWords.ts): the other of two things, one of which is done (CR 608.2d). */
const orElse = seq(lit('or else'), punct(','));
/** "You may discard one or more land cards. When you do, return up to that many ...": as many as were (CR 603.12, 608.2c). After "discard a card" the number is that of the event before. */
const tallied = (l: Extract<StepIR, { op: 'may' }>): StepIR => {
  // "You may sacrifice X Foods. When you do, up to X target ...": X is how many were (library.ts maySacrificeSome).
  const [pick, act] = l.body.steps;
  if (l.body.steps.length === 2 && pick?.op === 'chooses' && act?.op === 'sacrifice' && act.what.t === 'it' && l.whenYouDo) {
    const x = JSON.stringify(pick.n) === '{"x":true}';
    const said = JSON.stringify(l.whenYouDo);
    const whenYouDo = x ? JSON.parse(said.split('{"x":true}').join('{"bound":"amount"}')) as EffectIR : l.whenYouDo;
    if (!JSON.stringify(whenYouDo).includes('"bound":"amount"')) return l;
    return { ...l, body: { steps: [x ? { ...pick, n: { count: { ...pick.filter, controller: 'you' } }, upTo: true as const } : pick, act] }, whenYouDo, tally: 'sacrificed' };
  }
  const only = l.body.steps.length === 1 ? l.body.steps[0] : undefined;
  const open = only !== undefined && 'n' in only && !(typeof only.n === 'number' && !('upTo' in only) && !('orMore' in only) && !('atLeast' in only));
  const of = !open ? undefined : only.op === 'discard' ? 'discarded' as const : only.op === 'playerSacrifices' ? 'sacrificed' as const : undefined;
  return of !== undefined && ownWords({ op: 'may', who: 'you', body: l.whenYouDo as EffectIR }).includes('"bound":"amount"') ? { ...l, tally: of } : l;
};
const whenYouDo = seq(lit('when you do'), opt(punct(',')));
/** "You may pay {1}{W} any number of times", "... up to three times". */
const soOften: P<{ max?: number }> = alt<P<{ max?: number }>[]>(map(lit('any number of times'), () => ({})), map(seq(lit('up to'), number, word('times')), ([, max]) => ({ max })));
const whenPaidOften = seq(lit('when you pay this cost one or more times'), opt(punct(',')));
const oneTarget = (r: Ref): boolean => r.t === 'target' && r.req.min === 1 && r.req.max === 1;
/** A reflexive "when you do" after an instruction that was no choice (CR 603.12): done without asking. After a die is rolled the ability keeps the result (CR 706.2). */
const reflexiveAfterCounters = (l: StepIR, body: EffectIR): StepIR | null => (l.op === 'counters' || ((l.op === 'search' || l.op === 'shuffle') && l.who === 'you') || (l.op === 'roll' && !l.n) || ((l.op === 'mill' || l.op === 'scry' || l.op === 'surveil') && l.who === 'you') || (l.op === 'token' && l.under === undefined && !l.eachOpponent) || (l.op === 'exile' && (l.what.t === 'self' || l.what.t === 'it' || oneTarget(l.what))) || (l.op === 'draw' && l.who === 'you') || l.op === 'addMana' || (l.op === 'move' && l.to === 'battlefield' && oneTarget(l.what)) || (l.op === 'attach' && oneTarget(l.to)) || l.op === 'sacrifice' || (l.op === 'playerSacrifices' && l.who === 'you') || (l.op === 'move' && l.to === 'library' && l.what.t === 'it') ? { op: 'may', who: 'you', must: true, body: { steps: [l] }, whenYouDo: body } : null);
/** "Target opponent gains control of ~. When they do, ..." (CR 603.12): said of what the other player did. */
const whenTheyDo = seq(alt(lit('when they do'), lit('when that player does')), opt(punct(',')));
const reflexiveOfTheirs = (l: StepIR, body: EffectIR): StepIR | null => (l.op === 'control' && l.who !== undefined ? { op: 'may', who: 'you', must: true, body: { steps: [l] }, whenYouDo: body } : null);
const otherwise = seq(word('otherwise'), opt(punct(',')));
/** Whether an instruction speaks of something said before it: after "otherwise, if ..." nobody can say of what. */
const speaksOfIt = (steps: readonly StepIR[]): boolean => JSON.stringify(steps).includes('"t":"it"') && !JSON.stringify(steps[0]).includes('"t":"target"');

/** "at the beginning of the next end step", "at the beginning of your next upkeep" (CR 603.7). */
/**
 * "Destroy target creature at end of combat", "target player draws a card at the beginning of the next turn's upkeep": the spell
 * or ability itself has that target, chosen as it is put on the stack (CR 601.2c, 115.1); what waits is only what happens to it
 * (CR 603.7c). One with two targets or more stays by hand. (The moment said first, "at the beginning of ..., target creature
 * ...", is the other way round: the trigger has the target.)
 */
const waiting = (when: TriggerIR, steps: StepIR[], text: string): StepIR[] => {
  const aims: (Ref & { t: 'target' })[] = [];
  const then = (x: unknown): unknown => {
    if (Array.isArray(x)) return x.map(then);
    if (typeof x !== 'object' || x === null) return x;
    const o = x as Record<string, unknown>;
    if (o.t === 'target') { const aim = x as Ref & { t: 'target' }; aims.push(aim); return aim.req.what === 'player' ? { t: 'bound', name: 'player' } : aim.req.what === 'any' ? { t: 'bound', name: 'aimedAt' } : { t: 'it' }; }
    const foe = o.who === 'targetOpponent';
    const ref = (o.whoRef ?? (foe || o.who === 'targetPlayer' ? { t: 'target', i: 0, req: { what: 'player', players: foe ? 'opponent' : 'any', min: 1, max: 1, text: foe ? 'target opponent' : 'target player' } } : undefined)) as Ref | undefined;
    if (ref?.t === 'target') { aims.push(ref); const { whoRef: _, ...rest } = o; return { ...rest, who: 'thatPlayer' }; }
    return Object.fromEntries(Object.entries(o).map(([key, v]) => [key, then(v)]));
  };
  const body = then(steps) as StepIR[];
  // ("Any target" may be a player, and "it" is an object only: effects/aside.ts aim keeps which it was. Of several only one would be kept.)
  if (aims.length > 1 || (aims[0]?.req.what === 'any' && aims[0].req.max !== 1)) return [{ op: 'manual', text }];
  // A player: "that player" of what waits is this very target, whoever else the spell targets or the event was about.
  const [aim] = aims;
  if (aim?.req.what === 'player') return [{ op: 'eachDoes', who: aim.req.players === 'opponent' ? 'targetOpponent' : 'targetPlayer', whoRef: aim, body: { steps: [{ op: 'delayed', when, body: { steps: body } }] } }];
  return [...aims.map((what): StepIR => ({ op: 'aim', what })), { op: 'delayed', when, body: { steps: aims.length ? body : steps } }];
};

const delayedWhen: P<TriggerIR> = alt<P<TriggerIR>[]>(
  map(lit('at the beginning of the next end step'), () => ({ ev: 'step' as const, step: 'end' as const, whose: 'each' as const })),
  // Players act in that step because this triggers, and another one follows (CR 514.3a).
  map(lit('at the beginning of the next cleanup step'), () => ({ ev: 'step' as const, step: 'cleanup' as const, whose: 'each' as const })),
  map(lit('at the beginning of your next end step'), () => ({ ev: 'step' as const, step: 'end' as const, whose: 'your' as const })),
  map(lit('at the beginning of your next upkeep'), () => ({ ev: 'step' as const, step: 'upkeep' as const, whose: 'your' as const })),
  map(alt(lit('at the beginning of the next upkeep'), lit("at the beginning of the next turn's upkeep")), () => ({ ev: 'step' as const, step: 'upkeep' as const, whose: 'each' as const })),
  map(lit('at end of combat'), () => ({ ev: 'step' as const, step: 'endCombat' as const, whose: 'each' as const })),
  map(lit('at the beginning of your next main phase'), () => ({ ev: 'step' as const, step: 'main1' as const, whose: 'your' as const, or: [{ ev: 'step' as const, step: 'main2' as const, whose: 'your' as const }] })),
  laterDelayedWhen, combatLater,
);

const NEXT_MAIN: TriggerIR = { ev: 'step', step: 'main1', whose: 'your', or: [{ ev: 'step', step: 'main2', whose: 'your' }] };
const inNextMain = lit('at the beginning of your next main phase this turn');
/** Where "at the beginning of your next main phase this turn" begins, when the sentence t[s, e) ends with it. */
function lastsThisTurn(t: readonly Token[], s: number, e: number, c: ParseCtx): number | null {
  for (let u = s + 1; u < e; u++) if (inNextMain(t, u, c)?.i === e) return u;
  return null;
}

function at(t: readonly Token[], i: number, p: P<unknown>, c: ParseCtx): number | null {
  return p(t, i, c)?.i ?? null;
}

const COUNTER_THEN_IT = seq(word('counter', 'counters'), lit("on ~ and it"), word('deals', 'gains', 'gets', "can't"));
/** A chain of clauses within one sentence, toks[from, to). */
function chain(text: string, toks: readonly Token[], from: number, to: number, c: ParseCtx): StepIR[] {
  const t = toks.slice(0, to);
  // "Put a +1/+1 counter on ~ and it deals 1 damage ...": "it" is the permanent the instruction before was about (CR 608.2c).
  for (let k = from + 3; k < to; k++) {
    const it = t[k] as Token;
    if (it.k === 'word' && it.w === 'it' && at(t, k - 4, COUNTER_THEN_IT, c) !== null) t[k] = { k: 'self', from: it.from, to: it.to };
  }
  const steps: StepIR[] = [];
  let i = from;
  /** Where the clause before began, when it was "~ deals damage ..." with the source named. */
  let namedSelf: number | null = null;
  while (i < to) {
    const j = at(t, i, joiner, c);
    if (j !== null && steps.length > 0) { i = j; continue; }
    // "Then shuffle." at the start of a sentence: a filler word (docs section 3.1).
    const then = at(t, i, seq(word('then'), opt(punct(','))), c);
    if (then !== null && i === from) { i = then; continue; }
    // "you may pay {2}": a payment inside the effect (CR 118.12); "If you do" follows in the next sentence.
    const paying = mayPay(t, i, c);
    const amountOfColor = whichAmount(t, i, c);
    const joined = joinForces(t, i, c);
    if (joined && joined.i === to) { steps.push(joined.v); return steps; }
    if (amountOfColor && amountOfColor.i === to) { steps.push(amountOfColor.v); return steps; }
    if (paying && paying.i === to) {
      steps.push({ op: 'pay', who: paying.v.who, cost: paying.v.cost });
      return steps;
    }
    const often = paying && paying.v.who === 'you' && (paying.v.cost.mana?.length ?? 0) > 0 && paying.v.cost.parts.length === 0 && !paying.v.cost.mana?.some((s) => s.kind === 'x') ? soOften(t, paying.i, c) : null;
    if (paying && often?.i === to) { steps.push({ op: 'pay', who: 'you', cost: paying.v.cost, times: often.v }); return steps; }
    // "you may ...": the rest of the sentence is what may be done (CR 603.5 for triggers).
    // "you may have target creature fight ...": you decide, the other does it.
    // "You may play an additional land this turn": a permission for the turn, not an optional instruction (CR 305.2).
    const land = landPermission(t, i, c) ?? castPermission(t, i, c) ?? loyaltyTwiceNow(t, i, c) ?? maySacrificeSome(t, i, c) ?? choosesNewTargets(t, i, c) ?? outsideOffer(t, i, c);   // and "you may cast that card this turn" (grammar/casts.ts)
    if (land && (land.i === to || at(t, land.i, joiner, c) !== null || at(t, land.i, end, c) !== null)) { steps.push(...land.v); i = land.i; continue; }
    // "Its controller may search their library ..., put that card ..., then shuffle": the rest of the
    // sentence is what that player may do, all of it or none (CR 608.2d; grammar/otherMay.ts).
    const theirs = otherMay(t, i, c);
    if (theirs) {
      // "..., then you gain 3 life": an order said to "you" in so many words is not that player's. Read as
      // orders to "you" it cannot be told from theirs, so a sentence that names "you" is not read this way.
      const named = t.slice(theirs.i, to).some((tk) => tk.k === 'word' && tk.w === 'you');
      // ("... may have it deal damage ...": they decide, something else does it.)
      const first = at(t, theirs.i, word('have'), c) ?? theirs.i;
      // (As an order to "you", what is theirs is yours: "discard your hand", "return a creature card from your graveyard".)
      const told = named ? null : toldTo(chain(text, toks, first, to, c), theirs.v)
        ?? (theirs.v === 'thatPlayer' ? toldTo(chain(text, toks.map((tk, k) => (k < first || k >= to || tk.k !== 'word' ? tk : tk.w === 'their' ? { ...tk, w: 'your' } : tk.w === 'they' ? { ...tk, w: 'you' } : tk)), first, to, c), theirs.v) : null);
      if (told) { steps.push({ op: 'may', who: theirs.v, body: { steps: told } }); return steps; }
    }
    const may = at(t, i, alt(lit('you may have'), lit('you may'), word('may')), c);
    if (may !== null) {
      steps.push({ op: 'may', who: 'you', body: { steps: chain(text, toks, may, to, c) } });
      return steps;
    }
    const whole = (body: readonly Token[]): Steps | null => { const r1 = chain(text, body, 0, body.length, c); return r1.some((s) => s.op === 'manual') ? null : r1; };
    const ownAmount = amountOfTheirOwn(t, i, c, whole);
    if (ownAmount) { steps.push(...ownAmount); return steps; }
    const verb = t[i];
    const before = steps[steps.length - 1];
    // "Target player discards two cards, then draws a card", "that player loses 3 life, searches
    // their library ..., then shuffles": the player of the clause before goes on (CR 608.2c). Tried
    // first: a verb in the third person with nobody named is never an order to you.
    const subject = carriedSubject(toldBefore(steps), verb, verb?.from ?? 0);
    if (subject) {
      const t3 = [...t.slice(0, i), ...subject, ...t.slice(i)];
      const r3 = clause(t3, i, c);
      if (r3 && r3.i > i + subject.length && (r3.i === to + subject.length || at(t3, r3.i, joiner, c) !== null || at(t3, r3.i, end, c) !== null)) {
        steps.push(...r3.v);
        i = r3.i - subject.length;
        continue;
      }
    }
    // "Any number of target players each lose 2 life and sacrifice a creature": the verb is theirs, all of them, and never yours.
    const group = before && 'whoRef' in before && before.whoRef?.t === 'target' && before.whoRef.req.max > 1 ? before : null;
    const told = group && verb?.k === 'word' ? TOLD[verb.w] : undefined;
    if (group && 'who' in group && told !== undefined && verb) {
      const t4 = [...t.slice(0, i), ...lex('target player').map((tk) => ({ ...tk, from: verb.from, to: verb.from })), { ...verb, w: told, raw: told } as Token, ...t.slice(i + 1)];
      const r4 = clause(t4, i, c);
      if (r4 && (r4.i === to + 2 || at(t4, r4.i, joiner, c) !== null || at(t4, r4.i, end, c) !== null) && r4.v.every((s) => 'who' in s && s.who === 'targetPlayer')) {
        steps.push(...r4.v.map((s) => ({ ...s, who: group.who, whoRef: { ...group.whoRef, i: SAME_PLAYERS } }) as StepIR));
        i = r4.i - 2;
        continue;
      }
      steps.push({ op: 'manual', text: sliceText(text, t, i, to) });
      return steps;
    }
    const r = clause(t, i, c);
    if (r && takenForYou(verb, r.v)) { steps.push({ op: 'manual', text: sliceText(text, t, i, to) }); return steps; }
    if (r && (r.i === to || at(t, r.i, joiner, c) !== null || at(t, r.i, end, c) !== null)) {
      // "~ deals 2 damage to each opponent and put a +1/+1 counter on it": the sentence is about the
      // source and the damage went to players, so "it" is the source (CR 608.2c), whatever an
      // earlier sentence did to another object.
      // "Until end of turn, all creatures become black and all lands become Swamps": the time said first is that of both (CR 611.2a).
      const dated = before?.op === 'become' && r.v.some((x) => x.op === 'become' && x.dur === 'permanent') ? seq(duration, punct(','))(t, from, c) : null;
      if (dated) { steps.push(...r.v.map((x) => (x.op === 'become' && x.dur === 'permanent' ? { ...x, dur: dated.v[0] } : x))); i = r.i; continue; }
      const about = steps.length > 0 && before === steps[steps.length - 1] && namedSelf !== null && before?.op === 'damage' && !('from' in before) && before.to.t === 'player';
      steps.push(...(about && r.v.length === 1 && r.v[0]?.op === 'counters' && r.v[0].on.t === 'it' ? [{ ...r.v[0], on: { t: 'self' as const } }] : r.v));
      namedSelf = steps.length > 0 && r.v.length === 1 && r.v[0]?.op === 'damage' && at(t, i, lit('~'), c) !== null ? i : null;
      i = r.i;
      continue;
    }
    // "Until end of turn, ... and prevent all combat damage ...": the time was said at the start.
    const lead = before ? seq(duration, punct(','))(t, from, c) : null;
    const undated = lead && lead.v[0] === 'untilEOT' ? preventUndated(t, i, c) : null;
    if (undated && (undated.i === to || at(t, undated.i, joiner, c) !== null)) { steps.push(...undated.v); i = undated.i; continue; }
    // "... loses all abilities until end of turn and can't have its power increased this turn", "Until end of turn, creatures
    // you control get +2/+2 and can't be blocked except by ...": the objects go on, and so does a time said at the start.
    if (before && ['rule', 'pump', 'grant', 'become', 'combatRule'].includes(before.op) && verb && verb.k === 'word' && ["can't", 'can', 'assigns', 'assign'].includes(verb.w)) {
      const it: Token = { k: 'word', w: 'it', raw: 'it', from: verb.from, to: verb.from };
      // First with that time put in front, then without it ("... and can't be blocked this turn" says its own). Each
      // try counts places in its own list of words.
      const tried = (more: readonly Token[]): { v: StepIR[]; i: number } | null => {
        const t2 = [...t.slice(0, i), ...more, ...t.slice(i)];
        const r2 = clause(t2, i, c);
        if (!r2 || r2.i <= i + more.length) return null;
        return r2.i === to + more.length || at(t2, r2.i, joiner, c) !== null || at(t2, r2.i, end, c) !== null ? { v: r2.v, i: r2.i - more.length } : null;
      };
      const r2 = (lead ? tried([...t.slice(from, lead.i), it]) : null) ?? tried([it]);
      if (r2) {
        steps.push(...r2.v);
        i = r2.i;
        continue;
      }
    }
    // "... can't be blocked this turn and gains flying": the object of the clause before goes on ("it").
    if (before && ['rule', 'pump', 'grant', 'tap', 'untap', 'counters'].includes(before.op) && verb && verb.k === 'word' && ['gains', 'gets', 'gain', 'get', 'loses', 'becomes', 'attacks', 'attack'].includes(verb.w)) {
      const it: Token = { k: 'word', w: 'it', raw: 'it', from: verb.from, to: verb.from };
      const t2 = [...t.slice(0, i), it, ...t.slice(i)];
      const r2 = clause(t2, i, c);
      const said = r2 && at(t, from, seq(duration, punct(',')), c) !== null ? underLeadingDuration(r2.v, before) : r2?.v;
      if (r2 && said && (r2.i === to + 1 || at(t2, r2.i, joiner, c) !== null || at(t2, r2.i, end, c) !== null)) {
        steps.push(...said);
        i = r2.i - 1;
        continue;
      }
    }
    // "Each player may discard their hand and draw five cards", "each opponent who doesn't loses 2 life" (inTurn.ts).
    const turns = inTurn(t.slice(i), 0, c, whole);
    if (turns) { steps.push(...turns); return steps; }
    // Not read: skip to the next joiner after which a clause reads, and keep the words. A sentence
    // that begins with a condition nobody read ("If this is the second time ..., X") stays whole: X
    // on its own would be done whether or not the condition holds (CR 608.2c).
    const first = t[i];
    let k = i === from && first?.k === 'word' && first.w === 'if' ? to : i + 1;
    while (k < to) {
      const jj = at(t, k, joiner, c);
      if (jj !== null && jj < to && clause(t, jj, c) !== null) break;
      k++;
    }
    steps.push({ op: 'manual', text: sliceText(text, toks, i, k) });
    i = k;
  }
  return steps;
}

/**
 * The sentences of an effect, split at full stops (quotes are single tokens, so they stay whole).
 * A quoted ability carries the full stop of its sentence inside the quotation marks (create a
 * token with "...". Then the next sentence): a sentence also ends after a quotation that ends one,
 * when what follows starts like a sentence (a capital letter, or the card's own name).
 */
export function sentences(toks: readonly Token[]): [number, number][] {
  const out: [number, number][] = [];
  let start = 0;
  for (let i = 0; i < toks.length; i++) {
    const tk = toks[i] as Token;
    if (tk.k === 'punct' && (tk.p === '.' || tk.p === ';')) {
      if (i > start) out.push([start, i]);
      start = i + 1;
    } else if (tk.k === 'quote' && /[.!]$/.test(tk.text)) {
      const next = toks[i + 1];
      if (next && (next.k === 'self' || (next.k === 'word' && /^[A-Z]/.test(next.raw)))) {
        out.push([start, i + 1]);
        start = i + 1;
      }
    }
  }
  if (start < toks.length) out.push([start, toks.length]);
  return out;
}

/** "When you spend this mana to cast a spell or activate an ability, ..." (spentRiders.ts). */
const COPY_WHAT_IT_PAID = seq(alt(lit('when you spend this mana to cast a spell or activate an ability'), lit('when that mana is spent to cast a spell or activate an ability')), punct(','), lit('copy that spell or ability and you may choose new targets for the copy'));
const COPY_THAT_SPELL = lit('copy that spell and you may choose new targets for the copy');
/** A damage instruction whose source is a bare "it" ("that creature deals" names its own, settleThat.ts). */
const itDeals = (s: StepIR): s is StepIR & { op: 'damage' } => s.op === 'damage' && s.from?.t === 'it' && !('noun' in s.from);
const DEALER = 'sameDealer';
const hideDealer = (s: StepIR): StepIR => (itDeals(s) ? { ...s, from: { t: 'bound', name: DEALER } } : s);
/** Puts the dealer back, and takes the mark of a first half (ir.ts keepIt) off an instruction whose source is no longer "it". */
function showDealer(v: unknown): unknown {
  if (typeof v !== 'object' || v === null) return v;
  if (Array.isArray(v)) return v.map(showDealer);
  const rec = v as Record<string, unknown>;
  if (rec.t === 'bound' && rec.name === DEALER) return { t: 'it' };
  const out = Object.fromEntries(Object.entries(rec).map(([k, x]) => [k, showDealer(x)]));
  if (out.op === 'damage' && out.keepIt && (out.from as Ref | undefined)?.t !== 'it') delete out.keepIt;
  return out;
}

/**
 * Y of "... instead" said short, in the words of the instruction it replaces (CR 608.2c): "it deals
 * 4 damage instead" (to the same), "create two instead" (of the same token), "it gains double
 * strike instead" (for as long). null when Y is not such a phrase or prev has no one such instruction.
 */
function shortFor(y: readonly Token[], prev: readonly StepIR[], c: ParseCtx): StepIR[] | null {
  const only = <K extends StepIR['op']>(op: K): Extract<StepIR, { op: K }> | null => {
    const found = prev.filter((s) => s.op === op);
    return found.length === 1 && prev[prev.length - 1] === found[0] ? (found[0] as Extract<StepIR, { op: K }>) : null;
  };
  const dmg = whole(seq(opt(alt(lit('~'), word('it'))), word('deal', 'deals'), amount, word('damage')))(y, 0, c);
  const wasDmg = only('damage');
  if (dmg && wasDmg) return [{ ...wasDmg, n: dmg.v[2] }];
  // "Instead ~ deals 6 damage to that permanent or player and the damage can't be prevented": to whatever the one target was (CR 115.4, 615.12).
  const fixed = whole(seq(opt(alt(lit('~'), word('it'))), word('deals'), amount, lit('damage to that permanent or player'), opt(lit("and the damage can't be prevented"))))(y, 0, c);
  if (fixed && wasDmg && !wasDmg.from && wasDmg.to.t === 'target' && wasDmg.to.req.what === 'any' && wasDmg.to.req.max === 1) return [{ ...wasDmg, n: fixed.v[2], ...(fixed.v[4] ? { unpreventable: true as const } : {}) }];
  const made = whole(seq(word('create'), amount, opt(alt(lit('of them'), lit('of those tokens')))))(y, 0, c);
  const wasToken = only('token');
  if (made && wasToken && typeof wasToken.n === 'number') return [{ ...wasToken, n: made.v[1] }];
  // "Add three mana of that type instead": the choices of the instruction it replaces (CR 106.1b).
  const mana = whole(seq(word('add'), number, lit('mana of that (type|color)')))(y, 0, c);
  const wasMana = only('addMana');
  if (mana && wasMana && wasMana.n === 1 && !wasMana.combination && (!Array.isArray(wasMana.choices) || wasMana.choices.every((g) => g.length === 1))) return [{ ...wasMana, n: mana.v[1] }];
  const gains = whole(seq(alt(lit('~'), word('it')), word('gains', 'has'), granted))(y, 0, c);
  const wasGrant = only('grant');
  if (gains && wasGrant && wasGrant.dur !== 'permanent') return [{ ...wasGrant, abilities: gains.v[2] }];
  return null;
}

/** An instruction with its "if" behind it. Where the condition asks about "it" and the instruction names a target, "it" is that target; with more than one to choose from, null. */
function askedOfTarget(cond: ConditionIR, then: StepIR[]): StepIR[] | null {
  // "You may play it for as long as it remains exiled if you control a Wizard": asked whenever it is to be played, not once now (CR 611.2a).
  if (cond.c !== 'is' && then.some((s) => (s.op === 'mayCast' || s.op === 'impulse') && s.dur === 'permanent')) return null;
  const plain: StepIR[] = [{ op: 'if', cond, then: { steps: then } }];
  if (!JSON.stringify(cond).includes('"t":"it"') || !JSON.stringify(then).includes('"t":"target"')) return plain;
  const [only] = then;
  if (then.length !== 1 || !only) return null;
  // "You may destroy target creature if it's tapped."
  if (only.op === 'may' && Object.keys(only).every((k) => ['op', 'who', 'body'].includes(k))) {
    const inner = askedOfTarget(cond, only.body.steps);
    const last = inner?.[1];
    return inner === null || inner.length !== 2 || !inner[0] || last?.op !== 'if' ? null : [inner[0], { ...last, then: { steps: [{ ...only, body: last.then }] } }];
  }
  const spots = Object.entries(only).filter((x): x is [string, Extract<Ref, { t: 'target' }>] => typeof x[1] === 'object' && x[1] !== null && (x[1] as { t?: unknown }).t === 'target');
  const [spot] = spots;
  if (spots.length !== 1 || !spot || spot[1].req.what !== 'object' || spot[1].req.max !== 1) return null;
  return [{ op: 'aim', what: spot[1] }, { op: 'if', cond, then: { steps: [{ ...only, [spot[0]]: { t: 'it' } } as StepIR] } }];
}

/** Puts the quantity X stands for into steps read with a bare X ("where X is ...", CR 107.3). */
function defineX(steps: StepIR[], q: Quantity): StepIR[] {
  const isX = (v: object): boolean => { const keys = Object.keys(v); return keys.length === 1 && keys[0] === 'x' && (v as { x: unknown }).x === true; };
  const put = (v: unknown, key?: string): unknown => {
    // The quoted abilities an instruction hands out have an X of their own (CR 113.3, 107.3).
    if (Array.isArray(v)) return key === 'abilities' ? v : v.map((x) => put(x));
    if (typeof v !== 'object' || v === null) return v;
    if (isX(v)) return q;
    // "pay {X}, where X is ...": the {X} of the cost is that amount (StepIR pay x, CR 107.3c).
    const rec = v as Partial<Extract<StepIR, { op: 'pay' }>>;
    if (rec.op === 'pay' && rec.x === undefined && ((rec.cost?.mana ?? []).some((s) => s.kind === 'x') || (rec.cost?.parts ?? []).some((p) => p.k === 'life' && typeof p.n === 'object' && 'x' in p.n))) return { ...Object.fromEntries(Object.entries(v).map(([k, x]) => [k, put(x, k)])), x: q };
    // "Counter target spell unless its controller pays {X}, where X is ...": the same.
    const no = v as Partial<Extract<StepIR, { op: 'counter' }>>;
    if (no.op === 'counter' && no.x === undefined && (no.unless?.mana ?? []).some((s) => s.kind === 'x')) return { ...v, x: q };
    // "You may pay one or more {E}. If you do, ... X ..., where X is the amount of {E} paid this way": the payer says how much is paid.
    if (rec.op === 'pay' && energyChosen(v as StepIR)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'cost' ? x : put(x, k)]));
    // "with mana value X or less ..., where X is ~'s power": the description gets the amount.
    return Object.fromEntries(Object.entries(v).map(([k, x]) => (k === 'manaValueX' && !('manaValuePlus' in v) ? ['manaValueVs', { cmp: x, n: q }] : [k, put(x, k)])));
  };
  return put(steps) as StepIR[];
}

/**
 * Changes the instruction a following sentence continues ("If you do, ..."): the last one, or the
 * last one inside an "if ..., ..." that came last. null when f refuses it.
 */
function amend(steps: readonly StepIR[], f: (last: StepIR) => StepIR | null): StepIR[] | null {
  const last = steps[steps.length - 1];
  if (!last) return null;
  const direct = f(last);
  if (direct) return [...steps.slice(0, -1), direct];
  if (last.op === 'if' && !last.otherwise) {
    const inner = amend(last.then.steps, f);
    if (inner) return [...steps.slice(0, -1), { ...last, then: { steps: inner } }];
  }
  // "At the beginning of the next end step, you may pay {2}. If you don't, ...": answered at that time (CR 603.7).
  if (last.op === 'delayed' && ['pay', 'may', 'flip'].includes(last.body.steps[last.body.steps.length - 1]?.op ?? '')) {
    const inner = amend(last.body.steps, f);
    if (inner) return [...steps.slice(0, -1), { ...last, body: { ...last.body, steps: inner } }];
  }
  // "Otherwise, you may pay {X}. If you do, ...": what follows a payment made in the "otherwise" is still its payment's.
  if (last.op === 'if' && last.otherwise) {
    const inner = amend(last.otherwise.steps, f);
    if (inner) return [...steps.slice(0, -1), { ...last, otherwise: { steps: inner } }];
  }
  return null;
}

/**
 * Reads a whole effect: its sentences, "If you do" after "you may", a spending restriction after
 * an Add, and activation limits. Never fails: what is not read becomes manual steps.
 */
/** What the last instruction did to the one permanent it moved ("if it was an artifact", CR 608.2h). */
function movedOne(s: StepIR | undefined): ResultOf | null {
  if (!s || (s.op !== 'returnToHand' && s.op !== 'exile') || s.what.t !== 'target' || s.what.req.max !== 1 || (s.what.req.filter?.zone ?? 'battlefield') !== 'battlefield') return null;
  return s.op === 'exile' ? 'exiled' : 'returned';
}

/** "Discard your hand, then draw that many cards": as many as were really discarded (CR 608.2c). */
function drawnForDiscarded(steps: StepIR[]): StepIR[] {
  const open = (s: StepIR | undefined): boolean => s?.op === 'discard' && s.who === 'you' && (s.upTo === true || (typeof s.n === 'object' && 'cards' in s.n && s.n.cards === 'hand'));
  const count = (s: StepIR | undefined): StepIR | null => {
    if (s?.op !== 'draw' || s.who !== 'you' || typeof s.n !== 'object') return null;
    const done: Quantity = { result: 'discarded' };
    if ('bound' in s.n && s.n.bound === 'amount') return { ...s, n: done };
    return 'minus' in s.n && JSON.stringify(s.n.minus[0]) === '{"bound":"amount"}' ? { ...s, n: { minus: [done, s.n.minus[1]] } } : null;
  };
  return steps.map((s, i): StepIR => {
    if (s.op === 'may' && s.ifYouDo && s.body.steps.length === 1 && open(s.body.steps[0])) {
      const first = count(s.ifYouDo.steps[0]);
      return first ? { ...s, ifYouDo: { steps: [first, ...s.ifYouDo.steps.slice(1)] } } : s;
    }
    return open(steps[i - 1]) ? count(s) ?? s : s;
  });
}

/**
 * "When you do, gain control of target creature until end of turn. Untap that creature. It gains haste":
 * the sentences after it that speak of "it" are said of its target, and so are part of the ability that
 * triggers then (CR 603.12a); the ability before it has no such object.
 */
function saidOfReflexive(steps: StepIR[]): StepIR[] {
  const at = steps.findIndex((s) => s.op === 'may' && s.whenYouDo !== undefined && /"t":"target"/.test(JSON.stringify(s.whenYouDo)));
  const own = steps[at];
  if (own?.op !== 'may' || !own.whenYouDo) {
    // "You may pay {X}. When you do, return target card. If that creature would leave the battlefield, ...": the same after a payment.
    const paid = steps.findIndex((s) => s.op === 'pay' && s.who === 'you' && s.otherwise === undefined && s.then?.steps.length === 1 && s.then.steps[0]?.op === 'may' && s.then.steps[0].must === true && /"t":"target"/.test(JSON.stringify(s.then.steps[0].whenYouDo ?? null)));
    const pay = steps[paid];
    if (pay?.op !== 'pay' || !pay.then) return steps;
    const [first, ...others] = saidOfReflexive([...pay.then.steps, ...steps.slice(paid + 1)]);
    return [...steps.slice(0, paid), { ...pay, then: { ...pay.then, steps: [first as StepIR] } }, ...others];
  }
  const after = steps.slice(at + 1);
  const until = after.map((s) => JSON.stringify(s).includes('"t":"it"')).lastIndexOf(true) + 1;
  return until === 0 ? steps : [...steps.slice(0, at), { ...own, whenYouDo: { ...own.whenYouDo, steps: [...own.whenYouDo.steps, ...after.slice(0, until)] } }, ...after.slice(until)];
}

/** "If it entered under your control" (conditionAsked.ts). */
const ENTERED_YOURS = JSON.stringify({ trait: { enteredYours: true } });
/** What is said of a permanent once it is there: "it gains haste", "put a +1/+1 counter on it". */
const saidOfIt = (s: StepIR): boolean => ((s.op === 'grant' || s.op === 'pump' || s.op === 'become') && s.what.t === 'it') || (s.op === 'counters' && s.on.t === 'it')
  || (s.op === 'if' && s.cond.c === 'is' && s.cond.what.t === 'it' && JSON.stringify(s.cond.filter) === ENTERED_YOURS);
/** These steps with more put into the wait their last one ends with, when that wait brings something to the battlefield; null when it does not. */
function intoWait(steps: readonly StepIR[], more: readonly StepIR[]): StepIR[] | null {
  const last = steps[steps.length - 1];
  const put = (body: EffectIR | undefined): EffectIR | null => { const inner = body && intoWait(body.steps, more); return inner ? { ...body, steps: inner } : null; };
  let out: StepIR | null = null;
  if (last?.op === 'delayed' && last.when.ev === 'step' && !last.on) {
    const brings = last.body.steps[last.body.steps.length - 1];
    if (brings && ((brings.op === 'move' && brings.to === 'battlefield') || brings.op === 'token')) out = { ...last, body: { ...last.body, steps: [...last.body.steps, ...more] } };
  } else if (last?.op === 'delayed' && last.dur !== undefined && !last.watch && !last.on && last.when.filter && !steps.slice(0, -1).some((s) => JSON.stringify(s).includes('"what":"object"'))) {
    // "Whenever a creature you control attacks alone this turn, put a counter on it. It gains trample": the one that attacked, each time.
    out = { ...last, body: { ...last.body, steps: [...last.body.steps, ...more] } };
  } else if (last?.op === 'may' && last.ifYouDo && !last.whenYouDo && !last.ifYouDont) { const ifYouDo = put(last.ifYouDo); if (ifYouDo) out = { ...last, ifYouDo }; }
  else if (last?.op === 'pay' && last.then && !last.otherwise) { const then = put(last.then); if (then) out = { ...last, then }; }
  else if (last?.op === 'if' && !last.otherwise) { const then = put(last.then); if (then) out = { ...last, then }; }
  return out ? [...steps.slice(0, -1), out] : null;
}
/** What leaves a card for "you may play that card" to speak of. */
const FINDS_CARD: ReadonlySet<string> = new Set<StepIR['op']>(['exile', 'chooses', 'returnToHand', 'move', 'look']);
/**
 * "When that creature dies this turn, exile the top card of your library. You may play that card this turn": the card of that later
 * trigger, so the leave is given there and not on the creature as the spell resolves (CR 603.7c, 611.2). And:
 * "Exile ~. Return it to the battlefield at the beginning of your next upkeep. It gains haste": the
 * sentence after the wait is said of what comes back then, not of the card in exile (CR 400.7, 603.7).
 */
function saidOfReturned(steps: StepIR[]): StepIR[] {
  for (let k = 1; k < steps.length; k++) {
    const waits = steps[k - 1], play = steps[k];
    if (waits?.op === 'delayed' && waits.on && play && (play.op === 'mayCast' || play.op === 'castNow') && play.what.t === 'it' && FINDS_CARD.has(waits.body.steps[waits.body.steps.length - 1]?.op ?? '')) {
      return saidOfReturned([...steps.slice(0, k - 1), { ...waits, body: { ...waits.body, steps: [...waits.body.steps, play] } }, ...steps.slice(k + 1)]);
    }
    if (!saidOfIt(steps[k] as StepIR)) continue;
    let to = k;
    while (to < steps.length && saidOfIt(steps[to] as StepIR)) to += 1;
    const into = intoWait(steps.slice(0, k), steps.slice(k, to));
    if (into) return saidOfReturned([...into, ...steps.slice(to)]);
    k = to;
  }
  return steps;
}

/** The spell cast last in this, also under "when you do" or later, goes to exile instead of a graveyard (CR 614.1a); null when it ends otherwise. */
function castThenExiled(l: StepIR): StepIR | null {
  const inside = (e: EffectIR | undefined): EffectIR | null => { const end = e?.steps[e.steps.length - 1]; const done = end ? castThenExiled(end) : null; return e && done ? { ...e, steps: [...e.steps.slice(0, -1), done] } : null; };
  switch (l.op) {
    case 'castNow': return l.exile || l.copy ? null : { ...l, exile: true };
    case 'delayed': { const body = inside(l.body); return body && { ...l, body }; }
    case 'pay': { const then = l.otherwise ? null : inside(l.then); return then && { ...l, then }; }
    case 'may': { const whenYouDo = l.ifYouDo || l.ifYouDont ? null : inside(l.whenYouDo); return whenYouDo && { ...l, whenYouDo }; }
    default: return null;
  }
}

const ifAtEnd = lazy(() => seq(opt(punct(',')), effectIf));
export function effectBody(text: string, toks: readonly Token[], given: ParseCtx, from = 0, to = toks.length): EffectRead {
  // A roll with its results table (CR 706.3): each row is read as an effect of its own (chance.ts).
  // What a row says beside its steps ("Activate only as a sorcery" ends the last one) is said of the whole ability.
  const beside: Omit<EffectRead, 'steps'> = {};
  const table = rollTable(toks, given, from, to, (s, e, c = given) => { const { steps, ...more } = effectBody(text, toks, c, s, e); Object.assign(beside, more); return steps; });
  if (table) return { ...beside, steps: table };
  const out: EffectRead = { steps: [] };
  const all = toks.slice(0, to);
  // "Round down each time" (CR 107.1a), a sentence of its own somewhere in these words.
  const rounding = (['down', 'up'] as const).find((w) => all.some((_t, k) => k >= from && lit('round ' + w + ' each time')(all, k, given) !== null));
  const c0: ParseCtx = rounding ? { ...given, round: rounding } : given;
  // "Choose target ..." as a sentence of its own, once in the text: "the chosen creature" is that target from there on.
  const aims = all.flatMap((_t, k) => { const r = k >= from ? aimAtTarget(all, k, c0) : null; return r && r.v[0]?.op === 'aim' && r.v[0].what.t === 'target' ? [r.v[0].what] : []; });
  const aimed = aims.length === 1 ? aims[0] : undefined;
  const c: ParseCtx = aimed && aimed.t === 'target' ? { ...c0, aimed: { ref: aimed, many: aimed.req.max > 1 } } : c0;
  let skipTo = from;
  /** The "if" right after a "when you do": the condition of that whole ability. */
  let asksFirst: StepIR | undefined;
  /** Where the steps of the sentence before begin, and of this one (for "... instead"). */
  let prevFrom = 0;
  let thisFrom = 0;
  const outer = c;
  /** "Put A if C and B if D", with the verb said once. */
  const eachWithItsIf = (s: number, e: number, c: ParseCtx): StepIR[] | null => {
    const says = (k: number, w: string): boolean => { const tk = toks[k]; return tk?.k === 'word' && tk.w === w; };
    if (!says(s, 'put')) return null;
    const half = (list: readonly Token[], from: number, to: number): StepIR | null => {
      for (let u = from + 1; u < to; u++) {
        const r = effectIf(list.slice(0, to), u, c);
        if (!r || r.i !== to) continue;
        const then = chain(text, list, from, u, c);
        return then.some((x) => x.op === 'manual') || r.v.c !== 'is' ? null : { op: 'if', cond: r.v, then: { steps: then } };
      }
      return null;
    };
    for (let k = s + 2; k < e - 1; k++) {
      if (!says(k, 'and') || effectIf(toks.slice(0, e), k + 1, c)) continue;
      const first = half(toks, s, k);
      const second = first && half([toks[s] as Token, ...toks.slice(k + 1, e)], 0, e - k);
      if (first && second) return [first, second];
    }
    return null;
  };
  /** One sentence, toks[s, e); true when it also took the sentences up to skipTo. */
  const sentence = (s: number, e: number): void => {
    // A token the effect has just made and named can be spoken of by that name (CR 111.4, named.ts).
    const made = out.steps.flatMap((x) => (x.op === 'token' && x.spec.name !== undefined ? [x.spec.name] : []));
    const was = movedOne(out.steps[out.steps.length - 1]);
    const c: ParseCtx = { ...outer, ...(made.length > 0 ? { names: withNames(outer.names ?? [], made) } : {}), ...(was ? { was } : {}), ...(asksTimes(out.steps) ? { times: true as const } : {}) };
    const t = toks.slice(0, e);
    const whole = (p: P<unknown>): boolean => p(t, s, c)?.i === e;
    // "Destroy target Knight and it can't be regenerated": the end of the sentence said as one of its own (noRegeneration.ts).
    const last0 = t[e - 1];
    const tail = last0?.k === 'word' && last0.w === 'regenerated' ? [5, 6].map((n) => e - n).find((u) => u > s && seq(opt(punct(',')), word('and'), cantRegenerate)(t, u, c)?.i === e) : undefined;
    if (tail !== undefined) {
      const kept = { ...out, steps: [...out.steps] };
      sentence(s, tail);
      const final = neverRegenerated(out.steps);
      if (final) { out.steps = final; return; }
      Object.assign(out, kept);
    }
    // "Until your next turn, prevent all damage ...": what is read of this turn lasts longer (untilNextTurn.ts).
    const lead = untilNextLead(t, s, c);
    if (lead && lead.i < e && chain(text, toks, s, e, c).some((x) => x.op === 'manual')) {
      const list = saidOfThisTurn(toks, lead.i, e);
      const long = lastingLonger(chain(text, list, 0, list.length, c));
      if (long) { out.steps.push(...long); return; }
    }
    const often = repeats(t, s, c);
    if (often?.i === e) { out.steps.push(often.v); return; }
    if (whole(sorceryAndOnce)) { out.sorcery = true; out.oncePerTurn = true; return; }
    const onceIf = onceAndIf(t, s, c);
    if (onceIf && onceIf.i === e && out.cond === undefined) { out.oncePerTurn = true; out.cond = onceIf.v; return; }
    if (whole(sorceryOnly)) { out.sorcery = true; return; }
    const faced = villainous(text, t, s, e, c);
    if (faced) { out.steps.push(faced); return; }
    if (c.round && out.steps.length > 0 && whole(lit('round ' + c.round + ' each time'))) return;
    if (whole(onceEachTurn)) { out.oncePerTurn = true; return; }
    // "Do this only once each turn", of the one thing the sentence before may do: the doing is limited, not the triggering (CR 603.2h).
    const folded = out.steps.length > 1 ? foldCopies(out.steps) : out.steps;
    const only1 = folded.length === 1 ? folded[0] : undefined;
    if (only1?.op === 'may' && !only1.once && whole(lit('do this only once each turn'))) { out.steps = [{ ...only1, once: true }]; return; }
    if (only1?.op === 'pay' && !only1.once && only1.who === 'you' && only1.then && !only1.otherwise && !only1.each && !only1.together && whole(lit('do this only once each turn'))) { out.steps = [{ ...only1, once: true }]; return; }
    if (only1?.op === 'castNow' && only1.optional && whole(lit('do this only once each turn'))) {
      const { optional: _asked, ...cast } = only1;
      out.steps = [{ op: 'may', who: 'you', body: { steps: [cast] }, once: true }];
      return;
    }
    const lastOf = out.steps[out.steps.length - 1];
    if (out.steps.length > 1 && lastOf?.op === 'castNow' && lastOf.optional && whole(lit('do this only once each turn'))) {
      const { optional: _asked, ...cast } = lastOf;
      out.steps = [...out.steps.slice(0, -1), { op: 'may', who: 'you', body: { steps: [cast] }, once: true }];
      return;
    }
    // "Create two tokens .... They gain haste.", "... It has "Sacrifice this token: Add {C}."": said of what the
    // instruction just before created (CR 111.3, 611.2a), and part of the choice when that was a "may".
    const ofToken = aboutTokens(t, s, c);
    const told = ofToken && ofToken.i === e ? sayOfTokens(out.steps, ofToken.v) : null;
    if (told) { out.steps = told; return; }
    const onlyIf = activateOnlyIf(t, s, c);
    if (onlyIf && onlyIf.i === e && out.cond === undefined) { out.cond = onlyIf.v; return; }
    const both = whoAndWhen(t, s, c);
    if (both && both.i === e && out.who === undefined && !(Object.keys(both.v.when) as (keyof ActivationRead)[]).some((k) => out[k] !== undefined)) { Object.assign(out, both.v.when); out.who = both.v.who; return; }
    // The other restrictions, and several joined by "and only" (grammar/activateOnly.ts).
    const only = activateOnly(t, s, c) ?? noMoreThan(t, s, c);
    if (only && only.i === e && !(Object.keys(only.v) as (keyof ActivationRead)[]).some((k) => out[k] !== undefined) && !(only.v.perTurn !== undefined && out.oncePerTurn) && !(only.v.oncePerTurn && out.perTurn !== undefined)) { Object.assign(out, only.v); return; }
    // "Return it ... under their control at the beginning of their next end step", of the one permanent just exiled (grammar/laterTimes.ts).
    const back = exiledOne(out.steps[out.steps.length - 1]) ? comesBackLater(t, s, c) ?? comesBackThen(t, s, c) : null;
    if (back && back.i === e) { out.steps.push(...back.v); return; }
    // "This damage can't be prevented" (CR 615.12): said of the damage just before.
    const fixed = whole(noPrevention) ? unpreventable(out.steps) : null;
    if (fixed) { out.steps = fixed; return; }
    // "If X is 5 or more, the damage can't be prevented": the damage just before, one way or the other.
    const plainDamage = out.steps[out.steps.length - 1];
    const fixedIf = plainDamage?.op === 'damage' ? noPreventionIf(t, s, c) : null;
    if (plainDamage && fixedIf?.i === e) {
      if (plainDamage.op === 'damage' && unpreventable(out.steps)) { out.steps = [...out.steps.slice(0, -1), { ...plainDamage, unpreventableIf: fixedIf.v }]; return; }
    }
    // "If that spell is countered this way, exile it instead of putting it into its owner's graveyard, then you may cast it ..." (CR 614.1a).
    const lastOne = out.steps[out.steps.length - 1];
    const outOfGame = lastOne?.op === 'counter' && !lastOne.exiles ? seq(lit('if that spell is countered this way'), opt(punct(',')), lit("exile it instead of putting it into its owner's graveyard"), opt(seq(opt(punct(',')), word('then'))))(t, s, c) : null;
    if (outOfGame && lastOne?.op === 'counter' && (outOfGame.i === e) === (outOfGame.v[3] === undefined)) {
      const after = outOfGame.i === e ? [] : chain(text, toks, outOfGame.i, e, c);
      if (!after.some((x) => x.op === 'manual')) { out.steps = [...out.steps.slice(0, -1), { ...lastOne, exiles: true }, ...(after.length > 0 ? [{ op: 'if' as const, cond: { c: 'result' as const, of: 'countered' as const }, then: { steps: after } }] : [])]; return; }
    }
    // "Excess damage is dealt to that creature's controller instead" (CR 120.4a; grammar/excess.ts).
    const over = excessSentence(t, s, c);
    const spilled = over && over.i === e ? spillsOver(out.steps, over.v) : null;
    if (spilled) { out.steps = spilled; return; }
    const lastStep = out.steps[out.steps.length - 1];
    if (lastStep?.op === 'playerSacrifices' && lastStep.elseDiscard === undefined && whole(lit("each (player|opponent) who can't discards a card"))) { out.steps = [...out.steps.slice(0, -1), { ...lastStep, elseDiscard: 1 }]; return; }
    // "It's an enchantment" of the card just returned (CR 205.1a): it loses its other card types.
    if (lastStep?.op === 'move' && lastStep.to === 'battlefield' && whole(seq(alt(lit("it's an enchantment"), lit('it is an enchantment')), opt(lit("(it's not a creature.)"))))) {
      out.steps = [...out.steps.slice(0, -1), { ...lastStep, onlyTypes: ['enchantment'] }];
      return;
    }
    const aura = lastStep?.op === 'move' && lastStep.to === 'battlefield' ? madeAura(t, s, c) : null;
    if (aura && aura.i === e && lastStep?.op === 'move') { out.steps = [...out.steps.slice(0, -1), { ...lastStep, onlyTypes: ['enchantment'], ...aura.v }]; return; }
    // "If that spell is countered this way, ... instead" (CR 701.6a): said of the countering just before.
    if (lastStep?.op === 'counter' && !lastStep.to) {
      if (whole(seq(lit('if that spell is countered this way'), punct(','), alt(lit("exile it instead of putting it into its owner's graveyard"), lit('exile it instead'))))) { out.steps = [...out.steps.slice(0, -1), { ...lastStep, exiles: true }]; return; }
      const sent = counteredGoes(t, s, c);
      if (sent?.i === e) { out.steps = [...out.steps.slice(0, -1), { ...lastStep, ...sent.v }]; return; }
    }
    // "If a Hero enters this way, it enters with an additional +1/+1 counter on it" (CR 614.1c), of the one card just put onto the battlefield;
    // "Each of them enters with an additional -1/-1 counter on it", of all of them.
    const extra = lastStep?.op === 'move' && lastStep.to === 'battlefield' && !lastStep.counters ? entersThisWay(t, s, c) : null;
    if (extra && extra.i === e && lastStep?.op === 'move' && (extra.v.countersIf === undefined || (lastStep.what.t === 'target' && lastStep.what.req.max === 1))) { out.steps = [...out.steps.slice(0, -1), { ...lastStep, ...extra.v }]; return; }
    const more = entersWithMore(t, s, c);
    if (more && more.i === e) { const put = entersSo(out.steps, more.v); if (put) { out.steps = put; return; } }
    if (whole(cantRegenerate)) { const final = neverRegenerated(out.steps); if (final) { out.steps = final; return; } }
    // "Look at ...; or look at ...": one of two things, and nothing here asks which. Both halves stay unread (library.ts).
    const halves = orHalves(all, e, to);
    if (halves !== null) {
      out.steps.push({ op: 'manual', text: sliceText(text, toks, s, halves) });
      skipTo = halves;
      return;
    }
    // "Search ... put it into your graveyard. If you do, ~ becomes a copy of that card until end of turn." (becomeCopy.ts)
    const copied = foundOne(out.steps[out.steps.length - 1]) ? copyIfFound(t, s, c) : null;
    if (copied && copied.i === e) { out.steps.push(...copied.v); return; }
    // "If you search your library this way, shuffle": the search of several zones before it does that itself (library.ts).
    if (whole(shuffleIfSearched) && endsInWideSearch(out.steps)) return;
    // "... repeat this process once. If you search your library this way, shuffle.": each search here shuffles by itself (CR 701.23h would make them one search).
    if (whole(shuffleIfSearched) && JSON.stringify(out.steps).includes('"op":"again"') && JSON.stringify(out.steps).includes('"op":"search","who":"you"')) return;
    // Instructions of several sentences: looking at the top cards, exiling them to play.
    const across = acrossSentences(all, s, c);
    if (across && (across.i === to || at(all, across.i, punct('.', ';'), c) !== null)) {
      out.steps.push(...across.v);
      skipTo = across.i;
      return;
    }
    const boundary = (i: number): boolean => i === to || at(all, i, punct('.', ';'), c) !== null;
    // "You may exile the top five cards of your library. You may play those cards this turn."
    const mayAt = at(all, s, lit('you may'), c);
    const mayAcross = mayAt === null ? null : impulse(all, mayAt, c);
    if (mayAcross && mayAcross.i > e && boundary(mayAcross.i)) {
      out.steps.push({ op: 'may', who: 'you', body: { steps: mayAcross.v } });
      skipTo = mayAcross.i;
      return;
    }
    // "Scry 1, then exile the top card of your library. Until end of turn, you may play that card.":
    // the instruction of several sentences starts after a joiner; what stands before it is read first.
    for (let u = s + 1; u < e; u++) {
      const j = at(t, u, joiner, c);
      if (j === null || j >= e) continue;
      const r = acrossSentences(all, j, c);
      if (!r || r.i <= e || !boundary(r.i)) continue;
      const before = chain(text, toks, s, u, c);
      if (before.length === 0 || before.some((x) => x.op === 'manual' || x.op === 'may')) break;
      out.steps.push(...before, ...r.v);
      skipTo = r.i;
      return;
    }
    const last = out.steps[out.steps.length - 1];
    const body = (i: number): { steps: StepIR[] } => {
      // "If you do, when you next cast an instant or sorcery spell this turn, copy it": once, and only this turn (CR 603.7b).
      const soonCast = i > s ? seq(nextCastThisTurn, opt(punct(',')))(t, i, c) : null;
      if (soonCast && soonCast.i < e) return { steps: [{ op: 'delayed', when: soonCast.v[0], body: body(soonCast.i), dur: 'untilEOT', once: true }] };
      // "If you do, until end of turn, whenever ~ deals combat damage to an opponent, ..." (CR 603.7b).
      const turn = i > s ? seq(untilEotWhenever, opt(punct(',')))(t, i, c) : null;
      if (turn && turn.i < e) return { steps: [{ op: 'delayed', when: turn.v[0], body: { steps: chain(text, toks, turn.i, e, c) }, dur: 'untilEOT' }] };
      // "If this spell was kicked, whenever a creature you control dies this turn, draw a card."
      const lasting = i > s ? seq(ahead(word('whenever')), delayedThisTurn, opt(punct(',')))(t, i, c) : null;
      if (lasting && lasting.i < e) return { steps: [{ op: 'delayed', when: lasting.v[1], body: { steps: chain(text, toks, lasting.i, e, c) }, dur: 'untilEOT' }] };
      // "If this spell was kicked, whenever that creature deals combat damage this turn, you gain that much life": of what was spoken of before (CR 603.7c).
      const seen = i > s ? seq(ahead(word('when', 'whenever')), alt(watchedThisTurn, watchedFor), opt(punct(',')))(t, i, c) : null;
      if (seen && seen.i < e) return { steps: [{ op: 'delayed', when: seen.v[1].when, on: seen.v[1].on, watch: 'object', body: { steps: chain(text, toks, seen.i, e, c) }, dur: seen.v[1].dur ?? 'untilEOT' }] };
      const steps = chain(text, toks, i, e, c);
      // "If you do, discard a card unless ~ entered this turn": one instruction, and what calls it off (CR 608.2c).
      if (steps.some((x) => x.op === 'manual')) {
        for (let u = i + 1; u < e; u++) {
          const so = unlessSo(t, u, c);
          if (!so || so.i !== e) continue;
          const before = chain(text, toks, i, u, c);
          if (before.length === 1 && calledOff(before) && !JSON.stringify(so.v).includes('"who":"thatPlayer"')) return { steps: [{ op: 'if', cond: so.v, then: { steps: before } }] };
          break;
        }
      }
      return { steps };
    };
    // "For each of those tokens, you may attach an Equipment you control to it", "for each land destroyed this way, ~ deals 1 damage to its
    // controller unless they pay {2}": once for each of them, with the sentence after it where that says what happens otherwise (CR 608.2c).
    const loop = forEachDo(t, s, c);
    if (loop && loop.i < e && chain(text, toks, s, e, c).some((x) => x.op === 'manual')) {
      const more = at(all, e, seq(punct('.'), alt(lit("if (they|you) don't"), lit("if that player doesn't"), lit('if you (win|lose) the flip')), punct(',')), c);
      let end = e;
      if (more !== null) { end = more; while (end < to && at(all, end, punct('.'), c) === null) end++; }
      // "... destroy it. Its controller creates a 1/1 token": the sentence after it speaks of each of them too.
      const toEnd = (i: number): number => { let u = i; while (u < to && at(all, u, punct('.'), c) === null) u++; return u; };
      for (;;) { const on = at(all, end, speaksOn, c); if (on === null || on >= to) break; end = toEnd(on); }
      const done = effectBody(text, toks, c, loop.i, end);
      if (Object.keys(done).every((k) => k === 'steps') && ofEachOne(done.steps)) { out.steps.push({ op: 'eachOne', what: loop.v, body: { steps: done.steps } }); if (end > e) skipTo = end; return; }
    }
    // "At the beginning of the next end step, if you control a Forest, draw a card", "..., destroy that creature if it attacked this turn"
    // (CR 603.4, 603.7): looked at as it would trigger, unless it is of the thing spoken of, and as it resolves.
    const waitsIf = (when: Extract<StepIR, { op: 'delayed' }>['when'], i: number): StepIR | null => {
      // "If any of those cards remain exiled, put them ...", "if you haven't cast it, return it ...": what has left exile is another
      // object, which moving "it" does nothing to (CR 400.7), so the words add nothing to a move of the cards themselves.
      const there = seq(stillExiled, punct(','))(t, i, c);
      if (there && there.i < e) {
        const read = chain(text, toks, there.i, e, c);
        // "... put them into your graveyard, then create a token for each card put into your graveyard this way": those moved just now,
        // and of them only your own where it says "your" (a card goes to its owner's, CR 404.1).
        const moved = read[0]?.op === 'move' && read[0].to === 'graveyard' && read[0].what.t === 'it';
        const steps = moved ? JSON.parse(JSON.stringify(read).split('"result":"milled","inYard":"yours"').join('"result":"buried","inYard":"yours"').replace(/\{"result":"milled","inYard":(?:true|"theirs")\}/g, '{"totalOf":{"t":"it"},"sum":"number"}')) as StepIR[] : read;
        return steps.length === 1 && steps[0]?.op === 'move' && steps[0].what.t === 'it' || steps.length === 1 && steps[0]?.op === 'returnToHand' && steps[0].what.t === 'it' ? { op: 'delayed', when, body: { steps } }
          // Anything more is done only if one of them is there (settleExiled.ts keeps it to cards exiled right before).
          : steps.length === 0 || steps.some((x) => x.op === 'manual') || anyExiled(t, i, c)?.i !== there.i - 1 ? null
          : { op: 'delayed', when, body: { steps: [{ op: 'if', cond: { c: 'compare', a: { stillExiled: true }, cmp: '>=', b: 1 }, then: { steps } }] } };
      }
      const made = (cond: ConditionIR, steps: StepIR[]): StepIR | null => (steps.length === 0 || steps.some((x) => x.op === 'manual') ? null
        : { op: 'delayed', when: JSON.stringify(cond).includes('"t":"it"') ? when : { ...when, while: cond }, body: { steps: [{ op: 'if', cond, then: { steps } }] } });
      const lead = seq(ifThen, punct(','))(t, i, c);
      if (lead && lead.i < e) return made(lead.v[0], chain(text, toks, lead.i, e, c));
      for (let u = i + 1; u < e; u++) {
        const last_ = ifThen(t, u, c);
        if (last_ && last_.i === e) return made(last_.v, chain(text, toks, i, u, c));
      }
      return null;
    };
    // "If you don't, draw a card at the beginning of the next end step", "If you do, sacrifice it at ..." (CR 603.7): the instruction waits for that moment.
    const later = (i: number): { steps: StepIR[] } => {
      const first = seq(delayedWhen, punct(','))(t, i, c);
      if (first && first.i < e) return { steps: [{ op: 'delayed', when: first.v[0], body: body(first.i) }] };
      for (let u = i + 1; u < e; u++) {
        const r = delayedWhen(t, u, c);
        if (!r || r.i !== e) continue;
        const waits = chain(text, toks, i, u, c);
        // (Joined by "and" or "then", only the last might wait: which is meant is not said here.)
        const joined = toks.slice(i, u).some((tk) => tk.k === 'word' && (tk.w === 'and' || tk.w === 'then'));
        // (A target is chosen now, not as that moment comes.)
        const steps = waits.length > 0 && !joined ? waiting(r.v, waits, '') : [];
        if (steps.length > 0 && [...waits, ...steps].every((x) => x.op !== 'manual')) return { steps };
        break;
      }
      return body(i);
    };
    const continues = (f: (last: StepIR) => StepIR | null): boolean => {
      const next = amend(out.steps, f);
      if (next) out.steps = next;
      return next !== null;
    };
    // "Each opponent may pay {2}", "each opponent may have you draw a card" (payments.ts): a sentence of its own.
    // "If you do, you get {E}{E}, then sacrifice that creature unless you pay {2}": only the last of them waits for the payment (CR 118.12a).
    const unlessPaid = (i: number): { steps: StepIR[] } => {
      for (let u = i + 1; u < e; u++) {
        const r = unlessPays(t, u, c);
        if (!r || r.i !== e || r.v.who !== 'you' || r.v.together || r.v.per !== undefined) continue;
        const before = chain(text, toks, i, u, c);
        const last_ = before.at(-1);
        return last_ && calledOff([last_]) ? { steps: [...before.slice(0, -1), { op: 'pay', who: 'you', cost: r.v.cost, otherwise: { steps: [last_] } }] } : later(i);
      }
      return later(i);
    };
    const traded = at(t, s, ifTheyDo, c);
    if (traded !== null && continues((l) => (l.op === 'exchangeControl' && !l.then && !l.otherwise && !l.all && l.b !== undefined ? { ...l, then: { steps: receivedIt(unlessPaid(traded).steps) } } : null))) return;
    const theirs_ = afterTheirCounters(t, s, c);
    if (theirs_ && theirs_.i === e && continues((l) => withTheirCounters(l, theirs_.v))) return;
    if (whole(lifeForSpell) && continues((x) => ((x.op === 'impulse' || x.op === 'mayCast') && !x.free && !x.payLife ? { ...x, payLife: true } : null))) return;
    const offer = groupOffer(t, s, c);
    if (offer && offer.i === e) { out.steps.push(offer.v); return; }
    // "You may sacrifice an artifact or discard a card", "you may forage" (offers.ts).
    const two = mayEither(t, s, c);
    if (two && two.i === e) { out.steps.push(two.v); return; }
    // What follows a payment several players were offered (CR 118.12, 101.4).
    for (const [p, which] of [[forEachWhoDoesnt, 'eachNot'], [forEachWhoDoes, 'eachDoes'], [ifNoOneDoes, 'none'], [ifAnyoneDoes, 'any']] as const) {
      const from = at(t, s, p, c);
      // Where each says yes or no for themselves and several may accept (CR 101.4), "if no one does" is asked once all have answered.
      // Only of damage each takes for themselves: "have you put that card into your graveyard" can happen once, and "that player" after it is one.
      const hurts = last?.op === 'pay' && last.each && last.then?.steps.length === 1 && last.then.steps.every((x) => x.op === 'damage' && x.to.t === 'player' && x.to.p === 'thatPlayer') && !last.otherwise;
      if (from !== null && from < e && (which === 'none' || which === 'any') && hurts) {
        const then = body(from);
        if (/"thatPlayer"|"name":"player"/.test(JSON.stringify(then))) break;
        out.steps.push({ op: 'if', cond: which === 'any' ? { c: 'someoneDid' } : { c: 'not', cond: { c: 'someoneDid' } }, then });
        return;
      }
      if (from !== null && from < e && continues((l) => (l.op === 'pay' ? afterGroupPay(happensOnce(l) && (which === 'none' || which === 'any') ? firstDecides(l) : l, which, body(from)) : null))) return;
    }
    // What follows a payment or a "may" (CR 118.12, 603.12). The X of "pay {X}, where X is ..." is the same X after it (CR 107.3i).
    const paidBody = (l: Extract<StepIR, { op: 'pay' }>, i: number): { steps: StepIR[] } => {
      if (l.x !== undefined) return { steps: defineX(l.cost.parts.some((p) => p.k === 'life') ? (JSON.parse(JSON.stringify(later(i)).split('{"bound":"amount"}').join('{"x":true}')) as EffectIR).steps : later(i).steps, l.x) };
      // "Pay any amount of {R}. When you do, it deals that much damage": the amount paid.
      return !chosenAmount(l) ? later(i) : JSON.parse(JSON.stringify(later(i)).split('{"bound":"amount"}').join('{"x":true}')) as { steps: StepIR[] };
    };
    /** "When you do" after a payment is an ability of its own, its targets chosen when it triggers (CR 603.12a). */
    const paidWhen = (l: Extract<StepIR, { op: 'pay' }>, i: number): { steps: StepIR[] } => ({ steps: [{ op: 'may', who: 'you', must: true, body: { steps: [] }, whenYouDo: paidBody(l, i) }] });
    const capped = atMost(t, s, c);
    if (capped && capped.i === e && continues((l) => (l.op === 'pay' && l.x === undefined && l.most === undefined && chosenAmount(l) && !energyChosen(l) ? { ...l, most: capped.v } : null))) return;
    const did = at(t, s, ifTheyDo, c);
    // "You may pay {1}. If you do, look at the top two cards of your library. Put one of them ...": what was paid for runs over several sentences.
    const widePaid = did === null || last?.op !== 'pay' || last.then || last.x !== undefined ? null : chosenAmount(last) ? ofPaidX(acrossSentences(all, did, c)) : asideAcross(all, did, c) ?? acrossSentences(all, did, c);
    if (widePaid && widePaid.i > e && boundary(widePaid.i) && continues((l) => (l.op === 'pay' && !l.then ? { ...l, then: { steps: widePaid.v } } : null))) { skipTo = widePaid.i; return; }
    if (did !== null && continues((l) => afterEither(l, { then: later(did) }))) return;
    if (did !== null && continues((l) => (l.op === 'pay' && !l.then ? { ...l, then: paidBody(l, did) } : null))) return;
    // "If it's a land card, you may put it onto the battlefield tapped. If you don't put the card onto the battlefield, put it into your hand": whether it was no land or was not wanted there.
    const notPut = at(t, s, seq(alt(lit("if you don't put (the|that) card onto the battlefield"), lit("if you don't put it onto the battlefield")), opt(punct(','))), c);
    if (notPut !== null && continues((l) => {
      const may = l.op === 'if' && !l.otherwise && l.cond.c === 'is' && l.cond.what.t === 'it' && l.then.steps.length === 1 ? l.then.steps[0] : undefined;
      const put = may?.op === 'may' && !may.ifYouDo && !may.whenYouDo && !may.ifYouDont && may.body.steps.length === 1 ? may.body.steps[0] : undefined;
      return l.op === 'if' && may?.op === 'may' && put?.op === 'move' && put.to === 'battlefield' ? { ...l, then: { steps: [{ ...may, ifYouDont: later(notPut) }] }, otherwise: body(notPut) } : null;
    })) return;
    // "That player may draw a card. If they do, ...": the one who was offered it (CR 608.2c).
    const theyTook = at(t, s, seq(alt(lit('if they do'), lit('if that player does'), lit('if the player does')), opt(punct(','))), c);
    if (theyTook !== null && continues((l) => (l.op === 'may' && ONE_OTHER.includes(l.who) && !l.ifYouDo && !l.whenYouDo && !l.ifYouDont ? { ...l, ifYouDo: body(theyTook) } : null))) return;
    // "Defending player may have you draw a card. If they do, untap ~": more of what they allow.
    if (theyTook !== null && continues((l) => (l.op === 'pay' && !l.each && !l.cost.mana && l.cost.parts.length === 0 && l.then && !l.otherwise ? { ...l, then: { steps: [...l.then.steps, ...body(theyTook).steps] } } : null))) return;
    // "That player gains control of ~. If they do, ..." (CR 608.2c).
    if (theyTook !== null && last?.op === 'control' && last.who === 'thatPlayer' && last.what.t === 'self' && out.steps.length === 1) {
      out.steps.push({ op: 'if', cond: { c: 'is', what: { t: 'self' }, filter: { controller: 'opponent' } }, then: body(theyTook) });
      return;
    }
    const other = last?.op === 'may' && !last.ifYouDo && !last.whenYouDo && !last.ifYouDont ? at(t, s, orElse, c) : null;
    if (other !== null && last?.op === 'may') { out.steps[out.steps.length - 1] = { ...last, either: true, ifYouDont: later(other) }; return; }
    const didNot = at(t, s, ifTheyDont, c);
    if (didNot !== null && continues((l) => afterEither(l, { otherwise: body(didNot) }))) return;
    if (didNot !== null && continues((l) => (l.op === 'pay' && !l.otherwise ? { ...l, otherwise: paidBody(l, didNot) } : l.op === 'may' && !l.ifYouDont ? { ...l, ifYouDont: later(didNot) } : null))) return;
    const oftenPaid = last?.op === 'pay' && last.times && !last.then ? at(t, s, whenPaidOften, c) : null;
    if (oftenPaid !== null && last?.op === 'pay') { out.steps[out.steps.length - 1] = { ...last, then: paidWhen(last, oftenPaid) }; return; }
    // "When you put one or more Equipment onto the battlefield this way, ...": of what was just looked at (CR 603.12).
    const laid = last?.op === 'dig' && last.who === 'you' && last.to === 'battlefield' ? seq(lit('when you put one or more'), filterPhrase, lit('onto the battlefield this way'), opt(punct(',')))(t, s, c) : null;
    if (laid && last?.op === 'dig' && JSON.stringify(sortFilter({ ...laid.v[1].f, zone: undefined })) === JSON.stringify(sortFilter({ ...last.filter, zone: undefined }))
      && continues((l) => ({ op: 'may', who: 'you', must: true, body: { steps: [l] }, whenYouDo: body(laid.i) }))) return;
    const reflexive = at(t, s, whenYouDo, c);
    if (reflexive !== null && continues((l) => (l.op === 'pay' && l.who === 'you' ? afterEither(l, { then: paidWhen(l, reflexive) }) : null))) return;
    // "Amass Orcs 2. When you do, ..." (CR 603.12, 701.47): "the amassed Army" is the one chosen for it.
    const army = out.steps.slice(-3);
    if (reflexive !== null && army[0]?.op === 'chooses' && army[0].filter.subtypes?.join() === 'Army' && army[1]?.op === 'counters' && army[2]?.op === 'become') {
      const then = body(reflexive).steps;
      const steps = then.some((x) => x.op === 'manual') ? durationFirst(clause, toks, reflexive, e, c) ?? then : then;
      out.steps.push({ op: 'may', who: 'you', must: true, body: { steps: [] }, whenYouDo: { steps } });
      return;
    }
    // "It connives. When it connives this way, ..." (CR 603.12, 701.50): it does, whatever was drawn and discarded.
    const conniving = last?.op === 'acted' && last.act === 'connives' ? at(t, s, seq(lit('when it connives this way'), opt(punct(','))), c) : null;
    if (conniving !== null) { out.steps.push({ op: 'may', who: 'you', must: true, body: { steps: [] }, whenYouDo: body(conniving) }); return; }
    // "When this ability resolves for the third time this turn, ...": an ability of its own, that time only.
    const nthTime = out.steps.length > 0 ? seq(lit('when this ability resolves for the'), ordinal, lit('time this turn'), punct(','))(t, s, c) : null;
    if (nthTime !== null && nthTime.i < e) {
      out.steps.push({ op: 'if', cond: { c: 'turnFact', fact: { k: 'resolved', nth: nthTime.v[1] } }, then: { steps: [{ op: 'may', who: 'you', must: true, body: { steps: [] }, whenYouDo: body(nthTime.i) }] } });
      return;
    }
    // "When one or more nonland cards are exiled this way, put that many ...": one ability for all of them, which has their number with it (CR 603.12, 608.2h).
    const wereMoved = out.steps.length > 0 ? seq(word('when'), groupThisWay, punct(','))(t, s, c) : null;
    if (wereMoved !== null && wereMoved.i < e && wereMoved.v[1].c === 'result') {
      const { of, filter } = wereMoved.v[1], whenYouDo = body(wereMoved.i);
      const many = JSON.stringify(whenYouDo).includes('"bound":"amount"') ? { tally: of, ...(filter ? { tallyOf: filter } : {}) } : {};
      out.steps.push({ op: 'if', cond: wereMoved.v[1], then: { steps: [{ op: 'may', who: 'you', must: true, body: { steps: [] }, whenYouDo, ...many }] } });
      return;
    }
    // "When you do, if it has four or more quest counters on it, ...": asked as the reflexive ability resolves (CR 603.4).
    const sinceThen = reflexive === null ? null : seq(effectIf, punct(','))(t, reflexive, c);
    if (sinceThen !== null && sinceThen.i < e) {
      const whole: StepIR = { op: 'if', cond: sinceThen.v[0], then: body(sinceThen.i) };
      if (continues((l) => reflexiveAfterCounters(l, { steps: [whole] }))) { asksFirst = whole; return; }
    }
    if (reflexive !== null && continues((l) => (l.op === 'may' && !l.ifYouDo && !l.whenYouDo ? tallied({ ...l, whenYouDo: body(reflexive) }) : l.op === 'pay' && !l.then ? { ...l, then: l.who === 'you' ? paidWhen(l, reflexive) : paidBody(l, reflexive) }
      // "At the beginning of the next end step, put it on the bottom of your library. When you do, ...": said of what is done then.
      : l.op === 'delayed' && l.when.ev === 'step' && l.body.steps.length === 1 ? ((inner) => (inner ? { ...l, body: { steps: [inner] } } : null))(reflexiveAfterCounters(l.body.steps[0] as StepIR, body(reflexive))) : reflexiveAfterCounters(l, body(reflexive))))) return;
    // "When you do, put a counter on target creature. It gains trample": "it" is that creature, so the sentence is the reflexive ability's too.
    const itAfter = at(t, s, word('it'), c);
    if (itAfter !== null && last?.op === 'may' && last.whenYouDo && JSON.stringify(last.whenYouDo).includes('"t":"target"') && continues((l) => {
      if (l.op !== 'may' || !l.whenYouDo) return null;
      const [only, ...others] = l.whenYouDo.steps;
      // Within the "if" that the whole of that ability hangs on (CR 603.4).
      if (only?.op === 'if' && only === asksFirst && others.length === 0) {
        const steps: StepIR[] = [{ ...only, then: { steps: [...only.then.steps, ...body(s).steps] } }];
        asksFirst = steps[0];
        return { ...l, whenYouDo: { ...l.whenYouDo, steps } };
      }
      return { ...l, whenYouDo: { ...l.whenYouDo, steps: [...l.whenYouDo.steps, ...body(s).steps] } };
    })) return;
    const theyTookIt = at(t, s, seq(lit('if they do'), opt(punct(','))), c);
    // "Target opponent gains control of another target permanent you control. If they do, ...": whether they have it now (CR 608.2c).
    const given = out.steps[out.steps.length - 1];
    if (theyTookIt !== null && given?.op === 'control' && given.who !== undefined && given.who !== 'you' && oneTarget(given.what) && given.what.t === 'target' && given.what.req.filter?.controller === 'you') {
      out.steps.push({ op: 'if', cond: { c: 'is', what: { t: 'it' }, filter: { controller: 'opponent' } }, then: body(theyTookIt) });
      return;
    }
    const theyDid = at(t, s, whenTheyDo, c);
    if (theyDid !== null && continues((l) => reflexiveOfTheirs(l, body(theyDid)))) return;
    // "You may cast that card. If you do, ..." (CR 608.2g): whether it was cast.
    const ifCast = at(t, s, seq(lit('if you do'), opt(punct(','))), c);
    const lastCast = out.steps[out.steps.length - 1];
    const holds = lastCast?.op === 'if' && !lastCast.otherwise ? lastCast.then?.steps[lastCast.then.steps.length - 1] : lastCast;
    if (ifCast !== null && holds?.op === 'castNow' && holds.optional && !holds.any && !holds.play && lastCast) {
      const then: StepIR = { op: 'if', cond: { c: 'result', of: 'cast' }, then: body(ifCast) };
      if (lastCast.op === 'if') out.steps[out.steps.length - 1] = { ...lastCast, then: { steps: [...(lastCast.then?.steps ?? []), then] } };
      else out.steps.push(then);
      return;
    }
    const noCast = at(t, s, seq(lit("if you don't"), opt(punct(','))), c);
    if (noCast !== null && lastCast?.op === 'castNow' && lastCast.optional && !lastCast.any && !lastCast.play && !lastCast.by) {
      out.steps.push({ op: 'if', cond: { c: 'not', cond: { c: 'result', of: 'cast' } }, then: body(noCast) });
      return;
    }
    // "At the beginning of your next upkeep, you may cast that card ... If that spell would be put into your graveyard, exile it instead" (CR 614.1a).
    const exiled = lastCast && whole(ifYardExile) ? castThenExiled(lastCast) : null;
    if (exiled) { out.steps[out.steps.length - 1] = exiled; return; }
    // "You may cast target instant card from your graveyard this turn. If that spell would be put into your graveyard, exile it instead": the same of a permission.
    if (lastCast?.op === 'mayCast' && !lastCast.after && !lastCast.play && whole(ifYardExile)) { out.steps[out.steps.length - 1] = { ...lastCast, after: 'exile' }; return; }
    // "Look at the top card of your library. If it's a land card, you may reveal it and put it into your hand. If you don't put the card into your hand, you may put it into your graveyard": it is on top still.
    const spurned = last?.op === 'dig' && last.who === 'you' && !last.of && last.n === 1 && last.to === 'hand' && last.rest === 'top' && whole(notTaken) ? notTaken(t, s, c)?.v : undefined;
    if (spurned) { out.steps.push({ op: 'if', cond: { c: 'not', cond: { c: 'result', of: 'returned' } }, then: { steps: [{ op: 'may', who: 'you', body: { steps: [{ op: 'move', what: { t: 'top', n: 1, who: 'you' }, ...spurned }] } }] } }); return; }
    // What follows a coin flip (CR 705).
    const wasted = at(t, s, seq(lit('if you lose a flip'), opt(punct(',')), lit('~ has no effect')), c);
    if (wasted !== null && at(t, s, seq(lit('if you lose a flip'), opt(punct(',')), lit('~ has no effect'), end), c) !== null && continues((l) => (l.op === 'flip' && l.stop && !l.wasted ? { ...l, wasted: true } : null))) return;
    const won = at(t, s, seq(lastOne?.op === 'flip' && lastOne.who ? seq(word('if'), alt(word('they'), lit('that player')), lit('(win|wins) the flip')) : lit('if you win the flip'), opt(punct(','))), c);
    if (won !== null && continues((l) => (l.op === 'flip' && !l.win && l.n === undefined && !l.untilLost ? { ...l, win: body(won) } : null))) return;
    const lost = at(t, s, seq(lastOne?.op === 'flip' && lastOne.who ? seq(word('if'), alt(word('they'), lit('that player')), lit('(lose|loses) the flip')) : lit('if you lose the flip'), opt(punct(','))), c);
    if (lost !== null && continues((l) => (l.op === 'flip' && !l.lose && l.n === undefined && !l.untilLost ? { ...l, lose: body(lost) } : null))) return;
    // "You may flip a coin. If you win the flip, ...": of the coin flipped once you have said yes.
    const offered = won !== null || lost !== null ? out.steps[out.steps.length - 1] : undefined;
    const coin = offered?.op === 'may' && !offered.ifYouDo && !offered.ifYouDont && !offered.whenYouDo && offered.body.steps.length === 1 ? offered.body.steps[0] : undefined;
    const face = won !== null ? 'win' as const : 'lose' as const;
    if (offered?.op === 'may' && coin?.op === 'flip' && !coin[face] && coin.n === undefined && !coin.untilLost) {
      out.steps[out.steps.length - 1] = { ...offered, body: { ...offered.body, steps: [{ ...coin, [face]: body((won ?? lost) as number) }] } };
      return;
    }
    const else_ = at(t, s, otherwise, c);
    // "If a player does, ... Otherwise, ..." after an offer the first who accepts decides: nobody accepted.
    if (else_ !== null && continues((l) => (l.op === 'pay' && l.then && !l.otherwise && !l.each && l.then.steps.length > 1 && happensOnce({ ...l, each: true, then: { steps: l.then.steps.slice(0, 1) } }) ? { ...l, otherwise: body(else_) } : null))) return;
    // "You may tap two untapped creatures. If you do, draw a card. Otherwise, sacrifice ~": what comes of turning it down.
    if (else_ !== null && last?.op === 'may' && last.ifYouDo && !last.ifYouDont && !last.whenYouDo && !/"op":"(?:if|may|pay|flip)"/.test(JSON.stringify(last.ifYouDo))) {
      out.steps[out.steps.length - 1] = { ...last, ifYouDont: body(else_) };
      return;
    }
    // "Create a 0/0 green Ooze creature token. The token enters with X +1/+1 counters on it, where X is ..." (CR 614.1c).
    const grown = last?.op === 'token' && !last.enters && last.n === 1 ? seq(alt(lit('the token enters with'), lit('that token enters with'), lit('it enters with')), amount, counterKind, word('counter', 'counters'), lit('on it'), opt(whereX))(t, s, c) : null;
    if (last?.op === 'token' && grown && grown.i === e) {
      const [, n, kind, , , x] = grown.v;
      const many = x === undefined ? n : typeof n === 'object' && 'x' in n ? x : null;
      if (many !== null) { out.steps[out.steps.length - 1] = { ...last, enters: { kind, n: many } }; return; }
    }
    // "At the beginning of that player's next end step, you draw a card if they didn't attack you that turn. Otherwise, ...": asked then, both halves (CR 603.7).
    const asksThen = else_ !== null && last?.op === 'delayed' && last.when.ev === 'step' && !last.on && last.body.steps.length === 1 ? last.body.steps[0] : undefined;
    if (else_ !== null && asksThen?.op === 'if' && !asksThen.otherwise && continues((l) => (l.op === 'delayed' ? { ...l, when: (({ while: _asked, ...when }) => when)(l.when), body: { steps: [{ ...asksThen, otherwise: body(else_) }] } } : null))) return;
    if (else_ !== null && last && last.op === 'if' && !last.otherwise) {
      // "Otherwise, if you control an Island, draw a card": asked when the first was not so (CR 608.2c).
      const second = seq(effectIf, punct(','))(t, else_, c);
      if (second && second.i < e) {
        const steps = chain(text, toks, second.i, e, c);
        if (steps.length > 0 && steps.every((x) => x.op !== 'manual' && x.op !== 'may') && !speaksOfIt(steps)) { out.steps[out.steps.length - 1] = { ...last, otherwise: { steps: [{ op: 'if', cond: second.v[0], then: { steps } }] } }; return; }
      }
      // "Otherwise, put that card into your hand, then draw a card if you control another Dragon": a
      // condition at the end is said of the last instruction alone when a comma or "then" sets the one
      // before it apart, as it is without "otherwise" ("A, then B if C"). With only "and" between
      // them ("A and B if C") nobody can say whether A is conditional too: by hand, never guessed.
      for (let u = else_ + 1; u < e; u++) {
        const r = seq(opt(punct(',')), effectIf)(t, u, c);
        if (!r || r.i !== e) continue;
        let k = u - 1;
        while (k > else_ && !((toks[k] as Token).k === 'word' && ['and', 'then'].includes((toks[k] as Extract<Token, { k: 'word' }>).w))) k--;
        const joint = toks[k] as Token;
        const before = toks[k - 1] as Token | undefined;
        if (k > else_ && !(joint.k === 'word' && joint.w === 'then') && !(before?.k === 'punct' && before.p === ',')) {
          out.steps[out.steps.length - 1] = { ...last, otherwise: { steps: [{ op: 'manual', text: sliceText(text, toks, else_, e) }] } };
          return;
        }
        const first = k > else_ ? chain(text, toks, else_, k, c) : [];
        // Read as one sentence, so that "target opponent discards a card and draws a card" is that player's to the end.
        const whole = chain(text, toks, else_, u, c);
        if (JSON.stringify(whole.slice(0, first.length)) !== JSON.stringify(first)) break;
        const then = whole.slice(first.length);
        if (then.length === 0 || [...first, ...then].some((x) => x.op === 'manual')) break;
        out.steps[out.steps.length - 1] = { ...last, otherwise: { steps: [...first, { op: 'if', cond: r.v[1], then: { steps: then } }] } };
        return;
      }
      out.steps[out.steps.length - 1] = { ...last, otherwise: body(else_) };
      return;
    }
    /** Puts Y, toks[y0, y1), in the place of what the sentence before said while cond holds; false when that is not plain. */
    const inPlace = (cond: ConditionIR, y0: number, y1: number, whole: boolean, all = false): boolean => {
      const from = all ? 0 : prevFrom;
      const prev = out.steps.slice(from);
      let then = shortFor(toks.slice(y0, y1), prev, c) ?? chain(text, toks, y0, y1, c);
      // "Counter that spell unless its controller pays {4}": an instruction of more than clauses.
      if (then.some((x) => x.op === 'manual')) then = effectBody(text, toks, c, y0, y1).steps;
      const y = spellDeals(cond, t, y0, { steps: then }).steps;
      // Said after several sentences, "instead X" is in place of the last only where X is plainly the same kind of instruction.
      if (whole && from > 0 && y[0]?.op !== prev[0]?.op) return false;
      // "It deals 1 damage to ... If ..., it deals 3 damage to ... instead": "it" that deals is the same
      // source in both sentences, never what the first was dealt to. It is set aside while the two are folded.
      const dealer = prev.some(itDeals);
      const folded = dealer ? foldInstead(prev.map(hideDealer), cond, y.map(hideDealer), all) : foldInstead(prev, cond, y, all);
      if (folded) out.steps = [...out.steps.slice(0, from), ...(showDealer(folded) as StepIR[])];
      // "You may pay {1}. If you do, put a +1/+1 counter on it. If it's an Elf, put two +1/+1 counters on it instead": in place of what is done once it is paid.
      const offer = folded === null && !whole && !all && !dealer && prev.length < 2 ? out.steps[out.steps.length - 1] : undefined;
      const done = offer?.op === 'pay' && !offer.otherwise && !offer.each ? offer.then : offer?.op === 'may' && !offer.ifYouDont && !offer.whenYouDo ? offer.ifYouDo : undefined;
      const inner = done ? foldInstead(done.steps, cond, y, all) : null;
      if (offer && inner) { out.steps = [...out.steps.slice(0, -1), { ...offer, [offer.op === 'pay' ? 'then' : 'ifYouDo']: { ...done, steps: inner } } as StepIR]; return true; }
      return folded !== null;
    };
    // "That creature gets -13/-13 until end of turn instead if a creature died this turn": the condition said last.
    for (let u = s + 1; u < e - 1 && out.steps.length > 0; u++) {
      const c2 = at(t, u, word('instead'), c) === null ? null : effectIf(t, u + 1, c);
      if (c2 && c2.i === e) { if (inPlace(c2.v, s, u, false)) return; break; }
    }
    // "If <condition>, ..." and "Then, if <condition>, ..." inside an effect (CR 608.2c).
    const cnd = seq(opt(seq(word('then'), opt(punct(',')))), effectIf, opt(punct(',')))(t, s, c);
    if (cnd && cnd.i < e) {
      // "If ..., X instead": X replaces what the sentence before said (CR 608.2c).
      // Y takes the place of the sentence before, or of the part of it that is plainly meant
      // (instead.ts); when that is not plain the sentence stays by hand, never done on top of X.
      // ("If it's a creature, if it would die this turn, exile it instead": the word belongs to the replacement, which hangs on the condition.)
      const instead = at(t, e - 1, word('instead'), c) !== null && e - 1 > cnd.i && aReplacement(t, cnd.i, c)?.i !== e;
      if (instead) {
        if (!inPlace(cnd.v[1], cnd.i, e - 1, false)) out.steps.push({ op: 'if', cond: cnd.v[1], then: { steps: [{ op: 'manual', text: sliceText(text, toks, cnd.i, e) }] } });
        return;
      }
      // "If ..., instead X": the same, with the word said first.
      const insteadFirst = at(t, cnd.i, word('instead'), c);
      // ("Instead of all that": compile.ts, of a line of its own.)
      const ofAll = insteadFirst === null ? null : at(t, insteadFirst, lit('of all that'), c);
      if (ofAll !== null && ofAll < e) {
        if (!inPlace(cnd.v[1], ofAll, e, true, true)) out.steps.push({ op: 'manual', text: sliceText(text, toks, s, e) });
        return;
      }
      if (insteadFirst !== null && insteadFirst < e && inPlace(cnd.v[1], insteadFirst, e, true)) return;
      // "Create a ... token. If you rolled 6 or higher, instead create that token and a Treasure token": the one token either way, and the other with it.
      const besides = seq(lit('instead create that token and'), ahead(word('a', 'an')))(t, cnd.i, c);
      if (besides && last?.op === 'token' && last.n === 1) {
        const also = clause([...t.slice(0, cnd.i), { ...(t[cnd.i] as Token), k: 'word', w: 'create', raw: 'create' } as Token, ...t.slice(besides.i, e)], cnd.i, c);
        if (also && also.i === cnd.i + 1 + e - besides.i && also.v.every((x) => x.op === 'token')) { out.steps.push({ op: 'if', cond: cnd.v[1], then: { steps: also.v } }); return; }
      }
      // "If ..., draw a card at the beginning of the next end step" (CR 603.7): the condition is
      // looked at now, the one instruction waits.
      for (let u = cnd.i + 1; u < e; u++) {
        const r = delayedWhen(t, u, c);
        if (!r || r.i !== e) continue;
        const later = chain(text, toks, cnd.i, u, c);
        if (later.length !== 1 || later[0]?.op === 'manual') break;
        const steps = waiting(r.v, later, '');
        if (steps[0]?.op === 'manual') break;
        out.steps.push({ op: 'if', cond: cnd.v[1], then: { steps } });
        return;
      }
      // "If it's a land card, put it onto the battlefield, otherwise put it into your hand": both halves in one sentence.
      for (let u = cnd.i + 1; u < e; u++) {
        const o = at(t, u, seq(opt(punct(',')), word('otherwise'), opt(punct(','))), c);
        if (o === null || o >= e) continue;
        const then = chain(text, toks, cnd.i, u, c);
        const other = chain(text, toks, o, e, c);
        if (then.length === 0 || other.length === 0 || [...then, ...other].some((x) => x.op === 'manual')) break;
        out.steps.push({ op: 'if', cond: cnd.v[1], then: { steps: then }, otherwise: { steps: other } });
        return;
      }
      // "If ..., reveal cards from the top of your library until you reveal a creature card. Put that card ...":
      // an instruction of several sentences hangs on the condition as a whole.
      const wide = acrossSentences(all, cnd.i, c);
      if (wide && wide.i > e && boundary(wide.i)) {
        out.steps.push({ op: 'if', cond: cnd.v[1], then: { steps: wide.v } });
        skipTo = wide.i;
        return;
      }
      const made: StepIR = { op: 'if', cond: cnd.v[1], then: spellDeals(cnd.v[1], t, cnd.i, body(cnd.i)) };
      // The same in one sentence, where its clauses do not read one by one ("... until they exile a nonland card, then they may cast that card").
      if (wide && wide.i === e && made.then.steps.some((x) => x.op === 'manual')) made.then = { steps: wide.v };
      // "If it's a land card, create ... . If it's a nonland card, create ...": the second asks about the same card, not about what the first made. It is asked, not taken as read: with no card at all neither is true (CR 608.2c).
      if (last?.op === 'if' && !last.otherwise && opposite(last.cond, made.cond)) out.steps = [...out.steps.slice(0, -1), { ...last, otherwise: { steps: [made] } }];
      else out.steps.push(made);
      return;
    }
    // "Put a wind counter on ~, then sacrifice ~ unless you pay {G}": the exception is said of what comes after "then" alone.
    for (let k = e - 2; k > s; k--) {
      if (at(t, k, word('then'), c) === null) continue;
      let excepted = false;
      for (let u = k + 2; u < e && !excepted; u++) excepted = at(t, u, word('unless'), c) !== null && [unlessPaysEach, unlessEither, unlessPays, unlessSo].some((p) => p(t, u, c)?.i === e);
      if (!excepted) break;
      out.steps.push(...chain(text, toks, s, at(t, k - 1, punct(','), c) === k ? k - 1 : k, c));
      sentence(k + 1, e);
      return;
    }
    // "... unless its controller pays {2}" (CR 118.12).
    for (let u = s + 1; u < e; u++) {
      // "... unless its controller pays mana equal to the greatest power among creatures you control": generic mana (CR 107.4b).
      const worth = unlessWorth(t, u, c);
      if (worth && worth.i === e) {
        const before = chain(text, toks, s, u, c);
        const only = before.length === 1 ? before[0] : undefined;
        if (only?.op !== 'counter' || only.unless) break;
        out.steps.push({ ...only, unless: { mana: [{ kind: 'x' }], parts: [] }, x: worth.v });
        return;
      }
      const each = unlessPaysEach(t, u, c);
      if (each && each.i === e) {
        const before = chain(text, toks, s, u, c);
        const only = before.length === 1 ? before[0] : undefined;
        if (only?.op !== 'counter' || only.unless) break;
        out.steps.push({ ...only, unless: each.v.cost, unlessMore: each.v.more });
        return;
      }
      const either = unlessEither(t, u, c);
      if (either && either.i === e) {
        const before = chain(text, toks, s, u, c);
        // "Its controller loses 3 life unless they sacrifice another nonland permanent": other than that creature, which a cost cannot say.
        // "Counter target spell unless its controller pays {B} or {3}", "destroy target land unless its controller ...": whoever controls what this very sentence aims at.
        const [aim, second] = either.v.its ? aimedObjects(before) : [];
        if (aim && !second && aim.max === 1 && before.length === 1 && (calledOff(before) || (before[0]?.op === 'counter' && !before[0].unless)) && !JSON.stringify(either.v.two).includes('"other":true')) {
          const ofAimed = { who: 'controllerOfIt' as const, ofAimed: true as const };
          out.steps.push({ op: 'pay', ...ofAimed, cost: either.v.two[0], otherwise: { steps: [{ op: 'pay', ...ofAimed, cost: either.v.two[1], otherwise: { steps: before } }] } });
          return;
        }
        if (!calledOff(before) || (!either.v.you && JSON.stringify(either.v.two).includes('"other":true'))) break;
        // "Draw a card unless target opponent sacrifices a creature of their choice or pays 3 life."
        if (either.v.named) {
          if (!PAYERS.includes(either.v.named)) break;
          out.steps.push(eitherPay(either.v.named, either.v.two, { otherwise: { steps: before } }));
          return;
        }
        const whose = before.length === 1 && before[0] && 'who' in before[0] ? before[0].who as PlayerRef : undefined;
        // "At the beginning of enchanted land's controller's upkeep, destroy enchanted land unless that player pays {1} or 1 life": the player of the event.
        if (either.v.that && whose === undefined && !/"t":"target"|"(?:each|target)(?:Other)?(?:Opponent|Player)|OfIt"/.test(JSON.stringify(before))) { out.steps.push(eitherPay('thatPlayer', either.v.two, { otherwise: { steps: before } })); return; }
        // "They" are the players the sentence began with; of a group each decides for themselves (CR 101.4).
        const group = whose === 'eachOpponent' || whose === 'eachPlayer';
        if (either.v.you ? whose === 'you' || whose === undefined : whose !== undefined && whose !== 'you' && (group || PAYERS.includes(whose))) {
          const each = group ? { each: true as const } : {};
          out.steps.push(eitherPay(either.v.you ? 'you' : whose as PlayerRef, either.v.two, { otherwise: { steps: group ? before.map((b) => ({ ...b, who: 'thatPlayer' }) as StepIR) : before }, ...each }));
          return;
        }
        break;
      }
      const burned = unlessBurned(t, u, c);
      if (burned && burned.i === e) {
        const before = chain(text, toks, s, u, c);
        const only = before.length === 1 ? before[0] : undefined;
        if (!only || !(calledOff(before) || (only.op === 'counter' && !only.unless))) break;
        const { who: by, hurt } = burned.v;
        // Whose choice it is must be plain: the controller of the one thing aimed at, the player aimed at, or an opponent aimed at for this alone.
        const aimed = aimedObjects(before);
        const hit = 'who' in only && (only.who === 'targetPlayer' || only.who === 'targetOpponent') ? only.who : null;
        if (by === 'controllerOfIt' ? aimed.length !== 1 || aimed[0]?.max !== 1 : by === 'thatPlayer' ? hit === null : hit !== null || aimed.length > 0) break;
        out.steps.push({ op: 'pay', who: by === 'thatPlayer' ? hit as PlayerRef : by, cost: { parts: [] }, named: true, then: { steps: [hurt] }, otherwise: { steps: before }, ...(by === 'controllerOfIt' ? { ofAimed: true as const } : {}) });
        return;
      }
      const r = unlessPays(t, u, c);
      if (!r && at(t, u, word('unless'), c) !== null && chain(text, toks, s, e, c).some((x) => x.op === 'manual')) {
        // "Sacrifice it unless {U} was spent to cast it".
        const so = unlessSo(t, u, c);
        const before = so && so.i === e ? chain(text, toks, s, u, c) : [];
        // ("They" of the condition is the player of the event: not where the sentence names another, or several.)
        const others = so !== null && JSON.stringify(so.v).includes('"who":"thatPlayer"') && /"t":"target"|"(?:each|target)(?:Other)?(?:Opponent|Player)|OfIt"/.test(JSON.stringify(before));
        if (so && !others && calledOff(before)) { out.steps.push({ op: 'if', cond: so.v, then: { steps: before } }); return; }
      }
      if (!r || r.i !== e) continue;
      // "For each counter removed this way, you lose 1 life unless you pay {1}": a payment for each of them, not one for all of it.
      if (lit('for each')(t, s, c)) break;
      // "At the beginning of your next end step, sacrifice it unless you pay ...": paid, or not, at that time (CR 603.7).
      const at_ = seq(delayedWhen, opt(punct(',')))(t, s, c);
      if (at_ && at_.i < u) {
        if (r.v.who !== 'you' || r.v.together || r.v.per !== undefined) break;
        out.steps.push({ op: 'delayed', when: at_.v[0], body: { steps: [{ op: 'pay', who: 'you', cost: r.v.cost, otherwise: { steps: chain(text, toks, at_.i, u, c) } }] } });
        return;
      }
      const before = chain(text, toks, s, u, c);
      // "Each opponent sacrifices a permanent unless they pay {2}": each decides for themselves, before anything happens (CR 101.4).
      const all = before.length === 1 && before[0] && 'who' in before[0] ? before[0] : undefined;
      if (r.v.they && r.v.who === 'thatPlayer' && all && (all.who === 'eachOpponent' || all.who === 'eachPlayer') && calledOff(before) && !/"eachP|"eachO/.test(JSON.stringify({ ...all, who: '' }))) {
        out.steps.push({ op: 'pay', who: all.who, each: true, cost: r.v.cost, otherwise: { steps: [{ ...all, who: 'thatPlayer' } as StepIR] } });
        return;
      }
      // "unless they pay": only the player the ability was already about. With a target in the
      // sentence "they" may be that target's controller instead: not read.
      const only = before.length === 1 ? before[0] : undefined;
      // "~ deals 5 damage to target opponent unless that player sacrifices a creature": that player is the target.
      const hit = r.v.who === 'thatPlayer' && only?.op === 'damage' && only.to.t === 'target' && only.to.req.what === 'player' && only.to.req.max === 1 && !JSON.stringify({ ...only, to: '' }).includes('"t":"target"') ? only.to : null;
      if (hit && r.v.per === undefined && !r.v.together) {
        out.steps.push({ op: 'eachDoes', who: hit.t === 'target' && hit.req.players === 'opponent' ? 'targetOpponent' : 'targetPlayer', whoRef: hit, body: { steps: [{ op: 'pay', who: 'thatPlayer', cost: r.v.cost, otherwise: { steps: [{ ...only, to: { t: 'bound', name: 'player' } } as StepIR] } }] } });
        return;
      }
      if (r.v.they && /"t":"target"|"each(Player|Opponent)"/.test(JSON.stringify(before))) break;
      if (r.v.per !== undefined && !calledOff(before)) break;
      if (only && only.op === 'counter' && r.v.who === 'controllerOfIt') out.steps.push({ ...only, unless: r.v.cost });
      else {
        // "Target opponent discards a card unless that player pays": the same player.
        const named = before.find((b): b is StepIR & { who: PlayerRef } => 'who' in b && (b.who === 'targetPlayer' || b.who === 'targetOpponent'));
        // "Its controller loses 1 life unless they pay {1}": that controller.
        const payer = r.v.who === 'thatPlayer' && named ? named.who : r.v.they && r.v.who === 'thatPlayer' && only && 'who' in only && only.who === 'controllerOfIt' ? only.who : r.v.who;
        // "Return target creature to its owner's hand unless its controller pays {1}": whoever controls what this very sentence aims at.
        const aimed = r.v.who === 'controllerOfIt' ? aimedObjects(before) : [];
        if (aimed.length > 1 || aimed.some((x) => x.max !== 1)) break;
        out.steps.push({ op: 'pay', who: payer, cost: r.v.cost, otherwise: { steps: before }, ...(aimed.length === 1 ? { ofAimed: true as const } : {}), ...(r.v.per !== undefined ? { per: r.v.per } : {}), ...(r.v.together ? { together: true as const } : {}) });
      }
      return;
    }
    // "When ~ leaves the battlefield or becomes untapped, destroy that creature", of what the instruction before was about (CR 603.7a).
    const gone = out.steps.length > 0 ? whenSourceGoes(t, s, c) : null;
    if (gone && gone.i < e) { out.steps.push({ op: 'delayed', when: gone.v.when, body: body(gone.i), ...(gone.v.turn ? { dur: 'untilEOT' as const } : {}), once: true }); return; }
    const follows = whatFollows(t, s, c);
    if (follows?.i === e && shieldGives(last, follows.v)) return;
    // "When damage is prevented this way, ...": said of the shield the instruction before made (shields.ts).
    const stopped = at(t, s, whenPrevented, c);
    const waits = stopped !== null && stopped < e ? shieldTrigger(last, body(stopped)) : null;
    if (waits) { out.steps.push(waits); return; }
    const renewed = at(t, s, whenRegenerated, c);
    const again = renewed !== null && renewed < e ? regeneratedTrigger(last, body(renewed)) : null;
    if (again) { out.steps.push(again); return; }
    // "When the creature an opponent controls dies this turn, ...": the one target of that description (CR 603.7c).
    const ofOneOfThem = seq(word('when', 'whenever'), lit('the creature an opponent controls dies this turn'), opt(punct(',')))(t, s, c);
    const foes = ofOneOfThem ? targetsIn(out.steps).filter((r) => r.req.filter?.controller === 'opponent') : [];
    if (ofOneOfThem && ofOneOfThem.i < e && foes.length === 1 && foes[0]?.req.max === 1) {
      // "... this turn, if you control your commander, ...": asked as it triggers and again as it resolves (CR 603.4).
      const also = seq(effectIf, punct(','))(t, ofOneOfThem.i, c);
      const then = body(also ? also.i : ofOneOfThem.i);
      out.steps.push({ op: 'delayed', when: { ev: 'dies', ...(also ? { while: also.v[0] } : {}) }, on: { ...foes[0], i: SAID_BEFORE }, watch: 'object', body: also ? { steps: [{ op: 'if', cond: also.v[0], then }] } : then, dur: 'untilEOT' });
      return;
    }
    // "When that creature dies this turn, ...": said of what an instruction before named (CR 603.7c).
    const watched = out.steps.length > 0 ? seq(watchedThisTurn, opt(punct(',')))(t, s, c) : null;
    if (watched && watched.i < e) { out.steps.push({ op: 'delayed', when: watched.v[0].when, on: watched.v[0].on, watch: 'object', body: body(watched.i), dur: watched.v[0].dur ?? 'untilEOT' }); return; }
    // "When that token leaves the battlefield, ...", whenever that is.
    const ever = out.steps.length > 0 ? seq(watchedEver, punct(','))(t, s, c) : null;
    if (ever && ever.i < e) { out.steps.push({ op: 'delayed', when: ever.v[0].when, on: ever.v[0].on, watch: 'object', body: body(ever.i) }); return; }
    const those = out.steps.length > 0 ? seq(watchedFor, opt(punct(',')))(t, s, c) : null;
    if (those && those.i < e) {
      const { when, on, dur, fought, once } = those.v[0];
      const step: StepIR = { op: 'delayed', when, on, watch: 'object', body: body(those.i), dur, ...(once ? { once } : {}) };
      if (!fought) { out.steps.push(step); return; }
      // "Whenever a creature that fought this way dies this turn": only where they did fight.
      const did = last?.op === 'may' ? last.body.steps : out.steps;
      const f = did[did.length - 1];
      if (f?.op === 'fight' && f.pair) { did.push(step); return; }
    }
    // "When you next cast an instant or sorcery spell this turn, ...": once, and only this turn (CR 603.7b).
    const next = seq(nextCastThisTurn, opt(punct(',')))(t, s, c);
    if (next && next.i < e) { out.steps.push({ op: 'delayed', when: next.v[0], body: body(next.i), dur: 'untilEOT', once: true }); return; }
    // "When you reveal a creature card this way, ...", "When you exile a card this way, ...": the card found or taken off the library (CR 603.12).
    const turned = last?.op === 'revealUntil' || (last?.op === 'impulse' && !last.now) ? whenTurnedUp(t, s, c) : null;
    if (turned && turned.i < e && (turned.v.verb === 'exile') === (last?.op === 'impulse' || (last?.op === 'revealUntil' && last.to === 'exile'))) {
      out.steps.push({ op: 'if', cond: { c: 'is', what: { t: 'it' }, filter: turned.v.filter }, then: { steps: [{ op: 'may', who: 'you', must: true, body: { steps: [] }, whenYouDo: body(turned.i) }] } });
      return;
    }
    // "When you discard a nonland card this way, ...": a reflexive trigger, if the instruction before did that (CR 603.12).
    const falls = seq(whenDamagedDies, opt(punct(',')))(t, s, c);
    if (falls && falls.i < e) { out.steps.push({ op: 'if', cond: falls.v[0], then: body(falls.i) }); return; }
    // "When you sacrifice one or more artifacts this way, tap up to that many target creatures": of those just chosen for it, as many as were.
    const some = seq(word('when'), ahead(word('you')), conditionThisWay, opt(punct(',')))(t, s, c);
    if (some && some.i < e && some.v[2].c === 'result' && some.v[2].of === 'sacrificed' && some.v[2].n !== undefined) {
      const kind = (f: ObjectFilter | undefined): string => JSON.stringify(sortFilter({ ...f, controller: 'you' }));
      const asked = last?.op === 'may' && !last.ifYouDo && !last.whenYouDo && !last.ifYouDont ? last.body.steps : out.steps.slice(-2);
      const pick = asked[0];
      const act = asked[1];
      if (asked.length !== 2 || pick?.op !== 'chooses' || act?.op !== 'sacrifice' || act.what.t !== 'it' || kind(pick.filter) !== kind(some.v[2].filter) || some.v[2].n[1] !== 1) { out.steps.push({ op: 'manual', text: sliceText(text, toks, s, e) }); return; }
      const whole: Extract<StepIR, { op: 'may' }> = { op: 'may', who: 'you', ...(last?.op === 'may' ? {} : { must: true as const }), body: { steps: [pick, act] }, whenYouDo: body(some.i) };
      out.steps.splice(last?.op === 'may' ? -1 : -2, 2, tallied(whole));
      return;
    }
    const reflex = seq(word('when'), ahead(word('you')), conditionThisWay, opt(punct(',')))(t, s, c);
    if (reflex && reflex.i < e && reflex.v[2].c === 'result') { out.steps.push({ op: 'if', cond: reflex.v[2], then: { steps: [{ op: 'may', who: 'you', must: true, body: { steps: [] }, whenYouDo: body(reflex.i) }] } }); return; }
    // "When you sacrifice a Food this turn, ...": a delayed trigger that lasts the turn (CR 603.7b).
    const soon = seq(delayedThisTurn, opt(punct(',')))(t, s, c);
    const soonAll = soon && soon.i < e ? acrossSentences(all, soon.i, c) : null;
    if (soon && soonAll && soonAll.i > e && boundary(soonAll.i)) { out.steps.push({ op: 'delayed', when: soon.v[0], body: { steps: soonAll.v }, dur: 'untilEOT' }); skipTo = soonAll.i; return; }
    if (soon && soon.i < e) {
      const later = body(soon.i);
      // "When ~ leaves the battlefield this turn, destroy that creature": the one spoken of before, which the event is not about (CR 603.7c).
      // (An event with another creature in it, "becomes blocked by a creature", is about that one.)
      const aboutIt = JSON.stringify((soon.v[0] as { filter?: ObjectFilter }).filter) === '{"nameIsSelf":true}' && !('opposing' in soon.v[0]) && !('victim' in soon.v[0]) && out.steps.length > 0 && later.steps.length === 1 && seq(word('destroy', 'sacrifice', 'exile', 'tap'), lit('that creature'))(t, soon.i, c)?.i === e;
      out.steps.push({ op: 'delayed', when: soon.v[0], body: aboutIt ? { steps: later.steps.map((x) => ('what' in x ? { ...x, what: { t: 'bound', name: 'aimed' } } as StepIR : x)) } : later, dur: 'untilEOT' });
      return;
    }
    // "Until end of turn, whenever a player casts a spell, ..." (CR 603.7b).
    const forTurn = seq(alt(untilEotWhenever, eachCombatThisTurn), opt(punct(',')))(t, s, c);
    // ("..., exile the top card of your library. You may play it this turn": one instruction in two sentences.)
    const turnAll = forTurn && forTurn.i < e ? acrossSentences(all, forTurn.i, c) : null;
    if (forTurn && turnAll && turnAll.i > e && boundary(turnAll.i)) { out.steps.push({ op: 'delayed', when: forTurn.v[0], body: { steps: turnAll.v }, dur: 'untilEOT' }); skipTo = turnAll.i; return; }
    if (forTurn && forTurn.i < e) { out.steps.push({ op: 'delayed', when: forTurn.v[0], body: body(forTurn.i), dur: 'untilEOT' }); return; }
    const forRound = seq(untilNextWhenever, opt(punct(',')))(t, s, c);
    const roundAll = forRound && forRound.i < e ? acrossSentences(all, forRound.i, c) : null;
    if (forRound && roundAll && roundAll.i > e && boundary(roundAll.i)) { out.steps.push({ op: 'delayed', when: forRound.v[0], body: { steps: roundAll.v }, dur: 'untilYourNextTurn' }); skipTo = roundAll.i; return; }
    if (forRound && forRound.i < e) { out.steps.push({ op: 'delayed', when: forRound.v[0], body: body(forRound.i), dur: 'untilYourNextTurn' }); return; }
    const nextTurnToo = seq(untilNextTurnWhenever, opt(punct(',')))(t, s, c);
    if (nextTurnToo && nextTurnToo.i < e) { out.steps.push({ op: 'delayed', when: nextTurnToo.v[0], body: body(nextTurnToo.i), dur: 'untilEndOfYourNextTurn' }); return; }
    // Delayed triggers (CR 603.7): the moment first or last in the sentence.
    // "At this turn's next end of combat, ...": with no combat left this turn, never (CR 603.7b).
    const thisCombat = at(t, s, seq(lit("at this turn's next end of combat"), opt(punct(','))), c);
    if (thisCombat !== null && thisCombat < e) { out.steps.push({ op: 'delayed', when: { ev: 'step', step: 'endCombat', whose: 'each' }, body: body(thisCombat), dur: 'untilEOT', once: true }); return; }
    const first = seq(delayedWhen, opt(punct(',')))(t, s, c);
    // "At the beginning of the next end step, reveal cards from the top of your library until ..., put ..., then shuffle": one instruction of several parts, read whole.
    const firstAll = first && first.i < e ? acrossSentences(all, first.i, c) : null;
    if (first && firstAll && firstAll.i >= e && boundary(firstAll.i)) { out.steps.push({ op: 'delayed', when: first.v[0], body: { steps: firstAll.v } }); skipTo = firstAll.i; return; }
    if (first && first.i < e) {
      out.steps.push(waitsIf(first.v[0], first.i) ?? { op: 'delayed', when: first.v[0], body: body(first.i) });
      return;
    }
    // "Add {R} at the beginning of your next main phase this turn": with no main phase left in the turn it never comes (CR 603.7b).
    const nextMain = lastsThisTurn(t, s, e, c);
    if (nextMain !== null) {
      const waits = chain(text, toks, s, nextMain, c);
      if (waits.length > 0 && waits.every((x) => x.op !== 'manual')) { out.steps.push({ op: 'delayed', when: clone(NEXT_MAIN), body: { steps: waits }, dur: 'untilEOT', once: true }); return; }
    }
    // ("If you do, sacrifice it at ..." is read below: the condition is looked at now.)
    const doneFirst = at(t, s, lit('if you do'), c) !== null;
    for (let u = s + 1; u < e && !doneFirst; u++) {
      const r = delayedWhen(t, u, c);
      if (!r || r.i !== e) continue;
      // "Exile target creature, then return it ... at the beginning of the next end step": only
      // what follows the last ", then" waits for that moment; the rest happens now (CR 603.7a).
      let comma = -1;
      let after = s;
      for (let k = s + 1; k < u; k++) {
        const th = at(t, k, seq(punct(','), word('then')), c);
        if (th !== null && th < u) { comma = k; after = th; continue; }
        // "You gain 2 life, and you return this card ... at the beginning of the next end step": who does it is said again, so it is a sentence of its own.
        const anew = at(t, k, seq(punct(','), word('and'), ahead(word('you'))), c);
        if (anew !== null && anew < u) { comma = k; after = anew; }
      }
      if (comma > s) out.steps.push(...chain(text, toks, s, comma, c));
      out.steps.push(...waiting(r.v, chain(text, toks, after, u, c), sliceText(text, toks, after, e)));
      return;
    }
    // "When that mana is spent to cast a creature spell ..., scry 1": said of the mana just added (manaSpentOn.ts).
    // Its instructions must read whole and name no target: the mana ability has none (CR 605.1a). What
    // they say about the spell itself ("it gains haste") is not carried out, so such a line stays by hand.
    // So does "that many": the mana's ability has no event that carries a number (spentRiders.ts). Not in an
    // ability a token it makes is given (CR 113.3): that one has its own event, and is read on its own.
    if (last && last.op === 'addMana' && !last.whenSpent && at(t, s, COPY_WHAT_IT_PAID, c) === e) {
      out.steps[out.steps.length - 1] = { ...last, whenSpent: { orAbility: true, effect: { steps: [{ op: 'copySpell', what: { t: 'bound', name: 'it' }, newTargets: true }] }, text: sliceText(text, toks, s, e) } };
      return;
    }
    const spentOn = last && last.op === 'addMana' && !last.whenSpent ? whenManaSpent(t, s, c) : null;
    if (spentOn && spentOn.i < e && last && last.op === 'addMana') {
      const then = body(spentOn.i);
      const plain = JSON.stringify(then);
      // Said of the spell itself, with no trigger: only counters it enters with and what it gains.
      if (spentOn.v.now) {
        if (then.steps.length === 0 || !then.steps.every((x) => (x.op === 'enterWith' || x.op === 'uncounterable' || (x.op === 'grant' && !x.oneOf && (x.dur === 'untilEOT' || x.dur === 'permanent'))) && x.what.t === 'it') || /"op":"manual"|"t":"target"/.test(plain)
          // "If any of that mana is spent on ..., it enters with a counter": one counter, but every unit of the mana carries the words.
          || (plain.includes('"op":"enterWith"') && at(t, s, lit('if any of'), c) !== null)) { out.steps.push({ op: 'manual', text: sliceText(text, toks, s, e) }); return; }
        // "That spell" is the one the mana is spent on; no other spell is in sight.
        const spells = { steps: then.steps.map((x) => (x.op === 'uncounterable' ? { ...x, what: { t: 'it' as const } } : x)) };
        out.steps[out.steps.length - 1] = { ...last, whenSpent: { ...spentOn.v, effect: spells, text: sliceText(text, toks, s, e) } };
        return;
      }
      // "Copy that spell and you may choose new targets for the copy": the spell the mana was spent on (spentRiders.ts binds it).
      if (spentOn.v.on && at(t, spentOn.i, COPY_THAT_SPELL, c) === e) {
        out.steps[out.steps.length - 1] = { ...last, whenSpent: { ...spentOn.v, effect: { steps: [{ op: 'copySpell', what: { t: 'bound', name: 'it' }, newTargets: true }] }, text: sliceText(text, toks, s, e) } };
        return;
      }
      // "When you spend this mana to cast a Dragon creature spell, it enters with an additional +1/+1 counter on it and gains hexproof until your next turn": of that spell (CR 106.6a, 400.7a).
      if (spentOn.v.on?.types?.join() === 'creature' && then.steps.length > 0 && then.steps.every((x) => (x.op === 'enterWith' || (x.op === 'grant' && !x.oneOf)) && x.what.t === 'it')) {
        out.steps[out.steps.length - 1] = { ...last, whenSpent: { ...spentOn.v, effect: { steps: then.steps.map((x) => ({ ...x, what: { t: 'bound', name: 'it' } }) as StepIR) }, text: sliceText(text, toks, s, e) } };
        return;
      }
      if (then.steps.length > 0 && !/"op":"manual"|"t":"target"|"targetPlayer"|"targetOpponent"|"t":"it"|"thatPlayer"|"OfIt"/.test(JSON.stringify(then)) && !ownWords(then).includes('"bound":"amount"')) {
        out.steps[out.steps.length - 1] = { ...last, whenSpent: { ...spentOn.v, effect: then, text: sliceText(text, toks, s, e) } };
        return;
      }
    }
    const kept = keepMana(t, s, c);
    const held = kept && kept.i === e ? keptMana(out.steps, kept.v) : null;
    if (held) { out.steps.splice(0, out.steps.length, ...held); return; }
    const r = restriction(t, s, c);
    if (r && r.i === e && last && last.op === 'addMana' && !last.restriction) {
      out.steps[out.steps.length - 1] = { ...last, restriction: r.v };
      return;
    }
    const sure = r && last && last.op === 'addMana' && !last.restriction && !last.whenSpent ? andUncounterable(t, r.i, c) : null;
    if (r && sure && sure.i === e && last && last.op === 'addMana') {
      out.steps[out.steps.length - 1] = { ...last, restriction: r.v, whenSpent: { now: true, effect: { steps: [{ op: 'uncounterable', what: { t: 'it' } }] }, text: sliceText(text, toks, s, e) } };
      return;
    }
    // "If you cast a creature spell this way, ...": of the cast the instruction before allowed (CR 608.2g).
    const castSo = last?.op === 'castNow' || (last?.op === 'may' && last.body.steps[last.body.steps.length - 1]?.op === 'castNow') ? castThisWay(t, s, c) : null;
    // "... it gains haste and \"...\"": said without a time, the spell has it and so does the permanent it becomes (CR 400.7a, 611.2a).
    const spellGains = castSo ? seq(word('it'), word('gains'), granted)(t, castSo.i, c) : null;
    if (castSo && spellGains && spellGains.i === e) { out.steps.push({ op: 'if', cond: castSo.v, then: { steps: [{ op: 'grant', what: { t: 'it' }, abilities: spellGains.v[2], dur: 'permanent' }] } }); return; }
    if (castSo && castSo.i < e) { out.steps.push({ op: 'if', cond: castSo.v, then: body(castSo.i) }); return; }
    // "Each opponent attacking that player does the same" (CR 506.2, 608.2c): the instruction before, done by them for themselves.
    const same = at(t, s, lit('each opponent attacking that player does the same'), c);
    const theirs = same === e && last ? asThatPlayer(last) : null;
    if (theirs) { out.steps.push({ op: 'eachDoes', who: 'attackingOpponent', body: { steps: [theirs] } }); return; }
    const ifYouDo = at(t, s, seq(lit('if you do'), opt(punct(','))), c);
    // "Sacrifice it. If you do, exile the top four cards of your library. You may cast ...": what hangs on it runs over several sentences.
    const wideDo = ifYouDo === null ? null : asideAcross(all, ifYouDo, c) ?? acrossSentences(all, ifYouDo, c);
    if (wideDo && wideDo.i > e && boundary(wideDo.i)) {
      const did = continues((l) => (l.op === 'may' && !l.ifYouDo && !l.whenYouDo ? { ...l, ifYouDo: { steps: wideDo.v } } : null));
      const cond = did ? null : ifYouDid(last);
      if (cond) out.steps.push({ op: 'if', cond, then: { steps: wideDo.v } });
      if (did || cond) { skipTo = wideDo.i; return; }
    }
    if (ifYouDo !== null && continues((l) => (l.op === 'may' && !l.ifYouDo && !l.whenYouDo ? { ...l, ifYouDo: later(ifYouDo) } : null))) return;
    // "If it's a permanent card, you may put it onto the battlefield. If you do, ...": of the choice, which was only offered then.
    // "If you win the flip, you may exile ~. If you do, ...": of the offer that side of the coin made, the side spoken of last.
    if (ifYouDo !== null && last?.op === 'flip') {
      const side = Object.keys(last).filter((k): k is 'win' | 'lose' => k === 'win' || k === 'lose').pop();
      const offered = side && last[side]?.steps[(last[side]?.steps.length ?? 0) - 1];
      if (side && offered?.op === 'may' && !offered.ifYouDo && !offered.whenYouDo && !offered.ifYouDont) {
        out.steps[out.steps.length - 1] = { ...last, [side]: { steps: [...(last[side]?.steps ?? []).slice(0, -1), { ...offered, ifYouDo: later(ifYouDo) }] } };
        return;
      }
    }
    if (ifYouDo !== null && last?.op === 'if' && !last.otherwise) {
      const offered = last.then.steps[last.then.steps.length - 1];
      if (offered?.op === 'may' && !offered.ifYouDo && !offered.whenYouDo && !offered.ifYouDont) {
        out.steps[out.steps.length - 1] = { ...last, then: { steps: [...last.then.steps.slice(0, -1), { ...offered, ifYouDo: later(ifYouDo) }] } };
        return;
      }
      // "Then if it has three or more counters on it, sacrifice it. If you do, draw a card": where that was done (CR 608.2c).
      const gone = offered?.op === 'sacrifice' ? ifYouDid(offered) : null;
      if (gone) {
        out.steps[out.steps.length - 1] = { ...last, then: { steps: [...last.then.steps, { op: 'if', cond: gone, then: later(ifYouDo) }] } };
        return;
      }
    }
    // "Exile target card. If you do, ...": after an instruction that is no choice, whether it happened (namedTokens.ts).
    const before = out.steps[out.steps.length - 2];
    // "You may put it onto the battlefield" of a card just exiled is a choice of up to one and a move (aside.ts).
    const entered: ConditionIR | null = last?.op === 'move' && last.to === 'battlefield' && last.what.t === 'it' && before?.op === 'chooses' && before.upTo && before.aside ? { c: 'result', of: 'entered' } : null;
    const happened = ifYouDo === null ? null : entered ?? ifYouDid(last);
    // "Put a +1/+1 counter on it. If you do, ...": whether any counter was put there (CR 608.2c), by what the instruction changed.
    if (ifYouDo !== null && last && (last.op === 'counters' || (last.op === 'move' && last.what.t === 'linked' && last.pick))) { out.steps.push({ op: 'if', cond: { c: 'couldNot' }, then: { steps: [] }, otherwise: body(ifYouDo) }); return; }
    // "Remove a counter from a creature you control. If you do, ...": whether any came off.
    if (ifYouDo !== null && last?.op === 'takeCounters' && !last.upTo && last.n !== undefined) { out.steps.push({ op: 'if', cond: { c: 'compare', a: { result: 'countersRemoved' }, cmp: '>=', b: 1 }, then: body(ifYouDo) }); return; }
    // "Shuffle a card from your hand into your library. If you do, ...": whether one was.
    if (ifYouDo !== null && last?.op === 'shuffle' && before?.op === 'move' && before.to === 'library' && before.what.t === 'it') { before.tally = true; out.steps.push({ op: 'if', cond: { c: 'result', of: 'tucked' }, then: later(ifYouDo) }); return; }
    // "At the beginning of the next end step, sacrifice it. If you do, ...": asked then, of what is done then (CR 603.7).
    const then_ = last?.op === 'delayed' && last.when.ev === 'step' && !last.on && last.body.steps.length === 1 ? ifYouDid(last.body.steps[0]) : null;
    if (ifYouDo !== null && last?.op === 'delayed' && then_) { out.steps[out.steps.length - 1] = { ...last, body: { steps: [...last.body.steps, { op: 'if', cond: then_, then: later(ifYouDo) }] } }; return; }
    if (ifYouDo !== null && happened) { out.steps.push({ op: 'if', cond: happened, then: later(ifYouDo) }); return; }
    // "Put a +1/+1 counter on it if it's a creature and a loyalty counter on it if it's a planeswalker": two instructions, each with its own "if".
    const twice = eachWithItsIf(s, e, c);
    if (twice) { out.steps.push(...twice); return; }
    // "..., if <condition>" at the end of the sentence: the whole sentence is conditional.
    for (let u = s + 1; u < e; u++) {
      const r2 = ifAtEnd(t, u, c);
      if (!r2 || r2.i !== e) continue;
      // "Return it to the battlefield with a +1/+1 counter on it if it's a creature": said of the counter, not of the return (CR 122.6, 614.12).
      const arrives = chain(text, toks, s, e, c);
      if (JSON.stringify(arrives).includes('"countersIf"') && !arrives.some((x) => x.op === 'manual')) { out.steps.push(...arrives); return; }
      // "A, then B if <condition>": the condition is said of B alone; what comes before "then" is done in any case.
      let b = s;
      for (let k = u - 1; k > s; k--) { const tk = toks[k]; if (tk && tk.k === 'word' && tk.w === 'then') { b = k; break; } }
      const first = b > s ? chain(text, toks, s, b, c) : [];
      const then = chain(text, toks, b, u, c);
      if (then.some((x) => x.op === 'manual')) break;
      // "Destroy target creature if it's red": "it" is that target, which is looked at before anything is done to it.
      const asked = askedOfTarget(r2.v[1], then);
      if (asked === null) break;
      out.steps.push(...first, ...asked);
      return;
    }
    // "You may choose a token you control. If you do, ...": the choice is what may be done, and is "it" in what follows.
    const choice = seq(opt(word('then')), lit('you may choose'), word('a', 'an'), filterPhrase)(t, s, c);
    if (choice && choice.i === e && !choice.v[3].plural && choice.v[3].f.controller === 'you' && (choice.v[3].f.zone ?? 'battlefield') === 'battlefield' && lit('if you do')(all, e + 1, c)) {
      const { controller: _c, ...filter } = choice.v[3].f;
      out.steps.push({ op: 'may', who: 'you', body: { steps: [{ op: 'chooses', who: 'you', filter, n: 1 }] } });
      return;
    }
    const plain = chain(text, toks, s, e, c);
    // "If you do, each opponent may ... . For each opponent who doesn't, ...": of what was offered there, so only when you did.
    const who = plain.length === 1 && plain[0]?.op === 'eachDoes' && plain[0].did !== undefined ? plain[0] : null;
    if (who && continues((l) => { const told = l.op === 'may' ? l.ifYouDo?.steps[l.ifYouDo.steps.length - 1] : undefined; return l.op === 'may' && l.ifYouDo && told?.op === 'eachDoes' && told.did === undefined ? { ...l, ifYouDo: { ...l.ifYouDo, steps: [...l.ifYouDo.steps, who] } } : null; })) return;
    out.steps.push(...(plain.some((x) => x.op === 'manual') ? durationFirst(clause, toks, s, e, c) ?? plain : plain));
  };
  /** Every ", where X is ..." of the text, for the X of its other sentences. */
  const definitions: Quantity[] = [];
  let ofOneOfThem = false;
  for (const [s0, e0] of sentences(all)) {
    if (e0 <= skipTo) continue;
    const s = Math.max(s0, from);
    // ", where X is ..." at the end defines the X of this sentence.
    let e = e0;
    // "Any player may activate this ability", also after a comma at the end of a sentence (CR 602.2).
    const anyone = out.who === undefined ? anyoneMay(toks, s, e0, c) : null;
    if (anyone) { out.who = anyone.who; e = anyone.e; if (e <= s) continue; }
    let x: Quantity | null = null;
    let theirX = false;
    for (let u = s + 1; u < e0; u++) {
      const r = whereX(toks.slice(0, e0), u, c);
      if (r && r.i === e0) { e = u; x = r.v; break; }
      // "..., where X is the number of cards in their hand": of the player the sentence is told of (inTurn.ts).
      const theirs = at(toks, u, lit('where x is'), c) !== null ? ofTheirOwn(toks.slice(0, e0), u, c) : null;
      const q = theirs ? whereX(theirs, u, c) : null;
      if (theirs && q && q.i === theirs.length) { e = toks[u - 1]?.k === 'punct' ? u - 1 : u; x = q.v; theirX = true; break; }
    }
    if (x !== null) definitions.push(x);
    if (theirX) ofOneOfThem = true;
    const before = out.steps.length;
    prevFrom = thisFrom;
    thisFrom = before;
    sentence(s, e);
    // A reveal until X cards turn up, read past this sentence, has the ", where X is ..." of it in it already (library.ts).
    const offer = out.steps.length > before ? undefined : out.steps.at(-1);   // ("If you do, look at the top X cards ...": it went into the offer before it.)
    const own = skipTo > e0 && (offer?.op === 'may' ? offer.ifYouDo?.steps ?? [] : out.steps.slice(before)).flatMap((st) => (st.op === 'may' ? [st, ...st.body.steps] : st.op === 'if' ? [st, ...st.then.steps] : [st])).some((st) => (st.op === 'dig' || (st.op === 'chooses' && (st.among || st.filter.zone === 'hand')) || st.op === 'revealUntil' || st.op === 'impulse' || st.op === 'look' || st.op === 'search') && typeof st.n === 'object' && !('x' in st.n) || ((st.op === 'search' || st.op === 'dig') && st.filter?.manaValueVs !== undefined));
    if (x !== null && !own) {
      const start = out.steps.length > before ? before : Math.max(0, out.steps.length - 1);
      const defined = defineX(out.steps.slice(start), x);
      const had = JSON.stringify(defined) !== JSON.stringify(out.steps.slice(start));
      // An X nobody used is not understood: keep the words.
      const owned = theirX && had && out.steps.length > before ? xOfTheirOwn(defined, out.steps.slice(start)) : null;
      out.steps = had && (owned || !theirX) ? [...out.steps.slice(0, start), ...(owned ?? defined)] : [...out.steps, { op: 'manual', text: sliceText(text, toks, e, e0) }];
    }
  }
  // "Draw X cards, where X is ... . You gain twice X life": one X in the whole text (CR 107.3c, 107.3i).
  const [theX] = definitions;
  // ("If X is 5 or more" asks about an X that was announced; of a defined one the line is refused: compile.ts.)
  if (theX !== undefined && !ofOneOfThem && definitions.length === 1 && !JSON.stringify(out.steps).includes('"a":{"x":true}')) {
    const whole = defineX(out.steps, theX);
    if (JSON.stringify(whole) !== JSON.stringify(out.steps)) {
      // "Where X is its power": in another sentence "it" may be something else by then.
      if (JSON.stringify(theX).includes('"t":"it"')) return { steps: [{ op: 'manual', text: sliceText(text, toks, from, to) }] };
      out.steps = whole;
    }
  }
  out.steps = paidEnergy(processOf(sameIncubated(out.steps)), sliceText(text, toks, from, to));
  out.steps = foldCopies(saidOfReturned(saidOfReflexive(joinTokenFollowers(drawnForDiscarded(out.steps)))), sliceText(text, toks, from, to));   // "You may choose new targets for the copy" (copies.ts)
  // "Choose target card in an opponent's graveyard. You may cast that card this turn": the leave to cast is only for a card of your own (grammar/casts.ts).
  if (out.steps[0]?.op === 'aim' && !ownGraveyardCard(out.steps[0].what) && !(out.steps[0].what.t === 'target' && out.steps[0].what.req.filter?.linkedTo === 'exiled') && out.steps.some((s) => s.op === 'mayCast')) return { steps: [{ op: 'manual', text: sliceText(text, toks, from, to) }] };
  return out;
}

export type { Duration };
