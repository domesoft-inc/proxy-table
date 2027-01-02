// Targets and object references (CR 115). A target phrase is never guessed: when it cannot be
// read, the clause fails, and compile.ts marks the ability 'none' (docs section 3.1).
import { enchantedRef, thatRef } from './referents.js';
import type { ConditionIR, ObjectFilter, Quantity, Ref, TargetReq } from '../../ir.js';
import { SAID_BEFORE, SAME_AIM } from '../../ir.js';
import type { CardType } from '../../state.js';
import type { Token } from '../lexer.js';
import { withTogether } from './together.js';
import type { P } from './kit.js';
import { ahead, alt, end, lazy, lit, many, map, not, number, opt, punct, remembered, seq, tok, word } from './kit.js';
import { addNot, filterPhrase, sortFilter } from './filter.js';
import { RULES_WORDS, subtype } from './vocab.js';
import { saidOfPlayer } from './otherPlayers.js';
import { linkedRef } from './linked.js';
import { votedRef } from './voting.js';
import { counterKind } from './counterWords.js';

const req = (what: TargetReq['what'], min: number, max: number, extra: Partial<TargetReq> = {}): TargetReq =>
  ({ what, ...extra, min, max, text: '' });

/** The most targets "any number of" stands for: more than a battlefield holds. */
export const ANY_NUMBER = 99;

/** "up to two", "two", or nothing (one). */
type HowMany = { min: number; max: number; upTo?: Quantity; exactly?: true };
const howMany: P<HowMany> = alt<P<HowMany>[]>(
  // "up to X target creatures": X is announced, or said by "where X is ..." (effect.ts defineX puts it here).
  map(lit('up to x plus x'), () => ({ min: 0, max: ANY_NUMBER, upTo: { times: 2, of: { x: true as const } } })),
  map(lit('up to x'), () => ({ min: 0, max: ANY_NUMBER, upTo: { x: true as const } })),
  map(lit('up to that many'), () => ({ min: 0, max: ANY_NUMBER, upTo: { bound: 'amount' as const } })),
  // "X target creatures": exactly that many; both bounds come down to it (division.ts announcedReqs).
  map(word('x'), () => ({ min: 0, max: ANY_NUMBER, upTo: { x: true as const }, exactly: true as const })),
  // "up to that many target creatures": the number the ability was handed (settleAmount.ts says where there is one).
  map(lit('up to that many'), () => ({ min: 0, max: ANY_NUMBER, upTo: { bound: 'amount' } })),
  map(lit('up to one hundred'), () => ({ min: 0, max: 100 })),
  map(seq(lit('up to'), number), ([, n]) => ({ min: 0, max: n })),
  map(lit('up to one'), () => ({ min: 0, max: 1 })),
  // "one or two target creatures", "one, two, or three target cards" (CR 115.1): at least one.
  map(lit('one or more'), () => ({ min: 1, max: ANY_NUMBER })),
  map(lit('one or two'), () => ({ min: 1, max: 2 })),
  map(lit('one , two , or three'), () => ({ min: 1, max: 3 })),
  // "any number of target creatures" (CR 115.1): none, or as many as there are.
  map(lit('any number of'), () => ({ min: 0, max: ANY_NUMBER })),
  map(lit('one or two'), () => ({ min: 1, max: 2 })),
  map(lit('one, two, or three'), () => ({ min: 1, max: 3 })),
  map(number, (n) => (n >= 1 ? { min: n, max: n } : null)),
  map(lit(''), () => ({ min: 1, max: 1 })),
);

/** The amount only a target of objects takes: the others are not read with it. */
const fixed: typeof howMany = map(howMany, (n) => (n.upTo ? null : n));

/** "target activated or triggered ability you control", "target spell, activated ability, or triggered ability" (CR 113.9, 701.6a). */
type OnStack = NonNullable<ObjectFilter['onStack']>;
/** One kind of a list: "noncreature spell", "triggered ability". */
const stackKind: P<{ on: OnStack[number]; spell?: ObjectFilter }> = alt<P<{ on: OnStack[number]; spell?: ObjectFilter }>[]>(
  map(lit('activated ability'), () => ({ on: 'activated' as const })),
  map(lit('triggered ability'), () => ({ on: 'triggered' as const })),
  map(filterPhrase, ({ f: { zone, ...spell }, plural }) => (plural || zone !== 'stack' ? null : { on: 'spell' as const, spell })),
);
/**
 * "activated ability, triggered ability, or noncreature spell", "instant spell, sorcery spell, or triggered ability" (CR 113.3, 115.1):
 * onStack has every kind named, anyOf which spells. What stands after the last kind would be said of all of them, so nothing may but whose it is.
 */
const stackKinds: P<ObjectFilter> = map(many(stackKind, alt(seq(punct(','), word('or')), punct(','), word('or')), 2), (kinds): ObjectFilter | null => {
  const on = [...new Set(kinds.map((k) => k.on))];
  const spells = kinds.flatMap((k) => (k.spell ? [k.spell] : []));
  if (on.length < 2 || spells.length === 0 || spells.some((s) => s.controller !== undefined || s.targets !== undefined || s.anyOf !== undefined || s.targetsYou)) return null;
  const abilities = on.filter((k) => k !== 'spell');
  return { zone: 'stack', onStack: on, ...(spells.some((s) => Object.keys(s).length === 0) ? {} : { anyOf: [...spells.map((s) => sortFilter(s)), { onStack: abilities }] }) };
});
/** "spell or ability that targets you or a creature you control", "spell or ability an opponent controls": of either (CR 113.7, 115.1). */
const spellOrAbility: P<ObjectFilter> = map(seq(lit('spell or ability'), alt<P<ObjectFilter>[]>(
  map(seq(lit('that targets you or'), word('a', 'an'), filterPhrase), ([, , f]) => (f.plural || (f.f.zone ?? 'battlefield') !== 'battlefield' ? null : { anyOf: [{ targetsYou: true as const, onStack: ALL_ON_STACK }, { targets: onlyThere(f.f), onStack: ALL_ON_STACK }] })),
  map(lit('that targets you'), () => ({ targetsYou: true as const })),
  map(seq(lit('that targets'), word('a', 'an'), filterPhrase), ([, , f]) => (f.plural || (f.f.zone ?? 'battlefield') !== 'battlefield' ? null : { targets: onlyThere(f.f) })),
)), ([, about]): ObjectFilter => sortFilter({ ...about, zone: 'stack', onStack: ALL_ON_STACK }));
const ALL_ON_STACK: OnStack = ['spell', 'activated', 'triggered'];
const onlyThere = ({ zone: _z, ...f }: ObjectFilter): ObjectFilter => f;

/** "Loyalty ability (of a planeswalker)" (CR 606.1). */
const loyaltyItem: P<ObjectFilter> = map(seq(lit('loyalty ability'), opt(lit('of a planeswalker'))), (): ObjectFilter => ({ zone: 'stack', onStack: ['activated'], trait: { loyalty: true } }));
const stackItem: P<ObjectFilter> = alt(loyaltyItem, map(seq(alt(
  map(seq(lit('spell'), punct(','), lit('activated ability'), punct(','), lit('or triggered ability')), (): ObjectFilter['onStack'] => ['spell', 'activated', 'triggered']),
  map(lit('activated or triggered ability'), (): ObjectFilter['onStack'] => ['activated', 'triggered']),
  map(lit('activated ability'), (): ObjectFilter['onStack'] => ['activated']),
  map(lit('triggered ability'), (): ObjectFilter['onStack'] => ['triggered']),
), opt(alt(map(lit('you control'), () => 'you' as const), map(alt(lit("you don't control"), lit('an opponent controls')), () => 'opponent' as const))), opt(lazy(() => fromSource))),
([onStack, whose, from]) => (from && onStack?.includes('spell') ? null : { ...(whose ? { controller: whose } : {}), zone: 'stack' as const, onStack, ...(from ? { fromSource: from } : {}) } as ObjectFilter)));

