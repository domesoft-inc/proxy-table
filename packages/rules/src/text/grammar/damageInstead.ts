// Damage in replacement and prevention effects (CR 614.1a, 614.9, 615): which source, dealt to whom,
// and what happens to it: "it deals triple that damage instead", "that much damage plus X, where X is
// ~'s power", "prevent all but 1 of that damage", "prevent that damage and remove a +1/+1 counter from
// it", "is dealt to ~ instead". Every wording is read whole or not at all.
import type { EventFilter, ObjectFilter, Quantity, ReplacementIR } from '../../ir.js';
import type { CardType } from '../../state.js';
import type { P } from './kit.js';
import { alt, lazy, lit, many, map, not, number, opt, punct, seq, tok, word } from './kit.js';
import { asLongAs } from './condition.js';
import { filterPhrase, sortFilter } from './filter.js';
import { counterKind } from './counterWords.js';
import { equalTo, whereX } from './quantity.js';
import { CARD_TYPES, colorWord, subtype } from './vocab.js';
import { staticAmount } from './staticMore.js';

type Rep = ReplacementIR;
const comma = opt(punct(','));
const typeWord: P<CardType> = tok((tk) => (tk.k === 'word' ? CARD_TYPES.find((t) => t === tk.w) ?? null : null));
/** "red", "artifact", "Giant": one thing said of a source. */
export const eachKind: P<ObjectFilter> = alt<P<ObjectFilter>[]>(map(colorWord, (c) => ({ colors: [c] })), map(typeWord, (t) => ({ types: [t] })), map(subtype, (s) => (s.plural ? null : { subtypes: [s.subtype] })));

/** "a source", "a red source you control", "another red source you control", "a red or artifact source you control". */
export const aSource: P<ObjectFilter> = map(
  seq(alt(map(word('another'), () => true), map(word('a', 'an'), () => false)), opt(seq(eachKind, many(map(seq(word('or'), eachKind), ([, k]) => k)))), word('source'), opt(alt(map(lit('you control'), () => 'you' as const), map(lit('an opponent controls'), () => 'opponent' as const))), opt(lit('of the chosen type'))),
  ([other, kinds, , controller, chosen]): ObjectFilter => ({ ...(kinds ? (kinds[1].length === 0 ? kinds[0] : { anyOf: [kinds[0], ...kinds[1]] }) : {}), ...(controller ? { controller } : {}), ...(other ? { other: true as const } : {}), ...(chosen ? { chosenType: true as const } : {}) }));

export type Recipient = Pick<EventFilter, 'chosenSide' | 'sideOf' | 'recipient' | 'player' | 'what' | 'theirSide' | 'orYou' | 'orThem' | 'toAttached'>;
/** "Equipped creature", "enchanted creature": what the source is attached to (CR 301.5, 303.4). */
const wearer: P<Recipient> = map(alt(lit('equipped creature'), lit('enchanted (creature|permanent|planeswalker)'), lit('the permanent ~ is attached to')), (): Recipient => ({ toAttached: true }));
/** One permanent by description, on the battlefield. */
const oneThing: P<ObjectFilter> = alt<P<ObjectFilter>[]>(
  map(seq(word('another'), filterPhrase), ([, f]) => (f.plural ? null : sortFilter({ ...f.f, other: true as const }))),
  map(seq(word('a', 'an'), filterPhrase), ([, f]) => (f.plural ? null : f.f)),
);
const there = (f: ObjectFilter): boolean => f.zone === undefined || f.zone === 'battlefield';
export const recipient: P<Recipient> = alt<P<Recipient>[]>(
  map(alt(lit('a permanent or player'), lit('a permanent or a player')), (): Recipient => ({})),
  map(lit('a player'), (): Recipient => ({ recipient: 'player' })),
  // (Whoever the Aura is on, CR 303.4m.)
  map(lit('enchanted player'), (): Recipient => ({ player: 'enchantedPlayer' })),
  map(lit('that player or a permanent that player controls'), (): Recipient => ({ sideOf: 'thatPlayer' })),
  map(alt(lit('an opponent or a permanent an opponent controls'), lit('an opponent or a permanent an opponent controlled'), lit('an opponent or permanent they control')), (): Recipient => ({ theirSide: true })),
  map(lit('an opponent'), (): Recipient => ({ player: 'eachOpponent' })),
  // "you or a permanent you control", "you or a Hero you control".
  map(seq(lit('you or'), oneThing), ([, f]) => (f.controller === 'you' && there(f) ? { what: f, orYou: true as const } : null)),
  map(word('you'), (): Recipient => ({ player: 'you' })),
  map(lit('a permanent'), (): Recipient => ({ recipient: 'permanent' })),
  map(lit('~'), (): Recipient => ({ what: 'self' })),
  wearer,
  map(oneThing, (f) => (there(f) ? { what: f } : null)),
);

