// Static abilities (CR 604, 613): pumps and keyword grants for the card itself and for groups
// ("Other Soldiers you control get +1/+1", "Equipped creature gets +2/+0 and has flying"), rule
// changes ("~ can't block", "~ can't be blocked", CR 613.11) and the enters replacements ("~ enters
// tapped", "~ enters with two +1/+1 counters on it", CR 614.1c-d).
import { tokenPhrase, type TokenRead } from './token.js';
import { enchantedRef } from './referents.js';
import type { AbilityIR, ConditionIR, CostIR, KeywordId, ObjectFilter, Quantity, ReplacementIR, RuleModIR, StaticIR } from '../../ir.js';
import { keywordAbility, NONBASIC_LAND_TYPES } from '../../ir.js';
import type { CardType, Modification } from '../../state.js';
import type { Token } from '../lexer.js';
import { lex } from '../lexer.js';
import type { P } from './kit.js';
import { givenStatics } from './givenKeywords.js';
import { gerundCost, castSpellRules, castStatics, thenOfCards, thenThisWay } from './casts.js';
import { castFromAmong } from './castFromAmong.js';
import { castFromMore, castSelfFrom } from './castFromMore.js';
import { yardPlays } from './yardPlay.js';
import { ahead, alt, end, lazy, lit, longest, many, map, number, opt, punct, remembered, seq, tok, word } from './kit.js';
import { costChangeStatic, playerRuleStatic } from './playerRules.js';
import { besidesTypes, colorWord, keywordName, subtype, subtypeWord } from './vocab.js';
import { manaRun } from './cost.js';
import { ownAnyMana, anyMana } from './spending.js';
import { asLongAs, asLongAsIt, asLongAsItIs, condition, unless, whileFirst } from './condition.js';
import { cost, costPart } from './cost.js';
import { granted, kwAbility } from './effect.js';
import { filterPhrase, sortFilter } from './filter.js';
import { count, equalTo, forEach, whereX } from './quantity.js';
import { ofItsDefender, staticAmount, xPump } from './staticMore.js';
import { controlStatic, entersUnder } from './control.js';
import { castOnly, mostX } from './activateOnly.js';
import { combatChange, combatStatic, otherThan } from './combatRules.js';
import { becomeChange } from './become.js';
import { skipStatic } from './turns.js';
import { tapMadeStatic } from './manaMade.js';
import { keywordsAmong } from './keywordsAmong.js';
import { wideStatics } from './staticWide.js';
import { dayStatic, monarchStatic } from './designations.js';
import { generalReplacement } from './replacement.js';
import { replacementWhen } from './replacementWhen.js';
import { revealOrTapped } from './revealLand.js';
import { enterCopy } from './enterCopy.js';
import { enterCounters } from './enterCounters.js';

type Affected = { filter: ObjectFilter } | { t: 'self' } | { t: 'enchanted' } | { t: 'equipped' };

/** Who a static ability changes. */
/** "Equipment you control": the word is its own plural, so what follows tells ("an Equipment" has its article). */
const manyEquipment: P<Affected> = (t, i, c) => {
  const first = t[i];
  if (first?.k !== 'word' || first.w !== 'equipment') return null;
  const f = filterPhrase(t, i, c);
  const next = f ? t[f.i] : undefined;
  return f && next?.k === 'word' && ['have', 'get', 'are', 'gain', 'lose', "can't"].includes(next.w) ? { v: { filter: f.v.f }, i: f.i } : null;
};

/** Beside "crews Vehicles ..." alone, which says nothing of saddling (CR 702.122a, 702.171a). */
const SADDLES_TOO = 'saddles mounts and crews vehicles as though its power were';

export const affected: P<Affected> = remembered(alt<P<Affected>[]>(
  manyEquipment,
  // "~ and creatures you control have hexproof": either.
  map(seq(lit('~ and'), filterPhrase), ([, f]) => (f.plural && f.f.controller === 'you' ? { filter: { anyOf: [{ nameIsSelf: true as const }, f.f] } } : null)),
  map(lit('~'), () => ({ t: 'self' as const })),
  enchantedRef('creature', 'permanent', 'land', 'artifact', 'planeswalker'),
  map(lit('equipped creature'), () => ({ t: 'equipped' as const })),
  map(seq(word('each', 'all'), filterPhrase), ([, f]) => ({ filter: f.f })),
  otherThan,
  // "Skeletons you control and other Zombies you control": either.
  map(seq(filterPhrase, word('and'), filterPhrase), ([a, , b]) => (a.plural && b.plural ? { filter: { anyOf: [a.f, b.f] } } : null)),
  map(filterPhrase, (f) => (f.plural ? { filter: f.f } : null)),
));

const addPT: P<[Quantity, Quantity]> = tok((tk) => {
  if (tk.k !== 'pt' || !/^[+-]\d+$/.test(tk.p) || !/^[+-]\d+$/.test(tk.t)) return null;
  // "+0"/"-0" both mean no change; plain 0, never -0.
  return [Number(tk.p) + 0, Number(tk.t) + 0];
});

/** One or more subtypes in the singular: "Zombie", "Human Wizard". */
const subtypes1: P<string[]> = (t, i, c) => {
  const out: string[] = [];
  let at = i;
  for (;;) {
    const r = subtypeWord(c.ownSubtypes)(t, at, c);
    if (!r) break;
    out.push(r.v.subtype);
    at = r.i;
  }
  return out.length > 0 ? { v: out, i: at } : null;
};

/** "can attack as though it didn't have defender". */
const asThoughNoDefender = lit("can attack as though (it|they) (didn't|doesn't|don't) have defender");

const pumpMod = (who: Affected, [p, t]: [Quantity, Quantity]): StaticIR => ({ layer: '7c', affected: who, modify: { k: 'addPT', power: p, toughness: t } });
const grantMod = (who: Affected, abilities: AbilityIR[]): StaticIR => ({ layer: '6', affected: who, modify: { k: 'addAbilities', abilities } });
const rule = (r: RuleModIR): StaticIR => ({ rule: r });
/** "That many ... tokens", of each of these kinds: nothing else said of them. */
const asManyOf = (all: readonly TokenRead[]): { mods: StaticIR[] } | null => (all.every((t) => typeof t.n === 'object' && 'bound' in t.n && t.n.bound === 'amount' && !t.tapped && !t.attacking && !t.attachTo && !t.spec.copyOf)
  ? { mods: [rule({ k: 'copyEquippedTokens', tokens: all.map((t) => t.spec) })] } : null);

/** "Creatures" alone leaves nobody out; Walls, artifact creatures and creatures with flying do. */
const saysMore = (f: ObjectFilter): boolean => Object.keys(f).length > 1 || f.subtypes !== undefined || f.allTypes !== undefined;

const onEach = alt(word('it', 'them'), lit('that creature'));
const forEachOwn: P<Quantity> = alt<P<Quantity>[]>(
  map(seq(lit('for each'), lazy(() => counterKind), lit('counter on'), onEach), ([, kind]): Quantity => ({ ofEach: 'counters', kind })),
  // "For each counter on it": of every kind together.
  map(seq(lit('for each counter on'), onEach), (): Quantity => ({ ofEach: 'counters', kind: '*' })),
  map(lit('for each of (its|their) colors'), (): Quantity => ({ ofEach: 'colors' })),
  map(seq(lit('for each'), colorWord, lit('mana symbol in its mana cost')), ([, color]): Quantity => ({ ofEach: 'symbols', color })),
  map(lit('for each point of bushido it has'), (): Quantity => ({ ofEach: 'bushido' })),
  // (The description takes "with the same name as that creature" along with it: here that creature is each one that gets the bonus.)
  map(seq(lit('for each other'), lazy(() => filterPhrase)), ([, { f: { sharesNameWith, ...f }, plural }]): Quantity | null =>
    (plural || sharesNameWith?.t !== 'it' || (f.zone ?? 'battlefield') !== 'battlefield' ? null : { ofEach: 'named', filter: f })),
  // "for each other creature on the battlefield that shares at least one creature type with it" (CR 205.3m).
  map(seq(lit('for each other'), lazy(() => filterPhrase)), ([, { f: { sharesTypeWith, cardTypes, notRef: _n, zone, ...f }, plural }]): Quantity | null =>
    (plural || cardTypes || sharesTypeWith?.t !== 'it' || (zone ?? 'battlefield') !== 'battlefield' ? null : { ofEach: 'kin', filter: f })),
  map(seq(lit('for each'), lazy(() => filterPhrase)), ([, { f: { attachedTo, ...f }, plural }]): Quantity | null =>
    (plural || attachedTo !== 'it' || (f.zone ?? 'battlefield') !== 'battlefield' ? null : { ofEach: 'attached', filter: f })),
  // "For every seven Foods you control": one for each seven of them, the rest counts for nothing (CR 107.1a).
  map(seq(lit('for every'), number, lazy(() => filterPhrase)), ([, parts, { f, plural }]): Quantity | null =>
    (!plural || parts < 2 || (f.zone ?? 'battlefield') !== 'battlefield' ? null : { half: { count: f }, parts })),
  map(seq(lit('for each of its creature types'), punct(','), lit('to a maximum of'), number), ([, , , max]): Quantity => ({ ofEach: 'creatureTypes', max })),
);

