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
import { abilitiesCost } from './abilityCosts.js';
import type { CostSymbol } from '@proxytable/shared';
import type { ZoneName } from '../../state.js';
import type { ConditionIR, CostIR, CostPart, ObjectFilter, Quantity, Ref, RuleModIR, StaticIR, StepIR, TriggerIR } from '../../ir.js';
import { keywordAbility } from '../../ir.js';
import { leaveForKind } from './leaveForKind.js';
import { colorWord } from './vocab.js';
import type { P } from './kit.js';
import { ahead, alt, end, lazy, lit, many, map, opt, punct, not, number, seq, tok, word } from './kit.js';
import { asLongAs, condition, whileFirst } from './condition.js';
import { cost, manaRun } from './cost.js';
import { addNot, filterPhrase, sortFilter } from './filter.js';
import { oneExiled } from './linked.js';
import type { KeywordRead } from './keyword.js';
import { forEach, withForEach, amount, equalTo, quantityPhrase } from './quantity.js';
import { counterKind } from './counterWords.js';
import { duration } from './duration.js';
import { aimedCard, objectRef, target } from './target.js';
import { castCommander, castEachMilled, castMilled } from './aside.js';

type Steps = StepIR[];
type Dur = 'untilEOT' | 'untilYourNextTurn' | 'untilEndOfYourNextTurn' | 'whileSource' | 'whileYouControlSource';
interface StaticRead { mods: StaticIR[]; cond?: ConditionIR; zone?: 'stack' | 'graveyard' }
const rule = (r: RuleModIR): StaticIR => ({ rule: r });
const dash = opt(alt(punct('—'), punct('-'), punct(':')));
const thisSpell = alt(lit('~'), lit('this spell'), lit('this card'));

/** "Spectacle {B}", "Escape—{G}{G}{U}{U}, Exile five other cards from your graveyard": the cost read whole or the line is not read. */
export const castKeywordReads: P<KeywordRead>[] = [
  map(seq(word('spectacle'), dash, cost), ([, , c]) => ({ kw: 'spectacle' as const, cost: c })),
  map(seq(word('escape'), dash, cost), ([, , c]) => ({ kw: 'escape' as const, cost: c })),
  map(seq(lit('level up'), cost), ([, c]) => ({ kw: 'levelUp' as const, cost: c })),
  // "Prototype {1}{W}{W} — 3/3" (CR 702.160a): the cost and the size of the inset frame.
  map(seq(word('prototype'), cost, dash, tok((tk) => (tk.k === 'pt' && /^\d+$/.test(tk.p) && /^\d+$/.test(tk.t) ? tk.p + '/' + tk.t : null))), ([, c, , size]) => (c.mana && c.parts.length === 0 ? { kw: 'prototype' as const, cost: c, arg: size } : null)),
  map(seq(lit('more than meets the eye'), dash, cost), ([, , c]) => ({ kw: 'castConverted' as const, cost: c })),
  map(seq(word('warp'), dash, cost), ([, , c]) => ({ kw: 'warp' as const, cost: c })),
  map(seq(word('dash'), dash, cost), ([, , c]) => ({ kw: 'dash' as const, cost: c })),
  map(seq(word('blitz', 'foretell', 'plot', 'madness', 'miracle', 'entwine', 'disturb', 'prowl', 'surge', 'freerunning', 'sneak', 'emerge'), dash, cost), ([kw, , c]) => ({ kw: kw as 'blitz' | 'foretell' | 'plot' | 'madness' | 'miracle' | 'entwine' | 'disturb' | 'prowl' | 'surge' | 'freerunning' | 'sneak' | 'emerge', cost: c })),
  // CR 702.47a: what it can be spliced onto.
  map(seq(lit('splice onto'), alt(map(word('arcane'), () => ({ subtypes: ['Arcane'] })), map(lit('instant or sorcery'), () => ({ types: ['instant' as const, 'sorcery' as const] }))), dash, cost), ([, f, , c]) => ({ kw: 'splice' as const, cost: c, filter: f })),
  // "Emerge from artifact {5}{B}{B}" (CR 702.119b): what is sacrificed.
  map(seq(lit('emerge from'), filterPhrase, dash, cost), ([, f, , c]) => (f.plural || f.f.zone !== undefined || f.f.controller !== undefined ? null : { kw: 'emerge' as const, cost: c, filter: f.f })),
  map(seq(word('morph', 'megamorph', 'disguise', 'bestow', 'mutate'), dash, cost), ([kw, , c]) => ({ kw: kw as 'morph' | 'megamorph' | 'disguise' | 'bestow' | 'mutate', cost: c })),
  map(seq(word('evoke', 'overload'), dash, cost), ([kw, , c]) => ({ kw: kw as 'evoke' | 'overload', cost: c })),
];

/** "creature and enchantment spells", "spells": what a permission is about, with no zone said. */
const spells: P<ObjectFilter> = map(filterPhrase, (f) => {
  if (f.f.zone !== 'stack' || !f.plural) return null;
  const out = { ...f.f };
  delete out.zone;
  return sortFilter(out);
});

/** "sorcery spells and Dragon spells": either kind. */
const eitherSpells: P<ObjectFilter> = (t, i, c) => {
  const one = spells(t, i, c);
  if (one) return one;
  const at = t.findIndex((tk, k) => k > i && tk.k === 'word' && tk.w === 'and');
  const a = at < 0 ? null : spells(t.slice(0, at), i, c);
  const b = a && a.i === at ? spells(t, at + 1, c) : null;
  return a && b ? { v: { anyOf: [a.v, b.v] }, i: b.i } : null;
};

/** "Dragon creature spells from your graveyard": what the spells are, or null when the words name no spells of your own graveyard. */
export function spellsFromYard(f: ObjectFilter): ObjectFilter | null {
  if (f.zone !== 'graveyard' || f.controller !== 'you') return null;
  const { zone: _zone, controller: _controller, ...cards } = f;
  return Object.keys(cards).length === 0 ? null : sortFilter(cards);
}

const GERUNDS: Readonly<Record<string, string>> = { sacrificing: 'sacrifice', exiling: 'exile', discarding: 'discard', tapping: 'tap', returning: 'return' };
/** "Sacrificing a land", "exiling three other cards from your graveyard": the cost it names. */
export const gerundCost: P<CostIR> = (t, i, c) => {
  const tk = t[i];
  const verb = tk?.k === 'word' ? GERUNDS[tk.w] : undefined;
  if (tk?.k !== 'word' || verb === undefined) return null;
  return cost([...t.slice(0, i), { ...tk, w: verb, raw: verb }, ...t.slice(i + 1)], i, c);
};
/** What becomes of a spell cast this way, and of which of them (absent: of every one). */
interface Then { then: 'tapped' | 'haste'; thenOf?: ObjectFilter }
/** ". If you cast a spell this way, that artifact enters tapped", "..., it gains haste until end of turn". */
export const thenThisWay: P<Then> = map(seq(punct('.'), lit('if you cast'), word('a', 'an'), filterPhrase, lit('this way'), punct(','), alt(
  map(seq(alt(lit('that (artifact|creature|permanent|enchantment)'), word('it')), lit('enters tapped')), () => 'tapped' as const),
  map(alt(lit('it gains haste until end of turn'), lit('that creature gains haste until end of turn')), () => 'haste' as const),
)), ([, , , f, , , then]) => {
  const { zone, ...of } = f.f;
  return f.plural || zone !== 'stack' ? null : { then, ...(Object.keys(of).length > 0 ? { thenOf: sortFilter(of) } : {}) };
});
/** The same, beside the permission: a description the permission gives of all its spells need not be asked again. */
export const thenOfCards = (cards: ObjectFilter, said: Then): Then => {
  const all = cards as Readonly<Record<string, unknown>>;
  return Object.entries(said.thenOf ?? {}).every(([k, v]) => JSON.stringify(all[k]) === JSON.stringify(v)) ? { then: said.then } : said;
};

/** Static abilities about what their controller may cast and see. */
const ownFlashbackCost = seq(punct('.'), lit('the flashback cost is equal to'), alt(word('its'), lit("that card's"), lit("the card's")), lit('mana cost'));
/** "Each instant and sorcery card in your graveyard gains flashback until end of turn. The flashback cost is equal to its mana cost" (CR 702.34a, 611.2c). */
export const gainsFlashback: P<StepIR[]> = map(seq(objectRef, word('gain', 'gains'), word('flashback'), duration, ownFlashbackCost), ([what, , , dur]) =>
  ((what.t === 'each' && what.filter.zone === 'graveyard') || (what.t === 'target' && what.req.filter?.zone === 'graveyard') ? [{ op: 'grant', what, abilities: [keywordAbility('flashback', { ownManaCost: true })], dur }] : null));

/** "You may pay {W}{U}{B}{R}{G} rather than pay the mana cost for spells you cast", "... eight {E} ... for permanent spells you cast" (CR 118.9). */
const plainAltCostOf: P<StaticRead> = map(seq(lit('you may'), alt<P<CostIR>[]>(map(seq(word('pay'), manaRun), ([, mana]) => ({ mana, parts: [] })), lazy(() => cost)), lit('rather than pay the mana cost for'), filterPhrase, opt(lit('you cast'))), ([, c, , f]) => {
  const { zone, controller, ...spells } = f.f;
  return !f.plural || zone !== 'stack' || (controller !== undefined && controller !== 'you') || c.tap || c.untap || c.parts.some((p) => p.k === 'unread') ? null : { mods: [rule({ k: 'altCostOf', who: 'you', spells: sortFilter(spells), cost: c })] };
});