const thatOne = alt(lit('that permanent or player'), lit('that player or permanent'), lit('that player'), lit('that permanent'), lit('that creature'), lit('that opponent'), word('you'), lit('~'));
export interface Changed { by: Quantity; times: number }
/** What an amount to add may be: worked out by triggers.ts as the damage would be dealt. */
const added = (q: Quantity): Changed | null => (staticAmount(q) || (typeof q === 'object' && 'stat' in q && q.of.t === 'self') ? { by: q, times: 1 } : null);
const how: P<Changed> = alt<P<Changed>[]>(
  map(seq(lit('that much damage plus x'), opt(seq(word('to'), thatOne)), whereX), ([, , q]) => added(q)),
  map(seq(lit('that much damage plus an amount of damage'), equalTo), ([, q]) => added(q)),
  map(seq(lit('that much damage plus'), number), ([, n]) => ({ by: n, times: 1 })),
  map(seq(lit('that much damage minus'), number), ([, n]) => ({ by: -n, times: 1 })),
  map(alt(lit('double that damage'), lit('twice that much damage')), () => ({ by: 0, times: 2 })),
  map(alt(lit('triple that damage'), lit('three times that much damage')), () => ({ by: 0, times: 3 })),
  map(seq(lit('half that damage'), comma, lit('rounded down'), comma), () => ({ by: 0, times: 0.5 })),
);
export const dealsInstead: P<Changed> = alt<P<Changed>[]>(
  map(seq(lit('it deals'), how, opt(seq(word('to'), thatOne)), word('instead')), ([, m]) => m),
  map(seq(lit('instead it deals'), how, opt(seq(word('to'), thatOne))), ([, m]) => m),
);
const combatOnly: P<boolean | undefined> = map(opt(word('combat', 'noncombat')), (w) => (w === undefined ? undefined : w === 'combat'));
const inCombat = (c: boolean | undefined): Pick<EventFilter, 'combat'> => (c === undefined ? {} : { combat: c });

const wouldDeal = seq(word('if'), alt<P<ObjectFilter | 'self'>[]>(map(lit('~'), () => 'self' as const), aSource, oneThing), lit('would deal'), combatOnly, word('damage'), opt(seq(word('to'), recipient)), comma);
/** "If a source would deal damage to another Dinosaur you control, prevent all but 1 of that damage" (CR 615.1). */
const allBut: P<Rep> = map(seq(wouldDeal, lit('prevent all but'), number, lit('of that damage')), ([[, source, , combat, , to], , n]): Rep =>
  ({ event: 'damage', match: { source, ...inCombat(combat), ...(to?.[1] ?? {}) }, apply: { k: 'prevent', n: 'all', but: n } }));

/** "If noncombat damage would be dealt to you", "If ~ would be dealt damage". */
const wouldBeDealt: P<EventFilter> = alt<P<EventFilter>[]>(
  map(seq(word('if'), combatOnly, lit('damage would be dealt to'), alt<P<Recipient>[]>(map(lit('~'), () => ({ what: 'self' as const })), map(word('you'), () => ({ player: 'you' as const })))), ([, c, , to]) => ({ ...inCombat(c), ...to })),
  map(seq(lit('if ~ would be dealt'), combatOnly, word('damage')), ([, c]) => ({ ...inCombat(c), what: 'self' as const })),
);
const itself = alt(word('it'), lit('~'));
const andThen = alt(word('and'), map(seq(punct('.')), () => 'then'), punct(','));
/** "... prevent that damage and remove a +1/+1 counter from it", "that many": the permanent itself has them (CR 615.5). */
const forCounters: P<Rep> = map(
  seq(wouldBeDealt, opt(seq(alt(lit('while it has'), lit('while ~ has')), word('a', 'an'), counterKind, lit('counter on it'))), comma, lit('prevent that damage'), andThen, word('remove'),
    alt(map(word('a', 'an'), () => 'one' as const), map(lit('that many'), () => 'thatMany' as const)), counterKind, word('counter', 'counters'), word('from'), itself, alt(map(seq(punct(','), lit('then give each player a rad counter for each'), counterKind, lit('counter removed this way')), ([, , same]) => same), map(not(seq(punct(','), word('and', 'then'))), () => false as const))),
  ([match, held, , , , , n, k, , , , rads]): Rep | null => (match.what !== 'self' || (held && held[2] !== k) || (rads !== false && rads !== k) ? null
    : { event: 'damage', match, apply: { k: 'prevent', n: 'all', takes: { kind: k, n, ...(rads !== false ? { rads: true as const } : {}) } }, ...(held ? { unless: { c: 'not', cond: { c: 'compare', a: { countersOn: { t: 'self' }, kind: k }, cmp: '>=', b: 1 } } } : {}) }));