/** "from an artifact source", "from a colorless source", "from another legendary source that's not a commander" (CR 113.7). */
const fromSource: P<NonNullable<ObjectFilter['fromSource']>> = map(seq(word('from'), alt(map(word('a', 'an'), () => false), map(word('another'), () => true)), alt<P<NonNullable<ObjectFilter['fromSource']>>[]>(
  map(seq(word('artifact', 'creature', 'enchantment', 'planeswalker', 'land'), opt(map(seq(word('or'), word('artifact', 'creature', 'enchantment', 'planeswalker', 'land')), ([, w]) => w))), ([w, or]) => (or ? { anyOf: [{ types: [w as CardType] }, { types: [or as CardType] }] } : { types: [w as CardType] })),
  map(word('noncreature'), () => ({ not: { types: ['creature' as const] } })),
  map(word('colorless'), () => ({ colorless: true as const })),
  map(word('legendary'), () => ({ supertypes: ['legendary' as const] })),
), word('source'), opt(alt(lit("that's not a commander"), lit("that isn't a commander")))), ([, other, what, , not]) => ({ ...what, ...(other ? { other: true as const } : {}), ...(not ? { commander: false } : {}) }));

/** "(Target player) dealt damage by ~ this turn". */
const dealtByIt: P<ConditionIR> = map(seq(word('dealt'), opt(word('combat')), lit('damage by ~ this turn')), ([, combat]) =>
  ({ c: 'turnFact', fact: { k: 'wasDealtBy', by: [{ nameIsSelf: true }], ...(combat === undefined ? {} : { combat: true as const }) } }));
/** What has to be so of a targeted player, written of 'thatPlayer'. */
const targetWho: P<ConditionIR> = alt<P<ConditionIR>[]>(
  map(lit('attacked this turn'), () => ({ c: 'happened', what: 'attack', who: 'thatPlayer' })),
  map(seq(word('was'), dealtByIt), ([, w]) => w),
  saidOfPlayer,
);
const playerNoun: P<'any' | 'opponent'> = alt(map(word('player', 'players'), () => 'any' as const), map(word('opponent', 'opponents'), () => 'opponent' as const));

/**
 * "target artifact, enchantment, or tapped creature an opponent controls": kinds with words of their
 * own each, one target of any of them; whose it is is said once, at the end. Only where the plain
 * phrase stops short of it.
 */
const kindsAlike = seq(fixed, word('target'), filterPhrase, many(map(seq(punct(','), not(word('or')), filterPhrase), ([, , f]) => f), undefined), opt(punct(',')), word('or'), filterPhrase);
const plainTarget = seq(fixed, word('target'), filterPhrase);
const kindsOfTarget: P<TargetReq> = (t, i, c) => {
  const r = kindsAlike(t, i, c);
  if (!r) return null;
  const [n, , a, more, comma, , z] = r.v;
  const plain = plainTarget(t, i, c);
  if ((plain && plain.i >= r.i) || (comma === undefined) !== (more.length === 0) || n.max !== 1) return null;
  const before = [a, ...more];
  if ([...before, z].some((x) => x.plural || x.f.zone !== undefined) || before.some((x) => x.f.controller !== undefined)) return null;
  const { controller, ...last } = z.f;
  return { v: req('object', n.min, n.max, { filter: sortFilter({ anyOf: [...before.map((x) => x.f), last], ...(controller ? { controller } : {}) }) }), i: r.i };
};

/** A description that ends at the next comma, whatever could go on after it. */
const beforeComma: P<{ f: ObjectFilter; plural: boolean }> = (t, i, c) => {
  const to = t.findIndex((tk, k) => k >= i && tk.k === 'punct' && tk.p === ',');
  const r = to < 0 ? null : filterPhrase(t.slice(0, to), i, c);
  return r && r.i === to ? r : null;
};

/** Whose the spell or permanent is, said after both. */
const whoseEither: P<ObjectFilter> = alt<P<ObjectFilter>[]>(
  map(alt(alt(lit('an opponent controls'), lit('your opponents control')), lit("you don't control")), () => ({ controller: 'opponent' as const })),
  map(lit('you control'), () => ({ controller: 'you' as const })),
);
/** The permanent of "spell or ...", or of "... or spell". */
const orSpell: P<ObjectFilter> = alt<P<ObjectFilter>[]>(
  map(seq(lit('spell or'), filterPhrase), ([, b]) => ((b.f.zone ?? 'battlefield') === 'battlefield' && [undefined, 'you', 'opponent'].includes(b.f.controller) ? b.f : null)),
  map(seq(alt<P<ObjectFilter>[]>(
    map(lit('creature or spell'), () => ({ types: ['creature' as const] })),
    map(lit('nonland permanent or spell'), () => ({ not: { types: ['land' as const] } })),
    map(lit('permanent or spell'), () => ({})),
  ), opt(whoseEither)), ([f, whose]) => ({ ...f, ...whose })),
);

/** "Target spell or creature with flying", "another target nonland permanent or spell": filter is about the spell, or about the permanent. */
const targetOrSpell = seq(fixed, opt(word('another', 'other')), word('target'), orSpell);
const spellOrPermanent: P<{ n: { min: number; max: number }; filter: ObjectFilter; or: ObjectFilter }> = (t, i, c) => {
  const r = targetOrSpell(t, i, c);
  if (!r || r.v[0].max !== 1) return null;
  const [n, other, , { zone: _z, ...or }] = r.v;
  // "An opponent controls", "you control" at the end is said of both: each must be theirs, or yours (the owners' ruling; CR 109.4, 405.4).
  // "With mana value 3 or less" and "that's red" are said of both; what only a permanent can be ("with flying",
  // "tapped") and what stands before its noun ("white creature") of the permanent. Any other "that ..." may be either.
  const that = t.slice(i, r.i).some((tk) => tk.k === 'word' && /^that\b/.test(tk.w));
  if (that && or.colors === undefined) return null;
  const both: ObjectFilter = { ...(or.controller ? { controller: or.controller } : {}), ...(or.manaValue ? { manaValue: or.manaValue } : {}), ...(that && or.colors ? { colors: or.colors } : {}), ...(other ? { other: true as const } : {}) };
  return { v: { n, filter: sortFilter({ ...both, zone: 'stack' }), or: sortFilter({ ...or, ...both }) }, i: r.i };
};

/**
 * "creature with the greatest power among creatures your opponents control", "nonland permanent with the lowest mana value":
 * the one that has it, or any of those tied (ir.ts Trait extreme). Without "among" it is among all of the kind.
 */
