// More wordings of well-played cards that stand in no other file, each read in general (effects/laterPlayed.ts carries out what is new).
import type { AbilityIR, BecomeMod, ObjectFilter, Quantity, Ref, StepIR } from '../../ir.js';
import { SAME_AIM } from '../../ir.js';
import type { CardType } from '../../state.js';
import { filterPhrase } from './filter.js';
import { counterUpOrDown } from './counterMoves.js';
import { counterKind } from './counterWords.js';
import type { P } from './kit.js';
import { alt, lazy, lit, many, map, number, opt, punct, seq, tok, word } from './kit.js';
import { target } from './target.js';
import { subtype } from './vocab.js';

type Steps = StepIR[];
const IT: Ref = { t: 'it' };
const here = (f: ObjectFilter): boolean => (f.zone ?? 'battlefield') === 'battlefield';

/** "Choose target creature. The next time one or more creatures or planeswalkers enter this turn, they enter as copies of the chosen creature" (CR 614.1c, 614.12, 707.2). */
const entersMirrored: P<Steps> = map(seq(word('choose'), target, punct('.'), lit('the next time one or more'), lazy(() => filterPhrase), lit('enter this turn'), punct(','), lit('they enter as copies of'), alt(lit('the chosen creature'), lit('that creature'))),
  ([, what, , , f]) => (what.t !== 'target' || what.req.what !== 'object' || what.req.max !== 1 || !what.req.filter?.types?.includes('creature') || !f.plural || f.f.zone !== undefined || f.f.controller !== undefined ? null : [{ op: 'mirror', what, entering: f.f }]));

/** "Choose left or right. Each player gains control of all nonland permanents other than ~ controlled by the next player in the chosen direction" (CR 101.4, 611.2c): all at the same time. */
const passAround: P<Steps> = map(seq(lit('choose left or right'), punct('.'), lit('each player gains control of all'), lazy(() => filterPhrase), lit('controlled by the next player in the chosen direction')),
  ([, , , f]) => (!f.plural || !here(f.f) || f.f.controller !== undefined ? null : [{ op: 'passAround', filter: f.f }]));

/** "You may cast up to two instant and/or sorcery spells with total mana value 6 or less from your graveyard and/or hand without paying their mana costs. If those spells would be put into your graveyard, exile them instead" (CR 608.2g, 614.1a). */
const castSome: P<Steps> = map(seq(lit('you may cast up to'), number, lazy(() => filterPhrase), lit('with total mana value'), number, lit('or less'), lit('from your graveyard'), word('and'), punct('/'), lit('or hand without paying their mana costs'),
  opt(seq(punct('.'), lit('if those spells would be put into your graveyard'), punct(','), lit('exile them instead')))), ([, max, f, , total, , , , , , exile]) => {
  if (!f.plural || f.f.zone !== 'stack' || f.f.controller !== undefined) return null;
  const { zone: _stack, ...only } = f.f;
  const from = (zone: 'graveyard' | 'hand'): Ref => ({ t: 'each', filter: { zone, controller: 'you' } });
  return [{ op: 'castNow', what: { t: 'several', of: [from('graveyard'), from('hand')] }, free: true, optional: true, any: true, max, total, only, ...(exile ? { exile: true as const } : {}) }];
});

/** "Each player rolls a d20. If one or more opponents had the highest result, ~ can't attack those players or planeswalkers they control this combat" (CR 706.2, 508.1c). */
const rollOff: P<Steps> = map(seq(lit('each player rolls a d'), number, punct('.'), lit('if one or more opponents had the highest result'), punct(','), lit("~ can't attack those players or planeswalkers they control this combat")), ([, sides]) => (sides < 2 ? null : [{ op: 'rollOff', sides }]));

