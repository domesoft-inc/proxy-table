// Permissions to cast and what a spell may cost instead (castWays.ts), as cards write them:
//  - keyword lines: "Spectacle {B}" (CR 702.137), "Escape—{2}{G}, Exile three other cards from
//    your graveyard" (CR 702.138);
//  - static abilities: "You may cast creature spells as though they had flash" (CR 601.3b), "You
//    may look at the top card of your library any time" (CR 401.5), "You may play lands and cast
//    spells from the top of your library";
//  - rules of the card about its own casting: "As an additional cost to cast this spell, you may
//    sacrifice a creature" (CR 118.8), "You may cast ~ from your hand for {W}{U} if ..." (CR 118.9);
//  - in effects: "you may cast that card this turn", "you may cast it without paying its mana
//    cost" (CR 608.2g), exiling from the top of the library to play "without paying its mana
//    cost" or with "spells you cast this way cost {2} less to cast", "choose target artifact card
//    in your graveyard. You may cast that card this turn", "sacrifice it unless it escaped";
//  - "Whenever you cast a spell from exile this way": the trigger of the permission before it.
// keyword.ts, static.ts, effect.ts, condition.ts and compile.ts each list theirs with one line.
import type { CostSymbol } from '@proxytable/shared';
import type { ConditionIR, ObjectFilter, Quantity, Ref, RuleModIR, StaticIR, StepIR, TriggerIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lazy, lit, map, opt, punct, seq, word } from './kit.js';
import { condition } from './condition.js';
import { cost, manaRun } from './cost.js';
import { filterPhrase, sortFilter } from './filter.js';
import type { KeywordRead } from './keyword.js';
import { amount } from './quantity.js';
import { target } from './target.js';

type Steps = StepIR[];
type Dur = 'untilEOT' | 'untilYourNextTurn' | 'untilEndOfYourNextTurn';
interface StaticRead { mods: StaticIR[]; cond?: ConditionIR; zone?: 'stack' | 'graveyard' }
const rule = (r: RuleModIR): StaticIR => ({ rule: r });
const dash = opt(alt(punct('—'), punct('-'), punct(':')));
const thisSpell = alt(lit('~'), lit('this spell'), lit('this card'));

/** "Spectacle {B}", "Escape—{G}{G}{U}{U}, Exile five other cards from your graveyard": the cost read whole or the line is not read. */
export const castKeywordReads: P<KeywordRead>[] = [
  map(seq(word('spectacle'), dash, cost), ([, , c]) => ({ kw: 'spectacle' as const, cost: c })),
  map(seq(word('escape'), dash, cost), ([, , c]) => ({ kw: 'escape' as const, cost: c })),
  map(seq(word('warp'), cost), ([, c]) => ({ kw: 'warp' as const, cost: c })),
  map(seq(word('dash'), dash, cost), ([, , c]) => ({ kw: 'dash' as const, cost: c })),
];

/** "creature and enchantment spells", "spells": what a permission is about, with no zone said. */
const spells: P<ObjectFilter> = map(filterPhrase, (f) => {
  if (f.f.zone !== 'stack' || !f.plural) return null;
  const out = { ...f.f };
  delete out.zone;
  return sortFilter(out);
});

/** "Dragon creature spells from your graveyard": what the spells are, or null when the words name no spells of your own graveyard. */
function spellsFromYard(f: ObjectFilter): ObjectFilter | null {
  if (f.zone !== 'graveyard' || f.controller !== 'you') return null;
  const { zone: _zone, controller: _controller, ...cards } = f;
  return Object.keys(cards).length === 0 ? null : sortFilter(cards);
}