/** "Once each turn", "once during each of your turns": how often such a leave is good. */
const howOften: P<{ once: true; ownTurn?: true }> = map(seq(alt(map(lit('once each turn'), () => false), map(lit('once during each of your turns'), () => true)), punct(',')), ([own]) => ({ once: true as const, ...(own ? { ownTurn: true as const } : {}) }));
const freely = alt(lit('without paying its mana cost'), lit('without paying their mana costs'), lit('without paying their mana cost'));
/** "a colorless spell you cast from your hand", "Dragon spells": what the leave is for, and from where they are cast. */
const leaveFor: P<{ spells: ObjectFilter; from?: ZoneName[]; one: boolean }> = map(seq(opt(word('a', 'an')), alt(
  // "A noncreature or Robot spell": of either kind.
  map(seq(filterPhrase, word('or'), filterPhrase), ([a, , b]) => (a.f.zone === undefined && !a.plural && b.f.controller === undefined ? { ...b, f: { ...(b.f.zone === undefined ? {} : { zone: b.f.zone }), anyOf: [a.f, withoutZone(b.f)] } as ObjectFilter } : null)),
  filterPhrase), opt(lit('you cast')), opt(alt(map(lit('from your hand'), () => 'hand' as const), map(lit('from exile'), () => 'exile' as const)))), ([one, f, , at]) => {
  const { zone, controller, ...spells } = f.f;
  if (f.plural === (one !== undefined) || (controller !== undefined && controller !== 'you')) return null;
  const from = at ?? (zone === 'hand' || zone === 'exile' ? zone : undefined);
  return (zone !== 'stack' && from === undefined) || (at !== undefined && zone !== 'stack') ? null : { spells: sortFilter(spells), one: one !== undefined, ...(from === undefined ? {} : { from: [from] }) };
});
type LeaveSaid = { spells: ObjectFilter; from?: ZoneName[]; one: boolean };
const leave = (often: { once: true; ownTurn?: true } | undefined, f: LeaveSaid, cost: CostIR): StaticRead | null =>
  // One spell is said with how often, and only then.
  (f.one !== (often !== undefined) ? null : { mods: [rule({ k: 'altCostOf', who: 'you', spells: f.spells, cost, ...(often ?? {}), ...(f.from ? { from: f.from } : {}) })] });
/** The permanents an offering takes: "a Fox", "an artifact" (CR 702.48a). */
const offered: P<ObjectFilter> = map(seq(word('a', 'an'), filterPhrase), ([, f]) => (f.plural || (f.f.zone ?? 'battlefield') !== 'battlefield' || f.f.controller !== undefined ? null : withoutZone(f.f)));
/** Offering in its own words (CR 702.48a): "You may cast this spell any time you could cast an instant by sacrificing a Fox and paying the difference in mana costs between this and the sacrificed Fox." */
const offering: P<StaticRead> = map(seq(lit('you may cast'), thisSpell, alt(lit('any time you could cast an instant'), lit('as though it had flash')), lit('by sacrificing'), offered,
  lit('and paying the difference in mana costs between this and the sacrificed'), filterPhrase, punct('.'), lit('mana cost includes color')), ([, , , , what, , again]) =>
  (JSON.stringify(withoutZone(again.f)) === JSON.stringify(what) ? { mods: [rule({ k: 'offering', what })] } : null));

const altCostOf: P<StaticRead> = alt<P<StaticRead>[]>(
  offering,
  // "You may pay {X} rather than pay the mana cost for Samurai spells you cast, where X is that spell's mana value" (CR 118.9).
  map(seq(lit('you may pay {X} rather than pay the mana cost for'), filterPhrase, lit('you cast'), punct(','), lit("where x is that spell's mana value")), ([, f]) =>
    (!f.plural || f.f.zone !== 'stack' || f.f.controller !== undefined ? null : { mods: [rule({ k: 'altCostOf', who: 'you', spells: withoutZone(f.f), cost: { parts: [] }, value: true })] })),
  plainAltCostOf,
  // "Once each turn, you may pay {0} rather than pay the mana cost for a spell you cast from exile" (CR 118.9, 601.2a).
  map(seq(howOften, lit('you may pay'), manaRun, lit('rather than pay the mana cost for'), leaveFor), ([often, , mana, , f]) => leave(often, f, { mana, parts: [] })),
  // "You may cast Dragon spells without paying their mana costs", "once during each of your turns, you may cast a noncreature spell from your hand without paying its mana cost".
  map(seq(opt(howOften), lit('you may cast'), leaveFor, freely), ([often, , f]) => leave(often, f, { parts: [] })),
  map(lit('the first spell each player casts during each of their turns may be cast without paying its mana cost'), () => ({ mods: [rule({ k: 'altCostOf', who: 'eachPlayer', spells: {}, cost: { parts: [] }, ownTurn: true, firstOfTurn: true })] })),
  // "Any player may cast creature spells with mana value 3 or less without paying their mana costs and as though they had flash" (CR 118.9, 601.3b).
  map(seq(lit('any player may cast'), leaveFor, freely, opt(lit('and as though they had flash'))), ([, f, , flash]) => (f.one || f.from ? null
    : { mods: [rule({ k: 'altCostOf', who: 'eachPlayer', spells: f.spells, cost: { parts: [] } }), ...(flash === undefined ? [] : [rule({ k: 'flashFor', spells: f.spells, who: 'eachPlayer' })])] })),
);
const withoutZone = (f: ObjectFilter): ObjectFilter => { const { zone: _zone, ...rest } = f; return sortFilter(rest); };
/** Whose hands are open. */
const openHands: P<StaticRead> = map(alt(
  map(lit('your opponents play with their hands revealed'), () => 'eachOpponent' as const), map(lit('players play with their hands revealed'), () => 'eachPlayer' as const),
  map(lit('play with your hand revealed'), () => 'you' as const)), (who) => ({ mods: [rule({ k: 'revealHands', who })] }));