export const withExtreme: P<{ f: ObjectFilter; plural: boolean }> = map(
  seq(filterPhrase, lit('with the'), word('greatest', 'highest', 'least', 'lowest'), alt(map(word('power', 'toughness'), (w) => w as 'power' | 'toughness'), map(lit('mana value'), () => 'manaValue' as const)), opt(map(seq(word('among'), filterPhrase), ([, g]) => g))),
  ([f, , w, stat, g]) => {
    const among = g?.f ?? f.f;
    if ((g !== undefined && !g.plural) || among.other || /"thatPlayer"|"defendingPlayer"|"t":/.test(JSON.stringify(among)) || (f.f.zone ?? among.zone) !== among.zone) return null;
    return { f: sortFilter({ ...f.f, ...(among.zone ? { zone: among.zone } : {}), trait: { extreme: { stat, ...(w === 'least' || w === 'lowest' ? { least: true as const } : {}), among } } }), plural: f.plural };
  });

const FIELD_TYPES: readonly CardType[] = ['artifact', 'creature', 'enchantment', 'land', 'planeswalker'];
const fieldType: P<CardType> = tok((tk) => (tk.k === 'word' ? FIELD_TYPES.find((x) => x === tk.w || x + 's' === tk.w) ?? null : null));
/** Every kind of target phrase; its words are put to it by targetReq. */
const targetKinds: P<TargetReq> = alt<P<TargetReq>[]>(
  // "Target opponent, creature an opponent controls, or planeswalker an opponent controls": one target of the three (CR 115.1).
  map(seq(lit('target opponent'), punct(','), lit('creature an opponent controls'), opt(punct(',')), lit('or planeswalker an opponent controls')), () =>
    req('any', 1, 1, { players: 'opponent', filter: { types: ['creature', 'planeswalker'], controller: 'opponent' } })),
  // "Target spell, nonland permanent, or card in a graveyard": three zones, one target (CR 115.2).
  map(seq(lit('target spell'), punct(','), beforeComma, punct(','), lit('or card in a graveyard')), ([, , b]) =>
    ((b.f.zone ?? 'battlefield') === 'battlefield' && b.f.controller === undefined ? req('object', 1, 1, { filter: { zone: 'stack' }, or: b.f, orToo: { zone: 'graveyard' } }) : null)),
  // "Any target that isn't a Dragon": a player, or a permanent any target may be that is none (CR 115.4).
  map(seq(lit("any target that isn't a"), alt(map(word('commander'), (): ObjectFilter => ({ commander: true })), map(subtype, (s): ObjectFilter => ({ subtypes: [s.subtype] })))), ([, not]) => req('any', 1, 1, { filter: { not } })),
  // "Any target that was dealt damage this turn" (CR 120.3): asked of a player and of a permanent alike.
  map(lit('any target that was dealt damage this turn'), () => req('any', 1, 1, { filter: { wasDealtDamage: true }, who: { c: 'happened', what: 'damageTaken', who: 'thatPlayer' } })),
  map(lit('any target'), () => req('any', 1, 1)),
  map(lit('one or two targets'), () => req('any', 1, 2)),
  map(lit('one, two, or three targets'), () => req('any', 1, 3)),
  map(lit('any other target'), () => req('any', 1, 1, { filter: { other: true } })),
  map(seq(fixed, word('target'), playerNoun, word('or'), word('planeswalker', 'planeswalkers', 'battle', 'battles')),
    ([n, , p, , kind]) => req('any', n.min, n.max, { filter: { types: [kind.startsWith('battle') ? 'battle' : 'planeswalker'] }, ...(p === 'opponent' ? { players: 'opponent' as const } : {}) })),
  map(seq(fixed, word('target'), word('creature', 'creatures'), word('or'), word('player', 'players')),
    ([n]) => req('any', n.min, n.max, { filter: { types: ['creature'] } })),
  map(seq(fixed, word('target'), lit('creature or planeswalker'), word('or'), word('player', 'players')),
    ([n]) => req('any', n.min, n.max, { filter: { types: ['creature', 'planeswalker'] } })),
  // "Target creature, planeswalker, or player", "target creature token, player, or planeswalker" (CR 115.1): any of those damage can be dealt to.
  map(seq(alt(map(lit('another target'), () => true), map(word('target'), () => false)), lazy(() => damagedKind), punct(','), lazy(() => damagedKind), punct(','), word('or'), lazy(() => damagedKind)), ([another, a, , b, , , c]) => {
    const kinds = [a, b, c].filter((k): k is ObjectFilter => k !== 'player');
    if (kinds.length !== 2) return null;
    const plain = kinds.every((k) => Object.keys(k).length === 1 && k.types?.length === 1);
    return req('any', 1, 1, { filter: { ...(plain ? { types: kinds.flatMap((k) => k.types ?? []) } : { anyOf: kinds }), ...(another ? { other: true as const } : {}) } });
  }),
  map(seq(fixed, word('target'), lit('permanent or player')), ([n]) => (n.max === 1 ? { ...req('any', n.min, n.max), permanent: true as const } : null)),
  // "Target player who lost life this turn", "target opponent who has at least two more cards in hand than you do as you activate this ability" (CR 115.1).
  map(seq(word('target'), playerNoun, alt(map(seq(word('who', 'that'), lazy(() => targetWho)), ([, w]) => w), dealtByIt), opt(lit('as you activate this ability'))), ([, p, who, early]) =>
    req('player', 1, 1, { players: p, who, ...(early === undefined ? {} : { asAnnounced: true as const }) })),
  map(seq(word('target'), playerNoun, lit('chosen at random')), ([, p]) => req('player', 1, 1, { players: p, byChance: true as const })),
  map(seq(fixed, word('target'), playerNoun), ([n, , p]) => req('player', n.min, n.max, { players: p })),
  // Two zones, one target of either kind (CR 115.2).
  map(spellOrPermanent, ({ n, filter, or }) => req('object', n.min, n.max, { filter, or })),
  // "Up to three other target creatures from the battlefield and/or creature cards from graveyards": each of either kind (CR 115.2).
  map(seq(howMany, opt(word('another', 'other')), word('target'), fieldType, opt(lit('(from|on) the battlefield')), alt(lit('and / or'), word('or')), fieldType, word('card', 'cards'), alt(lit('(from|in) a graveyard'), lit('(from|in) graveyards'))), ([n, other, , a, , , b]) => {
    const more = other ? { other: true as const } : {};
    return req('object', n.min, n.max, { filter: { types: [a], ...more }, or: { types: [b], ...more, zone: 'graveyard' }, ...(n.upTo ? { upTo: n.upTo } : {}), ...(n.exactly ? { exactly: true as const } : {}) });
  }),
  // "Target permanent or suspended card" (CR 702.62b).
  map(seq(fixed, word('target'), filterPhrase, word('or'), ahead(word('suspended')), filterPhrase), ([n, , a, , , b]) =>
    (a.plural || b.plural || (a.f.zone ?? 'battlefield') !== 'battlefield' ? null : req('object', n.min, n.max, { filter: a.f, or: b.f }))),
  // "noncreature artifact or noncreature enchantment": the same words refused of both kinds.
  map(seq(fixed, word('target'), filterPhrase, word('or'), filterPhrase), ([n, , a, , b]) => {
    const { types: ta, not: na, ...ra } = a.f;
    const { types: tb, not: nb, ...rb } = b.f;
    return ta && tb && na && JSON.stringify(na) === JSON.stringify(nb) && JSON.stringify(ra) === JSON.stringify(rb)
      ? req('object', n.min, n.max, { filter: sortFilter({ ...a.f, types: [...ta, ...tb] }) }) : null;
  }),
  map(seq(fixed, word('target'), alt(spellOrAbility, stackKinds)), ([n, , f]) => req('object', n.min, n.max, { filter: f })),
  map(seq(fixed, word('target'), stackItem), ([n, , f]) => req('object', n.min, n.max, { filter: f })),
  map(seq(word('target'), filterPhrase, lit('chosen at random')), ([, f]) => (f.plural ? null : req('object', 1, 1, { filter: f.f, byChance: true as const }))),
  map(seq(word('target'), withExtreme), ([, f]) => (f.plural ? null : req('object', 1, 1, { filter: f.f }))),
  kindsOfTarget,
  map(seq(fixed, word('target'), filterPhrase, lit('that share a (card|permanent) type')), ([n, , f]) => req('object', n.min, n.max, { filter: f.f, share: 'cardType' as const })),
  map(seq(fixed, word('target'), filterPhrase, lit('that share a creature type from your graveyard')), ([n, , f]) =>
    (f.f.zone !== undefined && f.f.zone !== 'graveyard' ? null : req('object', n.min, n.max, { filter: sortFilter({ ...f.f, controller: 'you', zone: 'graveyard' }), share: 'creatureType' as const }))),
  map(seq(fixed, word('target'), filterPhrase, lit('that share a creature type')), ([n, , f]) => req('object', n.min, n.max, { filter: f.f, share: 'creatureType' as const })),
  // "Move a +1/+1 counter from target creature onto another target creature with the same controller" (CR 109.4, 601.2c).
  // "Target creature that player or that permanent's controller controls": of the one target before it (CR 115.4, 601.2c).
  map(seq(fixed, word('target'), filterPhrase, lit("that player or that permanent's controller controls")), ([n, , f]) => (f.f.controller !== undefined ? null : req('object', n.min, n.max, { filter: f.f, share: 'controller' as const, shareWithPrevious: true as const, theirs: true as const }))),
  map(seq(word('another'), word('target'), filterPhrase, lit('with the same controller')), ([, , f]) => (f.f.controller !== undefined ? null : req('object', 1, 1, { filter: { ...f.f, other: true }, share: 'controller' as const, shareWithPrevious: true as const }))),
  map(seq(fixed, word('target'), filterPhrase, lit('that shares a card type with it')), ([n, , f]) => req('object', n.min, n.max, { filter: f.f, share: 'cardType' as const, shareWithPrevious: true as const })),
  map(seq(howMany, opt(word('another', 'other')), word('target'), filterPhrase),
    ([n, other, , f]) => req('object', n.min, n.max, { filter: other ? sortFilter({ ...f.f, other: true }) : f.f, ...(n.upTo ? { upTo: n.upTo } : {}), ...(n.exactly ? { exactly: true as const } : {}) })),
  map(seq(fixed, word('target'), word('another', 'other'), filterPhrase),
    ([n, , , f]) => req('object', n.min, n.max, { filter: sortFilter({ ...f.f, other: true }) })),
  // "a second target permanent", "a third target creature": one more, different from those before it (CR 115.3).
  map(seq(word('a'), word('second', 'third'), word('target'), filterPhrase), ([, , , f]) => req('object', 1, 1, { filter: sortFilter({ ...f.f, other: true }) })),
  // "each of up to three targets", "up to X targets": anything damage can be dealt to (CR 115.4).
  map(seq(howMany, word('targets')), ([n]) => (n.max < 2 ? null : req('any', n.min, n.max, { ...(n.upTo ? { upTo: n.upTo } : {}), ...(n.exactly ? { exactly: true as const } : {}) }))),
  // "up to two other targets": anything, but none of the targets named before it (compile.ts marks it apart, CR 115.3).
  map(seq(fixed, word('other'), word('targets', 'target')), ([n]) => req('any', n.min, n.max, { filter: { other: true } })),
  // "another target", "a third target", said of damage: the same, one of them.
  map(alt(lit('another target'), seq(word('a'), word('second', 'third'), word('target'))), () => req('any', 1, 1, { filter: { other: true } })),
);
/** The requirement of one "target ..." phrase, with its index left at 0 (compile.ts numbers them). */
/** One of the kinds in such a list. */
const damagedKind: P<ObjectFilter | 'player'> = alt<P<ObjectFilter | 'player'>[]>(
  map(word('player'), () => 'player' as const),
  map(word('planeswalker'), (): ObjectFilter => ({ types: ['planeswalker'] })),
  map(lit('creature token'), (): ObjectFilter => ({ types: ['creature'], token: true })),
  map(seq(subtype, word('creature')), ([s]): ObjectFilter => ({ types: ['creature'], subtypes: [s.subtype] })),
  map(word('creature'), (): ObjectFilter => ({ types: ['creature'] })),
);
export const targetReq: P<TargetReq> = remembered((t, i, c) => {
  // "any number of target creature cards with total power 10 or less from your graveyard": a limit on them all together (together.ts).
  const limited = withTogether(targetKinds, t, i, c);
  // "Exile up to three target cards from a single graveyard" (CR 404.2): where they are, and that it is one player's.
  if (limited?.limit.equal?.stat === 'graveyard') {
    if (limited.v.what !== 'object' || limited.v.max < 2 || limited.v.or || !limited.v.filter || limited.v.filter.zone !== undefined || limited.v.filter.controller !== undefined || !isCards(t[limited.i - 5])) return null;
    return { v: { ...limited.v, ...limited.limit, filter: sortFilter({ ...limited.v.filter, zone: 'graveyard' }), text: phraseText(t, i, limited.i) }, i: limited.i };
  }
  if (limited && limited.v.what === 'object' && limited.v.max > 1 && !(limited.v.upTo && !limited.limit.atMost && !limited.limit.apartBy)) return { v: { ...limited.v, ...limited.limit, text: phraseText(t, i, limited.i) }, i: limited.i };
  const r = targetKinds(t, i, c);
  if (!r) return null;
  // "Two target cards from an opponent's graveyard": both from that one's.
  const theirs = r.v.what === 'object' && r.v.max > 1 && r.v.filter?.zone === 'graveyard' && r.v.filter.controller === 'opponent' && !r.v.upTo && lit("an opponent's graveyard")(t, r.i - 3, c)?.i === r.i;
  // "Of their choice", "of defending player's choice": who chooses it (TargetReq.chosenBy); settleCounterMoves.ts keeps it to abilities that know that player.
  const others = r.v.max === 1 && r.v.chosenBy === undefined ? opponentsChoice(t, r.i, c) : null;
  if (others) {
    const { players, more } = others.v;
    if (r.v.what === 'player' || (more && (r.v.what !== 'object' || r.v.or || !r.v.filter || r.v.filter.controller !== undefined))) return null;
    return { v: { ...r.v, ...(more ? { filter: sortFilter({ ...r.v.filter, ...more }) } : {}), ...(players === 'theirs' ? { ofPicker: true as const } : {}), chosenBy: 'anOpponent', text: phraseText(t, i, others.i) }, i: others.i };
  }
  const picks = r.v.max === 1 && r.v.what !== 'player' ? whoseChoice(t, r.i, c) : null;
  if (picks) return { v: { ...r.v, chosenBy: picks.v, text: phraseText(t, i, picks.i) }, i: picks.i };
  return { v: { ...r.v, ...(theirs ? { equal: { stat: 'graveyard' as const } } : {}), text: phraseText(t, i, r.i) }, i: r.i };
});
/** "Target creature of an opponent's choice (they control)", "... of an opponent's choice from your graveyard" (aims.ts). */
const opponentsChoice: P<{ players: 'theirs' | 'any'; more?: ObjectFilter }> = map(seq(lit("of an opponent's choice"), opt(alt<P<{ players: 'theirs' | 'any'; more?: ObjectFilter }>[]>(
  map(lit('they control'), () => ({ players: 'theirs' as const, more: { controller: 'opponent' as const } })),
  map(lit("you don't control"), () => ({ players: 'any' as const, more: { controller: 'opponent' as const } })),
  map(lit('from your graveyard'), () => ({ players: 'any' as const, more: { controller: 'you' as const, zone: 'graveyard' as const } })),
))), ([, more]) => more ?? { players: 'any' as const });
const whoseChoice: P<'thatPlayer' | 'defendingPlayer'> = alt(
  map(alt(lit('of their choice'), lit("of that player's choice")), () => 'thatPlayer' as const),
  map(lit("of defending player's choice"), () => 'defendingPlayer' as const));