/** "For each color, put a +1/+1 counter on a Dragon you control of that color. If you put +1/+1 counters on five Dragons this way, you win the game" (CR 105.1). */
const perColor: P<Steps> = map(seq(lit('for each color'), punct(','), lit('put a'), counterKind, lit('counter on a'), lazy(() => filterPhrase),
  opt(seq(punct('.'), lit('if you put'), counterKind, lit('counters on'), number, lazy(() => filterPhrase), lit('this way'), punct(','), lit('you win the game')))), ([, , , kind, , f, win]) => {
  // "Of that color" is read as part of the phrase.
  const { chosenColor, ...own } = f.f;
  if (f.plural || !here(own) || !chosenColor || own.controller !== 'you' || own.colors !== undefined) return null;
  const { controller: _you, ...kinds } = own;
  return win && (win[2] !== kind || JSON.stringify(win[5].f) !== JSON.stringify(kinds)) ? null : [{ op: 'counterPerColor', filter: own, kind, ...(win ? { winAt: win[4] } : {}) }];
});
/** "For each opponent, choose a creature that player controls. Create a token that's a copy of one of those creatures, except its power is equal to the total power of those creatures, its toughness is equal to ..., and it's a colorless Eldrazi creature" (CR 707.9). */
const summed: P<Steps> = map(seq(lit('for each opponent'), punct(','), lit('choose a creature that player controls'), punct('.'), lit("create a token that's a copy of one of those creatures"), punct(','), lit('except its power is equal to the total power of those creatures'), punct(','),
  lit('its toughness is equal to the total toughness of those creatures'), punct(','), lit("and it's a colorless"), subtype, word('creature')), (r): Steps => [
  { op: 'chooses', who: 'eachOpponent', filter: { types: ['creature'] }, n: 1, by: 'you' },
  { op: 'copySummed', more: [{ k: 'setColors', colors: [] }, { k: 'setTypes', supertypes: null, types: ['creature'], subtypes: [r[11].subtype] }] },
]);

/** "Each opponent may copy that spell and may choose new targets for the copy they control. You copy that spell once plus an additional time for each opponent who copied the spell this way" (CR 707.10, 101.4). */
const temptedCopies: P<Steps> = map(seq(word('choose'), target, punct('.'), lit('each opponent may copy that spell and may choose new targets for the copy they control'), punct('.'),
  lit('you copy that spell once plus an additional time for each opponent who copied the spell this way'), punct('.'), lit('you may choose new targets for the copies you control')), ([, what]): Steps | null => {
  if (what.t !== 'target' || what.req.max !== 1 || what.req.filter?.zone !== 'stack') return null;
  const it: Ref = { ...what, i: SAME_AIM };
  const mine: StepIR = { op: 'copySpell', what: it, newTargets: true };
  return [
    { op: 'aim', what }, { op: 'eachDoes', who: 'eachOpponent', body: { steps: [{ op: 'may', who: 'thatPlayer', body: { steps: [{ op: 'copySpell', what: it, by: 'thatPlayer', newTargets: true }] } }] } }, mine,
    { op: 'eachDoes', who: 'eachOpponent', did: true, body: { steps: [mine] } },
  ];
});
/** "Put a time counter on ~ for each creature that phased out this way": those the instruction before phased out (CR 702.26). */
export const phasedCounters: P<Steps> = map(seq(lit('put a'), counterKind, lit('counter on ~ for each (creature|permanent) that phased out this way')), ([, kind]): Steps => [{ op: 'counters', kind, n: { bound: 'phasedOut' }, on: { t: 'self' } }]);
/** "Counter target activated or triggered ability. If a permanent's ability is countered this way, destroy that permanent" (CR 608.2c). */
const counterAndSource: P<Steps> = map(seq(word('counter'), target, punct('.'), lit("if a permanent's ability is countered this way"), punct(','), alt(
  map(lit('destroy that permanent'), () => 'destroy' as const), map(lit("activated abilities of that permanent can't be activated this turn"), () => 'cantActivate' as const))), ([, what, , , , source]): Steps | null =>
  (what.t !== 'target' || what.req.max !== 1 || !what.req.filter?.onStack || what.req.filter.onStack.includes('spell') ? null : [{ op: 'counter', what, source }]));