const forLife: P<Rep> = map(seq(wouldBeDealt, comma, lit('prevent that damage'), andThen, lit('you gain life equal to the damage prevented this way')), ([match]): Rep =>
  ({ event: 'damage', match, apply: { k: 'prevent', n: 'all', gain: true } }));

/** "All damage that would be dealt to you (and other permanents you control) is dealt to ~ instead" (CR 614.9). */
const toItself: P<Rep> = map(seq(word('all'), lazy(() => combatOnly), lit('damage that would be dealt to you'), opt(lit('and other permanents you control')), opt(lazy(() => bySome)), lit('is dealt to ~ instead')), ([, c, , more, by]): Rep =>
  ({ event: 'damage', match: more === undefined ? { recipient: 'player', player: 'you', ...inCombat(c), ...(by ? { source: by } : {}) } : { ...inCombat(c), ...(by ? { source: by } : {}), what: { controller: 'you' }, orYou: true }, apply: { k: 'redirect', to: 'self' } }));

const many_: P<ObjectFilter> = map(filterPhrase, (f) => (f.plural && there(f.f) ? f.f : null));
const spells = (f: ObjectFilter): boolean => f.zone === 'stack' && Object.keys(f).every((k) => k === 'zone' || k === 'types' || k === 'colors' || k === 'anyOf' || k === 'controller');
const facing = (f: ObjectFilter): ObjectFilter => ({ types: ['creature'], ...f, inCombatWith: { t: 'self' } });
/** "By creatures", "by artifacts", "by unblocked creatures", "by instant and sorcery spells", "by creatures it's blocking". */
const bySome: P<ObjectFilter> = alt<P<ObjectFilter>[]>(
  map(alt(lit("by sources you don't control"), lit('by sources your opponents control')), () => ({ controller: 'opponent' as const })),
  map(alt(lit("by creatures it's blocking"), lit('by creatures ~ is blocking'), lit('by creatures blocked by ~')), () => facing({ attacking: true })),
  map(alt(lit('by creatures blocking it'), lit('by creatures blocking ~')), () => facing({ blocking: true })),
  // "By artifact sources", "by sources of the chosen color", "by sources with the chosen name" (CR 609.7, 607.2d).
  map(seq(word('by'), lazy(() => eachKind), word('sources')), ([, f]) => f),
  map(lit('by sources of the chosen color'), () => ({ chosenColor: true as const })),
  map(lit('by sources with the chosen name'), () => ({ chosenName: true as const })),
  map(seq(word('by'), filterPhrase), ([, f]) => (f.plural && (spells(f.f) || (there(f.f) && f.f.types?.length === 1)) ? f.f : null)),
);
const prevented = (match: EventFilter, combat: boolean | undefined): Rep => ({ event: 'damage', match: { ...inCombat(combat), ...match }, apply: { k: 'prevent', n: 'all' } });
/** "Prevent all noncombat damage that would be dealt to you and other permanents you control (by sources your opponents control)", "... dealt to and dealt by ~" (CR 615.1a). */
export const preventsAll: P<Rep[]> = alt<P<Rep[]>[]>(
  map(seq(lit('prevent all'), combatOnly, alt(lit('damage that would be dealt to and dealt by'), lit('damage that would be dealt to or dealt by')), alt<P<ObjectFilter | 'self'>[]>(map(lit('~'), () => 'self' as const), many_)), ([, c, , what]) =>
    [prevented({ what }, c), prevented({ source: what }, c)]),
  map(seq(lit('prevent all'), combatOnly, lit('damage that would be dealt to'), alt<P<Recipient>[]>(
    map(seq(lit('you and'), many_), ([, f]) => (f.controller === 'you' ? { what: f, orYou: true as const } : null)), map(word('you'), () => ({ player: 'you' as const })), map(lit('~'), () => ({ what: 'self' as const })), wearer, map(many_, (f) => ({ what: f }))),
  opt(bySome)),
  ([, c, , to, by]) => [prevented({ ...to, ...(by ? { source: by } : {}) }, c)]),
  map(seq(lit('prevent all'), combatOnly, lit('damage that would be dealt to and dealt by enchanted creature')), ([, c]) => [prevented({ toAttached: true }, c), prevented({ byAttached: true }, c)]),
  map(seq(lit('prevent all'), combatOnly, lit('damage that would be dealt by'), alt(lit('enchanted (creature|permanent)'), lit('equipped creature'))), ([, c]) => [prevented({ byAttached: true }, c)]),
  map(seq(lit('prevent all'), combatOnly, lit('damage that would be dealt by ~')), ([, c]) => [prevented({ source: 'self' }, c)]),
  // "As long as ~ has an ice counter on it, prevent all combat damage that would be dealt by ~."
  map(seq(lazy(() => asLongAs), comma, lazy(() => preventsAll)), ([cond, , reps]) => (reps.some((r) => r.unless) ? null : reps.map((r) => ({ ...r, unless: { c: 'not' as const, cond } })))),
  // "Prevent all damage that would be dealt by instant and sorcery spells".
  map(seq(lit('prevent all'), combatOnly, lit('damage that would be dealt'), bySome), ([, c, , by]) => [prevented({ source: by }, c)]),
);