/** Static abilities about what their controller may cast and see. */
export const castStatics: P<StaticRead>[] = [
  // CR 601.3b. ("as though it had flash" of several spells is a slip the group makes.)
  map(seq(lit('you may cast'), spells, lit('as though'), word('it', 'they'), lit('had flash')), ([, f]) => ({ mods: [rule({ k: 'flashFor', spells: f, who: 'you' })] })),
  // "You may cast ~ from your graveyard as long as you control a Zombie" (CR 601.2a, 113.6).
  map(seq(lit('you may cast ~ from your graveyard as long as'), lazy(() => condition)), ([, cond]) =>
    ({ mods: [rule({ k: 'castFrom', zone: 'graveyard', cards: { nameIsSelf: true }, who: 'you' })], cond, zone: 'graveyard' as const })),
  // CR 401.5.
  map(seq(lit('you may look at the top card of your library'), opt(alt(lit('any time'), lit('at any time')))), () => ({ mods: [rule({ k: 'lookAtTop', who: 'you' })] })),
  map(lit('play with the top card of your library revealed'), () => ({ mods: [rule({ k: 'revealTop', who: 'you' })] })),
  // Only a spell cast from where spells are cast from (the hand, CR 601.2a): the description takes a
  // "from your graveyard" with it as a zone of its own, and that permission is not this one.
  map(seq(lit('once during each of your turns'), opt(punct(',')), lit('you may cast'), word('a', 'an'), filterPhrase, lit('by paying life equal to its mana value rather than paying its mana cost')), ([, , , , f]) => {
    if (f.plural || f.f.zone !== 'stack' || f.f.controller !== undefined) return null;
    const { zone: _zone, ...cards } = f.f;
    return { mods: [rule({ k: 'castFrom', zone: 'hand', cards: sortFilter(cards), who: 'you', oncePerTurn: true, yourTurn: true, payLife: true })] };
  }),
  // "Once during each of your turns, you may cast a Dragon creature spell from your graveyard" (CR 601.2a): one spell a turn by this permission.
  // (The description takes "from your graveyard" with it, as the zone of your own cards.)
  map(seq(lit('once during each of your turns'), opt(punct(',')), lit('you may cast'), word('a', 'an'), filterPhrase), ([, , , , f]) => {
    const cards = f.plural ? null : spellsFromYard(f.f);
    return cards === null ? null : { mods: [rule({ k: 'castFrom', zone: 'graveyard', cards, who: 'you', oncePerTurn: true, yourTurn: true })] };
  }),
  // "You may cast Dragon creature spells from your graveyard."
  map(seq(lit('you may cast'), filterPhrase), ([, f]) => {
    const cards = f.plural ? spellsFromYard(f.f) : null;
    return cards === null ? null : { mods: [rule({ k: 'castFrom', zone: 'graveyard', cards, who: 'you' })] };
  }),
  // Cards other effects put aside with a counter (CR 122.2, 601.2a).
  map(seq(lit('during your turn'), punct(','), lit("you may play cards you don't own with stash counters on them from exile"), punct(','), lit('and mana of any type can be spent to cast those spells')), () =>
    ({ mods: [rule({ k: 'castFrom', zone: 'exile', cards: {}, who: 'you', play: true, yourTurn: true, counter: 'stash', anyMana: true })] })),
  map(seq(lit('once each turn'), punct(','), lit('you may play a card from exile with a collection counter on it if it was exiled by an ability you controlled'), punct(','), lit('and you may spend mana as though it were mana of any color to cast it')), () =>
    ({ mods: [rule({ k: 'castFrom', zone: 'exile', cards: {}, who: 'you', play: true, oncePerTurn: true, counter: 'collection', mine: true, anyMana: 'color' })] })),
  // CR 305.1, 601.2a.
  map(lit('you may play lands and cast spells from the top of your library'), () =>
    ({ mods: [rule({ k: 'castFrom', zone: 'library', cards: {}, who: 'you', play: true })] })),
];

/** "an opponent controls more creatures than you or has more cards in hand than you": either, of one opponent. */
const altCondition: P<ConditionIR> = alt<P<ConditionIR>[]>(
  map(seq(lazy(() => condition), word('or'), lit('has more cards in hand than you')), ([first]): ConditionIR | null => {
    if (first.c !== 'forPlayer' || first.who !== 'anOpponent') return null;
    const more: ConditionIR = { c: 'compare', a: { cards: 'hand', of: 'you' }, cmp: '<', b: { cards: 'hand', of: 'thatPlayer' } };
    return { c: 'forPlayer', who: 'anOpponent', cond: { c: 'any', conds: [first.cond, more] } };
  }),
  lazy(() => condition),
);


/** "~'s mana cost": the lexer splits the name from its possessive. */
const itsCost = seq(alt(lit('~'), lit('this spell')), word("'s"), lit('mana cost'));