const isCards = (tk: Token | undefined): boolean => tk?.k === 'word' && tk.w === 'cards';

export function phraseText(t: readonly Token[], from: number, to: number): string {
  return t.slice(from, to).map((tk) => (tk.k === 'word' ? (tk.raw === 'X' || /[A-Z]/.test(tk.raw.slice(1)) || (/^[A-Z]/.test(tk.raw) && !RULES_WORDS.has(tk.w)) ? tk.raw : tk.w) : tk.k === 'num' ? String(tk.n) : tk.k === 'self' ? '~' : tk.k === 'punct' ? tk.p : tk.k === 'pt' ? tk.p + '/' + tk.t : tk.k === 'sym' ? '{' + tk.s + '}' : '')).join(' ').replace(/ ,/g, ',').replace(/ \/ /g, '/');
}

export const target: P<Ref> = map(targetReq, (r) => ({ t: 'target' as const, i: 0, req: r }));

export type Aimed = Extract<Ref, { t: 'target' }>;
/** The same target said again. */
export const sameAim = (r: Aimed): Ref => ({ ...r, i: SAME_AIM });
/** "target creature": one object, no more and no fewer. */
export const oneTarget: P<Aimed> = map(lazy(() => target), (r) => (r.t === 'target' && r.req.what === 'object' && r.req.max === 1 && r.req.min === 1 ? r : null));