/** "Choose an opponent at random. ~ deals 2 damage to that player or a planeswalker that player controls" (CR 608.2d). */
const orWalker: P<Steps> = map(seq(lit('choose an opponent at random'), punct('.'), lit('~ deals'), alt(
  map(seq(number, word('damage')), ([n]): Quantity => n), map(lit("damage equal to that spell's mana value"), (): Quantity => ({ stat: 'manaValue', of: { t: 'it' } }))), lit('to that player or a planeswalker that player controls')),
([, , , n]): Steps => [{ op: 'choosePlayer', from: 'opponent', random: true }, { op: 'orWalker', n }]);
/** "Reveal the top two cards of your library. An opponent chooses one of them. Put that card into your hand and exile the other with a silver counter on it" (CR 608.2d): of an opponent you pick. */
const opponentPicksOne: P<Steps> = map(seq(lit('reveal the top two cards of your library'), punct('.'), lit('an opponent chooses one of them'), punct('.'), lit('put that card into your hand and exile the other with a'), counterKind, lit('counter on it')),
  ([, , , , , kind]): Steps => [{ op: 'look', who: 'you', zone: 'library', n: 2, reveal: true }, { op: 'choosePlayer', from: 'opponent' },
    { op: 'piles', who: 'thatPlayer', pick: { n: 1 }, one: 'hand', other: 'exile', others: 'aside' }, { op: 'counters', kind, n: 1, on: { t: 'aside' } }]);
/** "Flip a coin for each creature that isn't a Demon, Devil, or Imp. Destroy each creature whose coin comes up tails" (CR 705.1). */
const flipEach: P<Steps> = map(seq(lit('flip a coin for each'), lazy(() => filterPhrase), punct('.'), lit('destroy each'), word('creature', 'permanent'), lit('whose coin comes up tails')),
  ([, f, , , kind]) => (f.plural || !here(f.f) || (kind === 'creature') !== (f.f.types?.join() === 'creature') ? null : [{ op: 'flipEach', filter: f.f }]));
/** "Choose a kind of counter at random that ~ doesn't have on it from among flying, ... and +1/+1. Put a counter of that kind on ~". */
const listedKind: P<string> = alt(map(lit('first strike'), () => 'first strike'), map(lit('double strike'), () => 'double strike'), counterKind);
const randomCounter: P<Steps> = map(seq(lit("choose a kind of counter at random that ~ doesn't have on it from among"), listedKind, many(map(seq(punct(','), opt(word('and')), listedKind), ([, , k]) => k)), punct('.'), lit('put a counter of that kind on ~')),
  ([, a, more]): Steps | null => (more.length === 0 ? null : [{ op: 'randomCounter', kinds: [a, ...more] }]));
/** "Remove all but one +1/+1 counter from it": of ~, or of what was spoken of before. */
export const allButOne: P<Steps> = map(seq(lit('remove all but one'), counterKind, lit('counter from'), alt(map(lit('~'), (): Ref => ({ t: 'self' })), map(lit('it'), (): Ref => ({ t: 'it' })))), ([, kind, , on]): Steps =>
  [{ op: 'if', cond: { c: 'compare', a: { countersOn: on, kind }, cmp: '>=', b: 2 }, then: { steps: [{ op: 'counters', kind, n: { minus: [{ countersOn: on, kind }, 1] }, on, remove: true }] } }]);
/** "{R}: ~ gets +1/+0 until end of turn. When its power becomes 20 this way, it deals 20 damage to any target" (CR 603.12). */
const powerBecomes: P<Steps> = map(seq(lit('~ gets +1/+0 until end of turn'), punct('.'), lit('when its power becomes'), number, lit('this way'), punct(','), lit('it deals'), number, lit('damage to'), target),
  ([, , , n, , , , dealt, , to]): Steps => [{ op: 'pump', what: { t: 'self' }, p: 1, t: 0, dur: 'untilEOT' }, { op: 'if', cond: { c: 'compare', a: { stat: 'power', of: { t: 'self' } }, cmp: '=', b: n },
    then: { steps: [{ op: 'may', who: 'you', must: true, body: { steps: [] }, whenYouDo: { steps: [{ op: 'damage', n: dealt, to }] } }] } }]);