/** What a card says of its own casting (static.ts spellRule lists them). */
export const castSpellRules: P<StaticRead>[] = [
  // CR 118.8: an additional cost its caster may leave unpaid. The cost is read whole or not at all.
  map(seq(lit('as an additional cost to cast'), thisSpell, punct(','), lit('you may pay'), manaRun), ([, , , , mana]) => ({ mods: [rule({ k: 'additionalCost', cost: { parts: [], mana }, optional: true })] })),
  map(seq(lit('as an additional cost to cast'), thisSpell, punct(','), lit('you may'), cost), ([, , , , c]) => ({ mods: [rule({ k: 'additionalCost', cost: c, optional: true })] })),
  // CR 118.9: another cost of mana for the card, on a condition; the condition is read or the line is not.
  map(seq(lit('you may cast'), thisSpell, lit('from your hand for'), manaRun, word('if'), altCondition), ([, , , mana, , cond]) =>
    ({ mods: [rule({ k: 'altCost', cost: { mana, parts: [] }, cond, from: 'hand' })] })),
  map(seq(lit('you may cast'), thisSpell, word('for'), manaRun, word('if'), altCondition), ([, , , mana, , cond]) =>
    ({ mods: [rule({ k: 'altCost', cost: { mana, parts: [] }, cond })] })),
  // CR 118.9: a cost of any kind instead of the mana cost ("pay 4 life", "sacrifice a nontoken black creature"), or none at all.
  map(seq(opt(seq(word('if'), altCondition, punct(','))), lit('you may'), cost, lit('rather than pay'), itsCost), ([c, , paid]) =>
    ({ mods: [rule({ k: 'altCost', cost: paid, ...(c === undefined ? {} : { cond: c[1] }) })] })),
  map(seq(word('if'), altCondition, punct(','), lit('you may cast'), thisSpell, lit('without paying its mana cost')), ([, cond]) =>
    ({ mods: [rule({ k: 'altCost', cost: { parts: [] }, cond })] })),
  map(seq(lit('you may pay'), manaRun, lit('rather than pay'), itsCost, word('if'), altCondition), ([, mana, , , , cond]) =>
    ({ mods: [rule({ k: 'altCost', cost: { mana, parts: [] }, cond })] })),
];

// ---------------------------------------------------------------------------------------------
// In effects
// ---------------------------------------------------------------------------------------------

const topCards: P<Quantity> = alt(
  map(lit('the top card of your library'), () => 1 as Quantity),
  map(seq(lit('the top'), amount, lit('cards of your library')), ([, n]) => n),
);
const breakWord = alt(punct('.'), seq(punct(','), opt(word('then', 'and'))), word('then', 'and'));
const thoseCards = alt(word('it', 'them'), lit('that card'), lit('those cards'));
const dur: P<Dur> = alt(
  map(alt(lit('this turn'), lit('until end of turn')), () => 'untilEOT' as const),
  // Through that turn's cleanup step (CR 611.2b, 514.2).
  map(lit('until the end of your next turn'), () => 'untilEndOfYourNextTurn' as const),
  map(lit('until your next turn'), () => 'untilYourNextTurn' as const),
);
const unpaid = alt(lit('without paying its mana cost'), lit('without paying their mana costs'), lit('without paying their mana cost'));
const IT: Ref = { t: 'it' };
/** Leave to cast it for that long; `play`: a land too, `free`: without paying, `anyMana`: with mana of any type. */
const mayCast = (what: Ref, d: Dur | 'permanent', said: { play?: boolean; free?: boolean; anyMana?: boolean }): Steps =>
  [{ op: 'mayCast', what, dur: d, ...(said.play ? { play: true as const } : {}), ...(said.free ? { free: true as const } : {}), ...(said.anyMana ? { anyMana: true as const } : {}) }];
/** "..., and mana of any type can be spent to cast it" (CR 609.4b). */
const anyMana = seq(opt(punct(',')), lit('and mana of any type can be spent to cast'), alt(lit('that spell'), word('it', 'them')));

/**
 * "You may cast that card this turn", "until end of turn, you may play it" (a permission, CR
 * 611.2), and "you may cast it without paying its mana cost" (cast now, while this resolves, CR
 * 608.2g). Read before the "you may ..." of an optional instruction: the first is no instruction
 * at all, and the second asks and casts in one.
 */
