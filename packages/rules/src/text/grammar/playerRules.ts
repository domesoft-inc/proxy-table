// Rules about players and the "can't" rules that go with them (CR 101.2, 613.11, 614.17): "players
// can't gain life", "your opponents can't cast more than one spell each turn", "you can't lose the
// game", "~ can't be sacrificed", "spells can't be countered"; cost changes that count something
// (CR 601.2f): "~ costs {1} less to cast for each ...", "the first spell you cast each turn costs
// ..."; and, as instructions of a resolving effect, the same for a while (CR 611.2) and "wins the
// game" / "loses the game" (CR 104.2b, 104.3e).
//
// Every reading here is whole or not at all: a sentence with words left over stays unread.
import { tapsThisTurn } from './manaMade.js';
import type { CostSymbol } from '@proxytable/shared';
import { namedSuffix } from './named.js';
import type { Comparison, ConditionIR, Duration, ObjectFilter, PlayerRef, PlayerRuleIR, Quantity, RuleModIR, StaticIR, StepIR } from '../../ir.js';
import { keywordAbility } from '../../ir.js';
import type { ZoneName } from '../../state.js';
import type { Token } from '../lexer.js';
import type { P } from './kit.js';
import { alt, lazy, lit, longest, many, map, number, opt, punct, remembered, self, seq, tok, word } from './kit.js';
import { colorWord } from './vocab.js';
import { asLongAs, condition, whileFirst } from './condition.js';
import { manaRun } from './cost.js';
import { counterKind, forEachCounter } from './counterWords.js';
import { duration } from './duration.js';
import { filterPhrase, sortFilter } from './filter.js';
import { player } from './player.js';
import { forEach, whereLetter } from './quantity.js';
import { affected } from './static.js';

type Rule<K extends RuleModIR['k']> = Extract<RuleModIR, { k: K }>;
type Group = 'you' | 'eachOpponent' | 'eachPlayer';
/** What a static ability of this file reads as; zone 'stack' for a spell's "as long as ~ is on the stack". */
export interface PlayerRuleRead { mods: StaticIR[]; cond?: ConditionIR; zone?: ZoneName }

const rule = (r: RuleModIR): StaticIR => ({ rule: r });
const CANT = alt(word("can't"), lit('may not'), lit('can not'));

/** The players a rule is about, as a static ability names them. */
const group: P<Group> = alt<P<Group>[]>(
  map(alt(lit('all players'), lit('each player'), word('players')), () => 'eachPlayer' as const),
  map(alt(lit('your opponents'), lit('each opponent'), lit('each of your opponents'), word('opponents')), () => 'eachOpponent' as const),
  map(word('you'), () => 'you' as const),
);

/** "spells", "noncreature spells", "spells with mana value 4 or greater": a description of spells, without the word of the zone. */
const spells: P<ObjectFilter> = map(filterPhrase, (f) => {
  if (f.f.zone !== 'stack' || !f.plural || f.f.controller !== undefined) return null;
  const s = { ...f.f };
  delete s.zone;
  return sortFilter(s);
});

type Cant = Omit<Rule<'playerCant'>, 'k' | 'who'>;
const withFilter = (what: Cant['what'], f: ObjectFilter): Cant => (Object.keys(f).length === 0 ? { what } : { what, filter: f });

/** What the players can't do. */
const cantOne: P<Cant> = alt<P<Cant>[]>(
  map(lit('gain life'), () => ({ what: 'gainLife' as const })),
  map(seq(lit('draw more than'), number, word('card', 'cards'), lit('each turn')), ([, n]) => ({ what: 'drawCards' as const, limitPerTurn: n })),
  map(lit('draw cards'), () => ({ what: 'drawCards' as const })),
  map(lit('search libraries'), () => ({ what: 'search' as const })),
  map(seq(word('get'), counterKind, word('counters')), ([, kind]) => ({ what: 'getCounters' as const, counterKind: kind })),
  map(lit('get counters'), () => ({ what: 'getCounters' as const })),
  map(seq(lit('cast more than'), number, word('spell', 'spells'), lit('each turn')), ([, n]) => ({ what: 'cast' as const, limitPerTurn: n })),
  // "More than one noncreature spell": those the turn's log can count (playerRules.ts).
  map(seq(lit('cast more than'), number, filterPhrase, lit('each turn')), ([, n, f]) => {
    const s = f.f.zone === 'stack' && f.f.controller === undefined ? withoutZone(f.f) : null;
    return s !== null && nthCountable(s) ? { what: 'cast' as const, limitPerTurn: n, filter: s } : null;
  }),
  map(lit('cast additional spells'), () => ({ what: 'cast' as const })),
  map(lit('cast spells from anywhere other than their hands'), () => ({ what: 'cast' as const, from: ['graveyard' as const, 'exile' as const, 'command' as const, 'library' as const] })),
  map(seq(word('cast'), spells), ([, f]) => withFilter('cast', f)),
  map(lit('activate abilities of cards in graveyards'), () => ({ what: 'activate' as const, from: ['graveyard' as const] })),
  map(alt(lit("activate planeswalkers' loyalty abilities"), lit('activate loyalty abilities of planeswalkers'), lit('activate loyalty abilities')), () => ({ what: 'activate' as const, loyalty: true as const })),
  map(seq(lit('activate abilities of'), filterPhrase), ([, f]) => (f.plural && (f.f.zone === undefined || f.f.zone === 'battlefield') ? withFilter('activate', withoutZone(f.f)) : null)),
  map(lit('activate abilities'), () => ({ what: 'activate' as const })),
  map(seq(lit('cast spells from'), many(alt(map(word('graveyards'), () => 'graveyard' as const), map(word('libraries'), () => 'library' as const), map(word('exile'), () => 'exile' as const)), word('or'), 1)), ([, from]) => ({ what: 'cast' as const, from })),
  map(lit('cast noncreature spells from graveyards or exile'), () => ({ what: 'cast' as const, filter: { not: { types: ['creature' as const] } }, from: ['graveyard' as const, 'exile' as const] })),
  map(lit('cast spells from your hand'), () => ({ what: 'cast' as const, from: ['hand' as const] })),
  map(alt(lit('play lands from graveyards'), lit('play land cards from graveyards')), () => ({ what: 'playLand' as const, from: ['graveyard' as const] })),
  map(lit('play lands'), () => ({ what: 'playLand' as const })),
  map(lit('lose the game'), () => ({ what: 'loseGame' as const })),
  map(lit('win the game'), () => ({ what: 'winGame' as const })),
  map(lit('gain control of permanents you own'), () => ({ what: 'gainControl' as const, owned: true as const })),
  map(lit('be the (target|targets) of spells or abilities your opponents control'), () => ({ what: 'beTargeted' as const, by: 'opponents' as const })),
  map(lit('be the (target|targets) of spells or abilities'), () => ({ what: 'beTargeted' as const, by: 'anyone' as const })),
);
/** ... "during their main phases", "unless they're mana abilities" (CR 505.1, 605.1). */
// Both stand once, after everything one "can't" is said of: "can't cast spells or activate abilities
// during their main phases" limits the casting too. "Unless they're mana abilities" can only be
// said of abilities: of the last thing listed, when that is the only "activate abilities" of the list.
const cantList: P<Cant[]> = map(seq(many(cantOne, word('or', 'and'), 1), opt(alt(lit('during their main phases'), lit('during their own main phases'), lit('during their main phase'))), opt(seq(alt(lit("unless they're mana abilities"), lit('unless they are mana abilities')), opt(lit('or loyalty abilities'))))),
  ([list, main, mana]): Cant[] | null => {
    if (!main && !mana) return list;
    if (main && list.some((one) => one.limitPerTurn !== undefined)) return null;
    const last = list.length - 1;
    if (mana && (list[last]?.what !== 'activate' || list.filter((one) => one.what === 'activate').length !== 1)) return null;
    return list.map((one, i) => ({ ...one, ...(main ? { during: 'ownMain' as const } : {}), ...(mana && i === last ? { exceptMana: true as const, ...(mana[1] ? { exceptLoyalty: true as const } : {}) } : {}) }));
  });
// "Can't cast spells during their main phases and can't activate abilities" says "can't" of each,
// and what follows one of them is said of that one.
const cants: P<Cant[]> = map(many(cantList, seq(word('or', 'and'), CANT), 1), (lists) => lists.flat());

/** "<players> can't <this> or <that>", once for a group or (in an effect) any player an instruction can name. */
/** "Cast spells only during their own turns", "cast spells and activate abilities only any time they could cast a sorcery": what they can't do at any other time (CR 101.2, 307.5). */
const onlyThen: P<Cant[]> = map(seq(lit('cast spells'), opt(lit('and activate abilities')), alt(
  map(alt(lit('only during their own turns'), lit('only during their own turn')), () => 'othersTurns' as const), map(alt(lit('only any time they could cast a sorcery'), lit('only at any time they could cast a sorcery')), () => 'offSorcery' as const))), ([, too, during]) =>
  [{ what: 'cast' as const, during }, ...(too === undefined ? [] : [{ what: 'activate' as const, during }])]);