export const castStatics: P<StaticRead>[] = [
  openHands,
  map(alt(lit('players play with the top card of their libraries revealed'), lit('each player plays with the top card of their library revealed')), () => ({ mods: [rule({ k: 'revealTop', who: 'eachPlayer' })] })),
  altCostOf,
  map(seq(word('each'), filterPhrase, word('has'), word('flashback'), ownFlashbackCost), ([, f]) => {
    const { zone, controller, ...cards } = f.f;
    return zone === 'graveyard' && controller === 'you' ? { mods: [rule({ k: 'yardFlashback', cards: sortFilter(cards), who: 'you' })] } : null;
  }),
  map(lit('you may cast aura spells with enchant creature as though they had flash'), () => ({ mods: [rule({ k: 'flashFor', spells: { subtypes: ['Aura'], trait: { enchants: 'creature' } }, who: 'you' })] })),
  // CR 601.3b. ("as though it had flash" of several spells is a slip the group makes.)
  map(seq(lit('you may cast'), spells, lit('as though'), word('it', 'they'), lit('had flash'), lazy(() => asLongAs)), ([, f, , , , cond]) => ({ mods: [rule({ k: 'flashFor', spells: f, who: 'you' })], cond })),
  map(seq(lit('you may cast'), eitherSpells, lit('as though'), word('it', 'they'), lit('had flash')), ([, f]) => ({ mods: [rule({ k: 'flashFor', spells: f, who: 'you' })] })),
  // "Any player may cast Sliver spells as though they had flash" (CR 601.3b).
  map(seq(lit('any player may cast'), alt(eitherSpells, spells), lit('as though'), word('it', 'they'), lit('had flash')), ([, f]) => ({ mods: [rule({ k: 'flashFor', spells: f, who: 'eachPlayer' })] })),
  // "As long as ~ is tapped, you may cast spells as though they had flash": the permission while the condition holds (CR 611.3a).
  map(seq(lazy(() => whileFirst), lit('you may cast'), spells, lit('as though'), word('it', 'they'), lit('had flash')), ([cond, , f]) => ({ mods: [rule({ k: 'flashFor', spells: f, who: 'you' })], cond })),
  // "You may cast ~ from your graveyard as long as you control a Zombie" (CR 601.2a, 113.6).
  map(seq(lit('you may cast ~ from your graveyard as long as'), lazy(() => condition)), ([, cond]) =>
    ({ mods: [rule({ k: 'castFrom', zone: 'graveyard', cards: { nameIsSelf: true }, who: 'you' })], cond, zone: 'graveyard' as const })),
  // "Nonartifact spells you cast have improvise" (CR 702.126a).
  map(seq(spells, lit('you cast have'), word('convoke', 'improvise', 'delve')), ([f, , by]) => ({ mods: [rule({ k: 'spellsHelped', spells: f, by: by as 'convoke' })] })),
  // "Enchantment spells you cast have affinity for Auras" (CR 702.41a): they cost {1} less for each you control.
  map(seq(spells, lit('you cast have affinity for'), filterPhrase), ([f, , per]) => (!per.plural || (per.f.zone !== undefined && per.f.zone !== 'battlefield') || per.f.controller !== undefined ? null
    : { mods: [rule({ k: 'costChange', spells: f, who: 'you', delta: [{ kind: 'generic', n: 1 }], reduce: true, per: { count: sortFilter({ ...per.f, controller: 'you' }) } })] })),
  // "Equip abilities you activate that target ~ cost {2} less to activate" (CR 602.2b, 601.2f).
  map(seq(lit('equip abilities you activate'), opt(lit('that target ~')), word('cost'), lazy(() => cost), lit('less to activate')), ([, self, , c]) => {
    const s = c.mana?.length === 1 && c.parts.length === 0 ? c.mana[0] : undefined;
    return s?.kind === 'generic' ? { mods: [rule({ k: 'equipLess', n: s.n, ...(self !== undefined ? { self: true as const } : {}) })] } : null;
  }),
  abilitiesCost,
  // "The first activated ability you activate during your turn that targets a creature you control costs {2} less to activate" (CR 601.2f, 602.2b).
  map(seq(alt(map(lit('the first activated ability you activate'), () => true), map(lit('activated abilities you activate'), () => false)), opt(lit('during your turn')), lit('that (targets|target)'), word('a', 'an'), filterPhrase, lit('(costs|cost)'), lazy(() => cost), lit('less to activate')), ([first, turn, , , f, , c]) => {
    const s = c.mana?.length === 1 && c.parts.length === 0 ? c.mana[0] : undefined;
    return s?.kind !== 'generic' || f.plural || (f.f.zone !== undefined && f.f.zone !== 'battlefield') ? null
      : { mods: [rule({ k: 'activateLess', n: s.n, targets: f.f, ...(first ? { first: true as const } : {}), ...(turn !== undefined ? { yourTurn: true as const } : {}) })] };
  }),
  // "Elemental permanent spells you cast from your hand gain evoke {4} as you cast them" (CR 702.74a).
  map(seq(spells, lit('you cast from your hand'), alt(lit('gain evoke'), lit('have evoke')), dash, cost, opt(lit('as you cast them'))), ([f, , , , c]) => (c.parts.some((p) => p.k === 'unread') ? null
    : { mods: [rule({ k: 'spellsEvoke', spells: f, cost: c })] })),
  // "You may cast ~ from your graveyard using its blitz ability" (CR 702.152a, 118.9a), or its mutate ability (CR 702.140a).
  map(seq(lit('you may cast ~ from your graveyard using its'), word('blitz', 'mutate', 'warp', 'bestow'), lit('ability')), ([, using]) => ({ mods: [rule({ k: 'castFrom', zone: 'graveyard', cards: { nameIsSelf: true }, who: 'you', using: using as 'blitz' })], zone: 'graveyard' as const })),
  // CR 401.5.
  // "You may look at (the top card of your library and at) face-down creatures you don't control any time" (CR 708.5).
  map(seq(lit('you may look at'), opt(lit('the top card of your library and at')), lit('face-down creatures'), alt(lit("you don't control"), lit('your opponents control')), lit('any time')), ([, top]) => ({ mods: [...(top !== undefined ? [rule({ k: 'lookAtTop', who: 'you' })] : []), rule({ k: 'lookAtFaceDown' })] })),
  map(seq(lit('you may look at the top card of your library'), opt(alt(lit('any time'), lit('at any time')))), () => ({ mods: [rule({ k: 'lookAtTop', who: 'you' })] })),
  map(lit('play with the top card of your library revealed'), () => ({ mods: [rule({ k: 'revealTop', who: 'you' })] })),
  // Only a spell cast from where spells are cast from (the hand, CR 601.2a): the description takes a
  // "from your graveyard" with it as a zone of its own, and that permission is not this one.
  map(seq(lit('once during each of your turns'), opt(punct(',')), lit('you may cast'), alt(map(lit('a spell from your hand'), () => 'any' as const), map(seq(word('a', 'an'), filterPhrase), ([, x]) => x)), lit('by paying life equal to its mana value rather than paying its mana cost')), ([, , , f]) => {
    if (f === 'any') return { mods: [rule({ k: 'castFrom', zone: 'hand', cards: {}, who: 'you', oncePerTurn: true, yourTurn: true, payLife: true })] };
    if (f.plural || f.f.zone !== 'stack' || f.f.controller !== undefined) return null;
    const { zone: _zone, ...cards } = f.f;
    return { mods: [rule({ k: 'castFrom', zone: 'hand', cards: sortFilter(cards), who: 'you', oncePerTurn: true, yourTurn: true, payLife: true })] };
  }),
  // "Once during each of your turns, you may cast ..." with a cost on top ("by sacrificing a land in addition to paying its other costs", CR 118.8), or with what becomes of the permanent.
  map(seq(lit('once during each of your turns'), opt(punct(',')), lit('you may cast'), word('a', 'an'), filterPhrase, word('by'), gerundCost, lit('in addition to paying its other costs')), ([, , , , f, , c]) => {
    const cards = f.plural ? null : spellsFromYard(f.f);
    return cards === null || c.mana || c.tap || c.untap || c.parts.some((p) => p.k === 'unread') ? null : { mods: [rule({ k: 'castFrom', zone: 'graveyard', cards, who: 'you', oncePerTurn: true, yourTurn: true, extra: c.parts })] };
  }),
  map(seq(lit('once during each of your turns'), opt(punct(',')), lit('you may cast'), word('a', 'an'), filterPhrase, thenThisWay), ([, , , , f, then]) => {
    const cards = f.plural ? null : spellsFromYard(f.f);
    return cards === null ? null : { mods: [rule({ k: 'castFrom', zone: 'graveyard', cards, who: 'you', oncePerTurn: true, yourTurn: true, ...thenOfCards(cards, then) })] };
  }),
  map(seq(lit('you may cast'), spells, lit('from the top of your library'), thenThisWay), ([, cards, , then]) => ({ mods: [rule({ k: 'castFrom', zone: 'library', cards, who: 'you', ...thenOfCards(cards, then) })] })),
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
    ({ mods: [rule({ k: 'castFrom', zone: 'exile', cards: {}, who: 'you', play: true, yourTurn: true, counter: 'stash', notOwned: true, anyMana: true })] })),
  map(seq(lit('once each turn'), punct(','), lit('you may play a card from exile with a collection counter on it if it was exiled by an ability you controlled'), punct(','), lit('and you may spend mana as though it were mana of any color to cast it')), () =>
    ({ mods: [rule({ k: 'castFrom', zone: 'exile', cards: {}, who: 'you', play: true, oncePerTurn: true, counter: 'collection', mine: true, anyMana: 'color' })] })),
  // "You may play cards exiled with ~", also only while something holds: "During your turn, as long as ..., you may play cards exiled with ~" (CR 607.2a, 611.3a).
  map(seq(many(lazy(() => whileFirst)), alt(
    map(alt(lit('you may play cards exiled with ~'), lit('you may play lands and cast spells from among cards exiled with ~')), () => true), map(lit('you may cast spells from among cards exiled with ~'), () => false))), ([conds, play]) =>
    ({ mods: [rule({ k: 'castFrom', zone: 'exile', cards: { linkedTo: 'exiled' }, who: 'you', ...(play ? { play: true as const } : {}) })], ...(conds.length === 0 ? {} : { cond: conds.length === 1 ? conds[0] as ConditionIR : { c: 'all' as const, conds } }) })),
  // "You may look at cards exiled with ~, and you may play lands and cast spells from among those cards" (CR 406.3, 607.2a).
  map(seq(lit('you may look at'), opt(word('the')), lit('cards exiled with ~'), opt(seq(opt(punct(',')), lit('and you may play lands and cast spells from among those cards')))), ([, , , plays]) =>
    ({ mods: [rule({ k: 'lookAtExiled' }), ...(plays === undefined ? [] : [rule({ k: 'castFrom', zone: 'exile', cards: { linkedTo: 'exiled' }, who: 'you', play: true })])] })),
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
  // "An opponent controls a Forest and you control a Swamp": both.
  map(seq(lazy(() => condition), word('and'), lazy(() => condition)), ([a, , b]): ConditionIR => ({ c: 'all', conds: [a, b] })),
  lazy(() => condition),
);


/** "Exile any number of blue cards from your hand": one of what may be given up, time after time. */
const givenEach: P<CostPart> = alt<P<CostPart>[]>(
  map(seq(word('sacrifice', 'exile', 'tap'), lit('any number of'), filterPhrase), ([verb, , f]): CostPart | null => {
    const { zone, controller, ...of } = f.f;
    if (!f.plural || (controller !== undefined && controller !== 'you')) return null;
    if (verb === 'exile') return zone === 'hand' ? { k: 'exile', what: { t: 'choose', filter: sortFilter({ ...of, zone }) }, n: 1 } : null;
    if (zone !== undefined && zone !== 'battlefield') return null;
    // "Any number of untapped creatures you control": only what the caster controls can be tapped for a cost (CR 118.3).
    return verb === 'tap' ? (controller === 'you' ? { k: 'tapOther', what: { t: 'choose', filter: sortFilter({ ...of, tapped: false }) }, n: 1 } : null) : { k: 'sacrifice', what: { t: 'choose', filter: of }, n: 1 };
  }),
  map(seq(lit('remove any number of'), counterKind, lit('counters from among'), filterPhrase), ([, kind, , f]): CostPart | null =>
    (f.plural && f.f.controller === 'you' && (f.f.zone === undefined || f.f.zone === 'battlefield') ? { k: 'removeCounters', kind, n: 1, among: f.f } : null)),
);