export const castPermission: P<Steps> = alt<P<Steps>[]>(
  map(seq(lit('you may'), word('cast', 'play'), thoseCards, dur, opt(unpaid)), ([, verb, , d, free]) => mayCast(IT, d, { play: verb === 'play', free: free !== undefined })),
  map(seq(dur, opt(punct(',')), lit('you may'), word('cast', 'play'), thoseCards, opt(unpaid)), ([d, , , verb, , free]) => mayCast(IT, d, { play: verb === 'play', free: free !== undefined })),
  // "For as long as that card remains exiled, you may cast it, and mana of any type can be spent to
  // cast it": the permission is the exiled object's and ends as it leaves (CR 400.7, 609.4b).
  map(seq(lit('for as long as'), thoseCards, lit('remains exiled'), opt(punct(',')), lit('you may cast'), thoseCards, opt(anyMana)), ([, , , , , , any]) => mayCast(IT, 'permanent', { anyMana: any !== undefined })),
  map(seq(lit('you may cast'), thoseCards, lit('for as long as it remains exiled'), opt(anyMana)), ([, , , any]) => mayCast(IT, 'permanent', { anyMana: any !== undefined })),
  // "You may cast target Zombie creature card from your graveyard this turn" (CR 601.2a, 611.2).
  map(seq(lit('you may'), word('cast', 'play'), target, dur), ([, verb, what, d]) => (ownGraveyardCard(what) ? mayCast(what, d, { play: verb === 'play' }) : null)),
  map(seq(lit('for as long as'), thoseCards, lit('remains exiled'), opt(punct(',')), lit('its owner may cast'), thoseCards), (): Steps => [{ op: 'ownerMayCast', what: IT }]),
  map(seq(lit('you may cast'), thoseCards, unpaid), (): Steps => [{ op: 'castNow', what: IT, free: true, optional: true }]),
  // "You may cast a spell with mana value 3 or less from your hand without paying its mana cost": chosen as this resolves, and cast during it (CR 608.2g).
  map(seq(opt(lit('you may')), word('cast'), word('a', 'an'), filterPhrase, unpaid), ([, , , f]): Steps | null => {
    if (f.f.zone !== 'hand') return null;
    const { zone: _stack, ...said } = f.f;
    const filter: ObjectFilter = { ...said, zone: 'hand', not: { ...said.not, types: [...(said.not?.types ?? []), 'land'] } };
    return [{ op: 'chooses', who: 'you', filter, n: 1, upTo: true }, { op: 'castNow', what: IT, free: true, optional: true }];
  }),
  // Hideaway's other ability (CR 702.75, 607.2a): a land may be played only where one could be.
  map(seq(lit('you may'), word('cast', 'play'), lit('the exiled card'), unpaid), ([, verb]): Steps =>
    [{ op: 'castNow', what: { t: 'linked', key: 'exiled' }, free: true, optional: true, ...(verb === 'play' ? { play: true as const } : {}) }]),
);

/** A card of its controller's own graveyard, as a target. */
function ownGraveyardCard(r: Ref): boolean {
  return r.t === 'target' && r.req.what === 'object' && r.req.min === 1 && r.req.max === 1 && r.req.filter?.zone === 'graveyard' && r.req.filter.controller === 'you';
}

/** "That player's" library, or that of an opponent the ability targets. */
const othersLibrary: P<Ref> = alt<P<Ref>[]>(
  map(lit("that player's"), (): Ref => ({ t: 'player', p: 'thatPlayer' })),
  map(lit("target opponent's"), (): Ref => ({ t: 'target', i: 0, req: { what: 'player', players: 'opponent', min: 1, max: 1, text: 'target opponent' } })),
);
const spendAny = seq(opt(punct(',')), lit('and you may spend mana as though it were mana of any color to cast'), alt(lit('that spell'), word('it')));