const cantSentence = <W extends PlayerRef>(who: P<W>): P<{ who: W; cants: Cant[] }> => alt<P<{ who: W; cants: Cant[] }>[]>(
  map(seq(who, word('can'), onlyThen), ([w, , list]) => ({ who: w, cants: list })),
  // "During combat, players can't cast spells or activate abilities that aren't mana abilities" (CR 506.1).
  map(seq(lit('during combat'), punct(','), who, CANT, cants), ([, , w, , list]) => (list.some((c) => c.during !== undefined) ? null : { who: w, cants: list.map((c) => ({ ...c, during: 'combat' as const })) })),
  map(seq(who, CANT, lit('cast spells during combat')), ([w]) => ({ who: w, cants: [{ what: 'cast' as const, during: 'combat' as const }] })),
  // "You can't play lands or cast spells from your hand" (CR 305.1, 601.2a): the place is said of both.
  map(seq(who, CANT, lit('play lands or cast spells from your hand')), ([w]) => (w !== 'you' ? null : { who: w, cants: [{ what: 'playLand' as const, from: ['hand' as const] }, { what: 'cast' as const, from: ['hand' as const] }] })),
  map(seq(who, CANT, cants), ([w, , list]) => ({ who: w, cants: list })),
  // Hexproof and shroud of a player (CR 702.11d, 702.18).
  map(seq(who, word('have', 'has', 'gain', 'gains'), word('hexproof', 'shroud')), ([w, , kw]) => ({ who: w, cants: [{ what: 'beTargeted' as const, by: kw === 'hexproof' ? 'opponents' as const : 'anyone' as const }] })),
);