/** "it", "that creature", "them": what the trigger or the previous instruction was about. */
/**
 * "Choose any number of target creatures. Each of those creatures gains persist": every one of them. Not where the
 * sentence goes on about each by itself ("deals damage equal to its power", "to the other"), which "it" for all of them cannot say.
 */
const NEXT_UNTAP = lit("(its|their) (controller's|controllers') next untap (step|steps)");
const BY_ITSELF = new Set(['its', 'their', 'it', 'other', 'another', 'with', 'that']);
const saidOfAll: P<true> = (t, i, c) => {
  // "Each of them fights target creature": one fight for each (CR 701.14a), and the instruction is of one creature.
  const verb = t[i];
  if (verb?.k === 'word' && (verb.w === 'fights' || verb.w === 'fight')) return null;
  for (let k = i; k < t.length; k++) {
    const tk = t[k];
    if (tk?.k === 'punct' && tk.p === '.') break;
    if ((tk?.k === 'pt' && /x/i.test(tk.p + tk.t)) || (tk?.k === 'word' && BY_ITSELF.has(tk.w) && !NEXT_UNTAP(t, k, c))) return null;
  }
  return { v: true, i };
};
const eachOfThose = seq(lit('each of'), alt(word('them'), seq(word('those'), word('creatures', 'permanents', 'tokens'))), saidOfAll);
export const itRef: P<Ref> = alt<P<Ref>[]>(
  // "that creature": the noun is noted, and settleThat.ts decides which earlier thing it means.
  thatRef('creature', 'permanent', 'card', 'token', 'spell', 'land', 'artifact', 'enchantment'),
  // "that Knight": the thing spoken of, by its subtype.
  map(seq(word('that'), subtype), (): Ref => ({ t: 'it', noun: 'permanent' })),
  // "Choose any number of target creatures. Destroy the chosen creatures."
  map(seq(lit('the chosen'), word('creatures', 'permanents')), ([, w]) => ({ t: 'it' as const, noun: w === 'creatures' ? 'creature' as const : 'permanent' as const })),
  map(alt(
    word('it', 'itself', 'them'),
    seq(word('that', 'those'), word('creatures', 'permanents', 'cards', 'tokens', 'player')),
    eachOfThose,
    // The ones just created (compile.ts keeps "it" to what there is).
    lit('the tokens'),
  ), () => ({ t: 'it' as const })),
);

/** "target artifact and target enchantment", "target artifact, target creature, target enchantment, and target land". */
export const severalTargets: P<Ref> = map(seq(target, many(map(seq(alt(seq(punct(','), opt(word('and'))), word('and')), target), ([, r]) => r))), ([a, more]): Ref | null => {
  const of = [a, ...more];
  return more.length > 0 && of.every((r) => r.t === 'target' && r.req.what === 'object') ? { t: 'several', of } : null;
});

/** "Each other creature that player controls", "other creatures its controller controls", said of a permanent just spoken of: other than that one, and of who controls or last controlled it (CR 608.2c, 608.2h). */
const othersOfIts: P<Ref> = map(
  seq(opt(word('each', 'all')), word('other'), filterPhrase, opt(alt(lit('that player controls'), lit('its controller controls'), lit('they control')))),
  ([, , f, said]): Ref | null => {
    const { controller, zone, ...rest } = f.f;
    return (zone ?? 'battlefield') !== 'battlefield' || rest.notRef || (said === undefined) === (controller === undefined) || (controller !== undefined && controller !== 'thatPlayer' && controller !== 'controllerOfIt') ? null
      : { t: 'each', filter: sortFilter({ ...rest, controller: 'controllerOfIt', notRef: { t: 'it' } }) };
  });

/** "Auras", "white Auras you own", "Equipment", "permanents" before "attached to ...". */
const attachments: P<ObjectFilter> = map(filterPhrase, ({ f: { zone, ...f }, plural }) => ((plural || f.subtypes?.join() === 'Equipment') && (zone === undefined || zone === 'battlefield') && f.attached === undefined ? f : null));
/** "Target creature and all Auras attached to it", "any number of target creatures and all Auras attached to them", "all Auras attached to target permanent you own" (CR 301.5, 303.4): found as the instruction is carried out. */
export const withAttached: P<Ref> = alt<P<Ref>[]>(
  map(seq(target, word('and'), word('all', 'each'), attachments, opt(alt(lit('attached to (it|them)'), lit('attached to that (creature|permanent)')))), ([what, , , { attachedTo, ...filter }, said]): Ref | null =>
    (what.t !== 'target' || what.req.what !== 'object' || (said === undefined ? attachedTo !== 'it' && attachedTo !== 'that' : attachedTo !== undefined) ? null : { t: 'several', of: [what, { t: 'each', filter, on: { ...what, i: SAID_BEFORE } }] })),
  // "Enchanted creature and all Auras attached to it": the one this is on goes with all that is on it, at one moment (CR 303.4).
  map(seq(enchantedRef('creature', 'permanent'), word('and'), word('all'), attachments, opt(alt(lit('attached to it'), lit('attached to that creature')))), ([what, , , { attachedTo, ...filter }, said]): Ref | null =>
    ((said === undefined ? attachedTo !== 'it' && attachedTo !== 'that' : attachedTo !== undefined) ? null : { t: 'several', of: [what, { t: 'each', filter, on: what }] })),
  // "All creatures and all permanents attached to creatures", "all blocking creatures and all blocked creatures": each once, at one moment.
  map(seq(word('all'), filterPhrase, word('and'), word('all'), filterPhrase), ([, a, , , b]): Ref | null =>
    (!a.plural || !b.plural || [a, b].some((x) => (x.f.zone ?? 'battlefield') !== 'battlefield' || x.f.controller !== undefined) ? null : { t: 'several', of: [{ t: 'each', filter: a.f }, { t: 'each', filter: b.f }] })),
  map(seq(word('all'), attachments, lit('attached to'), target), ([, filter, , what]): Ref | null => (what.t !== 'target' || what.req.what !== 'object' || filter.attachedTo !== undefined ? null : { t: 'each', filter, on: what })),
);