/** What a card says of its own casting (static.ts spellRule lists them). */
export const castSpellRules: P<StaticRead>[] = [
  // "You may cast ~ as though it had flash. If you cast it any time a sorcery couldn't have been cast, ..." (CR 601.3b, 603.7).
  map(seq(lit('you may cast'), thisSpell, lit('as though it had flash'), punct('.'), lit("if you cast it any time a sorcery couldn't have been cast"), punct(','), lit('the controller of the permanent it becomes sacrifices it at the beginning of the next cleanup step')),
    () => ({ mods: [rule({ k: 'flashIf', ifLate: 'sacrifice' })] })),
  map(seq(lit('if ~ would be destroyed'), punct(','), lit('regenerate it')), () => ({ mods: [rule({ k: 'regeneratesItself' })] })),
  map(lit("spells and abilities your opponents control can't cause their controller to search their library"), () => ({ mods: [rule({ k: 'cantCauseSearch' })] })),
  map(seq(lit('if an opponent would search a library'), punct(','), lit('that player searches the top'), number, lit('cards of that library instead')), ([, , , n]) => ({ mods: [rule({ k: 'searchTop', n })] })),
  map(seq(lit("players can't pay life to cast spells or"), opt(word('to')), lit('activate abilities'), opt(lit("that aren't mana abilities"))), ([, , , spared]) => ({ mods: [rule({ k: 'payBan', ...(spared !== undefined ? { notMana: true as const } : {}) })] })),
  map(lit('you can cast spells only during your turn'), () => ({ mods: [rule({ k: 'playerCant', who: 'you', what: 'cast', during: 'othersTurns' })] })),
  map(seq(lit("players can't pay life or sacrifice"), lazy(() => filterPhrase), lit('to cast spells or activate abilities')), ([, f]) => (f.plural && (f.f.zone === undefined || f.f.zone === 'battlefield') && f.f.controller === undefined ? { mods: [rule({ k: 'payBan', sacrifice: f.f })] } : null)),
  map(seq(lit("spells and abilities your opponents control can't cause you to discard cards"), opt(seq(lit('or sacrifice'), lazy(() => filterPhrase)))), ([, more]) => (more && Object.keys(withoutZone(more[1].f)).length > 0 ? null
    : { mods: [rule({ k: 'cantCauseDiscard' }), ...(more ? [rule({ k: 'cantCauseSacrifice', what: {} })] : [])] })),
  map(seq(lit("spells and abilities your opponents control can't cause you to sacrifice"), lazy(() => filterPhrase)), ([, f]) => (f.plural && (f.f.zone === undefined || f.f.zone === 'battlefield') && f.f.controller === undefined ? { mods: [rule({ k: 'cantCauseSacrifice', what: f.f })] } : null)),
  map(seq(lit("triggered abilities you control can't cause you to sacrifice or exile"), lazy(() => filterPhrase)), ([, f]) => {
    if (!f.plural || (f.f.zone ?? 'battlefield') !== 'battlefield' || f.f.controller !== 'you') return null;
    const { controller: _yours, ...what } = f.f;
    return { mods: [rule({ k: 'cantCauseSacrifice', what, yourTriggers: true })] };
  }),
  map(seq(lit("damage isn't removed from"), alt<P<Ref | { filter: ObjectFilter }>[]>(map(lit('~'), () => ({ t: 'self' as const })), map(filterPhrase, (f) => (f.plural && (f.f.zone === undefined || f.f.zone === 'battlefield') ? { filter: f.f } : null))), lit('during cleanup steps')), ([, who]) => ({ mods: [rule({ k: 'keepsDamage', affected: who })] })),
  map(seq(lit('you may cast'), thisSpell, lit('as though it had flash if x is'), number, lit('or less')), ([, , , n]) => ({ mods: [rule({ k: 'flashIf', xMost: n })] })),
  // "You may cast ~ as though it had flash if you control a Human", also with the condition first (CR 601.3b).
  map(seq(lit('you may cast'), thisSpell, lit('as though it had flash'), alt(word('if'), lit('as long as')), lazy(() => condition)), ([, , , , cond]) => ({ mods: [rule({ k: 'flashIf', cond })] })),
  map(seq(alt(word('if'), lit('as long as')), lazy(() => condition), punct(','), lit('you may cast'), thisSpell, lit('as though it had flash')), ([, cond]) => ({ mods: [rule({ k: 'flashIf', cond })] })),
  // "You may cast this card from your graveyard by paying {2}{W} rather than paying its mana cost" (CR 118.9, 113.6b).
  map(seq(lit('you may cast'), thisSpell, lit('from your graveyard by paying'), manaRun, lit('rather than paying its mana cost')), ([, , , mana]) =>
    ({ mods: [rule({ k: 'castFrom', zone: 'graveyard', cards: { nameIsSelf: true }, who: 'you', instead: { mana, parts: [] } })], zone: 'graveyard' as const })),
  // "You may cast this card from your graveyard by discarding a card in addition to paying its other costs" (CR 118.8, 601.2f).
  map(seq(lit('you may cast'), thisSpell, lit('from your graveyard by'), gerundCost, lit('in addition to paying its other costs')), ([, , , c]) =>
    (c.mana || c.tap || c.untap || c.parts.some((p) => p.k === 'unread') ? null : { mods: [rule({ k: 'castFrom', zone: 'graveyard', cards: { nameIsSelf: true }, who: 'you', extra: c.parts })], zone: 'graveyard' as const })),
  // "You may exile any number of blue cards from your hand, each taking {2} off" (CR 601.2b, 601.2f; the words are sameWords.ts's).
  map(seq(lit('as an additional cost to cast'), thisSpell, punct(','), lit('you may'), givenEach, punct(','), lit('each taking'), manaRun, lit('off')), ([, , , , part, , , mana]) => {
    const off = mana.length === 1 ? mana[0] : undefined;
    return off?.kind === 'generic' ? { mods: [rule({ k: 'sacrificeForLess', ...(off.n === 1 ? {} : { n: off.n }), part })] } : null;
  }),
  // CR 118.8: an additional cost its caster may leave unpaid. The cost is read whole or not at all.
  // "Spend only black mana on X.": of the spell's own cost (costs.ts genericOf).
  map(seq(lit('spend only'), colorWord, opt(seq(lit('and/or'), colorWord)), lit('mana on x')), ([, a, b]) => ({ mods: [rule({ k: 'additionalCost', cost: { parts: [], only: { part: 'x', colors: [a, ...(b ? [b[1]] : [])] } } })] })),
  map(seq(lit('as an additional cost to cast'), thisSpell, punct(','), lit('you may pay'), manaRun), ([, , , , mana]) => ({ mods: [rule({ k: 'additionalCost', cost: { parts: [], mana }, optional: true })] })),
  map(seq(lit('as an additional cost to cast'), thisSpell, punct(','), lit('you may'), opt(ahead(seq(word('sacrifice', 'exile', 'tap', 'remove'), lit('any number of')))), cost), ([, , , , anyNumber, c]) =>
    // ("You may sacrifice any number": none is a number, so nothing is asked twice, CR 601.2b. "You may discard X cards" is asked: the X may be the mana cost's too.)
    ({ mods: [rule({ k: 'additionalCost', cost: c, ...(anyNumber !== undefined && c.parts.length === 1 && c.parts.some((p) => 'n' in p && typeof p.n === 'object' && 'x' in p.n) ? {} : { optional: true as const }) })] })),
  // CR 118.9: another cost of mana for the card, on a condition; the condition is read or the line is not.
  map(seq(lit('you may cast'), thisSpell, lit('from your hand for'), manaRun, word('if'), altCondition), ([, , , mana, , cond]) =>
    ({ mods: [rule({ k: 'altCost', cost: { mana, parts: [] }, cond, from: 'hand' })] })),
  map(seq(lit('you may cast'), thisSpell, word('for'), manaRun, word('if'), altCondition), ([, , , mana, , cond]) =>
    ({ mods: [rule({ k: 'altCost', cost: { mana, parts: [] }, cond })] })),
  // Web-slinging in words (CR 702.188a): mana, and a tapped creature returned.
  map(seq(lit('you may cast'), thisSpell, word('for'), manaRun, lit("if you also return a tapped creature you control to its owner's hand")), ([, , , mana]) =>
    ({ mods: [rule({ k: 'altCost', cost: { mana, parts: [{ k: 'returnToHand', what: { t: 'choose', filter: { types: ['creature'], controller: 'you', tapped: true } }, n: 1 }] } })] })),
  // "If you control a Forest, rather than pay this spell's mana cost, you may have each other player gain 5 life" (the order is sameWordsTail.ts's).
  map(seq(opt(seq(word('if'), altCondition, punct(','))), lit('you may have'), alt(map(lit('an opponent'), () => 'anOpponent' as const), map(lit('each other player'), () => 'others' as const)), word('gain'), number, lit('life rather than pay'), alt(lit("this spell's mana cost"), lit("~ 's mana cost"))), ([when, , who, , n]) =>
    ({ mods: [rule({ k: 'altCost', cost: { parts: [{ k: 'givesLife', n, who }] }, ...(when ? { cond: when[1] } : {}) })] })),
  // The condition first, or none: "If you control a Swamp, you may pay 4 life rather than pay this
  // spell's mana cost", "If you control a commander, you may cast this spell without paying its mana cost" (CR 118.9).
  map(seq(opt(seq(word('if'), altCondition, punct(','))), lit('you may'), opt(seq(word('pay'), manaRun, word('and'))), cost, lit('rather than pay'), alt(lit("this spell's mana cost"), lit("~ 's mana cost"))), ([when, , pay, c]) =>
    (c.parts.some((p) => p.k === 'unread') || c.tap || c.untap || (pay && c.mana) ? null : { mods: [rule({ k: 'altCost', cost: pay ? { ...c, mana: pay[1] } : c, ...(when ? { cond: when[1] } : {}) })] })),
  map(seq(word('if'), altCondition, punct(','), lit('you may cast'), thisSpell, lit('without paying its mana cost'), opt(lit('and as though it had flash'))), ([, cond, , , , , quick]) =>
    ({ mods: [rule({ k: 'altCost', cost: { parts: [] }, cond, ...(quick === undefined ? {} : { quick: true as const }) })] })),
  map(seq(lit('you may pay'), manaRun, lit('rather than pay'), alt(lit("this spell's mana cost"), lit("~ 's mana cost")), word('if'), altCondition), ([, mana, , , , cond]) =>
    ({ mods: [rule({ k: 'altCost', cost: { mana, parts: [] }, cond })] })),
  // "... Spend only mana produced by Treasures to cast it this way." (CR 106.6).
  map(seq(lit('you may pay'), manaRun, lit('rather than pay'), alt(lit("this spell's mana cost"), lit("~ 's mana cost")), punct('.'), lit('spend only mana produced by treasures to cast it this way')), ([, mana]) =>
    ({ mods: [rule({ k: 'altCost', cost: { mana, parts: [], madeOnly: 'treasure' } })] })),
  // (After the one with its condition last, of which this would read only the first half.)
  map(seq(opt(seq(word('if'), altCondition, punct(','))), lit('you may pay'), manaRun, lit('rather than pay'), alt(lit("this spell's mana cost"), lit("~ 's mana cost"))), ([when, , mana]) =>
    ({ mods: [rule({ k: 'altCost', cost: { mana, parts: [] }, ...(when ? { cond: when[1] } : {}) })] })),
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
  // CR 611.2b: over as the source leaves, or as another player takes it.
  map(lit('for as long as you control ~'), () => 'whileYouControlSource' as const),
  map(lit('for as long as ~ remains on the battlefield'), () => 'whileSource' as const),
);
const unpaid = alt(lit('without paying its mana cost'), lit('without paying their mana costs'), lit('without paying their mana cost'));
const IT: Ref = { t: 'it' };
/** Leave to cast it for that long; `play`: a land too, `free`: without paying, `anyMana`: with mana of any type. */
const mayCast = (what: Ref, d: Dur | 'permanent', said: { play?: boolean; free?: boolean; anyMana?: boolean | 'color' | undefined; after?: 'exile' | 'bottom' | undefined }): Steps =>
  [{ op: 'mayCast', what, dur: d, ...(said.after ? { after: said.after } : {}), ...(said.play ? { play: true as const } : {}), ...(said.free ? { free: true as const } : {}), ...(said.anyMana ? { anyMana: said.anyMana } : {}) }];