/** "Its controller searches their library for a basic land card, puts it onto the battlefield tapped with a stun counter on it, then shuffles". */
const theirsStunned: P<Steps> = map(seq(lit('its controller searches their library for a'), lazy(() => filterPhrase), punct(','), lit('puts it onto the battlefield tapped with a'), counterKind, lit('counter on it'), punct(','), lit('then shuffles')),
  ([, f, , , kind]) => (f.plural || f.f.controller !== undefined || !here(f.f) ? null : [{ op: 'search', who: 'controllerOfIt', filter: f.f, to: 'battlefield', n: 1, tapped: true, counters: { [kind]: 1 } }, { op: 'shuffle', who: 'controllerOfIt' }]));
/** As sameWordsPlayed.ts writes it: the new targets in the same sentence. */
export const copiesAll: P<Steps> = map(seq(lit('copy all spells you control'), punct(','), lit('then copy all other activated and triggered abilities you control with new targets as you choose')), (): Steps => [{ op: 'copyEvery', of: 'spells' }, { op: 'copyEvery', of: 'abilities' }]);
const unlike: P<Steps> = map(seq(lit('exile all creatures except those that share a creature type with a creature that convoked'), alt(lit('this spell'), lit('~')), punct(','), lit('all artifacts'), punct(','), lit('and all enchantments')), (): Steps =>
  [{ op: 'exileUnlike', also: [{ types: ['artifact'] }, { types: ['enchantment'] }] }]);
/** "Each player exiles the top card of their library. Until end of turn, you may play the card you own exiled this way and each other card exiled this way with lesser mana value than it without paying their mana costs." */
const ownAndLesser: P<Steps> = map(seq(lit('each player exiles the top card of their library'), punct('.'), lit('until end of turn'), punct(','), lit('you may play the card you own exiled this way and each other card exiled this way with lesser mana value than it without paying their mana costs')), (): Steps => [
  { op: 'impulse', who: 'you', n: 1, of: { t: 'player', p: 'eachPlayer' }, dur: 'untilEOT', now: true }, { op: 'ownAndLesser' }, { op: 'mayCast', what: IT, dur: 'untilEOT', play: true, free: true },
]);
/** "That player exiles it, then exiles cards from the top of their library until they exile a card that shares a card type with it. That player may cast that card without paying its mana cost. Then they put all cards exiled with ~ on the bottom ..." (CR 608.2g): of the spell just cast. */
const swapped: P<Steps> = map(seq(lit('that player exiles it'), punct(','), lit('then exiles cards from the top of their library until they exile a card that shares a card type with it'), punct('.'), lit('that player may cast that card without paying its mana cost'), punct('.'),
  lit('then they put all cards exiled with ~ on the bottom of their library in a random order')), (): Steps => {
  const spell: Ref = { t: 'bound', name: 'it' };
  return [
    { op: 'exile', what: spell }, { op: 'revealUntil', who: 'thatPlayer', until: { sharesTypeWith: spell, cardTypes: true }, exiles: true, to: 'exile', rest: 'aside' }, { op: 'asideToo', what: spell },
    { op: 'castNow', what: IT, free: true, optional: true, by: 'thatPlayer' }, { op: 'putRest', to: 'bottomRandom' },
  ];
});
const backAfterwards: P<Steps> = map(seq(lit('exile that card instead of putting it into your graveyard as it resolves'), punct('.'), lit('if you do'), punct(','), lit('return it to your hand at the beginning of the next end step')), (): Steps => [{ op: 'backAfterwards', what: { t: 'bound', name: 'it' } }]);
/** "Destroy target creature if no other creature has greater power": asked as it resolves (CR 608.2c). */
const ifStrongest: P<Steps> = map(seq(word('destroy', 'exile'), target, lit('if no other creature has greater power')), ([verb, what]): Steps | null => (what.t !== 'target' || what.req.what !== 'object' || what.req.max !== 1 ? null : [
  { op: 'aim', what }, { op: 'if', cond: { c: 'compare', a: { stat: 'power', of: { t: 'it' } }, cmp: '>=', b: { total: 'power', of: { types: ['creature'] }, greatest: true } }, then: { steps: [{ op: verb as 'destroy' | 'exile', what: { t: 'it' } }] } }]));