/** "creatures target player controls", "each creature target opponent controls". */
const theyControl: P<Ref> = map(
  seq(opt(word('each', 'all')), filterPhrase, alt(map(lit('target player controls'), () => 'any' as const), map(lit('target opponent controls'), () => 'opponent' as const), map(lit('target player owns'), () => 'owner' as const))),
  ([, f, whose]): Ref | null => { const players = whose === 'owner' ? 'any' as const : whose; return (f.f.controller !== undefined || (f.f.zone ?? 'battlefield') !== 'battlefield' ? null
    : { t: 'each', filter: f.f, of: { t: 'target', i: 0, req: { what: 'player', players, min: 1, max: 1, text: players === 'any' ? 'target player' : 'target opponent' } }, ...(whose === 'owner' ? { owned: true as const } : {}) }); });

const allOrEachOther: P<boolean> = alt(map(lit('all other'), () => true), map(lit('each other'), () => false));
/** "all other creatures that share a color with it" (CR 105.2): with what is spoken of, and not that one. */
const othersOfItsColor: P<Ref> = map(seq(allOrEachOther, filterPhrase, lit('that (share|shares) a color with it')), ([all, f]): Ref | null =>
  (f.plural !== all || (f.f.zone ?? 'battlefield') !== 'battlefield' || f.f.trait || f.f.notRef || f.f.other ? null : { t: 'each', filter: sortFilter({ ...f.f, notRef: { t: 'it' }, trait: { colorOfIt: true } }) }));

/** "all lands its controller controls": of the player whose the thing spoken of is, or last was (CR 608.2h). */
const itsControllers: P<Ref> = map(seq(word('each', 'all'), filterPhrase, lit('its controller controls')), ([how, f]): Ref | null =>
  (f.plural !== (how === 'all') || f.f.controller !== undefined || (f.f.zone ?? 'battlefield') !== 'battlefield' || f.f.other ? null : { t: 'each', filter: sortFilter({ ...f.f, controller: 'controllerOfIt' }) }));

/** "each creature you control", "all other Soldiers", "creatures you control" (as a subject). */
/** "each creature that had a +1/+1 counter put on it this way", "each artifact that became a creature this way". */
const eachThisWay: P<Ref> = map(seq(word('each'), filterPhrase, alt<P<{ of: 'gotCounter'; counter: string } | { of: 'becameCreature' }>[]>(
  map(seq(lit('that had a'), lazy(() => counterKind), lit('counter put on it this way')), ([, counter]) => ({ of: 'gotCounter' as const, counter })),
  map(lit('that became a creature this way'), () => ({ of: 'becameCreature' as const })),
)), ([, f, of]): Ref | null => {
  const { zone, controller, ...only } = f.f;
  return f.plural || (zone !== undefined && zone !== 'battlefield') || controller !== undefined ? null : { t: 'result', ...of, only };
});
export const eachRef: P<Ref> = alt<P<Ref>[]>(
  eachThisWay,
  // "Each creature that player or that permanent's controller controls" (text/settleCopies.ts keeps it to after damage to one target).
  map(seq(opt(word('each', 'all')), filterPhrase, lit("that player or that permanent's controller controls")), ([each, f]) => ((each === undefined && !f.plural) || f.f.controller !== undefined || (f.f.zone ?? 'battlefield') !== 'battlefield' ? null
    : { t: 'each' as const, filter: f.f, of: { t: 'player' as const, p: 'thatOrController' as const } })),
  map(seq(word('each', 'all'), filterPhrase), ([, f]) => ({ t: 'each' as const, filter: f.f })),
);

/** "each creature target player controls", "creatures target opponent controls": the player is the target (CR 115.1). */
const eachOfTarget: P<Ref> = map(seq(opt(word('each', 'all')), filterPhrase, word('target'), word('player', 'opponent'), word('controls')), ([each, f, , who]) =>
  ((each === undefined && !f.plural) || f.f.controller !== undefined || (f.f.zone ?? 'battlefield') !== 'battlefield' ? null
    : { t: 'each' as const, filter: f.f, of: { t: 'target' as const, i: 0, req: { what: 'player' as const, players: who === 'opponent' ? 'opponent' as const : 'any' as const, min: 1, max: 1, text: 'target ' + who } } }));

/** "all permanents except for artifacts and lands". */
const eachExcept: P<Ref> = map(seq(word('each', 'all'), filterPhrase, lit('except for'), filterPhrase), ([, f, , not]) => {
  const { types, ...rest } = not.f;
  return f.f.not === undefined && types !== undefined && Object.keys(rest).length === 0 ? { t: 'each' as const, filter: sortFilter({ ...f.f, not: { types } }) } : null;
});

/** "Auras, Equipment, and modified creatures you control": a list of kinds with their own words each; whose they are is said once, at the end. */
const eachOfKinds: P<Ref> = map(seq(filterPhrase, many(map(seq(punct(','), not(word('and')), filterPhrase), ([, , f]) => f), undefined), punct(','), word('and'), filterPhrase), ([a, more, , , z]) => {
  const before = [a, ...more];
  // ("Equipment" is its own plural.)
  if (!z.plural || z.f.zone !== undefined || before.some((x) => (!x.plural && !(x.f.subtypes ?? []).includes('Equipment')) || x.f.controller !== undefined || x.f.zone !== undefined)) return null;
  const { controller, ...last } = z.f;
  return { t: 'each' as const, filter: sortFilter({ anyOf: [...before.map((x) => x.f), last], ...(controller ? { controller } : {}) }) };
});

const bareEach: P<Ref> = map(filterPhrase, (f) => (f.plural ? { t: 'each' as const, filter: f.f } : null));

/**
 * "creatures other than target creature": every one but the target (ObjectFilter notRef). The
 * target is one of the ability's targets like any other (CR 115.1); compile.ts numbers it.
 */
const othersThanTarget: P<Ref> = map(seq(opt(word('each', 'all')), filterPhrase, lit('other than'), target), ([, f, , not]) =>
  (f.plural ? { t: 'each' as const, filter: sortFilter({ ...f.f, notRef: not }) } : null));
/** "creatures other than ~ and the chosen creature", said once it is chosen: neither of the two. */
const othersThanBoth: P<Ref> = map(seq(opt(word('each', 'all')), filterPhrase, lit('and the chosen creature')), ([, f]) =>
  (f.f.other ? { t: 'each' as const, filter: sortFilter({ ...f.f, other: true, notRef: { t: 'it' } }) } : null));