/** "If that spell would be put into a graveyard, put it on the bottom of its owner's library instead" (CR 614.1a), of the spell the leave was for. */
const insteadOfYard: P<'exile' | 'bottom'> = map(seq(punct('.'), lit('if'), alt(lit('that spell'), lit('a spell cast this way')), lit('would be put into'), word('a', 'your'), word('graveyard'), opt(lit('this turn')), opt(punct(',')),
  alt(map(lit('exile it instead'), () => 'exile' as const), map(lit("put it on the bottom of its owner's library instead"), () => 'bottom' as const))), (x) => x[8]);
/** "..., and mana of any type can be spent to cast it" (CR 609.4b). */
const anyMana = seq(opt(punct(',')), alt(lit('and mana of any type can be spent to cast'), lit('and you may spend mana as though it were mana of any type to cast')), alt(lit('that spell'), lit('those spells'), word('it', 'them')));
/** "Cards exiled this way that other players own" (CR 108.3): what the instruction before exiled, where it still lies. */
const exiledThisWay: P<Ref> = map(seq(opt(lit('spells from among')), alt(lit('cards exiled this way'), lit('the cards exiled this way')), opt(alt(lit('that other players own'), lit("that you don't own"), lit('that your opponents own')))),
  ([, , whose]): Ref => ({ t: 'result', of: 'exiled', ...(whose ? { yours: 'not' as const } : {}) }));

/** Only right after "if you do,": straight after the exile itself, "the exiled card" is said as "that card" (compile.ts, sameWords.ts). */
const afterIfYouDo: P<true> = (t, i) => (t[i - 1]?.k === 'punct' && ['if', 'you', 'do'].every((w, n) => { const x = t[i - 4 + n]; return x?.k === 'word' && x.w === w; }) ? { v: true, i } : null);

/**
 * "You may cast that card this turn", "until end of turn, you may play it" (a permission, CR
 * 611.2), and "you may cast it without paying its mana cost" (cast now, while this resolves, CR
 * 608.2g). Read before the "you may ..." of an optional instruction: the first is no instruction
 * at all, and the second asks and casts in one.
 */