/** "If it targets one or more other permanents you control, create a token that's a copy of one of those permanents" is said so by sameWordsPlayed.ts, the event asking for the targets. */
const copyOfTargeted: P<Steps> = map(lit('copy one of those permanents it targets with a token'), (): Steps => [{ op: 'copyOfTargeted', filter: { controller: 'you', other: true } }]);
/** As sameWords.ts has "as ~ transforms into ..., choose an opponent" say it. */
const chosenForGood: P<Steps> = alt<P<Steps>[]>(map(lit('they become the chosen player'), (): Steps => [{ op: 'choosePlayer', from: 'any', kept: true, same: true }]), map(lit('choose an opponent and keep that choice'), (): Steps => [{ op: 'choosePlayer', from: 'opponent', kept: true }]));

/** A name that may have a comma in it, up to the end of the sentence. */
const cardName: P<string> = map(many(alt(map(tok((tk) => (tk.k === 'word' ? tk.raw : null)), (w) => ' ' + w), punct(',')), undefined, 1), (ws) => (ws[0]?.startsWith(' ') && ws.at(-1) !== ',' ? ws.join('').slice(1) : null));
const layer6 = (abilities: AbilityIR[]): BecomeMod[] => [{ layer: '6', modify: { k: 'removeAbilities', which: 'all' } }, { layer: '6', modify: { k: 'addAbilities', abilities } }];
const artifactOf = (kind: string, legendary: boolean): BecomeMod =>
  ({ layer: '4', modify: { k: 'setTypes', supertypes: legendary ? ['legendary'] : null, types: ['artifact'] as CardType[], subtypes: [kind] } });
/** "You may have ~ become a legendary Equipment artifact named X. If you do, it gains equip {3} and "..." and loses all other abilities" (CR 205.1a, 612.8, 613.1f): what it gains is what it is left with. */
export const becomesNamed = (granted: P<AbilityIR[]>): P<Steps> => map(seq(opt(lit('you may have ~ become a')), opt(word('legendary')), subtype, word('artifact'), word('named'), cardName, punct('.'), lit('if you do'), punct(','), lit('it gains'), granted, lit('and loses all other abilities')),
  ([may, legendary, kind, , , name, , , , , abilities]) => (!may || !['Equipment', 'Treasure', 'Clue', 'Food'].includes(kind.subtype) ? null
    : [{ op: 'may', who: 'you', body: { steps: [{ op: 'become', what: { t: 'self' }, dur: 'permanent', mods: [{ layer: '3', modify: { k: 'setName', name } }, artifactOf(kind.subtype, legendary !== undefined), ...layer6(abilities)] }] } }]));
/** "For as long as ~ remains on the battlefield, the chosen permanents become Treasure artifacts with "..." and lose all other abilities" (CR 205.1a, 611.2b, 613.1f). */
export const chosenBecome = (granted: P<AbilityIR[]>): P<Steps> => map(seq(lit('for as long as ~ remains on the battlefield'), punct(','), lit('the chosen permanents become'), subtype, word('artifacts'), word('with'), granted, lit('and lose all other abilities')),
  ([, , , kind, , , abilities]) => (!['Treasure', 'Clue', 'Food'].includes(kind.subtype) ? null : [{ op: 'become', what: IT, dur: 'whileSource', mods: [artifactOf(kind.subtype, false), ...layer6(abilities)] }]));

export const laterAcross: P<Steps> = alt(entersMirrored, passAround, castSome, rollOff, perColor, summed, counterUpOrDown, temptedCopies, swapped, backAfterwards, flipEach, randomCounter, powerBecomes, theirsStunned, counterAndSource, orWalker, opponentPicksOne, ifStrongest, copyOfTargeted, unlike, ownAndLesser, chosenForGood);