/** "one of them", "one of those cards": the controller picks which as the instruction runs (CR 608.2d). */
const oneOfThem: P<Ref> = alt<P<Ref>[]>(
  // "An artifact or creature card from among those cards" (settleMore.ts: of the cards of the event).
  map(seq(word('a', 'an'), filterPhrase, lit('from among those cards')), ([, f]) => (f.plural || f.f.controller !== undefined || (f.f.zone !== undefined && f.f.zone !== 'battlefield') ? null
    : { t: 'oneOf' as const, of: { t: 'it' as const }, only: (({ zone: _z, ...rest }) => rest)(f.f) })),
  map(seq(lit('one of'), alt(word('them'), seq(word('those'), word('cards', 'creatures', 'permanents', 'lands')))), () => ({ t: 'oneOf' as const, of: { t: 'it' as const } })),
);

/** Any reference to objects an instruction can act on. */
/** "The chosen creature", "the chosen cards" after "choose target ..." in the same text (ParseCtx.aimed). */
const theChosen: P<Ref> = (t, i, c) => {
  const said = c.aimed as { ref: Ref; many: boolean } | undefined;
  if (!said) return null;
  const r = lit(said.many ? 'the chosen (cards|creatures|permanents|artifacts|enchantments|lands)' : 'the chosen (card|creature|permanent|artifact|enchantment|land)')(t, i, c);
  return r && said.ref.t === 'target' ? { v: { ...said.ref, i: SAME_AIM }, i: r.i } : null;
};
/** "That card" right after "choose target card in your graveyard". */
export const aimedCard: P<Ref> = (t, i, c) => {
  const said = c.aimed as { ref: Ref; many: boolean } | undefined;
  const r = said && !said.many ? lit('that card')(t, i, c) : null;
  return said && r && said.ref.t === 'target' ? { v: { ...said.ref, i: SAME_AIM }, i: r.i } : null;
};

/** "That permanent or player", "that creature" with cards turned up since "choose any target": what was chosen, never the card (grammar/aside.ts). */
export const aimedThere: P<Ref> = (t, i, c) => {
  const said = c.aimed as { ref: Ref; many: boolean } | undefined;
  if (!said || said.many || said.ref.t !== 'target') return null;
  const words = said.ref.req.what === 'any' ? lit('that permanent or player') : said.ref.req.text === 'target creature' ? lit('that creature') : null;
  const r = words?.(t, i, c);
  return r ? { v: { ...said.ref, i: SAME_AIM }, i: r.i } : null;
};

/** "~ and up to one other target creature you control", "~ and that creature each": both, acted on at once (CR 608.2c). */
const selfAndAnother: P<Ref> = map(seq(lit('~ and'), alt(target, itRef), opt(word('each'))), ([, other]): Ref | null =>
  (other.t === 'target' && other.req.what !== 'object' ? null : { t: 'several', of: [{ t: 'self' }, other] }));

/** "~ and Drakes you control each get +1/+1": it and every one of those, ~ itself once (CR 608.2c). */
const selfAndGroup: P<Ref> = map(seq(lit('~ and'), opt(alt(lit('all other'), word('other', 'all'))), filterPhrase, opt(word('each'))), ([, all, f]): Ref | null =>
  ((!f.plural && all === undefined) || f.f.controller !== 'you' || (f.f.zone ?? 'battlefield') !== 'battlefield' ? null : { t: 'several', of: [{ t: 'self' }, { t: 'each', filter: sortFilter({ ...f.f, other: true }) }] }));

/** "It and Zombies you control": what was spoken of and every one of those, the same one once. */
const itAndGroup: P<Ref> = map(seq(lit('it and'), opt(alt(lit('all other'), word('other', 'all'))), filterPhrase, opt(word('each'))), ([, , f]): Ref | null =>
  (!f.plural || f.f.controller !== 'you' || (f.f.zone ?? 'battlefield') !== 'battlefield' || f.f.notRef ? null : { t: 'several', of: [{ t: 'it' }, { t: 'each', filter: sortFilter({ ...f.f, notRef: { t: 'it' } }) }] }));

/** "All other creatures", "each other nonland permanent", "all other creatures its controller controls": theirs, only those. */
const allOther: P<{ f: ObjectFilter; theirs: boolean }> = map(seq(alt(lit('all other'), lit('each other')), filterPhrase, opt(alt(lit('its controller controls'), lit('that player controls'))), opt(alt(lit('with the same name as that (creature|permanent|artifact|enchantment|land)'), lit('with the same name as it')))), ([how, f, after, named]) => {
  // "That player controls" may be read as part of the description.
  const theirs = after !== undefined || f.f.controller === 'thatPlayer';
  return f.plural !== (how === 'all other') || (f.f.zone ?? 'battlefield') !== 'battlefield' || f.f.other || f.f.notRef || (after !== undefined && f.f.controller !== undefined) || (named === undefined) === (f.f.sharesNameWith?.t !== 'it') ? null : { f: f.f, theirs };
});
/** "target creature and all other creatures with the same name as that creature" (CR 201.2); "target nonland permanent not named ~ and ...". */
const targetAlike: P<Ref> = map(seq(target, opt(lit('not named ~')), word('and'), allOther), ([r, besides, , { f, theirs }]): Ref | null => {
  const { sharesNameWith: _of, controller, ...rest } = f;
  const alike = controller === undefined || controller === 'thatPlayer' ? rest : { ...rest, controller };
  if (r.t !== 'target' || r.req.what !== 'object' || r.req.max !== 1 || (r.req.filter?.zone ?? 'battlefield') !== 'battlefield') return null;
  const filter = besides === undefined ? r.req.filter : addNot(r.req.filter ?? {}, { sameNameAsSource: true });
  if (!filter) return null;
  const req = besides === undefined ? r.req : { ...r.req, filter, text: r.req.text + ' not named ~' };
  return { ...r, req, alike, ...(theirs ? { theirs: true as const } : {}) };
});
/** "Target nonland permanent and each other nonland permanent with the same mana value as that permanent" (CR 202.3). */
const targetValued: P<Ref> = map(seq(target, word('and'), alt(lit('all other'), lit('each other')), filterPhrase, lit('with the same mana value as that (creature|permanent|artifact|enchantment)')), ([r, , how, f]): Ref | null =>
  (r.t !== 'target' || r.req.what !== 'object' || r.req.max !== 1 || (r.req.filter?.zone ?? 'battlefield') !== 'battlefield' || (f.f.zone ?? 'battlefield') !== 'battlefield' || f.f.other || f.plural !== (how === 'all other') ? null : { ...r, alike: f.f, share: 'manaValue' }));
/** "Target creature card and all other cards with the same name as that card from your graveyard". */
const cardAlike: P<Ref> = map(seq(word('target'), opt(word('creature', 'artifact', 'enchantment', 'land')), lit('card and all other cards with the same name as that card from your graveyard')), ([, kind]): Ref =>
  ({ t: 'target', i: 0, req: { what: 'object', filter: { ...(kind ? { types: [kind as CardType] } : {}), controller: 'you', zone: 'graveyard' }, min: 1, max: 1, text: 'target ' + (kind ? kind + ' ' : '') + 'card from your graveyard' }, alike: { controller: 'you', zone: 'graveyard' } }));