export const castPermission: P<Steps> = alt<P<Steps>[]>(
  map(seq(lit('you may'), word('cast', 'play'), alt(thoseCards, lit('spells from among those cards'), lit('spells from among the exiled cards')), dur, opt(unpaid), opt(lazy(() => spendAny)), opt(insteadOfYard)), ([, verb, , d, free, any, after]) => (free !== undefined && any !== undefined ? null : mayCast(IT, d, { play: verb === 'play', free: free !== undefined, anyMana: any, after }))),
  // (CR 716.3a: as the Adventure, and not as the creature.)
  map(seq(lit('you may cast'), word('it', 'them'), lit('from your graveyard'), opt(lit('as an adventure')), dur), ([, , , trip, d]) => [{ op: 'mayCast', what: IT, dur: d, yard: true, ...(trip ? { asAdventure: true as const } : {}) }]),
  map(seq(lit('you may'), word('cast', 'play'), thoseCards, unpaid, dur), ([, verb, , , d]) => mayCast(IT, d, { play: verb === 'play', free: true })),
  map(seq(dur, opt(punct(',')), lit('you may'), word('cast', 'play'), thoseCards, opt(alt(map(unpaid, () => 'free' as const), lazy(() => spendAny)))), ([d, , , verb, , how]) => mayCast(IT, d, { play: verb === 'play', free: how === 'free', anyMana: how === 'free' ? undefined : how })),
  // "For as long as that card remains exiled, you may cast it, and mana of any type can be spent to
  // cast it": the permission is the exiled object's and ends as it leaves (CR 400.7, 609.4b).
  map(seq(lit('for as long as'), thoseCards, lit('(remains|remain) exiled'), opt(punct(',')), lit('you may'), word('cast', 'play'), thoseCards, not(word('without', 'if')), opt(lazy(() => spendAny))), ([, , , , , verb, , , any]) => mayCast(IT, 'permanent', { play: verb === 'play', anyMana: any })),
  map(seq(lit('you may'), word('cast', 'play'), thoseCards, lit('for as long as it remains exiled'), opt(lazy(() => spendAny))), ([, verb, , , any]) => mayCast(IT, 'permanent', { play: verb === 'play', anyMana: any })),
  // Of the card its own cost exiled: the ability finds it there (CR 400.7j).
  map(lit('you may cast ~ for as long as it remains exiled'), () => mayCast({ t: 'self' }, 'permanent', {})),
  // "You may cast target Zombie creature card from your graveyard this turn" (CR 601.2a, 611.2).
  map(seq(dur, punct(','), lit('you may cast'), target, opt(unpaid)), ([d, , , what, free]) => (ownGraveyardCard(what) ? mayCast(what, d, { free: free !== undefined }) : null)),
  map(seq(lit('you may'), word('cast', 'play'), target, dur), ([, verb, what, d]) => (ownGraveyardCard(what) ? mayCast(what, d, { play: verb === 'play' }) : null)),
  lazy(() => exiledLeave),
  lazy(() => leaveForKind),
  // "Until end of turn, you may play cards exiled this way that other players own", "you may cast spells from among cards exiled this way this turn": they lie face up in exile; each goes to its owner's graveyard afterwards (CR 400.3, 601.2a).
  map(seq(dur, opt(punct(',')), lit('you may'), word('cast', 'play'), exiledThisWay, opt(anyMana), opt(unpaid)), ([d, , , verb, what, any, free]) => (verb === 'play' && free !== undefined ? null : mayCast(what, d, { play: verb === 'play', anyMana: any !== undefined, free: free !== undefined }))),
  map(seq(lit('you may'), word('cast', 'play'), exiledThisWay, dur, opt(anyMana)), ([, verb, what, d, any]) => mayCast(what, d, { play: verb === 'play', anyMana: any !== undefined })),
  // "Then you may cast a Hero or noncreature spell from among cards exiled with ~ without paying its mana cost" (CR 406.3b).
  map(seq(opt(word('then')), lit('you may cast'), word('a', 'an'), filterPhrase, lit('from among cards'), opt(lit('you own')), lit('exiled with ~'), opt(unpaid)), ([, , , f, , own, , free]): Steps | null => {
    const { zone, ...said } = f.f;
    const only: ObjectFilter = { ...said, ...(own !== undefined ? { owner: 'you' as const } : {}) };
    return f.plural || (zone !== undefined && zone !== 'stack') || only.controller !== undefined ? null : [{ op: 'castNow', what: { t: 'linked', key: 'exiled', all: true }, optional: true, ...(free !== undefined ? { free: true as const } : {}), ...(Object.keys(only).length > 0 ? { only } : {}) }];
  }),
  // "If you do, you may play the exiled card this turn, and mana of any type can be spent to cast it": what an instruction before exiled, whatever was done in between (CR 608.2c, 609.4b; thisWay.ts asks for that instruction).
  map(seq(afterIfYouDo, lit('you may'), word('cast', 'play'), lit('the exiled card'), dur, opt(lazy(() => spendAny))), ([, , verb, , d, any]) => mayCast({ t: 'result', of: 'exiled' }, d, { play: verb === 'play', anyMana: any })),
  map(seq(afterIfYouDo, dur, punct(','), lit('you may'), word('cast', 'play'), lit('the exiled card'), opt(lazy(() => spendAny))), ([, d, , , verb, , any]) => mayCast({ t: 'result', of: 'exiled' }, d, { play: verb === 'play', anyMana: any })),
  lazy(() => castFromZone),
  lazy(() => castMilled),
  lazy(() => castEachMilled),
  lazy(() => castCommander),
  lazy(() => ownersLeave),
  // "Whenever you discard a nonland card, you may cast it from your graveyard": as this resolves, for its cost (CR 608.2g).
  map(seq(lit('you may cast'), alt(word('it'), lit('that card')), lit('from your graveyard')), (): Steps => [{ op: 'castNow', what: IT, optional: true }]),
  map(seq(lit('you may cast'), thoseCards, unpaid), (): Steps => [{ op: 'castNow', what: IT, free: true, optional: true }]),
  // "You may cast that card. If you don't, ...", in the words sameWords.ts puts it in: as part of this, and for its cost (CR 601.2, 608.2g).
  map(seq(lit('you may cast'), thoseCards, lit('now or never')), (): Steps => [{ op: 'castNow', what: IT, optional: true }]),
  // "You may cast an instant or sorcery card exiled with ~, and mana of any type can be spent to cast that spell" (CR 607.2a, 608.2g, 609.4b).
  map(seq(lit('you may cast'), word('a', 'an'), filterPhrase, opt(unpaid), opt(anyMana)), ([, , f, free, any]): Steps | null => {
    if (f.plural || f.f.linkedTo !== 'exiled' || (free !== undefined && any !== undefined)) return null;
    const { zone: _z, linkedTo: _l, ...only } = f.f;
    return [{ op: 'castNow', what: { t: 'linked', key: 'exiled', ...(Object.keys(only).length > 0 ? { only } : {}) }, optional: true, ...(free !== undefined ? { free: true as const } : {}), ...(any !== undefined ? { anyMana: true as const } : {}) }];
  }),
  // "You may cast any number of spells from among cards exiled this way without paying their mana costs", then what each of those spells does to its owner.
  map(seq(lit('you may cast any number of spells from among'), opt(word('the')), lit('cards exiled this way'), unpaid), (): Steps => [{ op: 'castNow', what: { t: 'result', of: 'exiled' }, optional: true, free: true, any: true }]),
  map(lit('each player who owns a spell you cast this way loses life equal to its mana value'), (): Steps =>
    [{ op: 'eachOne', what: { t: 'result', of: 'cast' }, body: { steps: [{ op: 'loseLife', who: 'ownerOfIt', n: { stat: 'manaValue', of: IT } }] } }]),
  // "You may cast a spell with mana value 3 or less from your hand without paying its mana cost": chosen as this resolves, and cast during it (CR 608.2g).
  map(seq(opt(lit('you may')), word('cast'), word('a', 'an'), filterPhrase, unpaid), ([, , , f]): Steps | null => {
    if (f.f.zone !== 'hand') return null;
    const { zone: _stack, ...said } = f.f;
    // A land is no spell (CR 305.1).
    const filter = addNot({ ...said, zone: 'hand' }, { types: ['land'] });
    return filter && [{ op: 'chooses', who: 'you', filter, n: 1, upTo: true }, { op: 'castNow', what: IT, free: true, optional: true }];
  }),
  // "Until end of turn, you may cast a spell from among those cards", said of cards just milled, whoever's (thisWay.ts asks for a mill before it).
  map(alt(seq(lit('until end of turn'), punct(','), lit('you may cast a spell from among those cards')), lit('you may cast a spell from among those cards this turn')), (): Steps => [{ op: 'mayCast', what: { t: 'result', of: 'milled' }, dur: 'untilEOT', uses: 1 }]),
  // "You may cast any number of spells from your hand without paying their mana costs": one after another, each chosen in private (CR 608.2g).
  map(seq(opt(lit('you may')), lit('cast any number of'), filterPhrase, lit('without paying their mana costs')), ([, , f]): Steps | null => {
    if (!f.plural || f.f.zone !== 'hand') return null;
    const { zone: _hand, controller: _you, ...only } = f.f;
    return [{ op: 'castNow', what: { t: 'each', filter: { controller: 'you', zone: 'hand' } }, free: true, optional: true, any: true, ...(Object.keys(only).length > 0 ? { only } : {}) }];
  }),
  // Hideaway's other ability (CR 702.75, 607.2a): a land may be played only where one could be.
  map(seq(lit('you may'), word('cast', 'play'), lit('the exiled card'), unpaid), ([, verb]): Steps =>
    [{ op: 'castNow', what: { t: 'linked', key: 'exiled' }, free: true, optional: true, ...(verb === 'play' ? { play: true as const } : {}) }]),
);

/** A card of its controller's own graveyard, as a target. */
export function ownGraveyardCard(r: Ref): boolean {
  return r.t === 'target' && r.req.what === 'object' && r.req.min === 1 && r.req.max === 1 && r.req.filter?.zone === 'graveyard' && r.req.filter.controller === 'you';
}

/** "That player's" library, or that of an opponent the ability targets. */
const othersLibrary: P<Ref> = alt<P<Ref>[]>(
  map(lit("that player's"), (): Ref => ({ t: 'player', p: 'thatPlayer' })),
  map(lit("target opponent's"), (): Ref => ({ t: 'target', i: 0, req: { what: 'player', players: 'opponent', min: 1, max: 1, text: 'target opponent' } })),
);
const spendAny = alt(
  map(seq(opt(punct(',')), lit('and you may spend mana as though it were mana of any color to cast'), alt(lit('that spell'), lit('those spells'), word('it', 'them'))), () => 'color' as const),
  map(anyMana, () => true as const),
);

/** "If that spell would be put into a graveyard, exile it instead" (CR 614.1a), after the leave to cast it. */
export const ifYardExile = seq(lit('if'), alt(lit('that (spell|card)'), lit('a spell cast this way')), lit('would be put into'), alt(word('a', 'your', 'their'), lit("its owner's")), word('graveyard'), opt(lit('this turn')), opt(punct(',')), lit('exile it instead'));
const exiledAfter = seq(punct('.'), ifYardExile);
const kindThere: P<ObjectFilter> = map(seq(word('a', 'an'), filterPhrase, opt(alt(map(lit('from your hand'), () => 'hand' as const), map(lit('from your graveyard'), () => 'graveyard' as const))), opt(map(seq(lit('with mana value'), amount, lit('or less')), ([, n]) => n))), ([, f, from, most]) => {
  const zone = from ?? (f.f.zone === 'stack' ? undefined : f.f.zone);
  if (f.plural || (from !== undefined && f.f.zone !== 'stack') || (zone !== 'hand' && zone !== 'graveyard')) return null;
  if (from === undefined && f.f.controller !== 'you') return null;
  if (most !== undefined && (typeof most !== 'number' || f.f.manaValue !== undefined)) return null;
  return sortFilter({ ...f.f, zone, controller: 'you', ...(typeof most === 'number' ? { manaValue: ['<=', most] as ObjectFilter['manaValue'] } : {}) });
});
type Offered = { what: Ref; only?: ObjectFilter };
/** "You may cast an instant or sorcery spell with mana value less than or equal to the number of Spirits you control from a graveyard without paying its mana cost" (CR 608.2g). */
const castFromAny: P<Steps> = map(seq(lit('you may cast'), word('a', 'an'), filterPhrase, unpaid, opt(exiledAfter)), ([, , f, , exile]): Steps | null => {
  const { zone, manaValueVs, ...only } = f.f;
  const most = manaValueVs?.cmp === '<=' && typeof manaValueVs.n === 'object' && 'count' in manaValueVs.n && Object.keys(manaValueVs.n).length === 1 ? manaValueVs.n.count : undefined;
  if (f.plural || zone !== 'stack' || only.controller !== undefined || only.manaValue !== undefined || !most) return null;
  // "... Spirits you control from a graveyard": the last words are of the spell, as nobody controls a card in a graveyard (CR 109.4).
  const { zone: from, ...counted } = most;
  if (from !== 'graveyard' || counted.controller !== 'you') return null;
  return [{ op: 'castNow', what: { t: 'each', filter: { zone: 'graveyard' } }, optional: true, free: true, only, mv: { cmp: '<=', n: { count: counted } }, ...(exile ? { exile: true as const } : {}) }];
});
/**
 * What may be cast while the effect resolves, of a kind: "a spell with mana value 4 or less from your hand", which is
 * asked of the part of a card that would be cast (CR 709.3a, 716.3a: only), and "an instant or sorcery card from your
 * graveyard", which is asked of the card there.
 */