/** Instructions of several sentences (effect.ts acrossSentences tries them before its own). */
export const castsAcross: P<Steps> = alt<P<Steps>[]>(
  // "You may tap X untapped Myr you control. If you do, ~ gets +X/+0 ... and deals X damage to the player or planeswalker it's attacking."
  map(seq(lit('you may tap x untapped'), filterPhrase, punct('.'), lit('if you do'), punct(','), lit("~ gets +x/+0 until end of turn and deals x damage to the player or planeswalker it's attacking")), ([, f]): Steps => {
    const filter: ObjectFilter = { ...f.f, controller: 'you', tapped: false };
    const tapped: Quantity = { result: 'tapped' };
    return [{ op: 'chooses', who: 'you', filter, n: { count: filter }, upTo: true }, { op: 'tap', what: IT },
      { op: 'pump', what: { t: 'self' }, p: tapped, t: 0, dur: 'untilEOT' }, { op: 'damage', from: { t: 'self' }, to: { t: 'attackedBySelf' }, n: tapped }];
  }),
  map(seq(lit('exile a number of cards from the top of your library equal to the number of differently named tokens you control'), punct('.'), lit('during any turn you attacked with a commander'), opt(punct(',')), lit('you may play those cards')), (): Steps =>
    [{ op: 'impulse', who: 'you', n: { count: { token: true, controller: 'you' }, distinct: true }, dur: 'permanent', commanderTurns: true }]),
  // "Choose any number of artifact tokens and/or creature tokens you control with different names. For each of them, create a token that's a copy of it."
  map(seq(lit('choose any number of artifact tokens and'), punct('/'), lit('or creature tokens you control with different names'), punct('.'), lit('for each of them'), punct(','), lit("create a token that's a copy of it")), (): Steps => {
    const filter: ObjectFilter = { token: true, controller: 'you', anyOf: [{ types: ['artifact'] }, { types: ['creature'] }] };
    return [{ op: 'chooses', who: 'you', filter, n: { count: filter }, upTo: true, differentNames: true }, { op: 'token', spec: { colors: [], supertypes: [], types: [], subtypes: [], abilities: [], copyOf: IT }, n: 1, every: true }];
  }),
  // "Choose target creature with a counter on it. When that creature dies this turn, return that card to its owner's hand."
  map(seq(word('choose'), target, punct('.'), lit('when that creature dies this turn'), opt(punct(',')), lit("return that card to its owner's hand")), ([, on]): Steps =>
    [{ op: 'delayed', when: { ev: 'dies' }, on, watch: 'object', body: { steps: [{ op: 'move', what: IT, to: 'hand' }] }, dur: 'untilEOT' }]),
  map(seq(lit("exile the top card of each opponent's library"), breakWord, lit('you may play those cards for as long as they remain exiled'), breakWord, lit('if you cast a spell this way'), opt(punct(',')), lit('you may spend mana as though it were mana of any color to cast it')), (): Steps =>
    [{ op: 'impulse', who: 'you', n: 1, of: { t: 'player', p: 'eachOpponent' }, dur: 'permanent', anyMana: true }]),
  // "Target opponent exiles the top three cards of their library. Until the end of your next turn, you may play those cards. If you cast a spell this way, ...".
  map(seq(alt(map(seq(lit('target opponent exiles the top'), amount, lit('cards of their library')), ([, n]) => ({ of: { t: 'target' as const, i: 0, req: { what: 'player' as const, players: 'opponent' as const, min: 1, max: 1, text: 'target opponent' } } as Ref, n })), map(seq(lit('exile the top'), amount, lit('cards of'), othersLibrary, word('library')), ([, n, , of]) => ({ of, n }))), breakWord, lit('until the end of your next turn'), opt(punct(',')), lit('you may play those cards'), punct('.'), lit('if you cast a spell this way'), opt(punct(',')), lit('mana of any type can be spent to cast it')), ([{ of, n }]): Steps =>
    [{ op: 'impulse', who: 'you', n, of, dur: 'untilEndOfYourNextTurn', anyMana: true }]),
  // "Exile the top card of that player's library. Until end of turn, you may cast that card and you may spend mana as though ..."
  map(seq(alt(map(lit('its controller exiles the top card of'), () => 'controllerOfIt' as const), map(lit('exile the top card of'), () => 'you' as const)), othersLibrary, word('library'), lit('face down'), breakWord, alt(lit('you may play that card'), lit('they may play that card')), lit('for as long as it remains exiled'), opt(punct(',')), lit('and mana of any type can be spent to cast it')), ([who, of]): Steps =>
    [{ op: 'impulse', who, n: 1, of, dur: 'permanent', anyMana: true, faceDown: true }]),
  map(seq(lit('each opponent who has'), amount, lit('or more poison counters exiles the top card of their library face down'), breakWord, lit('you may play those cards for as long as they remain exiled'), opt(punct(',')), lit('and mana of any type can be spent to cast them')), ([, n]): Steps | null =>
    (typeof n !== 'number' ? null : [{ op: 'impulse', who: 'you', n: 1, of: { t: 'player', p: 'eachOpponent' }, poisoned: n, dur: 'permanent', anyMana: true, faceDown: true }])),
  map(seq(lit('exile the top card of'), othersLibrary, word('library'), breakWord, lit('until end of turn'), opt(punct(',')), lit('you may cast that card'), spendAny), ([, of]): Steps =>
    [{ op: 'impulse', who: 'you', n: 1, of, dur: 'untilEOT', castOnly: true, anyMana: true }]),
  // "... You may play that card for as long as it remains exiled, and you may spend mana as though ..."
  map(seq(lit('exile the top card of'), othersLibrary, word('library'), breakWord, lit('you may'), word('cast', 'play'), lit('that card for as long as it remains exiled'), spendAny), ([, of, , , , verb]): Steps =>
    [{ op: 'impulse', who: 'you', n: 1, of, dur: 'permanent', anyMana: true, ...(verb === 'cast' ? { castOnly: true as const } : {}) }]),
  // "Exile the top X cards of target opponent's library. You may play lands and cast spells from among cards exiled this way ...": as it resolves.
  map(seq(lit('exile the top x cards of'), othersLibrary, word('library'), breakWord, lit('you may play lands and cast spells from among cards exiled this way without paying their mana costs')), ([, of]): Steps =>
    [{ op: 'impulse', who: 'you', n: { x: true }, of, dur: 'untilEOT', now: true }, { op: 'castNow', what: IT, free: true, optional: true, play: true, any: true }]),
  // Hideaway written out (CR 702.75a).
  map(seq(lit('look at'), topCards, breakWord, word('exile'), word('one'), opt(lit('of them')), lit('face down'), breakWord, word('put'), alt(lit('the rest'), lit('the others')),
    lit('on the bottom'), opt(lit('of your library')), lit('in a random order')), ([, n]): Steps => [{ op: 'hideaway', n }]),
  // "Exile the top three cards of your library. You may play them this turn, and spells you cast this way cost {2} less to cast."
  map(seq(word('exile'), topCards, breakWord, lit('you may play'), thoseCards, dur, opt(punct(',')), word('and'), lit('spells you cast this way cost'), manaRun, word('less'), opt(lit('to cast'))),
    ([, n, , , , d, , , , less]): Steps => [{ op: 'impulse', who: 'you', n, dur: d, less: less as CostSymbol[] }]),
  // "Exile the top card of your library. Until end of turn, you may play that card without paying its mana cost."
  // How long it lasts may be said first, or on either side of "without paying".
  map(seq(word('exile'), topCards, breakWord, alt(
    map(seq(dur, opt(punct(',')), lit('you may play'), thoseCards, unpaid), ([d]) => d),
    map(seq(lit('you may play'), thoseCards, alt(map(seq(dur, unpaid), ([d]) => d), map(seq(unpaid, dur), ([, d]) => d))), ([, , d]) => d),
  )), ([, n, , d]): Steps => [{ op: 'impulse', who: 'you', n, dur: d, free: true }]),
  // "Choose target artifact card in your graveyard. You may cast that card this turn." (CR 115.1: the card is the target.)
  map(seq(word('choose'), target, punct('.'), lit('you may'), word('cast', 'play'), thoseCards, dur), ([, what, , , verb, , d]) =>
    (ownGraveyardCard(what) ? mayCast(what, d, { play: verb === 'play' }) : null)),
);