/** "target creature and each other creature that shares a color with it" (CR 105.2). */
const targetColored: P<Ref> = map(seq(target, lit('and each other'), filterPhrase, lit('that shares a color with it')), ([r, , f]): Ref | null =>
  (r.t !== 'target' || r.req.what !== 'object' || r.req.max !== 1 || r.req.min !== 1 || (r.req.filter?.zone ?? 'battlefield') !== 'battlefield' || (f.f.zone ?? 'battlefield') !== 'battlefield' || f.f.other || f.plural ? null : { ...r, alike: f.f, share: 'color' }));

/**
 * "Enchanted creature and other creatures that share a creature type with it", "it and other creatures you control that
 * share a creature type with it each", "that creature and each other creature ...": the one and its kin (CR 205.3m), all at once.
 */
const oneAndItsKin: P<Ref> = map(seq(alt(enchantedRef('creature'), map(lit('equipped creature'), (): Ref => ({ t: 'equipped' })), itRef), word('and'), alt(lit('each other'), lit('all other'), word('other')), filterPhrase, opt(word('each'))), ([one, , how, f]): Ref | null => {
  const { sharesTypeWith: of, ...kin } = f.f;
  return of?.t !== 'it' || f.f.cardTypes || (kin.zone ?? 'battlefield') !== 'battlefield' || kin.other || kin.notRef || f.plural !== (how !== 'each other') ? null
    : { t: 'several', of: [one, { t: 'each', filter: sortFilter({ ...kin, sharesTypeWith: one, notRef: one }) }] };
});

/** What an instruction acts on. */
/** "that creature and ~": both at once (CR 608.2c). */
const itAndSelf: P<Ref> = map(seq(thatRef('creature', 'permanent', 'artifact', 'land'), lit('and ~'), ahead(alt(punct('.', ','), end))), ([it]): Ref => ({ t: 'several', of: [it, { t: 'self' }] }));
export const objectRef: P<Ref> = (t, i, c) => itAndSelf(t, i, c) ?? selfAndAnother(t, i, c) ?? selfAndGroup(t, i, c) ?? oneAndItsKin(t, i, c) ?? itAndGroup(t, i, c) ?? oneRef(t, i, c);
/** "The top creature card of your graveyard" (CR 404.3): of that kind, the one nearest the top. */
const topOfYard: P<Ref> = map(seq(lit('the top'), filterPhrase, lit('of'), alt(map(lit('your graveyard'), () => 'you' as const), map(lit("defending player's graveyard"), () => 'defendingPlayer' as const))), ([, f, , whose]): Ref | null =>
  (f.plural || (f.f.zone !== undefined && f.f.zone !== 'graveyard') || f.f.controller !== undefined || Object.keys(f.f).length === 0 ? null
    : { t: 'each', filter: sortFilter({ ...f.f, zone: 'graveyard', controller: whose, trait: { ...f.f.trait, topmost: { ...f.f, zone: 'graveyard' } } }) }));

/** The same where "~ and target creature" are two things said apart ("exchange control of ~ and target creature"). */
export const oneRef: P<Ref> = remembered(alt<P<Ref>[]>(
  theChosen,
  map(lit('~'), () => ({ t: 'self' as const })),
  enchantedRef('creature', 'permanent', 'land', 'artifact', 'planeswalker'),
  map(lit('equipped creature'), () => ({ t: 'equipped' as const })),
  targetAlike,
  targetColored,
  targetValued,
  cardAlike,
  target,
  // "each of up to three target creatures": every one of the targets (CR 115.1).
  map(seq(lit('each of'), target), ([, r]) => r),
  othersThanBoth,
  othersThanTarget,
  eachOfTarget,
  oneOfThem,
  lazy(() => votedRef),
  map(alt(lit('each creature that convoked this spell'), lit('each creature that convoked ~'), lit('each creature that convoked it')), () => ({ t: 'convoked' as const })),
  eachExcept,
  itsControllers,
  othersOfItsColor,
  theyControl,
  othersOfIts,
  eachRef,
  itRef,
  topOfYard,
  // "the exiled card", "the chosen creature" (linked.ts, CR 607.2).
  linkedRef,
  eachOfKinds,
  bareEach,
));

/** What "that ...'s controller" can name. */
const CONTROLLED = ['creature', 'permanent', 'artifact', 'land', 'enchantment', 'planeswalker', 'spell'] as const;
/** An object or a player that damage can be dealt to (CR 120.1). */
export const damageRecipient: P<Ref> = alt<P<Ref>[]>(
  // After "that player chooses target player who ..." (settleCounterMoves.ts keeps it there).
  map(lit('the second player'), () => ({ t: 'player' as const, p: 'targetPlayer' as const })),
  // "... to the player or planeswalker it's attacking": bound as the attack is declared (triggers.ts; settleMore.ts keeps it to one attacker).
  map(seq(lit('the player or planeswalker'), alt(lit("it's attacking"), lit('that creature is attacking'), lit('~ is attacking'))), (): Ref => ({ t: 'bound', name: 'attacked' })),
  // "Whenever a source deals damage to a permanent or player, ~ deals 2 damage to that permanent or player" (compile.ts keeps it to such an event).
  map(lit('that permanent or player'), (): Ref => ({ t: 'bound', name: 'dealtTo' })),
  // "Whenever a source an opponent controls deals damage to you, ~ deals 1 damage to that source's controller" (CR 608.2h).
  map(lit("that source's controller"), (): Ref => ({ t: 'player', p: 'controllerOfSource' })),
  targetAlike,
  targetColored,
  targetValued,
  cardAlike,
  target,
  enchantedRef('creature', 'permanent', 'land', 'artifact', 'planeswalker'),
  map(lit("enchanted (creature's|permanent's|land's|artifact's) controller"), (): Ref => ({ t: 'player', p: 'hostController' })),
  map(lit("enchanted (creature's|permanent's|land's|artifact's) owner"), (): Ref => ({ t: 'player', p: 'hostOwner' })),
  // "to each of up to two target creatures": every one of the targets gets the amount (CR 120.1).
  map(seq(lit('each of'), target), ([, r]) => r),
  map(lit('each opponent'), () => ({ t: 'player' as const, p: 'eachOpponent' as const })),
  // "each other opponent": every opponent but the player the event was about (compile.ts keeps it to events that name one).
  map(lit('each other opponent'), () => ({ t: 'player' as const, p: 'eachOtherOpponent' as const })),
  map(lit('each player'), () => ({ t: 'player' as const, p: 'eachPlayer' as const })),
  map(lit('defending player'), () => ({ t: 'player' as const, p: 'defendingPlayer' as const })),
  map(lit('the chosen (player|opponent)'), () => ({ t: 'player' as const, p: 'chosenPlayer' as const })),
  map(lit('its controller'), () => ({ t: 'player' as const, p: 'controllerOfIt' as const })),
  // The noun is kept until settleThat.ts has seen that "it" is such a thing.
  map(seq(word('that', 'the'), word(...CONTROLLED.map((n) => n + "'s")), word('controller')), ([, w]) => ({ t: 'player' as const, p: 'controllerOfIt' as const, noun: CONTROLLED.find((n) => w === n + "'s") ?? 'permanent' })),
  map(lit('you'), () => ({ t: 'player' as const, p: 'you' as const })),
  map(lit('that player'), () => ({ t: 'bound' as const, name: 'player' })),
  map(lit('~'), () => ({ t: 'self' as const })),
  theyControl,
  othersOfIts,
  eachRef,
  // "deals 1 damage to itself": the one that deals it, also when a trigger or an earlier instruction spoke of something else (CR 608.2h).
  map(word('itself'), () => ({ t: 'it' as const, itself: true as const })),
  itRef,
);