const kindToCast: P<Offered> = (toks, i, c) => {
  const read = kindThere(toks, i, c);
  if (read === null) return null;
  const { zone, controller, ...only } = read.v;
  if (!toks.slice(i, read.i).some((t) => t.k === 'word' && t.w === 'spell')) return { v: { what: { t: 'each', filter: read.v } }, i: read.i };
  return { v: { what: { t: 'each', filter: sortFilter({ controller, zone }) }, ...(Object.keys(only).length > 0 ? { only } : {}) }, i: read.i };
};
/**
 * "You may cast target instant or sorcery card from a graveyard without paying its mana cost",
 * "you may cast a spell with mana value 4 or less from your hand without paying its mana cost":
 * cast while this resolves (CR 608.2g), with where the spell goes afterwards when that is said.
 */
const castFromZone: P<Steps> = map(seq(lit('you may'), word('cast', 'play'), alt(map(alt(target, aimedCard), (ref): Offered => ({ what: ref })), kindToCast), opt(unpaid), opt(anyMana), opt(exiledAfter)), ([, verb, { what, only }, free, any, exile]): Steps | null => {
  // A land is played only where one could be (CR 305.2), from among a kind said by its card types it is not offered.
  if ((verb === 'play' && what.t !== 'target') || (free && any)) return null;
  if (what.t === 'target' && !(what.req.what === 'object' && what.req.max === 1 && what.req.filter?.zone === 'graveyard')) return null;
  return [{ op: 'castNow', what, optional: true, ...(verb === 'play' ? { play: true as const } : {}), ...(free ? { free: true as const } : {}), ...(any ? { anyMana: true as const } : {}), ...(exile ? { exile: true as const } : {}), ...(only ? { only } : {}) }];
});

/**
 * "For as long as that card remains exiled, its owner may play it. A spell cast by an opponent this way costs {2} more
 * to cast" (CR 601.2f, 611.2a): each card for its own owner.
 */
const ownersLeave: P<Steps> = map(seq(
  alt(map(seq(lit('for as long as'), thoseCards, lit('(remains|remain) exiled'), opt(punct(',')), lit('its owner may'), word('cast', 'play'), thoseCards), (x) => x[5]),
    map(seq(lit('for each of those cards'), punct(','), lit('its owner may'), word('cast', 'play'), lit('it for as long as it remains exiled')), (x) => x[3])),
  opt(alt(map(unpaid, () => ({ free: true as const })), map(seq(lit('by paying'), manaRun, lit('rather than paying its mana cost')), ([, mana]) => ({ cost: mana as CostSymbol[] })))),
  opt(map(seq(punct('.'), lit('a spell cast'), opt(lit('by an opponent')), lit('this way costs'), manaRun, lit('more to cast')), ([, , foes, , mana]) => ({ more: { mana: mana as CostSymbol[], ...(foes ? { foes: true as const } : {}) } }))),
), ([verb, paid, more]): Steps => [{ op: 'ownerMayCast', what: IT, ...(verb === 'play' ? { play: true as const } : {}), ...paid, ...more }]);

/** Leave to play what was just exiled, or what ~ has exiled, with the sentence about how it is paid for. */
const exiledLeave: P<Steps> = alt<P<Steps>[]>(
  // "You may play them without paying their mana costs for as long as they remain exiled. Mana of any type can be spent to cast a spell this way."
  map(seq(lit('for each card exiled this way'), punct(','), lit('you may'), word('play', 'cast'), lit('that card for as long as it remains exiled'), opt(spendAny)), ([, , , verb, , any]) => mayCast(IT, 'permanent', { play: verb === 'play', anyMana: any })),
  map(seq(lit('you may cast spells from among'), alt(lit('those'), lit('the exiled')), lit('cards for as long as they remain exiled'), opt(spendAny)), ([, , , any]) => mayCast(IT, 'permanent', { anyMana: any })),
  map(seq(lit('you may'), opt(lit('look at and')), word('play', 'cast'), alt(thoseCards, lit('the exiled (card|cards)')), lit('for as long as (it|they) (remains|remain) exiled'), alt(spendAny, map(seq(punct('.'), lit('if you cast a spell this way'), punct(','), lit('you may spend mana as though it were mana of any'), word('color', 'type'), lit('to cast it')), (x) => (x[4] === 'color' ? 'color' as const : true as const)))), ([, , verb, , , any]) =>
    mayCast(IT, 'permanent', { play: verb === 'play', anyMana: any })),
  map(seq(lit('you may look at and'), word('play', 'cast'), thoseCards, lit('for as long as (it|they) (remains|remain) exiled'), not(lit('without'))), ([, verb]) => mayCast(IT, 'permanent', { play: verb === 'play' })),
  map(seq(lit('you may'), word('play', 'cast'), alt(thoseCards, lit('the exiled (card|cards)')), opt(unpaid), lit('for as long as (it|they) (remains|remain) exiled'), opt(alt(anyMana, seq(punct('.'), lit('mana of any type can be spent to cast'), alt(lit('a spell'), lit('spells')), lit('this way'))))), ([, verb, , free, , any]) =>
    (free !== undefined && any !== undefined ? null : mayCast(IT, 'permanent', { play: verb === 'play', free: free !== undefined, anyMana: any !== undefined }))),
  // "Until end of turn, you may play cards exiled with ~. Spells you cast this way cost {2} less to cast."
  // "Until end of turn, you may play a card exiled with ~": which one is chosen as this resolves (CR 608.2d).
  map(alt(map(seq(lit('until end of turn'), opt(punct(',')), lit('you may play'), oneExiled(filterPhrase)), ([, , , r]) => r), map(seq(lit('you may play'), oneExiled(filterPhrase), lit('this turn')), ([, r]) => r)),
    (what): Steps => [{ op: 'mayCast', what, dur: 'untilEOT', play: true }]),
  map(seq(lit('until end of turn'), opt(punct(',')), lit('you may'), word('play', 'cast'), alt(lit('cards'), lit('spells from among cards')), lit('exiled with ~'), opt(map(seq(punct(','), lit('and you may spend mana as though it were mana of any color to cast those spells')), () => true)), opt(seq(punct('.'), lit('spells you cast this way cost'), manaRun, lit('less to cast')))), ([, , , verb, , , any, less]): Steps | null => // (Both at once is on no card.)
    any && less ? null :
    [{ op: 'mayCast', what: { t: 'linked', key: 'exiled', all: true }, dur: 'untilEOT', ...(any ? { anyMana: 'color' as const } : {}), ...(verb === 'play' ? { play: true as const } : {}), ...(less ? { less: less[2] as CostSymbol[] } : {}) }]),
);

/** "Exile the top two cards of target opponent's library face down", "target opponent exiles the top X cards of their library face down". */
const anOpponent: Ref = { t: 'target', i: 0, req: { what: 'player', players: 'opponent', min: 1, max: 1, text: 'target opponent' } };
const topFew: P<Quantity> = alt(map(lit('the top card'), () => 1 as Quantity), map(seq(lit('the top'), amount, word('cards')), ([, n]) => n));
const facedownTop: P<{ n: Quantity; of: Ref }> = alt<P<{ n: Quantity; of: Ref }>[]>(
  map(seq(word('exile'), topFew, word('of'), alt(othersLibrary, map(lit("each opponent's"), (): Ref => ({ t: 'player', p: 'eachOpponent' }))), lit('library face down')), ([, n, , of]) => ({ n, of })),
  map(seq(alt(map(lit('target opponent'), () => anOpponent), map(lit('that player'), (): Ref => ({ t: 'player', p: 'thatPlayer' }))), word('exiles'), topFew, lit('of their library face down')), ([of, , n]) => ({ n, of })),
);