const keptUnspent: P<Rule<'keepsMana'>> = map(seq(alt(map(lit("you don't lose unspent"), () => 'you' as const), map(lit("players don't lose unspent"), () => 'eachPlayer' as const)), opt(word('white', 'blue', 'black', 'red', 'green')), lit('mana as steps and phases end')), ([who, color]) =>
    ({ k: 'keepsMana' as const, who, ...(color !== undefined ? { color: ({ white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' } as const)[color as 'red'] } : {}) }));
const lifeFloor: P<Rule<'lifeCantChange'>> = map(seq(lit('damage that would reduce your life total to less than'), number, lit('reduces it to'), number, word('instead')), ([, n, , same]) =>
  (n !== same ? null : { k: 'lifeCantChange' as const, who: 'you' as const, floor: n }));
/** "Your opponents and creatures your opponents control with hexproof can be the targets of spells and abilities you control as though they didn't have hexproof", "creatures your opponents control can be ...", then by whoever (CR 702.11). */
const hexproofSeen: P<Rule<'playerCant'>> = map(seq(opt(lit('your opponents and')), filterPhrase, lit('can be the targets of spells and abilities'), opt(lit('you control')), lit("as though they didn't have hexproof")), ([players, f, , mine]) => {
  const { keyword, ...of } = f.f;
  // "With hexproof" or not, it comes to the same.
  return !f.plural || of.controller !== 'opponent' || (of.zone ?? 'battlefield') !== 'battlefield' || (keyword !== undefined && keyword !== 'hexproof') ? null
    : { k: 'playerCant', who: mine === undefined ? 'eachPlayer' : 'you', what: 'ignoreHexproof', filter: of, ...(players !== undefined ? { players: true as const } : {}) };
});
const lifeRule: P<RuleModIR> = alt<P<RuleModIR>[]>(
  map(lit("your life total can't be reduced by sources other than combat damage"), () => ({ k: 'lifeCantChange' as const, who: 'you' as const, only: 'lose' as const, exceptCombatDamage: true as const })),
  map(lit('you start over instead of losing the game'), () => ({ k: 'playerCant' as const, who: 'you' as const, what: 'startOver' as const })),
  map(lit("you don't lose the game for having 0 or less life"), () => ({ k: 'playerCant' as const, who: 'you' as const, what: 'loseToLife' as const })),
  hexproofSeen,
  map(lit('all damage is dealt to you as though its source had infect'), () => ({ k: 'damageAsInfect' as const, who: 'you' as const })),
  map(lit('all damage is dealt as though its source had wither'), () => ({ k: 'damageAsWither' as const, who: 'eachPlayer' as const })),
  map(lit("damage can't be prevented"), () => ({ k: 'damageUnpreventable' as const, who: 'eachPlayer' as const })),
  map(lit("combat damage can't be prevented"), () => ({ k: 'damageUnpreventable' as const, who: 'eachPlayer' as const, combat: true as const })),
  map(seq(opt(word('combat')), lit('damage that would be dealt by'), alt<P<ObjectFilter | 'self'>[]>(map(lit('~'), () => 'self' as const), map(filterPhrase, (f) => (f.plural && (f.f.zone === undefined || f.f.zone === 'battlefield' || f.f.zone === 'stack') ? f.f : null))), lit("can't be prevented")), ([combat, , source]) =>
    ({ k: 'damageUnpreventable' as const, who: 'eachPlayer' as const, ...(combat ? { combat: true as const } : {}), source })),
  lifeFloor,
  // CR 106.4, 500.5; "a player", "players" are everybody.
  keptUnspent,
  map(seq(lit('if you would lose unspent mana'), punct(','), lit('that mana becomes'), alt(map(word('colorless'), () => 'C' as const), colorWord), word('instead')), ([, , , color]) => ({ k: 'keepsMana' as const, who: 'you' as const, ...(color === 'C' ? { colorless: true as const } : { into: color }) })),
  map(lit("damage doesn't cause you to lose life"), () => ({ k: 'lifeCantChange' as const, who: 'you' as const, only: 'lose' as const, damageOnly: true as const })),
  map(lit("your life total can't change"), () => ({ k: 'lifeCantChange' as const, who: 'you' as const })),
  map(alt(lit("players' life totals can't change"), lit("each player's life total can't change"), lit("life totals can't change")), () => ({ k: 'lifeCantChange' as const, who: 'eachPlayer' as const })),
);


const oneWord: P<string> = tok((t) => (t.k === 'word' ? t.w : null));
/** "Nongreen spells or abilities from nongreen sources": one description said twice; "abilities from artifact sources your opponents control" (CR 113.7a, 115.4). */
const bySource: P<NonNullable<Rule<'objectCant'>['by']>> = (t, i, c) => {
  const r = seq(opt(seq(oneWord, lit('spells or'))), lit('abilities from'), oneWord, word('sources'), opt(lit('your opponents control')))(t, i, c);
  if (!r || (r.v[0] && r.v[0][0] !== r.v[2])) return null;
  // The word before "sources", read as it is before "spells".
  const said = filterPhrase([...t.slice(r.i - (r.v[4] ? 5 : 2), r.i - (r.v[4] ? 4 : 1)), { ...(t[r.i - 1] as Token), k: 'word', w: 'spells', raw: 'spells' } as Token], 0, c);
  if (!said || said.i !== 2 || !said.v.plural || said.v.f.zone !== 'stack') return null;
  const { zone: _zone, ...sources } = said.v.f;
  return { v: { sources: sortFilter(sources), who: r.v[4] ? 'opponents' : 'anyone', ...(r.v[0] ? {} : { only: 'abilities' as const }) }, i: r.i };
};

/** What "can't be the target of" is followed by: spells of a kind, or spells and abilities, of opponents or of anyone. */
const targetedBy: P<NonNullable<Rule<'objectCant'>['by']>> = alt<P<NonNullable<Rule<'objectCant'>['by']>>[]>(
  map(lit('spells or abilities your opponents control'), () => ({ who: 'opponents' as const })),
  map(lit('spells or abilities'), () => ({ who: 'anyone' as const })),
  map(lit('abilities your opponents control'), () => ({ only: 'abilities' as const, who: 'opponents' as const })),
  lazy(() => bySource),
  // "black or red spells your opponents control": spells of any of those colors.
  map(seq(many(colorWord, word('or'), 2), word('spells'), opt(lit('your opponents control'))), ([colors, , theirs]) =>
    (new Set(colors).size === colors.length ? { spells: { colors }, who: theirs ? 'opponents' as const : 'anyone' as const } : null)),
  map(filterPhrase, (f) => {
    if (f.f.zone !== 'stack' || !f.plural || (f.f.controller !== undefined && f.f.controller !== 'opponent')) return null;
    const s = { ...f.f };
    delete s.zone;
    delete s.controller;
    return { spells: sortFilter(s), who: f.f.controller === 'opponent' ? 'opponents' as const : 'anyone' as const };
  }),
);

const cardZone: P<ZoneName> = alt<P<ZoneName>[]>(map(word('library', 'libraries'), () => 'library' as const), map(word('hand', 'hands'), () => 'hand' as const), map(word('graveyard', 'graveyards'), () => 'graveyard' as const), map(word('exile'), () => 'exile' as const));
/** "Creatures your opponents control can't enter the battlefield from their libraries, hands, or graveyards" (CR 614.17a). */
const cantEnter: P<StaticIR[]> = map(seq(filterPhrase, CANT, word('enter'), opt(lit('the battlefield')), word('from'), opt(word('their')), many(cardZone, alt<P<unknown>[]>(seq(punct(','), opt(word('or', 'and'))), word('or', 'and')), 1)), ([f, , , , , , from]) =>
  (f.plural && (f.f.zone === undefined || f.f.zone === 'battlefield') ? [rule({ k: 'objectCant', affected: { filter: withoutZone(f.f) }, what: 'enter', from })] : null));

/** Rules about objects: what they are about comes first. */
const objectRule: P<StaticIR[]> = alt<P<StaticIR[]>[]>(
  lazy(() => cantEnter),
  map(seq(lit('~'), CANT, lit('become unattached unless equipped creature leaves the battlefield')), () => [rule({ k: 'objectCant', affected: { t: 'self' }, what: 'becomeUnattached' })]),
  map(seq(lazy(() => affected), CANT, lit('be sacrificed')), ([a]) => [rule({ k: 'objectCant', affected: a, what: 'beSacrificed' })]),
  // "Stun counters can't be removed from permanents your opponents control" (CR 122.1d).
  map(seq(word('stun'), word('counters'), CANT, lit('be removed from'), lazy(() => affected)), ([, , , , a]) => [rule({ k: 'objectCant', affected: a, what: 'loseCounters', counterKind: 'stun' })]),
  map(seq(lazy(() => affected), CANT, word('get'), counterKind, word('counters')), ([a, , , kind]) => [rule({ k: 'objectCant', affected: a, what: 'getCounters', counterKind: kind })]),
  map(seq(lazy(() => affected), CANT, word('have'), counterKind, lit('counters put on (it|them)')), ([a, , , kind]) => [rule({ k: 'objectCant', affected: a, what: 'getCounters', counterKind: kind })]),
  map(seq(lazy(() => affected), CANT, lit('have counters put on (it|them)')), ([a]) => [rule({ k: 'objectCant', affected: a, what: 'getCounters' })]),
  map(seq(lazy(() => affected), CANT, lit('be the (target|targets) of'), targetedBy), ([a, , , by]) => [rule({ k: 'objectCant', affected: a, what: 'beTargeted', by })]),
  // "Spells can't be countered", "creature spells you control can't be countered" (CR 101.2).
  map(seq(lit('spells and abilities'), CANT, lit('be countered')), () => [rule({ k: 'objectCant', affected: { filter: { zone: 'stack', onStack: ['spell', 'activated', 'triggered'] } }, what: 'beCountered' })]),
  map(seq(filterPhrase, CANT, lit('be countered')), ([f]) => (f.plural && f.f.zone === 'stack' ? [rule({ k: 'objectCant', affected: { filter: f.f }, what: 'beCountered' })] : null)),
  map(lit("activated abilities can't be activated"), () => [rule({ k: 'playerCant', who: 'eachPlayer', what: 'activate' })]),
);

/** One sentence part: a rule about players, about life totals, or about objects. */
const part: P<StaticIR[]> = alt<P<StaticIR[]>[]>(
  map(cantSentence(group), (s) => s.cants.map((c) => rule({ k: 'playerCant', who: s.who, ...c }))),
  // An Aura on a player (CR 303.4m).
  map(cantSentence(map(lit('enchanted player'), () => 'enchantedPlayer' as const)), (s) => s.cants.map((c) => rule({ k: 'playerCant', who: s.who, ...c }))),
  map(lifeRule, (r) => [rule(r)]),
  objectRule,
);
const parts: P<StaticIR[]> = map(many(part, seq(opt(punct(',')), word('and')), 1), (list) => list.flat());

/**
 * A static ability of this file, read as far as it goes (the caller wants the whole line):
 * the rules, with "as long as ..." before or after them, "while you control ~" after them (true
 * of a permanent wherever its ability works, CR 113.6), or "as long as ~ is on the stack" before
 * them on a spell (CR 113.6: the ability then works on the stack).
 */
export const playerRuleStatic: P<PlayerRuleRead> = alt<P<PlayerRuleRead>[]>(
  map(seq(lit('each opponent who attacked you or a planeswalker you control this turn'), CANT, lit('cast spells')), () => ({ mods: [rule({ k: 'playerCant', who: 'eachOpponent', what: 'cast', did: 'attackedYours' })] })),
  map(seq(lit('each opponent who'), alt(map(lit('cast a spell'), () => 'spell' as const), map(alt(lit('attacked with a creature'), lit('attacked')), () => 'attack' as const)), lit('this turn'), CANT,
    alt(map(alt(lit('attack with creatures'), lit('attack')), () => true), map(lit('cast spells'), () => false))), ([, did, , , attack]) => ({ mods: [attack
    ? rule({ k: 'cantAttack', affected: { filter: { types: ['creature'], controller: 'opponent', trait: { controllerDid: did } } } }) : rule({ k: 'playerCant', who: 'eachOpponent', what: 'cast', did })] })),
  map(lit("each opponent can't cast noncreature spells with mana value greater than the number of lands that player controls"), () => ({ mods: [{ rule: { k: 'playerCant' as const, who: 'eachOpponent' as const, what: 'cast' as const, filter: { not: { types: ['creature' as const] } }, overLands: true as const } }] })),
  // (Of an enchantment that exiled one card, or of one that goes on exiling: any of them, CR 607.2a.)
  map(seq(alt(map(lit('your opponents'), () => 'eachOpponent' as const), map(lit('players'), () => 'eachPlayer' as const)), CANT, lit('cast spells with the same name as'), alt(lit('the exiled card'), lit('a card exiled with ~'))),
    ([who]) => ({ mods: [{ rule: { k: 'playerCant' as const, who, what: 'cast' as const, filter: { nameOfExiled: true as const } } }] })),
  lazy(() => notTheLastColor),
  map(seq(lit('as long as ~ is on the stack'), opt(punct(',')), parts), ([, , mods]) => ({ mods, zone: 'stack' as const })),
  map(seq(whileFirst, parts, lit('during your turn')), ([cond, mods]) => ({ mods, cond: { c: 'all' as const, conds: [cond, { c: 'yourTurn' as const }] } })),
  map(seq(whileFirst, parts), ([cond, mods]) => ({ mods, cond })),
  map(seq(parts, alt(lit('while you control ~'), lit('as long as you control ~'))), ([mods]) => ({ mods })),
  map(seq(parts, asLongAs), ([mods, cond]) => ({ mods, cond })),
  // "Your opponents can't cast spells during your turn": the rule holds while it is that turn.
  map(seq(parts, lit('during your turn')), ([mods]) => ({ mods, cond: { c: 'yourTurn' as const } })),
  map(seq(parts, alt(lit("during each opponent's turn"), lit("during your opponents' turns"), lit("during an opponent's turn"), lit("during each other player's turn"))), ([mods]) => ({ mods, cond: { c: 'not' as const, cond: { c: 'yourTurn' as const } } })),
  map(parts, (mods) => ({ mods })),
);

// ---------------------------------------------------------------------------------------------
// Cost changes (CR 601.2f, 118.7)
// ---------------------------------------------------------------------------------------------

/** How much: "{1}{G}", "1", "1 generic mana", or a letter, "X" or "{Y}" (then "where X is ..." must follow). */
const howMuch: P<{ delta: CostSymbol[]; x: string | null }> = alt<P<{ delta: CostSymbol[]; x: string | null }>[]>(
  map(manaRun, (m) => (m.length === 0 || m.some((s) => s.kind === 'x') ? null : { delta: m, x: null })),
  map(seq(number, opt(lit('generic mana'))), ([n]) => (n > 0 ? { delta: [{ kind: 'generic' as const, n }], x: null } : null)),
  map(alt(word('x'), tok((tk) => (tk.k === 'sym' && (tk.s === 'X' || tk.s === 'Y') ? tk.s.toLowerCase() : null))), (x) => ({ delta: [{ kind: 'generic' as const, n: 1 }], x })),
);

/** Amounts the engine can count as a cost is worked out (playerRules.ts counted). */
function countable(q: Quantity): boolean {
  if (typeof q === 'object' && 'yours' in q) return q.yours === 'speed';
  if (typeof q === 'number') return true;
  if ('count' in q) return q.of === undefined && q.count.controller !== 'defendingPlayer' && q.count.controller !== 'thatPlayer';
  if ('total' in q) return q.of.controller !== 'defendingPlayer' && q.of.controller !== 'thatPlayer';
  if ('mostOfOpponent' in q || 'colorsAmong' in q) return !('cast' in q);
  if ('countersOn' in q) return q.countersOn.t === 'self';
  if ('ofSpell' in q || 'playerCounters' in q) return true;
  if ('allCounters' in q || 'landsMaking' in q) return true;
  if ('happened' in q || 'playersWho' in q || 'countersAmong' in q || 'commanderCasts' in q || 'startingLife' in q || 'commandersValue' in q) return true;
  // "Where X is ~'s power", "equipped creature's power": of the permanent that says so, or that it is attached to, as it is now.
  if ('stat' in q) return q.of.t === 'self' || q.of.t === 'equipped' || q.of.t === 'enchanted';
  if ('cards' in q) return q.of === 'you';
  if ('lifeOf' in q) return q.lifeOf === 'you';
  if ('times' in q) return countable(q.of);
  return 'targets' in q || 'players' in q && (q.players === 'attacked' || q.players === 'attackedThisCombat') || 'kindsAmong' in q || 'party' in q || 'devotion' in q || 'cardTypesIn' in q || 'turned' in q || 'players' in q && q.players === 'opponents' || 'minus' in q && q.minus.every(countable);
}

const perEach: P<Quantity> = alt<P<Quantity>[]>(
  map(lit("for each opponent you're attacking"), () => ({ players: 'attacked' as const })),
  map(lit('for each card with the same name as that spell in your graveyard'), () => ({ ofSpell: 'named' as const })),
  map(lit('for each card type they share with cards exiled with ~'), () => ({ ofSpell: 'exiledTypes' as const })),
  map(seq(lit('for each'), filterPhrase, lit('its controller controls')), ([, f]) => (f.plural || (f.f.zone ?? 'battlefield') !== 'battlefield' || f.f.controller !== undefined ? null : { ofSpell: 'casters' as const, filter: f.f })),
  forEachCounter,
  map(lit('for each opponent you attacked this turn'), () => ({ happened: 'playersAttacked' as const, who: 'you' as const })),
  map(alt(lit('for each 1 life your opponents have lost this turn'), lit('for each life your opponents have lost this turn')), () => ({ happened: 'lifeLost' as const, who: 'opponents' as const })),
  map(lit('for each target beyond the first'), () => ({ targets: 'beyondFirst' as const })),
  map(lit('for each target'), () => ({ targets: 'all' as const })),
  map(seq(lit('for each'), filterPhrase, lit('it targets')), ([, f]) => (f.plural || (f.f.zone ?? 'battlefield') !== 'battlefield' ? null : { ofSpell: 'targets' as const, filter: f.f })),
  map(alt(lit('for each spell you have already cast this turn'), lit("for each spell you've already cast this turn"),
    lit("for each other spell you've cast this turn"), lit('for each other spell you have cast this turn')), () => ({ happened: 'spell' as const, who: 'you' as const })),
  // (Each creature once, however often it attacked.)
  map(lit('for each creature you attacked with this turn'), () => ({ happened: 'creatureAttacked' as const, who: 'you' as const })),
  map(lit('for each creature that attacked this turn'), () => ({ happened: 'creatureAttacked' as const, who: 'anyone' as const })),
  map(lit('for each spell your opponents have cast this turn'), () => ({ happened: 'spell' as const, who: 'opponents' as const })),
  map(lit('for each 1 life you gained this turn'), () => ({ happened: 'lifeGained' as const, who: 'you' as const })),
  forEach,
);

type Change = Omit<Rule<'costChange'>, 'k'>;
type Subject = Pick<Change, 'spells' | 'who' | 'nth' | 'self' | 'targetsChosenPlayer' | 'targetsSelf' | 'targetsAttached' | 'targetsYours' | 'targets' | 'from'>;

const casters: P<Group> = alt<P<Group>[]>(
  map(lit('you cast'), () => 'you' as const),
  map(alt(lit('your opponents cast'), lit('opponents cast')), () => 'eachOpponent' as const),
);
const withoutZone = (f: ObjectFilter): ObjectFilter => { const s = { ...f }; delete s.zone; return sortFilter(s); };
/** Spells a limit for the turn can count (playerRules.ts castThisTurn): by what they were as they were cast. */
const nthCountable = (f: ObjectFilter): boolean => Object.keys(f).every((k) => ['types', 'subtypes', 'supertypes', 'colors', 'allTypes', 'manaValue', 'colorless', 'keyword', 'anyOf', 'not', 'faceDown', 'xCost'].includes(k))
  && (f.anyOf ?? []).every(nthCountable) && (f.not === undefined || nthCountable(f.not));

/** "Spells you cast", "Dragon spells your opponents cast", "spells" (everyone's). */
const castSpells: P<Subject> = remembered(alt<P<Subject>[]>(
  // "Creature spells you cast with power 4 or greater": the size said after who casts them.
  map(seq(filterPhrase, casters, word('with'), word('power', 'toughness'), number, alt(map(alt(lit('or greater'), lit('or more')), () => '>=' as const), map(alt(lit('or less'), lit('or fewer')), () => '<=' as const))),
    ([f, who, , s, n, cmp]) => (f.plural && f.f.zone === 'stack' && f.f.controller === undefined && f.f.power === undefined && f.f.toughness === undefined
      ? { spells: withoutZone({ ...f.f, ...(s === 'power' ? { power: [cmp, n] as [Comparison, number] } : { toughness: [cmp, n] as [Comparison, number] }) }), who } : null)),
  map(seq(filterPhrase, casters, lit('with toughness greater than (their|its) power')), ([f, who]) => (f.plural && f.f.zone === 'stack' && f.f.controller === undefined && f.f.trait === undefined
    ? { spells: withoutZone({ ...f.f, trait: { own: { stat: 'toughness' as const, cmp: '>' as const, than: 'power' as const } } }), who } : null)),
  map(seq(filterPhrase, casters, lit('that share a creature type with ~')), ([f, who]) => (f.plural && f.f.zone === 'stack' && f.f.controller === undefined
    ? { spells: withoutZone({ ...f.f, sharesTypeWith: { t: 'self' as const } }), who } : null)),
  // "Creature spells you cast of the chosen type": the choice said after who casts them (CR 614.12; text/enterChoice.ts).
  // "Spells you cast named Brass Warden": the name said after who casts them (named.ts).
  map(seq(filterPhrase, casters, namedSuffix), ([f, who, n]) => (f.plural && (f.f.zone === 'stack' || f.f.zone === undefined) && f.f.controller === undefined && f.f.name === undefined
    ? { spells: withoutZone({ ...f.f, ...n }), who } : null)),
  map(seq(filterPhrase, casters, opt(seq(lit('of the chosen'), opt(word('creature')), word('type')))), ([f, who, chosen]) =>
    (f.plural && (f.f.zone === 'stack' || f.f.zone === undefined) && f.f.controller === undefined && !(chosen && f.f.chosenType)
      ? { spells: withoutZone(chosen ? { ...f.f, chosenType: true } : f.f), who } : null)),
  map(spells, (f) => ({ spells: f, who: 'eachPlayer' as const })),
));
const nthWord: P<number> = alt<P<number>[]>(map(word('first'), () => 1), map(word('second'), () => 2), map(word('third'), () => 3));
const subject: P<Subject> = alt<P<Subject>[]>(
  map(self, () => ({ spells: {}, who: 'you' as const, self: true as const })),
  // "Spells you cast that target the chosen player" (CR 614.12; text/enterChoice.ts keeps it to cards that make the choice).
  map(seq(castSpells, alt(lit('that target the chosen player'), lit('that target the chosen opponent'))), ([s]) => ({ ...s, targetsChosenPlayer: true as const })),
  map(seq(castSpells, lit('from your graveyard or'), opt(word('from')), word('exile')), ([s]) => (s.who === 'you' ? { ...s, from: ['graveyard' as const, 'exile' as const] } : null)),
  // "Spells you cast from your graveyard", "spells you cast from exile".
  map(seq(castSpells, alt(map(lit('from your graveyard'), () => 'graveyard' as const), map(lit('from exile'), () => 'exile' as const),
    map(alt(lit('from anywhere other than your hand'), lit('from anywhere other than their hand')), () => 'elsewhere' as const))), ([s, z]) => (s.who === 'you' ? { ...s, from: z === 'elsewhere' ? ['graveyard', 'exile', 'library', 'command'] : [z] } : null)),
  // "Spells your opponents cast from graveyards or from exile": where a spell is cast from (CR 601.2a).
  map(seq(castSpells, many(alt(map(lit('from graveyards'), () => 'graveyard' as const), map(lit('from exile'), () => 'exile' as const)), word('or'), 1)), ([s, from]) => (s.who === 'you' ? null : { ...s, from })),
  map(seq(castSpells, lit('from anywhere other than their'), word('hand', 'hands')), ([s]) => (s.who === 'you' ? null : { ...s, from: ['graveyard' as const, 'exile' as const, 'library' as const, 'command' as const] })),
  // "Spells you cast but don't own" (CR 108.3).
  map(seq(castSpells, lit("but don't own")), ([s]) => (s.who === 'you' && s.spells.not === undefined && s.spells.owner === undefined ? { ...s, spells: sortFilter({ ...s.spells, not: { owner: 'you' as const } }) } : null)),
  // "Spells you cast that target a creature" (CR 601.2c).
  map(seq(castSpells, lit('that target'), word('a', 'an'), filterPhrase), ([s, , , f]) => (aimed(f) ? { ...s, targets: withoutZone(f.f) } : null)),
  // "Spells your opponents cast that target ~" (CR 601.2c).
  map(seq(castSpells, lit('that target ~')), ([s]) => ({ ...s, targetsSelf: true as const })),
  // "Aura spells you cast that target enchanted creature", "... enchanted player".
  map(seq(castSpells, lit('that target enchanted'), word('creature', 'permanent', 'player', 'land', 'artifact')), ([s]) => ({ ...s, targetsAttached: true as const })),
  // "... that target you or a permanent you control".
  map(seq(castSpells, lit('that target you or a permanent you control')), ([s]) => ({ ...s, targetsYours: true as const })),
  map(seq(castSpells, lit('that target a creature')), ([s]) => ({ ...s, targetsA: { types: ['creature' as const] } })),
  // "The first spell you cast each turn", "your first spell (you cast) each turn", "the first spell you cast with {X} in its mana cost each turn".
  map(seq(word('the', 'your'), nthWord, filterPhrase, opt(seq(lit('you cast'), opt(lit('with {X} in its mana cost')))), lit('each turn')), ([, nth, f, by]) => {
    if (f.plural || f.f.zone !== 'stack' || f.f.controller !== undefined) return null;
    const s = withoutZone({ ...f.f, ...(by?.[1] !== undefined ? { xCost: true as const } : {}) });
    return nthCountable(s) ? { spells: s, who: 'you' as const, nth } : null;
  }),
  // "The first noncreature spell each opponent casts each turn": of each of them for themself.
  map(seq(word('the'), nthWord, filterPhrase, alt(map(lit('each opponent casts'), () => 'eachOpponent' as const), map(lit('each player casts'), () => 'eachPlayer' as const)), lit('each turn')), ([, nth, f, who]) => {
    if (f.plural || f.f.zone !== 'stack' || f.f.controller !== undefined) return null;
    const s = withoutZone(f.f);
    return nthCountable(s) ? { spells: s, who, nth } : null;
  }),
  castSpells,
);

/** "{2} less to cast for each ...", "X less to cast, where X is ...": the amount and what it counts. */
const manaChange: P<Pick<Change, 'delta' | 'reduce' | 'per'>> = map(
  seq(howMuch, word('less', 'more'), opt(lit('to cast')), opt(alt<P<{ q: Quantity; letter: string | null }>[]>(map(perEach, (q) => ({ q, letter: null })), whereLetter))),
  ([amount, dir, , counted]) => {
    // X needs its "where X is ..."; a written amount takes "for each ..." only.
    if (amount.x !== (counted?.letter ?? null)) return null;
    const per = counted?.q;
    if (per !== undefined && !countable(per)) return null;
    return per === undefined ? { delta: amount.delta, reduce: dir === 'less' } : { delta: amount.delta, reduce: dir === 'less', per };
  },
);

const change: P<Pick<Change, 'delta' | 'reduce' | 'per' | 'life'>> = alt<P<Pick<Change, 'delta' | 'reduce' | 'per' | 'life'>>[]>(
  // "cost an additional 3 life to cast" (CR 118.8).
  map(seq(lit('an additional'), number, lit('life to cast')), ([, n]) => (n > 0 ? { delta: [], reduce: false, life: n } : null)),
  map(seq(number, lit('life more to cast'), perEach), ([n, , per]) => (n > 0 && countable(per) ? { delta: [], reduce: false, life: n, per } : null)),
  manaChange,
);

/** One permanent a spell can target. */
const aimed = (f: { f: ObjectFilter; plural: boolean }): boolean => !f.plural && (f.f.zone === undefined || f.f.zone === 'battlefield');

/** What a spell targets that needs more words than a description: a creature of a player with a full graveyard, a spell that itself targets something. */
const hardTarget: P<ObjectFilter> = alt<P<ObjectFilter>[]>(
  map(seq(lit('a creature whose controller has'), number, lit('or more cards in their graveyard')), ([, n]) => ({ types: ['creature' as const], trait: { controllerYard: n } })),
  map(seq(lit('a spell or ability that targets'), word('a', 'an'), filterPhrase), ([, , f]) => (aimed(f) ? { zone: 'stack' as const, onStack: ['spell' as const, 'activated' as const, 'triggered' as const], targets: withoutZone(f.f) } : null)),
);
const costByHardTarget: P<PlayerRuleRead> = map(seq(self, word('costs'), manaChange, lit('if it targets'), hardTarget), ([, , ch, , f]) =>
  (ch.per !== undefined ? null : { mods: [rule({ k: 'costChange', spells: {}, who: 'you', self: true, ...ch, targets: f })] }));
/** "~ costs {1} less to cast for each creature type among creatures you control. This effect can't reduce the amount of mana this spell costs by more than {5}." */
const cappedCost: P<PlayerRuleRead> = map(seq(self, word('costs'), manaChange, punct('.'), lit("this effect can't reduce the amount of mana"), self, lit('costs by more than'), manaRun), ([, , ch, , , , , cap]) => {
  const [each, top] = [ch.delta[0], cap[0]];
  return ch.per === undefined || !ch.reduce || ch.delta.length !== 1 || each?.kind !== 'generic' || cap.length !== 1 || top?.kind !== 'generic' || top.n % each.n !== 0 ? null
    : { mods: [rule({ k: 'costChange', spells: {}, who: 'you', self: true, ...ch, most: top.n / each.n })] };
});
/** "Each instant and sorcery spell you cast costs {1} less to cast for each creature it targets" (CR 601.2c, 601.2f). */
const costByAims: P<PlayerRuleRead> = map(seq(word('each'), filterPhrase, lit('you cast costs'), manaChange), ([, f, , ch]) =>
  (f.plural || f.f.zone !== 'stack' || f.f.controller !== undefined || typeof ch.per !== 'object' || !('ofSpell' in ch.per) || ch.per.ofSpell !== 'targets' ? null : { mods: [rule({ k: 'costChange', spells: withoutZone(f.f), who: 'you', ...ch })] }));
/** "As long as ~ is on the stack, spells that target it cost {2} more to cast" (CR 113.6, 601.2f). */
const whileOnStack: P<PlayerRuleRead> = map(seq(lit('as long as ~ is on the stack'), punct(','), castSpells, lit('that target'), word('it', '~'), lit('cost'), manaChange), ([, , s, , , , ch]) =>
  (ch.reduce || ch.per !== undefined ? null : { mods: [rule({ k: 'costChange', ...s, targetsSelf: true, ...ch })], zone: 'stack' as const }));
/** "Players can't cast spells that share a color with the spell most recently cast this turn" (CR 101.2, 105.2). */
const notTheLastColor: P<PlayerRuleRead> = map(seq(group, CANT, lit('cast spells that share a color with the spell most recently cast this turn')), ([who]) => ({ mods: [rule({ k: 'playerCant', who, what: 'cast', filter: { trait: { colorOfLastSpell: true } } })] }));

/** "~ costs {3} less to cast if it targets a tapped creature" (CR 601.2c, 601.2f): the spell itself, by what it targets. */
const costByTarget: P<PlayerRuleRead> = map(seq(self, word('costs'), manaChange, lit('if it targets'), word('a', 'an'), alt(map(seq(lit('spell or ability that targets'), word('a', 'an'), filterPhrase), ([, , g]) => (aimed(g) ? { f: { zone: 'stack' as const, onStack: ['spell' as const, 'activated' as const, 'triggered' as const], targets: withoutZone(g.f) }, plural: false } : null)), filterPhrase)), ([, , ch, , , f]) =>
  // A spell it targets is on the stack: the zone is said then ("if it targets a blue spell").
  ((aimed(f) || (!f.plural && f.f.zone === 'stack')) && ch.per === undefined ? { mods: [rule({ k: 'costChange', spells: {}, who: 'you', self: true, ...ch, targets: f.f.zone === 'stack' ? f.f : withoutZone(f.f) })] } : null));

/** "As an additional cost to cast green permanent spells, you may pay 2 life. Those spells cost {G} less to cast if you paid life this way. This effect reduces only the amount of green mana you pay" (CR 118.8, 601.2f). */
export const lifeForLess: P<PlayerRuleRead> = map(seq(lit('as an additional cost to cast'), spells, punct(','), lit('you may pay'), number, word('life'), punct('.'), lit('those spells cost'), manaRun, lit('less to cast if you paid life this way'), punct('.'),
  lit('this effect reduces only the amount of'), colorWord, lit('mana you pay')), ([, f, , , n, , , , mana, , , , c]) =>
  (n > 0 && mana.length > 0 && mana.every((s) => s.kind === 'color' && s.c === c) ? { mods: [rule({ k: 'costChange', spells: f, who: 'you', delta: mana, reduce: true, coloredOnly: true, forLife: n })] } : null));

type CostRule = { rule: Rule<'costChange'> };
/** "Each spell a player casts costs {1} more to cast for each other spell that player has cast this turn": counted for who casts it. */
const eachBefore: P<PlayerRuleRead> = map(seq(lit('each spell a player casts costs'), manaRun, lit('more to cast for each other spell that player has cast this turn')), ([, delta]) =>
  (delta.length === 0 ? null : { mods: [rule({ k: 'costChange', spells: {}, who: 'eachPlayer', delta, reduce: false, per: { happened: 'spell', who: 'thatPlayer' } })] }));
const isCost = (m: StaticIR): m is CostRule => 'rule' in m && m.rule.k === 'costChange';
/** "Each spell costs {3} more to cast except during its controller's turn." */
const outOfTurn: P<PlayerRuleRead> = map(seq(lit('each spell costs'), manaRun, lit("more to cast except during its controller's turn")), ([, delta]) =>
  (delta.length === 0 ? null : { mods: [rule({ k: 'costChange', spells: {}, who: 'eachPlayer', delta, reduce: false, notOwnTurn: true })] }));
const firstSpell = seq(word('the', 'your'), nthWord, filterPhrase, opt(lit('you cast')));
const ofNth = (nth: number, f: { f: ObjectFilter; plural: boolean }): { spells: ObjectFilter; nth: number } | null => {
  const s = withoutZone(f.f);
  return f.plural || f.f.zone !== 'stack' || f.f.controller !== undefined || !nthCountable(s) ? null : { spells: s, nth };
};
/** "The first creature spell you cast during each of your turns costs {1} less to cast" (CR 601.2f). */
const firstInYours: P<PlayerRuleRead> = map(seq(firstSpell, lit('during each of your turns'), word('costs'), manaChange), ([[, nth, f], , , ch]) => {
  const s = ofNth(nth, f);
  return s === null ? null : { mods: [rule({ k: 'costChange', ...s, who: 'you', ...ch })], cond: { c: 'yourTurn' as const } };
});
/** "The first creature spell you cast each turn costs {2} less to cast and can be cast as though it had flash", "you may cast the first ... as though it had flash" (CR 601.3b). */
const firstFlash: P<PlayerRuleRead> = alt<P<PlayerRuleRead>[]>(
  map(seq(firstSpell, lit('each turn costs'), manaChange, lit('and can be cast as though it had flash')), ([[, nth, f], , ch]) => {
    const s = ofNth(nth, f);
    return s === null ? null : { mods: [rule({ k: 'costChange', ...s, who: 'you', ...ch }), rule({ k: 'flashFor', ...s, who: 'you' })] };
  }),
  map(seq(lit('you may cast'), firstSpell, lit('each turn as though it had flash')), ([, [, nth, f]]) => {
    const s = ofNth(nth, f);
    return s === null ? null : { mods: [rule({ k: 'flashFor', ...s, who: 'you' })] };
  }),
);
/** "Spells your opponents cast during your turn cost {1} more to cast". */
const theirsInYours: P<PlayerRuleRead> = map(seq(castSpells, lit('during your turn'), word('cost'), manaChange), ([s, , , ch]) => ({ mods: [rule({ k: 'costChange', ...s, ...ch })], cond: { c: 'yourTurn' as const } }));
/** "~ costs {2} less to cast if you've cast another instant or sorcery spell this turn": it is not among those cast yet as its cost is worked out (CR 601.2f, 601.2i). */
const afterAnother: P<PlayerRuleRead> = map(seq(self, word('costs'), manaChange, lit("if you've cast another"), filterPhrase, lit('this turn')), ([, , ch, , f]) => {
  const s = ofNth(1, f);
  return s === null || Object.keys(s.spells).length === 0 || ch.per !== undefined ? null
    : { mods: [rule({ k: 'costChange', spells: {}, who: 'you', self: true, ...ch })], cond: { c: 'compare' as const, a: { turned: 'cast' as const, filter: s.spells, who: 'you' as const }, cmp: '>=' as const, b: 1 } };
});

/** "During your turn, spells you cast cost {1} less to cast for each creature you control with power 4 or greater" (CR 611.3a). */
const costInYourTurn: P<PlayerRuleRead> = map(seq(alt(map(lit('during your turn'), () => true), map(lit('during turns other than yours'), () => false)), punct(','), lazy(() => plainCost)), ([yours, , r]) =>
  (r.cond !== undefined ? null : { ...r, cond: yours ? { c: 'yourTurn' as const } : { c: 'not' as const, cond: { c: 'yourTurn' as const } } }));
/** "Spells you cast with mana value 5 or greater cost {1} less to cast and can't be countered" (CR 101.2). */
const costAndSafe: P<PlayerRuleRead> = map(seq(lazy(() => plainCost), word('and'), CANT, lit('be countered')), ([r]) => {
  const m = r.mods[0];
  if (r.mods.length !== 1 || r.cond !== undefined || !m || !isCost(m)) return null;
  const { spells: of, who, reduce, self: own, nth, from, targets, targetsA, targetsSelf, targetsAttached, targetsYours, targetsChosenPlayer } = m.rule;
  if (own || !reduce || who !== 'you' || [nth, from, targets, targetsA, targetsSelf, targetsAttached, targetsYours, targetsChosenPlayer].some((x) => x !== undefined)) return null;
  return { mods: [m, rule({ k: 'objectCant', affected: { filter: sortFilter({ ...of, zone: 'stack', controller: 'you' }) }, what: 'beCountered' })] };
});
/** "~ costs {X} less to cast this way, where X is ...": said after its flashback, of the spell cast by that (CR 702.34a). */
const costThisWay: P<PlayerRuleRead> = map(seq(self, word('costs'), howMuch, lit('less to cast this way'), whereLetter), ([, , amount, , counted]) =>
  (amount.x !== counted.letter || !countable(counted.q) ? null : { mods: [rule({ k: 'costChange', spells: {}, who: 'you', self: true, delta: amount.delta, reduce: true, per: counted.q, by: 'flashback' })] }));

/** A cost change as a static ability. "For each target beyond the first" is said only of the spell itself. */
export const costChangeStatic: P<PlayerRuleRead> = longest(outOfTurn, eachBefore, costByHardTarget, cappedCost, costByAims, whileOnStack, firstInYours, firstFlash, theirsInYours, afterAnother, costInYourTurn, costAndSafe, costThisWay, lazy(() => plainCost));
const plainCost: P<PlayerRuleRead> = longest(costByTarget, map(seq(subject, word('cost', 'costs'), change,
  opt(seq(punct('.'), lit('this effect reduces only the amount of colored mana you pay'))),
  opt(alt(map(seq(alt(word('if'), lit('as long as')), lazy(() => condition)), ([how, k]) => ({ k, standing: how !== 'if' })), map(lit('during your turn'), () => ({ k: { c: 'yourTurn' } as ConditionIR, standing: true }))))), ([s, , ch, colored, held]) => {
  const when = held?.k;
  // "... less to cast if you control a Zombie" (CR 601.2f): said only of the spell itself; "as long as" is said of others too (CR 611.3a).
  if (held !== undefined && !s.self && !held.standing) return null;
  if (ch.per !== undefined && typeof ch.per === 'object' && 'targets' in ch.per && !s.self) return null;
  // Said of a reduction written in colored mana alone.
  if (colored && !(ch.reduce && ch.per === undefined && ch.life === undefined && ch.delta.every((d) => d.kind === 'color'))) return null;
  return { mods: [rule({ k: 'costChange', ...s, ...ch, ...(colored ? { coloredOnly: true as const } : {}) })], ...(when !== undefined ? { cond: when } : {}) };
}));

// ---------------------------------------------------------------------------------------------
// Instructions of a resolving effect (CR 611.2, 104.2b, 104.3e)
// ---------------------------------------------------------------------------------------------

/** Who an instruction's rule is about: a group as above, or any player an instruction can name ("target opponent"). */
const anyone: P<PlayerRef> = alt<P<PlayerRef>[]>(group, player);
const thisTurn: P<Duration> = map(alt(lit('this turn'), lit('until end of turn')), () => 'untilEOT' as const);
const ruleStep = (who: PlayerRef, r: PlayerRuleIR, dur: Extract<StepIR, { op: 'playerRule' }>['dur']): StepIR => ({ op: 'playerRule', who, rule: r, dur });

/** "You may activate the loyalty abilities of planeswalkers you control twice this turn rather than only once" (CR 606.3): a permission, not something to do. */
export const loyaltyTwiceNow: P<StepIR[]> = map(seq(lit('you may activate'), opt(word('the')), lit('loyalty abilities of'), alt(map(lit('planeswalkers you control'), () => false), map(lit('~'), () => true)), lit('twice this turn rather than only once')), ([, , , self]) => [ruleStep('you', { k: 'loyaltyTwice', ...(self ? { self: true as const } : {}) }, 'untilEOT')]);

/** "Each opponent can't cast instant or sorcery spells during that player's next turn." */
export const nextTurnBan: P<StepIR[]> = map(lit("each opponent can't cast instant or sorcery spells during that player's next turn"), () => [ruleStep('eachOpponent', { k: 'playerCant', who: 'eachOpponent', what: 'cast', filter: { types: ['instant', 'sorcery'] } }, 'theirNextTurn')]);

const cantSteps = (s: { who: PlayerRef; cants: Cant[] }, dur: Duration): StepIR[] | null =>
  // A rule for a while needs a time that ends (CR 611.2a).
  (dur === 'permanent' ? null : s.cants.map((c) => ruleStep(s.who, { k: 'playerCant', who: s.who, ...c }, dur)));

/** "Creature spells its controller casts": in an instruction, the spells of any one player it can name. */
const theirSpells: P<Omit<Subject, 'who'> & { who: PlayerRef }> = alt<P<Omit<Subject, 'who'> & { who: PlayerRef }>[]>(
  // (First: "creature spells" alone would be everybody's.)
  map(seq(filterPhrase, player, word('casts')), ([f, who]) => (f.plural && f.f.zone === 'stack' && f.f.controller === undefined && who !== 'you' ? { spells: withoutZone(f.f), who } : null)),
  castSpells,
);
const costStep = (s: Omit<Subject, 'who'> & { who: PlayerRef }, ch: Pick<Change, 'delta' | 'reduce' | 'per' | 'life'>): StepIR[] | null =>
  (s.self || s.targetsSelf || s.targetsAttached || s.targetsYours || s.targets || s.from || ch.life !== undefined || s.nth !== undefined || (ch.per !== undefined && typeof ch.per === 'object' && 'targets' in ch.per) ? null
    : [ruleStep(s.who, { k: 'costChange', ...s, ...ch }, 'untilEOT')]);

/** Protection from everything for a player (CR 702.16j) and a life total that can't change (CR 119.7, 119.8). */
const PROTECTED: PlayerRuleIR = { k: 'playerCant', who: 'you', what: 'protected' };
const LIFE_FIXED: PlayerRuleIR = { k: 'lifeCantChange', who: 'you' };
const shielded: P<StepIR[]>[] = [
  map(seq(player, lit("can't lose life"), duration), ([who, , dur]) => (dur === 'permanent' ? null : [ruleStep(who, { k: 'lifeCantChange', who, only: 'lose' }, dur)])),
  map(seq(lit("players can't lose life"), duration), ([, dur]) => (dur === 'permanent' ? null : [ruleStep('eachPlayer', { k: 'lifeCantChange', who: 'eachPlayer', only: 'lose' }, dur)])),
  // "Until that player's next turn, they gain protection from everything and their life total can't change".
  map(seq(lit("until that player's next turn"), punct(','), alt(lit('they gain'), lit('that player gains')), lit('protection from everything'), opt(seq(word('and'), alt(lit('their'), lit("that player's")), lit("life total can't change")))),
    ([, , , , life]) => [ruleStep('thatPlayer', PROTECTED, 'untilTheirNextTurn'), ...(life ? [ruleStep('thatPlayer', LIFE_FIXED, 'untilTheirNextTurn')] : [])]),
  map(seq(player, word('gain', 'gains'), lit('protection from everything'), duration), ([who, , , dur]) => (dur === 'permanent' ? null : [ruleStep(who, PROTECTED, dur)])),
  map(seq(duration, punct(','), player, word('gain', 'gains'), lit('protection from everything')), ([dur, , who]) => (dur === 'permanent' ? null : [ruleStep(who, PROTECTED, dur)])),
  map(seq(lit("your life total can't change"), duration), ([, dur]) => (dur === 'permanent' ? null : [ruleStep('you', LIFE_FIXED, dur)])),
  map(seq(duration, punct(','), lit("your life total can't change")), ([dur]) => (dur === 'permanent' ? null : [ruleStep('you', LIFE_FIXED, dur)])),
];

/** "Target opponent gains protection from everything until their next turn", with "their life total can't change" before or after it: until that player's own next turn begins (CR 611.2a-b). */
const theirShield: P<StepIR[]> = (() => {
  const until = lit('until their next turn');
  const one: P<PlayerRef> = map(player, (who) => (who === 'targetOpponent' || who === 'targetPlayer' || who === 'thatPlayer' ? who : null));
  const ones = alt<P<PlayerRef>[]>(map(lit("target opponent's"), () => 'targetOpponent' as const), map(lit("target player's"), () => 'targetPlayer' as const), map(alt(lit("that player's"), lit("that opponent's"), word('their')), () => 'thatPlayer' as const));
  const they = alt(word('they'), lit('that player'), lit('that opponent'));
  const safe = seq(word('gain', 'gains'), lit('protection from everything'));
  const fixed = seq(alt(word('their'), lit("that player's"), lit("that opponent's")), lit("life total can't change"));
  const safeThey = seq(opt(they), safe);
  const shield = (who: PlayerRef): StepIR => ruleStep(who, PROTECTED, 'untilTheirNextTurn');
  const life = (who: PlayerRef): StepIR => ruleStep(who, LIFE_FIXED, 'untilTheirNextTurn');
  // (Both of the same player: "that player" may be someone the event named, when a player was targeted.)
  return alt<P<StepIR[]>[]>(
    map(seq(one, safe, opt(until), word('and'), fixed, until), ([who]) => [shield(who), life(who)]),
    map(seq(one, safe, until), ([who]) => [shield(who)]),
    map(seq(ones, lit("life total can't change"), opt(until), word('and'), safeThey, until), ([who]) => [life(who), shield(who)]),
    map(seq(ones, lit("life total can't change"), until), ([who]) => [life(who)]),
    map(seq(until, punct(','), one, safe, opt(seq(word('and'), fixed))), ([, , who, , more]) => [shield(who), ...(more ? [life(who)] : [])]),
    map(seq(until, punct(','), ones, lit("life total can't change"), opt(seq(word('and'), safeThey))), ([, , who, , more]) => [life(who), ...(more ? [shield(who)] : [])]),
    map(seq(word('until'), ones, lit('next turn'), punct(','), safeThey, opt(seq(word('and'), fixed))), ([, who, , , , more]) => [shield(who), ...(more ? [life(who)] : [])]),
    map(seq(word('until'), ones, lit('next turn'), punct(','), fixed, opt(seq(word('and'), safeThey))), ([, who, , , , more]) => [life(who), ...(more ? [shield(who)] : [])]),
  );
})();

/** One instruction: "that player loses the game", "players can't gain life this turn", "spells you cast this turn cost {1} less to cast". */
export const playerSteps: P<StepIR[]> = alt<P<StepIR[]>[]>(
  map(seq(player, word('lose', 'loses'), lit('the game')), ([who]) => [{ op: 'loseGame' as const, who }]),
  map(seq(player, word('win', 'wins'), lit('the game')), ([who]) => [{ op: 'winGame' as const, who }]),
  // An effect with no end of its own lasts until the game does (CR 611.2a).
  map(lit('you have no maximum hand size for the rest of the game'), () => [ruleStep('you', { k: 'maxHandSize', who: 'you', n: null }, 'permanent')]),
  map(seq(lit('the next'), filterPhrase, lit('you cast this turn'), alt(
    map(lit("can't be countered"), () => 'uncounterable' as const), map(lit('can be cast as though it had flash'), () => 'flash' as const), map(lit('can be cast without paying its mana cost'), () => 'free' as const), map(lit('has convoke'), () => 'convoke' as const), map(lit('has improvise'), () => 'improvise' as const))),
  ([, f, , gets]) => (f.plural || f.f.zone !== 'stack' || f.f.controller !== undefined ? null : [ruleStep('you', { k: 'nextSpell', spells: withoutZone(f.f), who: 'you', gets, next: true }, 'untilEOT')])),
  map(seq(lit('you have no maximum hand size'), duration), ([, dur]) => (dur === 'permanent' ? null : [ruleStep('you', { k: 'maxHandSize', who: 'you', n: null }, dur)])),
  map(seq(lit('until your next turn'), punct(','), lit("your life total can't change and you gain protection from everything")), () => [
    ruleStep('you', { k: 'lifeCantChange', who: 'you' }, 'untilYourNextTurn'), ruleStep('you', { k: 'playerCant', who: 'you', what: 'protected' }, 'untilYourNextTurn')]),
  ...shielded,
  theirShield,
  map(seq(thisTurn, punct(','), hexproofSeen), ([, , r]) => [ruleStep(r.who, r, 'untilEOT')]),
  map(seq(cantSentence(anyone), duration), ([s, dur]) => cantSteps(s, dur)),
  // "That player can't gain life for the rest of the game" (CR 611.2a).
  map(seq(cantSentence(anyone), lit('for the rest of the game')), ([s]) => (s.cants.length === 1 && s.cants[0]?.what === 'gainLife' ? [ruleStep(s.who, { k: 'playerCant', who: s.who, what: 'gainLife' }, 'permanent')] : null)),
  map(seq(duration, punct(','), cantSentence(anyone)), ([dur, , s]) => cantSteps(s, dur)),
  // "You and permanents you control gain hexproof until end of turn" (CR 702.11b, 702.11d): what is controlled as it resolves (CR 611.2c).
  map(seq(lit('you and'), filterPhrase, lit('gain hexproof'), duration), ([, f, , dur]): StepIR[] | null => (!f.plural || f.f.controller !== 'you' || (f.f.zone !== undefined && f.f.zone !== 'battlefield') || dur === 'permanent' ? null
    : [ruleStep('you', { k: 'playerCant', who: 'you', what: 'beTargeted', by: 'opponents' }, dur), { op: 'grant', what: { t: 'each', filter: f.f }, abilities: [keywordAbility('hexproof')], dur }])),
  // "... gain hexproof from blue and hexproof from black until end of turn" (CR 702.11c-d): from those colours alone.
  map(seq(lit('you and'), filterPhrase, word('gain'), many(map(seq(lit('hexproof from'), colorWord), ([, color]) => color), word('and'), 1), duration), ([, f, , colors, dur]): StepIR[] | null => (!f.plural || f.f.controller !== 'you' || (f.f.zone !== undefined && f.f.zone !== 'battlefield') || dur === 'permanent' ? null
    : [ruleStep('you', { k: 'playerCant', who: 'you', what: 'beTargeted', by: 'opponents', colors }, dur), { op: 'grant', what: { t: 'each', filter: f.f }, abilities: colors.map((color) => keywordAbility('hexproof', { filter: { colors: [color] } })), dur }])),
  // "Until end of turn, damage that would reduce your life total to less than 1 reduces it to 1 instead".
  tapsThisTurn,
  map(seq(lit('until end of turn'), punct(','), lifeFloor), ([, , rule]) => [ruleStep('you', rule, 'untilEOT')]),
  map(seq(lit('until end of turn'), punct(','), keptUnspent), ([, , rule]) => (rule.who === 'you' ? [ruleStep('you', rule, 'untilEOT')] : null)),
  // "Creature spells you cast this turn can't be countered", "spells you control can't be countered this turn" (CR 101.2).
  map(seq(filterPhrase, opt(lit('you cast')), opt(thisTurn), CANT, lit('be countered'), opt(thisTurn)), ([f, cast, before, , , after]) => {
    if (!f.plural || f.f.zone !== 'stack' || (before === undefined) === (after === undefined) || (cast !== undefined && f.f.controller !== undefined)) return null;
    return [ruleStep('you', { k: 'objectCant', affected: { filter: cast === undefined ? f.f : { ...f.f, controller: 'you' } }, what: 'beCountered' }, 'untilEOT')];
  }),
  // "Spells you control can't be countered by blue or black spells this turn" (CR 101.2).
  map(seq(filterPhrase, CANT, lit('be countered by'), many(colorWord, word('or'), 1), word('spells'), thisTurn), ([f, , , colors]) => (!f.plural || f.f.zone !== 'stack' ? null
    : [ruleStep('you', { k: 'objectCant', affected: { filter: f.f }, what: 'beCountered', bySpells: { colors } }, 'untilEOT')])),
  // "Creatures you control can't be the targets of blue or black spells this turn": a rule for all there are and come to be (CR 611.2c).
  map(seq(filterPhrase, CANT, lit('be the (target|targets) of'), targetedBy, thisTurn), ([f, , , by]) => (!f.plural || (f.f.zone ?? 'battlefield') !== 'battlefield' ? null
    : [ruleStep('you', { k: 'objectCant', affected: { filter: f.f }, what: 'beTargeted', by }, 'untilEOT')])),
  map(seq(lit('for each planeswalker you control'), punct(','), lit('you may activate one of its loyalty abilities once this turn as though none of its loyalty abilities have been activated this turn')), () => [ruleStep('you', { k: 'loyaltyAgain' }, 'untilEOT')]),
  // "Damage can't be prevented this turn" (CR 615.12).
  map(seq(lit("damage can't be prevented"), thisTurn), () => [ruleStep('eachPlayer', { k: 'damageUnpreventable', who: 'eachPlayer' }, 'untilEOT')]),
  // "Until end of turn, creatures your opponents control can't enter from ..."
  map(seq(thisTurn, punct(','), cantEnter), ([, , mods]) => mods.flatMap((m) => ('rule' in m && m.rule.k === 'objectCant' ? [ruleStep('you', m.rule, 'untilEOT')] : []))),
  // "The next artifact creature spell and the next Vehicle spell you cast this turn have undaunted" (CR 702.125a), "... costs {2} less to cast" (CR 601.2f).
  map(seq(many(map(seq(lit('the next'), filterPhrase), ([, f]) => (f.plural || f.f.zone !== 'stack' || f.f.controller !== undefined ? null : withoutZone(f.f))), word('and'), 1), lit('you cast this turn'),
    alt(map(lit('(has|have) undaunted'), (): Pick<Change, 'delta' | 'reduce' | 'per' | 'life'> => ({ delta: [{ kind: 'generic', n: 1 }], reduce: true, per: { players: 'opponents' } })), map(seq(word('cost', 'costs'), change), ([, ch]) => ch))), ([list, , ch]): StepIR[] | null =>
    (ch.life !== undefined ? null : list.map((spells) => ruleStep('you', { k: 'costChange', spells, who: 'you', ...ch, next: true }, 'untilEOT')))),
  map(seq(lit('the next'), filterPhrase, lit('you cast this turn costs'), howMuch, word('less', 'more'), lit('to cast')), ([, f, , amount, dir]): StepIR[] | null =>
    (amount.x !== 'x' || f.plural || f.f.zone !== 'stack' || f.f.controller !== undefined ? null : [ruleStep('you', { k: 'costChange', spells: withoutZone(f.f), who: 'you', delta: amount.delta, reduce: dir === 'less', per: { x: true }, next: true }, 'untilEOT')])),
  // "{X} less to cast, where X is ...": what X is is said after the comma and put in by effect.ts (defineX).
  map(seq(theirSpells, thisTurn, word('cost', 'costs'), howMuch, word('less', 'more'), lit('to cast')), ([s, , , amount, dir]) => (amount.x !== 'x' ? null : costStep(s, { delta: amount.delta, reduce: dir === 'less', per: { x: true } }))),
  map(seq(theirSpells, thisTurn, word('cost', 'costs'), change), ([s, , , ch]) => costStep(s, ch)),
  map(seq(theirSpells, word('cost', 'costs'), change, thisTurn), ([s, , ch]) => costStep(s, ch)),
  map(seq(thisTurn, punct(','), theirSpells, word('cost', 'costs'), change), ([, , s, , ch]) => costStep(s, ch)),
);

/** "Spells", "creature spells": which spells the permission is for. */
const flashSpells: P<ObjectFilter> = map(filterPhrase, (f) => (f.plural && f.f.zone === 'stack' && f.f.controller === undefined ? withoutZone(f.f) : null));

/**
 * "You may play an additional land this turn" (CR 305.2): a permission, not something you may do
 * now, so it is read before the "you may ..." of an optional instruction.
 */
export const landPermission: P<StepIR[]> = alt<P<StepIR[]>[]>(
  // "You may cast spells this turn as though they had flash" (CR 601.3b, 611.2).
  // "Noncreature spells your opponents cast cost {2} more to cast until your next turn" (CR 611.2a).
  map(seq(castSpells, word('cost'), manaChange, lit('until your next turn')), ([s, , ch]) => {
    const step = costStep(s, ch)?.[0];
    return step?.op === 'playerRule' ? [{ ...step, dur: 'untilYourNextTurn' as const }] : null;
  }),
  map(seq(lit('you may cast'), flashSpells, thisTurn, lit('as though (they|it) had flash')), ([, spells]) => [ruleStep('you', { k: 'flashFor', who: 'you', spells }, 'untilEOT')]),
  map(seq(lit('you may cast'), flashSpells, lit('as though (they|it) had flash'), thisTurn), ([, spells]) => [ruleStep('you', { k: 'flashFor', who: 'you', spells }, 'untilEOT')]),
  map(seq(duration, punct(','), lit('you may cast'), flashSpells, lit('as though (they|it) had flash')), ([dur, , , spells]) => (dur === 'untilEOT' || dur === 'untilYourNextTurn' ? [ruleStep('you', { k: 'flashFor', who: 'you', spells }, dur)] : null)),
  map(lit('you may play an additional land this turn'), () => [ruleStep('you', { k: 'extraLandDrops', who: 'you', n: 1 }, 'untilEOT')]),
  map(lit('you may play x additional lands this turn'), () => [ruleStep('you', { k: 'extraLandDrops', who: 'you', n: 1, of: { x: true } }, 'untilEOT')]),
  map(seq(lit('you may play'), opt(lit('up to')), number, lit('additional lands this turn')), ([, , n]) => [ruleStep('you', { k: 'extraLandDrops', who: 'you', n }, 'untilEOT')]),
);