/** One change: "gets +1/+1", "has flying and ward {2}", "can't block", "attacks each combat if able". */
const change = (who: Affected): P<StaticIR[]> => alt<P<StaticIR[]>[]>(
  combatChange(who),
  // "get -1/-1 for each slime counter on them", "for each of its colors", "for each other creature you control with the same name as that creature": of each its own.
  map(seq(word('get', 'gets'), addPT, forEachOwn), ([, [p, t], q]): StaticIR[] | null => {
    const times = (k: Quantity): Quantity | null => (typeof k !== 'number' ? null : k === 0 ? 0 : k === 1 ? q : { times: k, of: q });
    const [power, toughness] = [times(p), times(t)];
    return ('t' in who && ((who.t === 'self' && !(typeof q === 'object' && 'half' in q)) || (typeof q === 'object' && 'ofEach' in q && q.ofEach === 'attached'))) || power === null || toughness === null ? null : [pumpMod(who, [power, toughness])];
  }),
  // "gets +1/+1 for each blessing counter on ~": the change, so many times over (CR 613.4c).
  // "+1/+1 for each creature you control and +1/+1 for each Aura you control": two changes of the same kind.
  map(seq(word('get', 'gets'), opt(lit('an additional')), addPT, forEach, opt(seq(word('and'), addPT, forEach))), ([, , pt, n, more]) => {
    const each = ([p, t]: [Quantity, Quantity], q: Quantity): StaticIR | null => {
      // "~ gets +1/+1 for each oil counter on it": on itself.
      if ('t' in who && who.t === 'self' && typeof q === 'object' && 'countersOn' in q && q.countersOn.t === 'it') q = { ...q, countersOn: { t: 'self' } };
      if (!staticAmount(ofItsDefender(who, q)) || typeof p !== 'number' || typeof t !== 'number') return null;
      const times = (k: number): Quantity => (k === 0 ? 0 : k === 1 ? q : { times: k, of: q });
      return pumpMod(who, [times(p), times(t)]);
    };
    const mods = [each(pt, n), ...(more ? [each(more[1], more[2])] : [])];
    return mods.every((m): m is StaticIR => m !== null) ? mods : null;
  }),
  // "gains +0/+4" is a slip for "gets".
  map(seq(word('get', 'gets', 'gain', 'gains'), opt(lit('an additional')), addPT), ([, , pt]) => [pumpMod(who, pt)]),
  map(seq(word('have', 'has', 'gain', 'gains'), granted), ([, ab]) => [grantMod(who, ab)]),
  map(lit("can't attack or block"), () => [rule({ k: 'cantAttack', affected: who }), rule({ k: 'cantBlock', affected: who })]),
  map(lit("can't block"), () => [rule({ k: 'cantBlock', affected: who })]),
  map(seq(lit("can't attack you"), opt(alt(lit('or planeswalkers you control'), lit('or a planeswalker you control')))), ([, pw]) =>
    [rule({ k: 'cantAttack', affected: who, defender: 'you', ...(pw !== undefined ? { planeswalkers: true as const } : {}) })]),
  // "Can't attack its owner or planeswalkers its owner controls" (CR 108.3, 508.1c).
  map(seq(lit("can't attack (its|their) (owner|owners)"), opt(lit('or planeswalkers its owner controls'))), ([, pw]) =>
    [rule({ k: 'cantAttack', affected: who, defender: 'owner', ...(pw !== undefined ? { planeswalkers: true as const } : {}) })]),
  map(lit("can attack players who attacked you during their last turn as though (it|they) (didn't|doesn't|don't) have defender"), () => [rule({ k: 'ignoresDefender', affected: who, defender: 'attackedYou' })]),
  map(asThoughNoDefender, () => [rule({ k: 'ignoresDefender', affected: who })]),
  map(seq(lit('can attack'), opt(lit('your opponents and planeswalkers your opponents control')), alt(lit('as though (it|they) had haste'), lit('as though those creatures had haste'))), ([, foes]) => [rule({ k: 'attacksAsHasty', affected: who, ...(foes ? { foes: true as const } : {}) })]),
  map(lit("can't attack"), () => [rule({ k: 'cantAttack', affected: who })]),
  map(lit('(is|are) goaded'), () => [rule({ k: 'mustAttack', affected: who, goad: true })]),
  map(seq(lit("can't be blocked by"), filterPhrase), ([, f]) => (f.plural ? [rule({ k: 'cantBeBlockedBy', affected: who, by: f.f })] : null)),
  // "except by creatures with flying": whatever is not one of those can't block it (CR 509.1b).
  map(seq(lit("can't be blocked except by"), filterPhrase), ([, f]) => (f.plural && !f.f.not && saysMore(f.f) ? [rule({ k: 'cantBeBlockedBy', affected: who, by: { not: f.f } })] : null)),
  map(lit('(is|are) every basic land type in addition to (its|their) other types'), () =>
    [{ layer: '4' as const, affected: who, modify: { k: 'addTypes' as const, supertypes: [], types: [], subtypes: ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'] } }]),
  map(seq(lit('(has|have) all activated abilities of all'), word('creature', 'land', 'artifact'), lit('cards exiled with'), alt(lit('~'), word('it'))), ([, w]) => [{ layer: '6' as const, affected: who, modify: { k: 'addLinkedActivated' as const, ...(w === 'creature' ? {} : { cards: w as 'land' | 'artifact' }) } }]),
  // "Of all cards exiled with it", "of the exiled card"; of permanents; of the top card a condition just named (settleMore.ts).
  map(seq(lit('(has|have) all loyalty abilities of'), opt(word('all')), filterPhrase), ([, , f]) => (f.plural && (f.f.zone ?? 'battlefield') === 'battlefield' && f.f.linkedTo === undefined
    ? [{ layer: '6' as const, affected: who, modify: { k: 'addActivatedOf' as const, of: f.f, only: 'loyalty' as const } }] : null)),
  map(seq(lit('(has|have) all activated abilities of'), alt<P<Modification>[]>(
    map(alt(seq(lit('all cards exiled with'), alt(lit('~'), word('it'))), lit('the exiled card')), () => ({ k: 'addLinkedActivated' as const, cards: 'any' as const })),
    map(lit('that card'), () => ({ k: 'addActivatedOf' as const, of: 'topCard' as const })),
    // "Of all creature cards in all graveyards", "of all cards in exile with brain counters on them": printed on those cards (CR 109.3).
    map(seq(word('all'), filterPhrase), ([, f]) => (f.plural && (f.f.zone === 'graveyard' || f.f.zone === 'exile') && f.f.linkedTo === undefined && staticAmount({ count: { ...f.f, zone: 'graveyard' } }) ? { k: 'addActivatedOf' as const, of: f.f } : null)),
    // "Each other creature with a +1/+1 counter on it".
    map(seq(word('each'), filterPhrase), ([, f]) => (!f.plural && (f.f.zone ?? 'battlefield') === 'battlefield' && f.f.linkedTo === undefined ? { k: 'addActivatedOf' as const, of: f.f } : null)),
    map(seq(opt(word('all')), filterPhrase, opt(alt(map(lit('except mana abilities'), () => 'mana' as const), map(lit('except for loyalty abilities'), () => 'loyalty' as const)))), ([, f, except]) =>
      (f.plural && (f.f.zone ?? 'battlefield') === 'battlefield' && f.f.linkedTo === undefined ? { k: 'addActivatedOf' as const, of: f.f, ...(except ? { except } : {}) } : null)))),
  ([, modify]) => [{ layer: '6' as const, affected: who, modify }]),
  // "Has all loyalty abilities of all other planeswalkers on the battlefield", "has the loyalty abilities of ~" (CR 606.3: each once a turn, of the permanent that has them).
  map(seq(lit('(has|have)'), alt<P<ObjectFilter | null>[]>(map(lit('the loyalty abilities of ~'), () => ({ nameIsSelf: true as const })),
    map(seq(lit('all loyalty abilities of all'), filterPhrase), ([, f]) => (f.plural && (f.f.zone ?? 'battlefield') === 'battlefield' && f.f.linkedTo === undefined ? f.f : null)))), ([, of]) =>
    (of === null ? null : [{ layer: '6' as const, affected: who, modify: { k: 'addActivatedOf' as const, of, only: 'loyalty' as const } }])),
  map(lit('(is|are) every land type in addition to (its|their) other types'), () =>
    [{ layer: '4' as const, affected: who, modify: { k: 'addTypes' as const, supertypes: [], types: [], subtypes: ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest', ...NONBASIC_LAND_TYPES] } }]),
  map(lit('is every nonbasic land type'), () =>
    [{ layer: '4' as const, affected: who, modify: { k: 'addTypes' as const, supertypes: [], types: [], subtypes: [...NONBASIC_LAND_TYPES] } }]),
  // "All nonland permanents are the chosen color" (CR 105.3, 614.12).
  map(lit('(is|are) the chosen color'), () => [{ layer: '5' as const, affected: who, modify: { k: 'setColors' as const, colors: [], chosenColor: true as const } }]),
  // "~ is also a Cleric, Rogue, Warrior, and Wizard" (CR 205.1b).
  map(seq(lit('is also'), word('a', 'an'), many(subtypes1, alt(seq(punct(','), opt(word('and'))), word('and')), 1)), ([, , subs]) =>
    [{ layer: '4' as const, affected: who, modify: { k: 'addTypes' as const, supertypes: [], types: [], subtypes: subs.flat() } }]),
  map(lit('(is|are) every creature type'), () => [{ layer: '4' as const, affected: who, modify: { k: 'everyCreatureType' as const } }]),
  // "is an Insect artifact creature with base power and toughness 0/1 and has indestructible, and it loses all other abilities, card types, and creature types" (CR 205.1a, 613.1d, 613.1f): what it loses first, so what it is given stays.
  map(seq(word('is'), word('a', 'an'), subtypes1, opt(word('artifact')), lit('creature with base power and toughness'), tok((tk) => (tk.k === 'pt' && /^\d+$/.test(tk.p) && /^\d+$/.test(tk.t) ? [Number(tk.p), Number(tk.t)] as const : null)),
    lit('and has indestructible'), opt(punct(',')), lit('and it loses all other abilities'), punct(','), lit('card types'), punct(','), lit('and creature types')), ([, , subs, art, , [p, t]]): StaticIR[] => [
    { layer: '4', affected: who, modify: { k: 'setTypes', supertypes: null, types: art !== undefined ? ['artifact', 'creature'] : ['creature'], subtypes: subs } },
    { layer: '6', affected: who, modify: { k: 'removeAbilities', which: 'all' } },
    grantMod(who, [kwAbility({ kw: 'indestructible' })]),
    { layer: '7b', affected: who, modify: { k: 'setPT', power: p, toughness: t } },
  ]),
  // "is a Wizard in addition to its other types" (CR 205.1b), "is green in addition to its other colors" (CR 105.3).
  map(seq(word('is', 'are'), opt(word('a', 'an')), subtypes1, besidesTypes), ([, , subs]) =>
    [{ layer: '4' as const, affected: who, modify: { k: 'addTypes' as const, supertypes: [], types: [], subtypes: subs } }]),
  map(seq(word('is', 'are'), colorWord, lit('in addition to (its|their) other colors')), ([, color]) =>
    [{ layer: '5' as const, affected: who, modify: { k: 'addColors' as const, colors: [color] } }]),
  map(lit("can't be blocked"), () => [rule({ k: 'cantBeBlocked', affected: who })]),
  map(seq(lit("its activated abilities can't be activated"), opt(lit("unless they're mana abilities"))), ([, mana]) => [rule({ k: 'cantActivate', affected: who, ...(mana ? { exceptMana: true as const } : {}) })]),
  map(seq(alt(lit('crews vehicles as though its power were'), lit(SADDLES_TOO)), number, word('greater')), ([how, n]) => [rule({ k: 'crewBonus', affected: who, n, ...(how === SADDLES_TOO ? { saddles: true as const } : {}) })]),
  map(lit('(attacks|attack) each combat if able'), () => [rule({ k: 'mustAttack', affected: who })]),
  // "Attacks an opponent with the most life among your opponents each combat if able" (CR 508.1d).
  map(seq(lit('(attacks|attack) an opponent with the most life'), opt(lit('among your opponents')), lit('each combat if able')), () => [rule({ k: 'mustAttackMost', affected: who })]),
  map(lit('(blocks|block) each combat if able'), () => [rule({ k: 'mustBlock', affected: who })]),
  map(lit("doesn't untap during its controller's untap step unless that player is the monarch"), () => [rule({ k: 'doesntUntap', affected: who, unlessMonarch: true })]),
  map(seq(alt(lit("doesn't untap during"), lit("don't untap during"), lit('does not untap during')),
    alt(lit('your untap step'), lit("its controller's untap step"), lit("it's controller's untap step"), lit("their controller's untap step"), lit("their controllers' untap (step|steps)"), lit("their controller's untap steps"))),
  () => [rule({ k: 'doesntUntap', affected: who })]),
  // "lose haste", "loses all abilities", "have base power and toughness 1/1", "is a 4/4 Giant creature" (become.ts).
  lazy(() => becomeChange(who)),
);

/** Bare keywords after a joiner: "gets +2/+2 and trample" (the verb left out). */
const bareGrant = (who: Affected): P<StaticIR[]> => map(granted, (ab) => [grantMod(who, ab)]);

const joiner = alt(seq(punct(','), word('and')), punct(','), word('and'));

/** What the affected objects get, joined by commas and "and". */
const changes = (who: Affected): P<StaticIR[]> => (t, i, c) => {
  const first = change(who)(t, i, c);
  if (!first) return null;
  const mods = [...first.v];
  let at = first.i;
  for (;;) {
    const j = joiner(t, at, c);
    if (!j) break;
    // "it can attack as though it didn't have defender and it can't be blocked".
    const again = 'filter' in who ? null : word('it')(t, j.i, c);
    const next = change(who)(t, again?.i ?? j.i, c) ?? bareGrant(who)(t, j.i, c);
    if (!next) break;
    mods.push(...next.v);
    at = next.i;
  }
  return { v: mods, i: at };
};

/** After what a static ability does: "as long as ...", "if ...", "during your turn", "during turns other than yours" (CR 611.3a). */
const heldWhileOther: P<ConditionIR> = alt<P<ConditionIR>[]>(map(seq(alt(lit('as long as'), word('if')), condition), ([, k]) => k),
  map(lit('during extra turns'), () => ({ c: 'extraTurn' as const })),
  map(alt(lit('during your turn'), lit('on your turn')), () => ({ c: 'yourTurn' as const })), map(alt(lit('during turns other than yours'), lit("during your opponents' turns")), () => ({ c: 'not' as const, cond: { c: 'yourTurn' as const } })));
const heldWhile: P<ConditionIR> = alt<P<ConditionIR>[]>(asLongAs, heldWhileOther);
/** "Enchanted creature has shroud as long as it's untapped": "it" is that creature. */
const itIs = (t: 'enchanted' | 'equipped'): P<ConditionIR> => alt<P<ConditionIR>[]>(heldWhileOther, map(asLongAsIt, (k) => {
  const said = JSON.stringify(k).replaceAll('{"t":"self"}', `{"t":"${t}"}`);
  // Whether it ever dealt damage is kept only for a permanent whose own ability asks (turnFacts.ts).
  return said.includes('"dealtEver"') ? null : JSON.parse(said) as ConditionIR;
}));
const whileEnchanted = itIs('enchanted');
const whileEquipped = itIs('equipped');

export type StaticRead = { mods: StaticIR[]; cond?: ConditionIR; zone?: 'stack' | 'graveyard' | 'exile' };

/** "<affected> <changes> [as long as <condition>]", or the condition first. */
/** Keywords that work as a spell is cast, or on the stack. */
const OF_SPELLS: readonly string[] = ['cascade', 'storm', 'gravestorm', 'demonstrate', 'convoke', 'improvise', 'delve', 'replicate', 'squad'];
/** "As long as two or more Equipment are attached to it", "... it's blocking or blocked by a Goblin or Orc" (CR 301.5, 509.1g): of ~ or of what it is attached to. */
const asLongAsNearIt = (on: 'self' | 'host'): P<ConditionIR> => alt<P<ConditionIR>[]>(
  map(seq(lit('as long as'), alt(map(seq(number, lit('or more')), ([n]) => ['>=', n] as const), map(seq(word('exactly'), number), ([, n]) => ['=', n] as const)), lazy(() => filterPhrase), lit('(is|are) attached to it')), ([, [cmp, n], f]) =>
    ((n > 1 && !f.plural && f.f.subtypes?.join() !== 'Equipment') || f.f.attachedTo || (f.f.zone ?? 'battlefield') !== 'battlefield' ? null : { c: 'compare', a: { count: { ...f.f, attachedTo: on } }, cmp, b: n })),
  map(seq(lit("as long as it's blocking or blocked by"), word('a', 'an'), lazy(() => filterPhrase)), ([, , f]) =>
    (f.plural || f.f.inCombatWith || (f.f.zone ?? 'battlefield') !== 'battlefield' ? null : { c: 'compare', a: { count: { ...f.f, types: ['creature'], inCombatWith: { t: on === 'self' ? 'self' : 'equipped' } } }, cmp: '>=', b: 1 })),
);
const affectedChanges: P<StaticRead> = alt<P<StaticRead>[]>(
  // "As long as ~ is in your graveyard and you control a Mountain, creatures you control have haste": it works from there (CR 113.6b).
  (t, i, c) => {
    const where = seq(alt(lit('as long as ~ is in your graveyard'), lit('as long as this card is in your graveyard')), opt(seq(word('and'), condition)), punct(','))(t, i, c);
    const rest = where ? affectedChanges(t, where.i, c) : null;
    if (!where || !rest || rest.v.cond || rest.v.zone || rest.v.mods.some((m) => 'rule' in m) || JSON.stringify(rest.v.mods).includes('"t":"self"')) return null;
    const cond = where.v[1]?.[1];
    return { v: { mods: rest.v.mods, zone: 'graveyard', ...(cond ? { cond } : {}) }, i: rest.i };
  },
  // "~ and enchanted creature each get +1/+1 ...": the same for both.
  (t, i, c) => {
    const both = seq(lit('~ and'), word('enchanted', 'equipped'), word('creature'), opt(word('each')))(t, i, c);
    if (!both) return null;
    const other = { t: both.v[1] as 'enchanted' | 'equipped' };
    const own = changes({ t: 'self' })(t, both.i, c);
    const its = changes(other)(t, both.i, c);
    if (!own || !its || own.v.some((m) => 'rule' in m)) return null;
    const cond = opt(asLongAs)(t, own.i, c) as { v: ConditionIR | undefined; i: number };
    const mods = [...own.v, ...its.v];
    return { v: cond.v ? { mods, cond: cond.v } : { mods }, i: cond.i };
  },
  (t, i, c) => {
    const a = affected(t, i, c);
    if (!a) return null;
    const ch = changes(a.v)(t, a.i, c);
    // "This spell has cascade as long as ...": of the spell, and a static ability of the permanent says nothing about that (CR 113.6).
    if (!ch || ('t' in a.v && a.v.t === 'self' && ch.v.some((m) => 'modify' in m && m.modify.k === 'addAbilities' && m.modify.abilities.some((x) => x.kind === 'keyword' && OF_SPELLS.includes(x.kw))))) return null;
    // "~ can't be blocked if you control a Spacecraft": of a static ability "if" says what "as long as" says (CR 611.3a).
    // "Each untapped creature you control gets +0/+2 as long as it's not attacking": "it" is each of them, which no condition here can say.
    const cond = opt('t' in a.v ? (a.v.t === 'self' ? heldWhile : a.v.t === 'enchanted' ? whileEnchanted : a.v.t === 'equipped' ? whileEquipped : heldWhileOther) : heldWhileOther)(t, ch.i, c) as { v: ConditionIR | undefined; i: number };
    // "Equipped creature gets +3/+0 as long as it's legendary", "each land gets +2/+2 as long as it's a creature": what each is itself.
    const fits = cond.v ? null : asLongAsItIs(t, ch.i, c);
    const one = 't' in a.v ? a.v : null;
    const about = one && ch.v.every((m) => !('rule' in m)) ? asLongAsNearIt(one.t === 'self' ? 'self' : 'host')(t, ch.i, c) : null;
    if (about && about.i > cond.i) return { v: { mods: ch.v, cond: about.v }, i: about.i };
    if (fits && one) return { v: { mods: ch.v, cond: { c: 'is', what: one, filter: fits.v } }, i: fits.i };
    if (fits) return ch.v.every((m) => !('rule' in m) && (m.layer === '6' || m.layer.startsWith('7'))) ? { v: { mods: ch.v.map((m) => ({ ...m, fits: fits.v })) }, i: fits.i } : null;
    return { v: cond.v ? { mods: ch.v, cond: cond.v } : { mods: ch.v }, i: cond.i };
  },
  (t, i, c) => {
    const cond = whileFirst(t, i, c);
    if (!cond) return null;
    const rest = affectedChanges(t, cond.i, c);
    if (rest) return !rest.v.cond ? { v: { mods: rest.v.mods, cond: cond.v }, i: rest.i } : null;
    // "As long as ~ is renowned, it has double strike": after the condition "it" is the card itself.
    // After "as long as enchanted creature is a Warrior" it is that creature.
    const k = cond.v;
    if (k.c !== 'is' || (k.what.t !== 'self' && k.what.t !== 'enchanted' && k.what.t !== 'equipped')) return null;
    const it = word('it')(t, cond.i, c);
    const ch = it ? changes({ t: k.what.t })(t, it.i, c) : null;
    return ch ? { v: { mods: ch.v, cond: cond.v }, i: ch.i } : null;
  },
);

/** Whether a condition speaks of the source and of nothing else "it" could be (CR 611.3a). */
const aboutSource = (k: ConditionIR): boolean => {
  if (k.c === 'not') return aboutSource(k.cond);
  if (k.c === 'all' || k.c === 'any') return k.conds.every((x) => aboutSource(x) || x.c === 'yourTurn') && k.conds.some(aboutSource);
  if (k.c === 'is' || k.c === 'attacked') return k.what.t === 'self';
  if (k.c === 'turnFact') return JSON.stringify(k.fact).includes('"by":{"t":"self"}');
  if (k.c !== 'compare' || typeof k.a !== 'object') return false;
  return ('countersOn' in k.a && k.a.countersOn.t === 'self') || ('stat' in k.a && k.a.of.t === 'self') || ('count' in k.a && k.a.count.linkedTo === 'exiled');
};
const [SELF_TOKEN, IS_TOKEN] = lex('~ is') as [Token, Token];
/** "As long as ~ has three or more +1/+1 counters on it, it has flying", "..., it can attack as though it didn't have defender": "it" is the source. */
const whileAsIt: P<StaticRead> = (t, i, c) => {
  const cond = whileFirst(t, i, c);
  if (!cond || !aboutSource(cond.v)) return null;
  const it = word('it', "it's")(t, cond.i, c);
  if (!it) return null;
  const said = [...t.slice(0, cond.i), SELF_TOKEN, ...(it.v === 'it' ? [] : [IS_TOKEN]), ...t.slice(it.i)];
  const r = alt<P<StaticRead>[]>(affectedChanges, ruleChange, combatStatic(affected), xPump)(said, cond.i, c);
  return r && !r.v.cond && !r.v.zone ? { v: { ...r.v, cond: cond.v }, i: r.i - (it.v === 'it' ? 0 : 1) } : null;
};

/** "Any number of lands" (CR 305.2): more than anybody holds. */
export const ANY_NUMBER_OF_LANDS = 1000;
const spellsYouCast: P<{ spells: ObjectFilter; who: 'you' | 'eachOpponent' }> = map(
  seq(filterPhrase, alt(map(lit('you cast'), () => 'you' as const), map(lit('your opponents cast'), () => 'eachOpponent' as const), map(lit('opponents cast'), () => 'eachOpponent' as const))),
  ([f, w]) => {
    if (f.f.zone !== 'stack') return null;
    const spells = { ...f.f };
    delete spells.zone;
    return { spells: sortFilter(spells), who: w };
  },
);

/**
 * "Creatures with power less than ~'s power can't block creatures you control", "creatures your opponents
 * control without flying or reach can't block creatures with power 2 or less" (CR 509.1b): the blockers named first.
 */
/** With a cost to block instead ("... unless you pay {1}", CR 509.1d) it is no restriction: combatRules.ts reads that. */
const cantBlockThem: P<StaticRead> = (t, i, c) => {
  const read = neverBlockThem(t, i, c);
  return read && costsToBlock(t, read.i, c) ? null : read;
};
const costsToBlock: P<unknown> = alt<P<unknown>[]>(lit('unless you pay'), lit('unless their controller pays'));
const neverBlockThem: P<StaticRead> = (t, i, c) => {
  // "~ can block only creatures with flying": it is kept from every other creature.
  const only = seq(lit('~ can block only creatures with'), keywordName)(t, i, c);
  if (only) return { v: { mods: [rule({ k: 'cantBeBlockedBy', affected: { filter: { types: ['creature'], not: { keyword: only.v[1] as KeywordId } } }, by: { nameIsSelf: true } })] }, i: only.i };
  const over = lit("~ can't block creatures with power greater than ~ 's power")(t, i, c);
  if (over) return { v: { mods: [rule({ k: 'cantBeBlockedBy', affected: { filter: { types: ['creature'] } }, by: { nameIsSelf: true }, byPower: '<' })] }, i: over.i };
  // "~ can't block creatures with power 2 or greater": of those creatures, it is what can't block them.
  const some = seq(lit("~ can't block"), filterPhrase)(t, i, c);
  if (some?.v[1].plural && some.v[1].f.zone === undefined) return { v: { mods: [rule({ k: 'cantBeBlockedBy', affected: { filter: some.v[1].f }, by: { nameIsSelf: true } })] }, i: some.i };
  // "~ can't block or be blocked by creatures with power 2 or greater": both ways.
  const ways = seq(lit("~ can't block or be blocked by"), filterPhrase)(t, i, c);
  if (ways?.v[1].plural && ways.v[1].f.zone === undefined) return { v: { mods: [rule({ k: 'cantBeBlockedBy', affected: { filter: ways.v[1].f }, by: { nameIsSelf: true } }), rule({ k: 'cantBeBlockedBy', affected: { t: 'self' }, by: ways.v[1].f })] }, i: ways.i };
  // "Creatures with power greater than ~'s power can't block it", "~ can't block creatures with power greater than ~'s power".
  const strong = lit("creatures with power greater than ~ 's power can't block (it|~)")(t, i, c);
  if (strong) return { v: { mods: [rule({ k: 'cantBeBlockedBy', affected: { t: 'self' }, by: {}, byPower: '>' })] }, i: strong.i };
  // "Creatures with flying can block only creatures with flying": they are kept from every other creature.
  const kept = seq(lit('creatures with'), keywordName, lit('can block only creatures with'), keywordName)(t, i, c);
  if (kept) return { v: { mods: [rule({ k: 'cantBeBlockedBy', affected: { filter: { types: ['creature'], not: { keyword: kept.v[3] as KeywordId } } }, by: { types: ['creature'], keyword: kept.v[1] as KeywordId } })] }, i: kept.i };
  const weak = seq(lit("creatures with power less than ~ 's power can't block"), alt<P<Affected>[]>(map(word('it'), () => ({ t: 'self' as const })), map(lit('~'), () => ({ t: 'self' as const })), map(filterPhrase, (f) => (f.plural ? { filter: f.f } : null))))(t, i, c);
  if (weak) return { v: { mods: [rule({ k: 'cantBeBlockedBy', affected: weak.v[1], by: {}, byPower: '<', ...('filter' in weak.v[1] ? { ofSource: true as const } : {}) })] }, i: weak.i };
  // "without flying or reach": the description takes "without flying" with it.
  return map(seq(filterPhrase, opt(seq(word('or'), keywordName)), lit("can't block"), alt<P<Affected>[]>(map(lit('~'), () => ({ t: 'self' as const })), map(word('it'), () => ({ t: 'self' as const })), map(filterPhrase, (f) => (f.plural ? { filter: f.f } : null)))), ([by, or, , who]): StaticRead | null => {
    if (!by.plural || (by.f.zone !== undefined && by.f.zone !== 'battlefield')) return null;
    if (!or) return { mods: [rule({ k: 'cantBeBlockedBy', affected: who, by: by.f })] };
    const { not, ...rest } = by.f;
    if (not?.keyword === undefined || Object.keys(not).length !== 1) return null;
    return { mods: [rule({ k: 'cantBeBlockedBy', affected: who, by: sortFilter(rest), unlessBy: [{ keyword: not.keyword }, { keyword: or[1] as KeywordId }] })] };
  })(t, i, c);
};

/** Rule changes that are not about one group of objects (CR 305.2, 402.2, 601.2f). */
const ruleChange: P<StaticRead> = alt<P<StaticRead>[]>(
  map(seq(lit('spells you cast that share a card type with the exiled card'), word('cost', 'costs'), manaRun, word('less'), opt(lit('to cast'))), ([, , delta]) =>
    ({ mods: [rule({ k: 'costChange', spells: { typeOfExiled: true }, who: 'you', delta, reduce: true })] })),
  // CR 609.4b.
  map(seq(lit('you may spend'), colorWord, lit('mana as though it were'), colorWord, word('mana')), ([, mana, , as]) => (mana === as ? null : { mods: [rule({ k: 'colorAs', mana, as })] })),
  map(lit("you may spend mana as though it were mana of any color to cast spells you don't own or to activate abilities of permanents you control but don't own"), () =>
    ({ mods: [rule({ k: 'anyMana', who: 'you', color: true, only: { k: 'oneOf', of: [{ k: 'spells', notOwned: true }, { k: 'abilities', filter: { zone: 'battlefield', not: { owner: 'you' } } }] } })] })),
  map(seq(spellsYouCast, word('cost', 'costs'), manaRun, word('less', 'more'), opt(lit('to cast'))), ([s, , delta, dir]) =>
    ({ mods: [rule({ k: 'costChange', spells: s.spells, who: s.who, delta, reduce: dir === 'less' })] })),
  map(seq(lit('if you would roll one or more dice'), punct(','), lit('instead roll that many dice plus one and ignore the lowest roll')), () => ({ mods: [rule({ k: 'extraDie' })] })),
  map(seq(lit('your devotion to each color and each combination of colors is increased by'), number), ([, n]) => ({ mods: [rule({ k: 'moreDevotion', n })] })),
  map(seq(lit('if you would flip a coin'), punct(','), lit('instead flip two coins and ignore one')), () => ({ mods: [rule({ k: 'twoCoins' })] })),
  map(seq(lit('the first time you flip one or more coins each turn'), punct(','), lit('those coins come up heads and you win those flips')), () => ({ mods: [rule({ k: 'firstCoinsWon' })] })),
  map(alt<P<Omit<Extract<RuleModIR, { k: 'anyMana' }>, 'k'>>[]>(ownAnyMana, anyMana), (m) => ({ mods: [rule({ k: 'anyMana', ...m })] })),
  map(seq(lit('each spell that would cost less than'), number, lit('mana to cast costs'), number, lit('mana to cast')), ([, n, , same]) => (n === same ? { mods: [rule({ k: 'leastCost', n })] } : null)),
  map(seq(lit('for each'), manaRun, lit('in a cost'), punct(','), lit('you may pay 2 life rather than pay that mana')), ([, m]) => (m.length === 1 && m[0]?.kind === 'color' ? { mods: [rule({ k: 'lifeForColor', color: m[0].c })] } : null)),
  map(seq(lit('while voting'), punct(','), alt(map(lit('you may vote an additional time'), () => true), map(lit('you get an additional vote'), () => false))), ([, , may]) => ({ mods: [rule({ k: 'extraVote', ...(may ? { may: true as const } : {}) })] })),
  map(seq(lit('if you would copy a spell one or more times'), punct(','), lit('instead copy it that many times plus an additional time'), punct('.'), lit('you may choose new targets for the additional copy')), () => ({ mods: [rule({ k: 'extraSpellCopy' })] })),
  map(lit('you may play an additional land on each of your turns'), () => ({ mods: [rule({ k: 'extraLandDrops', who: 'you', n: 1 })] })),
  map(lit('you may play any number of lands on each of your turns'), () => ({ mods: [rule({ k: 'extraLandDrops', who: 'you', n: ANY_NUMBER_OF_LANDS })] })),
  map(seq(lit('you may play'), number, lit('additional lands on each of your turns')), ([, n]) => ({ mods: [rule({ k: 'extraLandDrops', who: 'you', n })] })),
  map(lit('you may choose not to untap ~ during your untap step'), () => ({ mods: [rule({ k: 'mayStayTapped', affected: { t: 'self' } })] })),
  map(seq(lit('untap all'), filterPhrase, lit("during each other player's untap step")), ([, f]) => (f.plural && f.f.controller === 'you' ? { mods: [rule({ k: 'untapsWithOthers', affected: { filter: f.f } })] } : null)),
  map(seq(lit("the legend rule doesn't apply to"), filterPhrase), ([, f]) => (f.plural && f.f.controller === 'you' ? { mods: [rule({ k: 'noLegendRule', affected: { filter: f.f } })] } : null)),
  map(seq(lit('lethal damage dealt to'), filterPhrase, lit('is determined by their power rather than their toughness')), ([, f]) => (f.plural && f.f.controller === 'you' ? { mods: [rule({ k: 'lethalByPower', affected: { filter: f.f } })] } : null)),
  map(seq(filterPhrase, lit("aren't put into their owners' graveyards for having 0 loyalty")), ([f]) => (f.plural && f.f.controller === 'you' ? { mods: [rule({ k: 'noLoyaltyRule', affected: { filter: f.f } })] } : null)),
  map(lit("if there are exactly two permanents named ~ on the battlefield , the legend rule doesn't apply to them"), () => ({ mods: [rule({ k: 'noLegendRule', affected: { filter: { namedAsSelf: true } } })], cond: { c: 'compare' as const, a: { count: { namedAsSelf: true as const } }, cmp: '=' as const, b: 2 } })),
  map(lit("the legend rule doesn't apply"), () => ({ mods: [rule({ k: 'noLegendRule', affected: { filter: {} } })] })),
  map(seq(lit('if you would draw a card while your library has no cards in it'), punct(','), lit('you win the game instead')), () => ({ mods: [rule({ k: 'winOnEmptyDraw', who: 'you' })] })),
  map(lit('you have no maximum hand size'), () => ({ mods: [rule({ k: 'maxHandSize', who: 'you', n: null })] })),
  map(seq(lit('your maximum hand size is'), number), ([, n]) => ({ mods: [rule({ k: 'maxHandSize', who: 'you', n })] })),
  // "As long as ~ is attached to a creature, you may cast creature spells from the top of your library" (CR 601.2a, 611.3a).
  map(seq(opt(whileFirst), lit('you may cast'), filterPhrase, lit('from the top of your library'), opt(lazy(() => thenThisWay))), ([cond, , f, , then]) => {
    const { zone, ...cards } = f.f;
    if (!f.plural || (zone !== undefined && zone !== 'stack') || cards.controller !== undefined) return null;
    return { mods: [rule({ k: 'castFrom', zone: 'library', cards: sortFilter(cards), who: 'you', ...(then ? thenOfCards(cards, then) : {}) })], ...(cond ? { cond } : {}) };
  }),
  ...yardPlays,   // "you may play a land and cast a permanent spell of each permanent type from your graveyard" (grammar/yardPlay.ts)
  ...givenStatics,   // "spells you cast have cascade", "each creature card in your graveyard has unearth {2}" (givenKeywords.ts)
  ...castStatics,   // "as though they had flash", "look at the top card of your library any time" (grammar/casts.ts)
);

/** "As long as you control another Elf, you may play an additional land on each of your turns": the condition first, of any of them that has none of its own (CR 611.3a). */
const ruleWhile: P<StaticRead> = map(seq(whileFirst, ruleChange), ([cond, r]) => (r.cond || r.zone ? null : { ...r, cond }));

/** "Enchanted creature has protection from the chosen color. This effect doesn't remove ~" (CR 702.16c, 303.4c): the Aura stays on what it protects. */
const protectsAndStays: P<StaticRead> = map(seq(affected, opt(map(seq(word('gets'), addPT, word('and')), ([, n]) => n)), word('has', 'have'), granted, punct('.'), lit("this effect doesn't remove"), alt<P<{ spares: true } | { sparesAll: 'auras' | 'yours' }>[]>(
  map(alt(lit('~'), lit('this aura')), () => ({ spares: true as const })), map(lit('auras and equipment you control that are already attached to it'), () => ({ sparesAll: 'yours' as const })), map(seq(word('auras'), ahead(alt(punct('.'), end))), () => ({ sparesAll: 'auras' as const })))), ([who, size, , ab, , , which]) =>
  (ab.every((a) => a.kind === 'keyword' && a.kw === 'protection') && 't' in who && who.t === 'enchanted' ? { mods: [...(size ? [pumpMod(who, size)] : []), grantMod(who, ab.map((a) => ({ ...a, ...which }) as AbilityIR))] } : null));

/** "~ is the chosen type in addition to its other types" (CR 614.12, 205.1b). */
const isChosenType: P<StaticRead> = map(seq(lit('~ is the chosen'), opt(word('creature')), lit('type in addition to its other types')), () =>
  ({ mods: [{ layer: '4' as const, affected: { t: 'self' as const }, modify: { k: 'addTypes' as const, supertypes: [], types: [], subtypes: [], chosen: true as const } }] }));

/** "~ is a Plains" and nothing said of other types: it is that land type instead of any other, with its mana ability (CR 305.7). */
const isLandType: P<StaticRead> = map(seq(lit('~ is'), word('a', 'an'), word('plains', 'island', 'swamp', 'mountain', 'forest'), ahead(alt(punct('.'), end))), ([, , w]) =>
  ({ mods: [{ layer: '4' as const, affected: { t: 'self' as const }, modify: { k: 'setTypes' as const, supertypes: null, types: null, subtypes: [w.charAt(0).toUpperCase() + w.slice(1)], landTypes: true as const } }] }));

/** "~ isn't a creature unless you control two or more Dragons" (CR 205.1b, 611.3a). */
const notCreature: P<StaticRead> = map(seq(lit("~ isn't a creature"), unless), ([, cond]) =>
  ({ mods: [{ layer: '4', affected: { t: 'self' }, modify: { k: 'removeTypes', supertypes: [], types: ['creature'], subtypes: [] } }], cond }));

/** "As long as ..., ~ has the power, toughness, and creature types of the last creature card exiled with it. It's still a Shapeshifter." */
const asLastExiled: P<StaticRead> = map(seq(whileFirst, lit('~ has the power'), punct(','), word('toughness'), punct(','), lit('and creature types of the last creature card exiled with (it|~)'),
  opt(seq(punct('.'), alt(lit("it's still"), lit('~ is still')), word('a', 'an'), subtypes1))), ([cond, , , , , , still]) => ({ cond, mods: [
  { layer: '4' as const, affected: { t: 'self' as const }, modify: { k: 'asLastExiled' as const, what: 'creatureTypes' as const, ...(still ? { keep: still[3] } : {}) } },
  { layer: '7b' as const, affected: { t: 'self' as const }, modify: { k: 'asLastExiled' as const, what: 'size' as const } },
] }));
/** The condition written first: "As long as there are fewer than eight cards in your graveyard, ~ isn't a creature" (CR 205.1b, 611.3a). */
const notCreatureWhile: P<StaticRead> = map(seq(whileFirst, lit("~ isn't a creature")), ([cond]) =>
  ({ mods: [{ layer: '4', affected: { t: 'self' }, modify: { k: 'removeTypes', supertypes: [], types: ['creature'], subtypes: [] } }], cond }));

/** "~'s power and toughness are each equal to ...": a characteristic-defining ability (CR 604.3, 613.4a). */
const definedSize: P<StaticRead> = map(
  // ("During your turn, ~'s power and toughness are each ...": only under a condition it defines nothing, and sets them on the battlefield alone, CR 604.3a, 613.4b.)
  seq(opt(lazy(() => whileFirst)), alt(map(lit("~ 's power and toughness are each"), () => 'both' as const), map(lit("~ 's power is"), () => 'power' as const), map(lit("~ 's toughness is"), () => 'toughness' as const)), equalTo),
  // ("The number of fade counters on it": on the card itself, the only thing named.)
  ([cond, which, said]) => { const q = JSON.parse(JSON.stringify(said).replaceAll('"countersOn":{"t":"it"}', '"countersOn":{"t":"self"}')) as Quantity; return (staticAmount(cond ? ofItsDefender({ t: 'self' }, q) : q)
    ? { mods: [{ layer: cond ? '7b' as const : '7a' as const, affected: { t: 'self' as const }, modify: { k: 'setPT' as const, power: which === 'toughness' ? null : q, toughness: which === 'power' ? null : q } }], ...(cond ? { cond } : {}) }
    : null); });

/** "~'s power is equal to the number of creature cards in all graveyards and its toughness is equal to that number plus 1" (CR 604.3). */
const sizeAndMore: P<StaticRead> = map(seq(lit("~ 's power is"), equalTo, lit('and its toughness is equal to that number plus'), number), ([, q, , n]) => (staticAmount(q)
  ? { mods: [{ layer: '7a' as const, affected: { t: 'self' as const }, modify: { k: 'setPT' as const, power: q, toughness: { minus: [q, 0 - n] } } }] } : null));

/** "As long as ~ has a slumber counter on it, it's a land": a land while the counter is there, and no creature (CR 205.1b). */
const asleep: P<StaticRead> = map(
  seq(asLongAs, punct(','), lit("it's a land")),
  ([cond]) => ({
    mods: [
      { layer: '4' as const, affected: { t: 'self' as const }, modify: { k: 'removeTypes' as const, supertypes: [], types: ['creature' as const], subtypes: [] } },
      { layer: '4' as const, affected: { t: 'self' as const }, modify: { k: 'addTypes' as const, supertypes: [], types: ['land' as const], subtypes: [] } },
    ],
    cond,
  }));

/** "As long as ~ is attached to a creature, ~ isn't a creature": reconfigure (CR 702.151b). */
const attachedAsleep: P<StaticRead> = map(seq(lit('as long as ~ is attached to a creature'), punct(','), lit("~ isn't a creature")), (): StaticRead => ({
  mods: [{ layer: '4', affected: { t: 'self' }, modify: { k: 'removeTypes', supertypes: [], types: ['creature'], subtypes: [] } }],
  cond: { c: 'is', what: { t: 'equipped' }, filter: { types: ['creature'] } },
}));

/** "All Forests and all Saprolings are 1/1 green Saproling creatures and Forest lands in addition to their other types" (CR 205.1b, 613.1d-f). */
const lifeAndLimb: P<StaticRead> = map(lit('all forests and all saprolings are 1/1 green saproling creatures and forest lands in addition to their other types'), (): StaticRead => {
  const affected = { filter: { anyOf: [{ subtypes: ['Forest'] }, { subtypes: ['Saproling'] }] } };
  return { mods: [
    { layer: '4', affected, modify: { k: 'addTypes', supertypes: [], types: ['creature', 'land'], subtypes: ['Saproling', 'Forest'] } },
    { layer: '5', affected, modify: { k: 'setColors', colors: ['G'] } },
    { layer: '7b', affected, modify: { k: 'setPT', power: 1, toughness: 1 } },
  ] };
});

const PROTECTED_TYPES: readonly [string, string, CardType][] = [['artifacts', 'artifact', 'artifact'], ['creatures', 'creature', 'creature'], ['enchantments', 'enchantment', 'enchantment'], ['instants', 'instant', 'instant'], ['kindreds', 'kindred', 'kindred'], ['lands', 'land', 'land'], ['planeswalkers', 'planeswalker', 'planeswalker'], ['sorceries', 'sorcery', 'sorcery'], ['battles', 'battle', 'battle']];
/** "You and creatures you control have protection from artifacts" (CR 702.16). */
const allProtected: P<StaticRead> = alt<P<StaticRead>[]>(...PROTECTED_TYPES.map(([many, , type]) => map(lit('you and creatures you control have protection from ' + many), (): StaticRead => ({ mods: [
  { layer: '6', affected: { filter: { types: ['creature'], controller: 'you' } }, modify: { k: 'addAbilities', abilities: [{ kind: 'keyword', kw: 'protection', conf: 'understood', span: { line: 0, from: 0, to: 0, text: '' }, filter: { types: [type] } }] } },
  rule({ k: 'playerCant', who: 'you', what: 'protected', filter: { types: [type] } }),
] }))));

/** "Creatures you control have base power and toughness each equal to the number of creatures you control" (CR 613.4b). */
const definedBase: P<StaticRead> = map(seq(affected, word('have', 'has'), lit('base power and toughness each'), equalTo), ([who, , , q]) =>
  (staticAmount(q) && typeof q === 'object' && !('ofEach' in q) ? { mods: [{ layer: '7b' as const, affected: who, modify: { k: 'setPT' as const, power: q, toughness: q } }] } : null));

/** "Equipped creature has base power and toughness X/X, where X is your life total" (CR 613.4b). */
const baseX: P<StaticRead> = map(seq(affected, word('have', 'has'), lit('base power and toughness'), tok((tk) => (tk.k === 'pt' && tk.p.toUpperCase() === 'X' && tk.t.toUpperCase() === 'X' ? true : null)), lazy(() => whereX)), ([who, , , , q]) =>
  (staticAmount(q) && typeof q === 'object' && !('ofEach' in q) ? { mods: [{ layer: '7b' as const, affected: who, modify: { k: 'setPT' as const, power: q, toughness: q } }] } : null));

/** A size defined only while ~ is on the battlefield is no characteristic-defining ability (CR 604.3a): it sets the size there, in layer 7b (CR 613.4b), and the card has its printed one anywhere else. */
const onlyOut = (r: StaticRead): StaticRead => ({ ...r, mods: r.mods.map((m) => ('rule' in m || m.layer !== '7a' ? m : { ...m, layer: '7b' as const })) });
/** "As long as ~ is on the battlefield, it's a land in addition to its other types": a static ability of a permanent works nowhere else anyway (CR 113.6). */
const whileOut: P<StaticRead> = (t, i, c) => {
  const lead = seq(lit('as long as ~ is on the battlefield'), punct(','))(t, i, c);
  if (!lead) return null;
  const it = word('it', "it's")(t, lead.i, c);
  const said = !it ? t : [...t.slice(0, lead.i), SELF_TOKEN, ...(it.v === 'it' ? [] : [IS_TOKEN]), ...t.slice(it.i)];
  const r = staticAbility(said, lead.i, c);
  return r && !r.v.zone ? { v: onlyOut(r.v), i: r.i - (it?.v === "it's" ? 1 : 0) } : null;
};

/** "As long as there are seven or more cards in your graveyard, all creatures able to block ~ do so." */
const combatWhile: P<StaticRead> = map(seq(whileFirst, combatStatic(affected)), ([cond, r]) => ({ ...r, cond }));

/** "You have protection from each of your opponents" (CR 702.16k), "... from the chosen card name": chosen as it entered (CR 614.12). */
const youProtected: P<StaticRead> = map(seq(lit('you have protection from'), alt<P<ObjectFilter>[]>(
  map(lit('each of your opponents'), () => ({ controller: 'opponent' as const })),
  map(alt(lit('the chosen card name'), lit('the chosen name')), () => ({ chosenName: true as const })),
)), ([, filter]): StaticRead => ({ mods: [rule({ k: 'playerCant', who: 'you', what: 'protected', filter })] }));

/** "As long as your devotion to white is less than five, ~ isn't a creature" (CR 700.5, 205.1b). */
const littleDevotion: P<StaticRead> = map(
  seq(lit('as long as your devotion to'), colorWord, opt(seq(word('and'), colorWord)), lit('is less than'), number, punct(','), lit("~ isn't a creature")),
  ([, c, two, , n]) => ({
    mods: [{ layer: '4' as const, affected: { t: 'self' as const }, modify: { k: 'removeTypes' as const, supertypes: [], types: ['creature' as const], subtypes: [] } }],
    cond: { c: 'compare' as const, a: { devotion: c, ...(two ? { also: two[1] } : {}) }, cmp: '<' as const, b: n },
  }));

/** "Creatures you control are every creature type. The same is true for creature spells you control and creature cards you own that aren't on the battlefield." */
/** "Each land is a Swamp in addition to its other land types." (CR 205.3, 305.7: it gets that type's mana ability too.) */
const everyLandIs: P<StaticRead> = map(
  seq(lit('each land is a'), alt(map(word('plains'), () => 'Plains'), map(word('island'), () => 'Island'), map(word('swamp'), () => 'Swamp'), map(word('mountain'), () => 'Mountain'), map(word('forest'), () => 'Forest')), lit('in addition to its other land types')),
  ([, type]): StaticRead => ({ mods: [{ layer: '4', affected: { filter: { types: ['land'] } }, modify: { k: 'addTypes', supertypes: [], types: [], subtypes: [type] } }] }));

const everyTypeEverywhere: P<StaticRead> = map(
  seq(lit('creatures you control are every creature type'), punct('.'), lit("the same is true for creature spells you control and creature cards you own that aren't on the battlefield")),
  (): StaticRead => ({ mods: [{ layer: '4', affected: { filter: { types: ['creature'], controller: 'you' } }, modify: { k: 'everyCreatureType', elsewhere: true } }] }));

/** "Untap all artifacts you control during each other player's untap step." */
const radHeals: P<StaticRead> = map(lit('you gain life rather than lose life from radiation'), (): StaticRead => ({ mods: [rule({ k: 'radHeals' })] }));
const allOrNone: P<StaticRead> = map(lit('if a creature an opponent controls attacks , all creatures that opponent controls attack if able'), (): StaticRead => ({ mods: [rule({ k: 'attackTogether' })] }));
const attackedByFew: P<StaticRead> = map(seq(lit('no more than'), number, word('creature', 'creatures'), lit('can attack ~ each combat')), ([, n]): StaticRead => ({ mods: [rule({ k: 'attackLimit', affected: { t: 'self' }, n })] }));
const drawInOthers: P<StaticRead> = map(seq(lit("you draw a card during each opponent's draw step")), (): StaticRead => ({ mods: [rule({ k: 'drawInOthers' })] }));
const untapInOthers: P<StaticRead> = map(
  seq(word('untap'), alt<P<{ filter: ObjectFilter }>[]>(map(lit('~'), () => ({ filter: { nameIsSelf: true as const } })), map(seq(opt(word('all', 'each')), filterPhrase), ([, f]) => ({ filter: f.f }))),
    lit("during each other player's untap step")),
  // Only your own: a card that untaps everybody's is not read.
  ([, who]): StaticRead | null => (who.filter.nameIsSelf || who.filter.controller === 'you' ? { mods: [rule({ k: 'untapsWithOthers', affected: who })] } : null));
const untapInOpponents: P<StaticRead> = map(
  seq(lit('untap all permanents you control during each'), lit("opponent's untap step")),
  (): StaticRead => ({ mods: [rule({ k: 'untapsWithOthers', affected: { filter: { controller: 'you' } } })] }));

/** "Activated abilities of artifacts and creatures can't be activated unless they're mana abilities." */
const noActivating: P<StaticRead> = map(
  seq(lit('activated abilities of'), filterPhrase, lit("can't be activated"), opt(lit("unless they're mana abilities"))),
  ([, f, , except]): StaticRead => ({ mods: [rule({ k: 'cantActivate', affected: { filter: f.f }, ...(except !== undefined ? { exceptMana: true as const } : {}) })] }));

/** "Another player can pay up to {5} of ~'s cost", "... up to {X} of ~'s cost. You choose the value of X" (CR 702.132a). */
const assist: P<StaticRead> = map(seq(lit('another player can pay up to'), manaRun, alt(lit("of ~ 's cost"), lit("of this spell's cost")), opt(seq(punct('.'), lit('you choose the value of x')))), ([, mana, , x]): StaticRead | null => {
  const s = mana[0];
  if (mana.length !== 1 || !s || (x !== undefined) !== (s.kind === 'x')) return null;
  return s.kind === 'generic' ? { mods: [rule({ k: 'assist', n: s.n })] } : s.kind === 'x' ? { mods: [rule({ k: 'assist', n: 'x' })] } : null;
});

/** Who has goaded what is itself asked of the static abilities (rules.ts), so none of them can ask it back; but what can't attack or block goads nothing. */
const noGoaded = (p: P<StaticRead>): P<StaticRead> => map(p, (r) => (JSON.stringify(r).includes('"goaded":true') && !(r.cond === undefined && r.mods.every((m) => 'rule' in m && ['cantAttack', 'cantBlock', 'cantBeBlocked'].includes(m.rule.k))) ? null : r));

/** "You, planeswalkers you control, and other creatures you control have hexproof" (CR 702.11b, 702.11d): the player and each of the groups. */
const youAndYours: P<StaticRead> = (t, i, c) => {
  const who = seq(word('you'), many(seq(alt(seq(punct(','), word('and')), punct(','), word('and')), filterPhrase), undefined, 1), lit('have hexproof'))(t, i, c);
  if (!who || !who.v[1].every(([, f]) => f.plural && f.f.controller === 'you' && (f.f.zone === undefined || f.f.zone === 'battlefield'))) return null;
  return { v: { mods: [rule({ k: 'playerCant', who: 'you', what: 'beTargeted', by: 'opponents' }), ...who.v[1].map(([, f]) => grantMod({ filter: f.f }, [keywordAbility('hexproof')]))] }, i: who.i };
};

/** The same "as long as ~ has a shield counter on it" (CR 611.3a). */
const youAndYoursWhile: P<StaticRead> = map(seq(lit('as long as'), condition, punct(','), youAndYours), ([, cond, , read]) => ({ ...read, cond }));

export const staticAbility: P<StaticRead> = noGoaded(longest(youAndYoursWhile, isLandType, allOrNone, radHeals, ...wideStatics.map((_p, i) => lazy(() => wideStatics[i] as P<StaticRead>)), lazy(() => tapMadeStatic), everyLandIs, lazy(() => keywordsAmong), youProtected, definedBase, baseX, whileOut, combatWhile, whileAsIt, noActivating, attackedByFew, drawInOthers, untapInOthers, untapInOpponents, asleep, attachedAsleep, lifeAndLimb, allProtected, isChosenType, youAndYours, everyTypeEverywhere, definedSize, sizeAndMore, littleDevotion, notCreature, notCreatureWhile, asLastExiled, protectsAndStays, alt(cantBlockThem, affectedChanges, ruleChange, ruleWhile, combatStatic(affected), xPump, controlStatic), lazy(() => playerRuleStatic as P<StaticRead>), lazy(() => costChangeStatic as P<StaticRead>), lazy(() => castFromMore), lazy(() => castFromAmong), lazy(() => castSelfFrom), lazy(() => skipStatic as P<StaticRead>), lazy(() => monarchStatic as P<StaticRead>), lazy(() => dayStatic as P<StaticRead>)));

/** One of three costs to choose among: a single thing to do. */
const eachWay: P<CostIR> = map(costPart, (p) => ('part' in p && p.part && !('also' in p) && p.part.k !== 'unread' ? { parts: [p.part] } : null));

/**
 * Rules about casting the card itself, which an instant or sorcery can have too: "~ can't be
 * countered" (CR 101.2) and an additional cost (CR 601.2b, 601.2f). The cost is read whole or not at all.
 */
export const spellRule: P<StaticRead> = alt<P<StaticRead>[]>(
  map(seq(lit('as long as ~ is attached to a creature'), punct(','), lit("~ can't be attacked")), () => ({ mods: [rule({ k: 'cantBeAttacked', affected: { t: 'self' } })], cond: { c: 'is' as const, what: { t: 'equipped' as const }, filter: { types: ['creature' as const] } } })),
  map(lit('mana abilities of ~ cost an additional 1 life to activate'), () => ({ mods: [rule({ k: 'manaLifeCost', n: 1 })] })),
  map(seq(lit('as an additional cost to cast'), alt(lit('~'), lit('this spell')), punct(','), lit('you may sacrifice any number of nonland permanents'), punct(','), lit('each taking'), manaRun, lit('off')), ([, , , , , , mana]) => {
    // Only generic mana comes off (CR 601.2f).
    const off = mana.length === 1 ? mana[0] : undefined;
    return off?.kind === 'generic' ? { mods: [rule({ k: 'sacrificeForLess', ...(off.n === 1 ? {} : { n: off.n }) })] } : null;
  }),
  map(seq(lit('as long as ~ is attached to a creature'), punct(','), lit('the first time you would create one or more tokens each turn'), punct(','), lit('you may instead create that many tokens that are copies of equipped creature')), () => ({ mods: [rule({ k: 'copyEquippedTokens' })] })),
  map(seq(lit('the first time you would create one or more tokens each turn'), punct(','), lit('you may instead create that many tokens that are copies of enchanted permanent')), () => ({ mods: [rule({ k: 'copyEquippedTokens', of: 'enchanted' })] })),
  map(seq(lit('the first time you would create one or more tokens during each of your turns'), punct(','), lit('you may instead choose a creature other than ~ and create that many tokens that are copies of that creature')), () =>
    ({ mods: [rule({ k: 'copyEquippedTokens', of: 'chosen', yourTurn: true })] })),
  // "If you would create one or more tokens, you may instead create that many 2/2 ... or that many 3/1 ..." (CR 614.1a): each time.
  map(seq(lit('if you would create one or more tokens'), punct(','), lit('you may instead create'), lazy(() => tokenPhrase), opt(seq(word('or'), lazy(() => tokenPhrase)))), ([, , , a, b]) => asManyOf([a, ...(b ? [b[1]] : [])])),
  map(seq(lit('if you would create one or more tokens'), punct(','), lit('you may create'), lazy(() => tokenPhrase), word('instead')), ([, , , a]) => asManyOf([a])),
  map(lit('~ has a companion condition'), () => ({ mods: [rule({ k: 'companion', text: 'This card has a companion condition' })] })),
  // "~ has flash as long as you control a Merfolk" on an instant or sorcery card, which nothing in the layers looks at (CR 113.6).
  map(seq(lit('~ has flash'), lazy(() => asLongAs)), ([, cond]) => ({ mods: [rule({ k: 'flashIf', cond })] })),
  map(seq(lit('you may cast'), alt(lit('~'), lit('this spell')), lit('as though it had flash if it targets a commander')), () => ({ mods: [rule({ k: 'flashIfTargets', filter: { commander: true } })] })),
  // "Spend only mana produced by creatures to cast ~" (CR 106.3, 106.6, 601.2h).
  map(seq(lit('spend only mana produced by'), alt(map(lit('creatures'), () => 'creature' as const), map(lit('basic lands'), () => 'basicLand' as const), map(lit('treasures'), () => 'treasure' as const)), lit('to cast'), alt(lit('~'), lit('this spell'))),
    ([, made]) => ({ mods: [rule({ k: 'paidWithManaOf', made })] })),
  map(seq(lit("you can't spend mana to cast"), alt(lit('~'), lit('this spell'))), () => ({ mods: [rule({ k: 'paidWithManaOf', made: 'nothing' })] })),
  map(seq(lit("~ can't have more than"), number, lazy(() => counterKind), lit('counters on it')), ([, n, kind]) => ({ mods: [rule({ k: 'counterCap', kind, n })] })),
  map(alt(lit("~ can't be copied"), lit("this spell can't be copied")), () => ({ mods: [rule({ k: 'cantBeCopied' })] })),
  map(seq(opt(seq(lit('as long as'), condition, punct(','))), alt(lit("you may activate loyalty abilities of ~ on any player's turn any time you could cast an instant"), lit('you may activate ~ loyalty abilities any time you could cast an instant'))),
    ([held]) => ({ mods: [rule({ k: 'loyaltyAnyTime' })], ...(held !== undefined ? { cond: held[1] } : {}) })),
  map(lit("you may activate loyalty abilities of planeswalkers you control on any player's turn any time you could cast an instant"), () => ({ mods: [rule({ k: 'loyaltyAnyTime', yours: true })] })),
  map(seq(opt(seq(lit('as long as'), condition, punct(','))), lit('you may activate'), opt(word('the')), lit('loyalty abilities of'), alt(map(lit('planeswalkers you control'), () => false), map(lit('~'), () => true)), lit('twice (each|this) turn rather than only once')),
    ([held, , , , self]) => ({ mods: [rule({ k: 'loyaltyTwice', ...(self ? { self: true as const } : {}) })], ...(held !== undefined ? { cond: held[1] } : {}) })),
  // An ability that is activated only once, once more (CR 702.177, 702.193; casting.ts usedUp).
  map(seq(word('each'), word('exhaust', 'power-up'), lit('ability of permanents you control can be activated an additional time')), ([, w]) => ({ mods: [rule({ k: 'onceMore', sort: w === 'exhaust' ? 'exhaust' : 'powerUp' })] })),
  map(seq(opt(seq(lit('during your turn'), punct(','))), lit("as long as you haven't activated an exhaust ability this turn"), punct(','), lit("you may activate exhaust abilities as though they haven't been activated")), ([yours]) =>
    ({ mods: [rule({ k: 'onceMore', sort: 'exhaust', fresh: true })], ...(yours ? { cond: { c: 'yourTurn' as const } } : {}) })),
  // What an Equipment may be attached to (CR 704.5n).
  map(seq(lit('~ can be attached only to a'), lazy(() => filterPhrase)), ([, f]) => (f.plural || !f.f.types?.includes('creature') || (f.f.zone ?? 'battlefield') !== 'battlefield' ? null : { mods: [rule({ k: 'attachOnly', to: f.f })] })),
  map(seq(lit('as ~ is turned face up'), punct(','), word('put'), number, lit('+1/+1'), word('counters'), lit('on it')), ([, , , n]) => ({ mods: [rule({ k: 'asTurnedUp', kind: '+1/+1', n })] })),
  // "If X is 5 or more, this spell can't be countered" (CR 101.2): asked as something would counter it (effects/counterspells.ts).
  map(seq(word('if'), condition, punct(','), alt(lit("~ can't be countered"), lit("this spell can't be countered"))), ([, cond]) => ({ mods: [rule({ k: 'cantBeCountered' })], cond })),
  // (Before the line without a condition: the first that reads the start of the words is taken.)
  map(seq(alt(lit("~ can't be countered"), lit("this spell can't be countered")), alt(lit('as long as'), word('if')), condition), ([, , cond]) => ({ mods: [rule({ k: 'cantBeCountered' })], cond })),
  map(seq(alt(lit("~ can't be countered"), lit("this spell can't be countered")), opt(lit('by spells or abilities'))), () => ({ mods: [rule({ k: 'cantBeCountered' })] })),
  map(seq(lit('you may cast'), alt(lit('~'), lit('this spell')), lit('as though it had flash if you pay'), manaRun, word('more'), lit('to cast it')), ([, , , mana]) => ({ mods: [rule({ k: 'additionalCost', cost: { parts: [], mana }, forFlash: true })] })),
  // "... if you behold a Dragon as an additional cost to cast it", "... by tapping three untapped creatures you control with flying in addition to paying its other costs" (CR 601.3c, 118.8).
  map(seq(lit('you may cast'), alt(lit('~'), lit('this spell')), lit('as though it had flash if you'), cost, lit('as an additional cost to cast it')), ([, , , c]) => (c.mana || c.tap || c.untap || c.parts.some((p) => p.k === 'unread') ? null : { mods: [rule({ k: 'additionalCost', cost: c, forFlash: true })] })),
  map(seq(lit('you may cast'), alt(lit('~'), lit('this spell')), lit('as though it had flash by'), lazy(() => gerundCost), lit('in addition to paying its other costs')), ([, , , c]) => (c.mana || c.tap || c.untap || c.parts.some((p) => p.k === 'unread') ? null : { mods: [rule({ k: 'additionalCost', cost: c, forFlash: true })] })),
  // "Sacrifice a creature, discard a card, or pay 4 life", "exile three cards from your graveyard or sacrifice a Food or pay {B}": one of three.
  map(seq(lit('as an additional cost to cast'), alt(lit('~'), lit('this spell')), punct(','), eachWay, alt(punct(','), word('or')), eachWay, opt(punct(',')), word('or'), alt(eachWay, map(seq(word('pay'), manaRun), ([, mana]) => ({ parts: [], mana })))), ([, , , a, , b, , , c]) =>
    ({ mods: [rule({ k: 'additionalCost', cost: a, or: b, orToo: c })] })),
  map(seq(lit('as an additional cost to cast'), alt(lit('~'), lit('this spell')), punct(','), cost, lit('or pay'), manaRun), ([, , , c, , mana]) => ({ mods: [rule({ k: 'additionalCost', cost: c, or: { parts: [], mana } })] })),
  map(seq(lit('as an additional cost to cast'), alt(lit('~'), lit('this spell')), punct(','), cost, word('or'), cost), ([, , , c, , other]) => ({ mods: [rule({ k: 'additionalCost', cost: c, or: other })] })),
  map(seq(lit('as an additional cost to cast'), alt(lit('~'), lit('this spell')), punct(','), word('pay'), manaRun, word('or'), cost), ([, , , , mana, , other]) => ({ mods: [rule({ k: 'additionalCost', cost: other, or: { parts: [], mana } })] })),
  map(seq(lit('as an additional cost to cast'), alt(lit('~'), lit('this spell')), punct(','), cost), ([, , , c]) => ({ mods: [rule({ k: 'additionalCost', cost: c })] })),
  // What the card says of its own cost (CR 113.6d), and a spell's rule that works on the stack (CR 113.6): grammar/playerRules.ts.
  map(lazy(() => costChangeStatic as P<StaticRead>), (r) => (r.zone === 'stack' || r.mods.every((m) => 'rule' in m && m.rule.k === 'costChange' && m.rule.self) ? r : null)),
  map(lazy(() => playerRuleStatic as P<StaticRead>), (r) => (r.zone === 'stack' ? r : null)),
  lazy(() => assist), lazy(() => castOnly as P<StaticRead>), lazy(() => mostX as P<StaticRead>),
  lazy(() => castSelfFrom),
  ...castSpellRules.map((p) => lazy(() => p)),   // an optional additional cost, another cost on a condition (grammar/casts.ts)
);

const counterKind: P<string> = tok((tk) => (tk.k === 'pt' ? tk.p + '/' + tk.t : tk.k === 'word' && !['counter', 'counters'].includes(tk.w) && tk.n === undefined ? tk.w : null));

/** "For each mana from a Treasure spent to cast them" (CR 106.4, 601.2h): of each its own. */
const treasureSpent: P<Quantity> = map(lit('for each mana from a treasure spent to cast them'), () => ({ spent: 'any' as const, of: 'source' as const, from: { subtypes: ['Treasure'] } }));
const onItself = alt(lit('counter on it'), lit('counter on ~'));
/** What replace.ts can count for a permanent that is entering: also the mana its spell was cast with (CR 601.2h). */
const enterAmount = (q: Quantity): boolean => staticAmount(q) || (typeof q === 'object' && 'convokers' in q)
  // (Of the type chosen as it enters: text/enterChoice.ts countsOnce.)
  || (typeof q !== 'number' && 'count' in q && q.count.chosenType === true && (() => { const { chosenType: _chosen, ...rest } = q.count; return staticAmount({ ...q, count: rest }); })()) || (typeof q !== 'number' && 'total' in q && q.also !== undefined && [q.of, q.also].every((of) => enterAmount({ total: q.total, of }))) || (typeof q !== 'number' && 'total' in q && q.also === undefined && q.total !== 'counters' && (q.of.zone === undefined || q.of.zone === 'battlefield') && staticAmount({ count: q.of })) || (typeof q !== 'number' && ('spent' in q && q.of === 'source' || 'bound' in q && q.bound === 'timesPaid'));

/** "~ enters tapped", "~ enters with N <kind> counters on it" (CR 614.1c). */
/** "~ enters with a +1/+1 counter on ~" says what "on it" says. */
const plainReplacement: P<ReplacementIR[]> = (t, i, c) => {
  const at = lit('~ enters with')(t, i, c)?.i;
  const on = at === undefined ? -1 : t.findIndex((tk, k) => k >= at && tk.k === 'word' && tk.w === 'on');
  const said = on > 0 && t[on - 1]?.k === 'word' && ['counter', 'counters'].includes((t[on - 1] as { w: string }).w) ? t[on + 1] : undefined;
  return plainEntering(said && lit('~')(t, on + 1, c) ? [...t.slice(0, on + 1), { ...said, k: 'word', w: 'it', raw: 'it' } as Token, ...t.slice(on + 2)] : t, i, c);
};
const plainEntering: P<ReplacementIR[]> = alt<P<ReplacementIR[]>[]>(
  // "Each other creature you control enters [with ... and] as a Mutant in addition to its other types" (CR 614.1c).
  map(seq(word('each'), filterPhrase, lit('enters'), opt(seq(alt<P<{ kind: string; n: Quantity }>[]>(
    map(seq(lit('with a number of additional'), counterKind, lit('counters on it'), equalTo), ([, kind, , n]) => ({ kind, n })),
    map(seq(lit('with an additional'), counterKind, lit('counter on it')), ([, kind]) => ({ kind, n: 1 }))), word('and'))), word('as'), word('a', 'an'), many(subtype, undefined, 1), lit('in addition to its other types')), ([, f, , more, , , subs]) =>
    (f.plural || (more && typeof more[0].n !== 'number' && !('stat' in more[0].n && more[0].n.of.t === 'self')) ? null : [
      ...(more ? [{ event: 'enter' as const, match: { what: f.f }, apply: { k: 'entersWithCounters' as const, kind: more[0].kind, n: more[0].n } }] : []),
      { event: 'enter' as const, match: { what: f.f }, apply: { k: 'entersAlso' as const, modify: { k: 'addTypes' as const, supertypes: [], types: [], subtypes: subs.map((s) => s.subtype) } } }])),
  // "As a historic permanent you control enters, it becomes a 7/7 Dinosaur creature in addition to its other types" (CR 614.1c).
  map(seq(word('as'), word('a', 'an', 'another'), filterPhrase, lit('enters'), punct(','), lit('it becomes'), word('a', 'an'), tok((tk) => (tk.k === 'pt' && /^\d+$/.test(String(tk.p)) && /^\d+$/.test(String(tk.t)) ? [Number(tk.p), Number(tk.t)] as [number, number] : null)), many(subtype, undefined, 1), lit('creature in addition to its other types')), ([, a, f, , , , , pt, subs]) =>
    (f.plural || (f.f.zone ?? 'battlefield') !== 'battlefield' ? null : [{ event: 'enter' as const, match: { what: a === 'another' ? { ...f.f, other: true as const } : f.f }, apply: { k: 'entersAlso' as const, pt, modify: { k: 'addTypes' as const, supertypes: [], types: ['creature' as const], subtypes: subs.map((s) => s.subtype) } } }])),
  lazy(() => enterCounters),
  map(seq(lit('~ enters tapped with'), count, counterKind, word('counter', 'counters'), lit('on it')), ([, n, kind]) => [
    { event: 'enter', match: { what: 'self' }, apply: { k: 'entersTapped' } },
    { event: 'enter', match: { what: 'self' }, apply: { k: 'entersWithCounters', kind, n } },
  ]),
  // "~ enters tapped unless you control ..." (CR 614.1c): only with a condition that is read.
  map(seq(lit('~ enters tapped'), opt(punct(',')), word('unless'), condition), ([, , , unless]) =>
    [{ event: 'enter' as const, match: { what: 'self' as const }, apply: { k: 'entersTapped' as const }, unless }]),
  map(lit('~ enters tapped'), () => [{ event: 'enter', match: { what: 'self' }, apply: { k: 'entersTapped' } }]),
  map(lit('~ enters prepared'), () => [{ event: 'enter', match: { what: 'self' }, apply: { k: 'entersPrepared' } }]),   // CR 723.3a
  // "If a spell or ability an opponent controls causes you to discard ~, put it onto the battlefield instead of putting it into your graveyard" (CR 614.1a, 701.9).
  map(seq(lit('if a spell or ability an opponent controls causes you to discard'), alt(lit('~'), lit('this card')), opt(punct(',')), lit('put it onto the battlefield'),
    opt(seq(word('with'), number, counterKind, lit('(counter|counters) on it'))), lit('instead of putting it into your graveyard')), ([, , , , c]) =>
    [{ event: 'zoneChange' as const, match: { anywhere: 'self' as const, discardedBy: 'opponent' as const, to: ['graveyard' as const] }, apply: { k: 'moveInstead' as const, to: 'battlefield' as const, ...(c ? { counters: { kind: c[2], n: c[1] } } : {}) } }]),
  // "If ~ would die, exile it instead" (CR 614.1a, 614.6).
  map(seq(lit('if ~ would die'), opt(punct(',')), lit('exile it instead')), () =>
    [{ event: 'zoneChange' as const, match: { what: 'self' as const, to: ['graveyard' as const] }, apply: { k: 'moveInstead' as const, to: 'exile' as const } }]),
  map(seq(filterPhrase, lit('enter untapped')), ([f]) => (f.plural ? [{ event: 'enter' as const, match: { what: f.f }, apply: { k: 'entersUntapped' as const } }] : null)),
  map(seq(filterPhrase, lit('enter tapped')), ([f]) => (f.plural ? [{ event: 'enter' as const, match: { what: f.f }, apply: { k: 'entersTapped' as const } }] : null)),
  map(seq(lit('~ enters with a'), counterKind, onItself, forEach), ([, kind, , n]) =>
    (enterAmount(n) ? [{ event: 'enter' as const, match: { what: 'self' as const }, apply: { k: 'entersWithCounters' as const, kind, n } }] : null)),
  // "~ enters with two +1/+1 counters on it for each time it was kicked": that many each time.
  map(seq(lit('~ enters with'), number, counterKind, lit('counters on it'), forEach), ([, times, kind, , of]) =>
    (enterAmount(of) ? [{ event: 'enter' as const, match: { what: 'self' as const }, apply: { k: 'entersWithCounters' as const, kind, n: { times, of } } }] : null)),
  map(seq(lit('~ enters with a number of'), counterKind, lit('counters on it'), equalTo), ([, kind, , n]) =>
    (enterAmount(n) ? [{ event: 'enter' as const, match: { what: 'self' as const }, apply: { k: 'entersWithCounters' as const, kind, n } }] : null)),
  // "~ enters with X +1/+1 counters on it, where X is the total toughness of other creatures you control": counted as the battlefield is then (CR 614.12).
  map(seq(lit('~ enters with x'), opt(word('additional')), counterKind, lit('counters on it'), punct(','), whereX), ([, , kind, , , n]) =>
    (enterAmount(n) ? [{ event: 'enter' as const, match: { what: 'self' as const }, apply: { k: 'entersWithCounters' as const, kind, n } }] : null)),
  map(seq(lit('~ enters with'), count, opt(word('additional')), counterKind, word('counter', 'counters'), lit('on it')), ([, n, , kind]) =>
    [{ event: 'enter', match: { what: 'self' }, apply: { k: 'entersWithCounters', kind, n } }]),
  // "Each creature you control enters with an additional +1/+1 counter on it (for each mana from an artifact source spent to cast it)."
  map(seq(word('each'), filterPhrase, lit('enters with an additional'), counterKind, lit('counter on it'), opt(alt<P<Quantity>[]>(map(lit('for each mana from an artifact source spent to cast it'), () => ({ artifactManaSpent: true as const })),
    // "for each Angel you already control": without the one that is entering (CR 614.12).
    map(seq(lit('for each'), filterPhrase, opt(lit('you already control'))), ([, what, own]) => (what.plural || (own ? what.f.controller !== undefined : what.f.controller !== 'you') ? null : { count: sortFilter({ ...what.f, controller: 'you' as const }) })),
    // "for each land that entered the battlefield under your control this turn".
    map(forEach, (q) => (typeof q !== 'number' && ('turned' in q || 'playersWho' in q) ? q : null))))), ([, f, , kind, , each]) =>
    (each !== undefined && !('artifactManaSpent' in (each as object)) && (!(enterAmount(each) || 'turned' in (each as object) || 'playersWho' in (each as object)) || f.f.controller !== 'you') ? null
      : [{ event: 'enter' as const, match: { what: f.f }, apply: { k: 'entersWithCounters' as const, kind, n: each ?? 1 } }])),
  // "Each other creature you control enters with a flying counter on it."
  map(seq(word('each'), filterPhrase, lit('enters with'), word('a', 'an'), counterKind, lit('counter on it')), ([, f, , , kind]) =>
    (f.plural ? null : [{ event: 'enter' as const, match: { what: f.f }, apply: { k: 'entersWithCounters' as const, kind, n: 1 } }])),
  // "Each other creature you control enters with three additional +1/+1 counters on it."
  map(seq(word('each'), filterPhrase, lit('enters with'), number, word('additional'), counterKind, lit('counters on it')), ([, f, , n, , kind]) =>
    (f.plural ? null : [{ event: 'enter' as const, match: { what: f.f }, apply: { k: 'entersWithCounters' as const, kind, n } }])),
  // "Nontoken creatures you control enter with an additional +1/+1 counter on them for each creature that died under your control this turn." (CR 614.1c)
  map(seq(filterPhrase, lit('enter with'), alt(map(lit('an additional'), () => 1), map(word('a', 'an'), () => 1), number), opt(word('additional')), counterKind, word('counter', 'counters'), lit('on them'), opt(alt(treasureSpent, forEach))), ([f, , n, , kind, , , each]) =>
    (!f.plural || (each !== undefined && (n !== 1 || !enterAmount(each) && !(typeof each !== 'number' && ('turned' in each || 'playersWho' in each)))) ? null : [{ event: 'enter' as const, match: { what: f.f }, apply: { k: 'entersWithCounters' as const, kind, n: each ?? n } }])),
  // "Each other creature you control enters with a number of additional +1/+1 counters on it equal to ~'s power", "... with
  // an additional X +1/+1 counters on it, where X is the number of +1/+1 counters on ~": the amount is of the one that says so (replace.ts).
  map(seq(word('each'), filterPhrase, lit('enters with'), alt<P<{ kind: string; n: Quantity }>[]>(
    map(seq(lit('a number of additional'), counterKind, lit('counters on it'), equalTo), ([, kind, , n]) => ({ kind, n })),
    map(seq(lit('an additional x'), counterKind, lit('counters on it'), opt(punct(',')), whereX), ([, kind, , , n]) => ({ kind, n })))), ([, f, , { kind, n }]) =>
    (f.plural || f.f.controller !== 'you' || !(enterAmount(n) || (typeof n !== 'number' && ('turned' in n || 'playersWho' in n || ('stat' in n && n.of.t === 'self')))) ? null
      : [{ event: 'enter' as const, match: { what: f.f }, apply: { k: 'entersWithCounters' as const, kind, n } }])),
  // "If an effect causes you to discard a card, discard it, but you may put it on top of your library instead of into your graveyard" (CR 614.1a, 701.9c).
  map(seq(lit('if an effect causes you to discard a card'), punct(','), lit('discard it'), punct(','), lit('but you may put it on top of your library instead of into your graveyard')), () =>
    [{ event: 'zoneChange' as const, match: { anywhere: 'yours' as const, discardedBy: 'effect' as const, to: ['graveyard' as const] }, apply: { k: 'moveInstead' as const, to: 'library' as const, pos: 'top' as const }, optional: true as const }]),
  // "~ escapes with two +1/+1 counters on it" (CR 702.138d): only when it entered having escaped.
  map(seq(lit('~ escapes with your choice of'), word('a', 'an'), counterKind, lit('counter or'), word('a', 'an'), counterKind, lit('counter on it')), ([, , a, , , b]) =>
    (a === b ? null : [{ event: 'enter' as const, match: { what: 'self' as const }, apply: { k: 'entersWithCounters' as const, kind: a, n: 1, choice: [a, b] }, escaped: true as const }])),
  map(seq(lit('~ escapes with'), count, counterKind, word('counter', 'counters'), lit('on it')), ([, n, kind]) =>
    [{ event: 'enter', match: { what: 'self' }, apply: { k: 'entersWithCounters', kind, n }, escaped: true }]),
  // "Instead" in general: zone changes, tokens, counters, damage, life, cards (grammar/replacement.ts).
  lazy(() => generalReplacement),
  lazy(() => entersUnder),   // "As ~ enters, choose an opponent, ~ enters under their control" (grammar/control.ts)
  lazy(() => enterCopy),   // "You may have ~ enter as a copy of any creature on the battlefield" (grammar/enterCopy.ts)
  lazy(() => revealOrTapped),   // "As ~ enters, you may reveal a Dragon card from your hand. ~ enters tapped unless ..." (grammar/revealLand.ts)
);

/** The same, with a condition said first or last (grammar/replacementWhen.ts). */
export const entersReplacement: P<ReplacementIR[]> = longest<P<ReplacementIR[]>[]>(plainReplacement, replacementWhen(plainReplacement));

/** "~ enters tapped unless ...": the condition has no place in ReplacementIR (see gaps.ts). */
export const entersTappedUnless: P<true> = map(seq(lit('~ enters tapped'), opt(punct(',')), word('unless')), () => true);