/** "If a source would deal damage to you or a permanent you control, prevent half that damage, rounded up" (CR 615.1, 107.1a). */
const half: P<Rep> = map(seq(wouldDeal, lit('prevent half that damage'), comma, lit('rounded up')), ([[, source, , combat, , to]]): Rep =>
  ({ event: 'damage', match: { source, ...inCombat(combat), ...(to?.[1] ?? {}) }, apply: { k: 'prevent', n: 'all', half: true } }));
const someDeal = seq(word('if'), alt(aSource, oneThing, map(lit('an instant or sorcery source'), (): ObjectFilter => ({ anyOf: [{ types: ['instant'] }, { types: ['sorcery'] }] }))), lit('would deal'), number, word('or'), word('more', 'less'), combatOnly, word('damage'), word('to'), recipient, comma);
/** "If a source would deal 4 or more damage to a permanent or player, that source deals 3 damage to that permanent or player instead" (CR 614.1a). */
const byAmount: P<Rep> = alt<P<Rep>[]>(
  map(seq(someDeal, alt(word('it'), lit('that source')), word('deals'), number, lit('damage to'), thatOne, word('instead')), ([[, source, , n, , more, combat, , , to], , , m]): Rep | null =>
    (more !== 'more' || m > n ? null : { event: 'damage', match: { source, ...inCombat(combat), least: n, ...to }, apply: { k: 'change', by: m, times: 0 } })),
  map(seq(someDeal, lit('prevent that damage')), ([[, source, , n, , more, combat, , , to]]): Rep =>
    ({ event: 'damage', match: { source, ...inCombat(combat), [more === 'more' ? 'least' : 'most']: n, ...to }, apply: { k: 'prevent', n: 'all' } })),
);
/** "If a spell would deal damage to a permanent or player, prevent 1 damage that spell would deal to that permanent or player". */
const oneOfIt: P<Rep> = map(seq(wouldDeal, word('prevent'), number, lit('damage that'), word('spell', 'source'), lit('would deal to'), thatOne), ([[, source, , combat, , to], , n]): Rep =>
  ({ event: 'damage', match: { source, ...inCombat(combat), ...(to?.[1] ?? {}) }, apply: { k: 'prevent', n } }));

export const damageReplacements: P<Rep> = alt<P<Rep>[]>(half, byAmount, oneOfIt, allBut, forCounters, forLife, toItself);