/** "Sacrifice it unless it escaped" (CR 702.138c): said of the permanent itself as it enters. */
export const castClauses: P<Steps>[] = [
  map(seq(word('sacrifice'), alt(word('it'), lit('~')), word('unless'), alt(word('it'), lit('~')), word('escaped')), (): Steps =>
    [{ op: 'if', cond: { c: 'not', cond: { c: 'escaped' } }, then: { steps: [{ op: 'sacrifice', what: { t: 'self' } }] } }]),
];

/** "~ escaped", "it escaped" (CR 702.138c), of the permanent itself. */
export const escapedCondition: P<ConditionIR> = alt<P<ConditionIR>[]>(
  map(seq(alt(lit('~'), word('it'), lit('this creature'), lit('this permanent')), word('escaped')), () => ({ c: 'escaped' as const })),
  map(seq(alt(lit('~'), lit('this spell')), lit('was cast from a graveyard')), () => ({ c: 'castFromZone' as const, zone: 'graveyard' as const })),
);

/**
 * "Whenever you cast a spell from exile this way": the event of a cast, by the permission the
 * instructions before it gave (TriggerIR thisWay). Only of a spell cast; anything else "this way" is not read here.
 */
export const thisWayTrigger = (trigger: P<TriggerIR>): P<TriggerIR> =>
  map(seq(trigger, lit('this way')), ([when]) => (when.ev === 'cast' && !when.or ? { ...when, thisWay: true as const } : null));