/** Instructions of several sentences (effect.ts acrossSentences tries them before its own). */
export const castsAcross: P<Steps> = alt<P<Steps>[]>(
  ownersLeave,
  // "Exile target instant or sorcery card from your graveyard and copy it. You may cast the copy without paying its mana cost" (CR 707.12):
  // of what this effect exiled (settleThisWay sees that it did), or of one of those.
  map(seq(alt(map(seq(word('copy'), alt(word('it'), lit('that card'), lit('the exiled card'))), () => ({})), map(lit('choose one of them at random and copy it'), () => ({ random: true as const }))), punct('.'), lit('you may cast the copy'),
    alt(map(unpaid, () => ({ free: true as const })), map(seq(lit('by paying'), manaRun, lit('rather than paying its mana cost')), ([, mana]) => ({ instead: { mana, parts: [] } })),
      // Nothing said: for its mana cost (CR 601.2f); "that copy costs {2} less to cast".
      map(seq(punct('.'), lit('that copy costs'), manaRun, lit('less to cast')), ([, , mana]) => ({ less: mana })), map(ahead(alt(punct('.'), end)), () => ({})))),
    ([one, , , pay]): Steps => [{ op: 'castNow', what: { t: 'result', of: 'exiled' }, optional: true, copy: true, ...one, ...pay }]),
  // "Whenever you reveal an instant or sorcery card this way, copy that card and you may cast the copy": the card the event is about, where it is.
  map(seq(lit('copy that card and you may cast the copy'), opt(map(seq(punct('.'), lit('that copy costs'), manaRun, lit('less to cast')), ([, , mana]) => mana))), ([, less]): Steps =>
    [{ op: 'castNow', what: IT, optional: true, copy: true, ...(less ? { less } : {}) }]),
  // "Copy those cards. Cast the copies if able without paying their mana costs", "You may cast any number of the copies ...": each of them once.
  map(seq(word('copy'), alt(word('them'), lit('those cards'), lit('the exiled cards')), punct('.'),
    alt(map(seq(lit('you may cast'), opt(lit('any number of')), lit('the copies')), () => ({ optional: true as const })), map(seq(lit('cast the copies if able')), () => ({}))), lit('without paying their mana (cost|costs)')),
    ([, , , may]): Steps => [{ op: 'castNow', what: { t: 'result', of: 'exiled' }, any: true, copy: true, free: true, ...may }]),
  exiledLeave,
  lazy(() => leaveForKind),
  castFromZone,
  castFromAny,
  // "You may cast ~ from your graveyard" in an ability that works there (laterTimes.inferZone): as it resolves, its costs paid (CR 608.2g).
  map(lit('you may cast ~ from your graveyard'), (): Steps => [{ op: 'castNow', what: { t: 'self' }, optional: true }]),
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
    [{ op: 'impulse', who: 'you', n: 1, of: { t: 'player', p: 'eachOpponent' }, dur: 'permanent', anyMana: 'color' }]),
  // "Target opponent exiles the top three cards of their library. Until the end of your next turn, you may play those cards. If you cast a spell this way, ...".
  map(seq(alt(map(seq(lit('target opponent exiles the top'), amount, lit('cards of their library')), ([, n]) => ({ of: { t: 'target' as const, i: 0, req: { what: 'player' as const, players: 'opponent' as const, min: 1, max: 1, text: 'target opponent' } } as Ref, n })), map(seq(lit('exile the top'), amount, lit('cards of'), othersLibrary, word('library')), ([, n, , of]) => ({ of, n }))), breakWord, lit('until the end of your next turn'), opt(punct(',')), lit('you may play those cards'), punct('.'), lit('if you cast a spell this way'), opt(punct(',')), lit('mana of any type can be spent to cast it')), ([{ of, n }]): Steps =>
    [{ op: 'impulse', who: 'you', n, of, dur: 'untilEndOfYourNextTurn', anyMana: true }]),
  // "Exile the top card of that player's library. Until end of turn, you may cast that card and you may spend mana as though ..."
  map(seq(alt(map(lit('its controller exiles the top card of'), () => 'controllerOfIt' as const), map(lit('exile the top card of'), () => 'you' as const)), othersLibrary, word('library'), lit('face down'), breakWord, alt(lit('you may play that card'), lit('they may play that card')), lit('for as long as it remains exiled'), opt(punct(',')), lit('and mana of any type can be spent to cast it')), ([who, of]): Steps =>
    [{ op: 'impulse', who, n: 1, of, dur: 'permanent', anyMana: true, faceDown: true }]),
  map(seq(lit('each opponent who has'), amount, lit('or more poison counters exiles the top card of their library face down'), breakWord, lit('you may play those cards for as long as they remain exiled'), opt(punct(',')), alt(map(lit('and mana of any type can be spent to cast them'), () => true as const), map(lit('and you may spend mana as though it were mana of any color to cast them'), () => 'color' as const))), ([, n, , , , , any]): Steps | null =>
    (typeof n !== 'number' ? null : [{ op: 'impulse', who: 'you', n: 1, of: { t: 'player', p: 'eachOpponent' }, poisoned: n, dur: 'permanent', anyMana: any, faceDown: true }])),
  map(seq(lit('exile the top card of'), othersLibrary, word('library'), breakWord, lit('until end of turn'), opt(punct(',')), lit('you may cast that card'), spendAny), ([, of, , , , , , any]): Steps =>
    [{ op: 'impulse', who: 'you', n: 1, of, dur: 'untilEOT', castOnly: true, anyMana: any }]),
  // "... You may play that card for as long as it remains exiled, and you may spend mana as though ..."
  map(seq(lit('exile the top card of'), othersLibrary, word('library'), breakWord, lit('you may'), word('cast', 'play'), lit('that card for as long as it remains exiled'), spendAny), ([, of, , , , verb, , any]): Steps =>
    [{ op: 'impulse', who: 'you', n: 1, of, dur: 'permanent', anyMana: any, ...(verb === 'cast' ? { castOnly: true as const } : {}) }]),
  // "Exile the top X cards of target opponent's library. You may play lands and cast spells from among cards exiled this way ...": as it resolves.
  map(seq(lit('exile the top x cards of'), othersLibrary, word('library'), breakWord, lit('you may play lands and cast spells from among cards exiled this way without paying their mana costs')), ([, of]): Steps =>
    [{ op: 'impulse', who: 'you', n: { x: true }, of, dur: 'untilEOT', now: true }, { op: 'castNow', what: IT, free: true, optional: true, play: true, any: true }]),
  // "Exile the top two cards of target opponent's library face down. You may play those cards for as long as they remain exiled (, and you may spend mana ...)" (CR 406.3).
  map(seq(facedownTop, breakWord, lit('you may'), word('cast', 'play'), thoseCards, lit('for as long as (it|they) (remains|remain) exiled'), opt(spendAny),
    opt(alt(map(lit('. if you cast a spell this way , you may spend mana as though it were mana of any color to cast it'), () => 'color' as const), map(lit('. if you cast a spell this way , you may spend mana as though it were mana of any type to cast it'), () => true as const)))),
    ([{ n, of }, , , verb, , , any, more]): Steps | null => (any !== undefined && more !== undefined ? null
      : [{ op: 'impulse', who: 'you', n, of, dur: 'permanent', faceDown: true, ...(any ?? more ? { anyMana: any ?? more } : {}), ...(verb === 'cast' ? { castOnly: true as const } : {}) }])),
  // "... You may look at it for as long as it remains exiled": what may be done with it, another ability of ~ says (CR 406.3, 607.2a).
  map(seq(facedownTop, breakWord, lit('you may look at'), thoseCards, lit('for as long as (it|they) (remains|remain) exiled')), ([{ n, of }]): Steps =>
    [{ op: 'impulse', who: 'you', n, of, dur: 'permanent', now: true, linked: true, faceDown: true }]),
  map(seq(word('exile'), topCards, lit('face down'), breakWord, lit('you may look at'), thoseCards, lit('for as long as (it|they) (remains|remain) exiled')), ([, n]): Steps =>
    [{ op: 'exile', what: { t: 'top', n, who: 'you' }, faceDown: true, mayLook: true }]),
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
  // "Choose target card exiled with ~. You may cast that card this turn without paying its mana cost." (CR 607.2a)
  map(seq(word('choose'), target, punct('.'), lit('you may'), word('cast', 'play'), thoseCards, dur, opt(unpaid), opt(insteadOfYard)), ([, what, , , verb, , d, free, after]) =>
    (ownGraveyardCard(what) || (what.t === 'target' && what.req.min === 1 && what.req.max === 1 && what.req.filter?.linkedTo === 'exiled') ? mayCast(what, d, { play: verb === 'play', free: free !== undefined, after }) : null)),
);

/** "Sacrifice it unless it escaped" (CR 702.138c): said of the permanent itself as it enters. */
/** "that creature enters with two additional +1/+1 counters on it", "it enters with a number of additional ... equal to ...": of the spell spoken of (settleCast.ts keeps it to one). */
const spellEnters: P<Steps> = map(seq(alt(word('it'), lit('that (creature|permanent)')), lit('enters with'), alt(map(lit('a number of additional'), () => 0 as Quantity), map(lit('an additional'), () => 1 as Quantity), map(seq(amount, word('additional')), ([n]) => n)), counterKind, word('counter', 'counters'), lit('on it'), opt(alt(map(equalTo, (q) => ({ q })), map(forEach, (each) => ({ each }))))), ([, , n, kind, , , more]): Steps | null => {
  const q = more === undefined ? n : 'q' in more ? more.q : withForEach(n, more.each);
  return q === null || (n === 0) !== (more !== undefined && 'q' in more) ? null : [{ op: 'enterWith', what: IT, kind, n: q }];
});
/** "Whenever you cast an artifact creature spell, it gains sunburst" (CR 702.44a): what that does to the permanent it becomes. */
const gainsSunburst: P<Steps> = alt<P<Steps>[]>(map(lit('that spell gains sunburst'), () => [{ op: 'grant', what: IT, abilities: [keywordAbility('sunburst')], dur: 'permanent' }]), map(lit('it gains sunburst'), () => [{ op: 'enterWith', what: IT, kind: '+1/+1', n: { spent: 'colors', of: 'spell' } }]));
export const castClauses: P<Steps>[] = [
  spellEnters,
  gainsSunburst,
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
