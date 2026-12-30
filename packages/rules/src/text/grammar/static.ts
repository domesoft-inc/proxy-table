// Static abilities (CR 604, 613): pumps and keyword grants for the card itself and for groups
// ("Other Soldiers you control get +1/+1", "Equipped creature gets +2/+0 and has flying"), rule
// changes ("~ can't block", "~ can't be blocked", CR 613.11) and the enters replacements ("~ enters
// tapped", "~ enters with two +1/+1 counters on it", CR 614.1c-d).
import { enchantedRef } from './referents.js';
import type { CardType } from '../../state.js';
import type { AbilityIR, ConditionIR, ObjectFilter, Quantity, ReplacementIR, RuleModIR, StaticIR } from '../../ir.js';
import type { P } from './kit.js';
import { castSpellRules, castStatics } from './casts.js';
import { alt, lazy, lit, longest, many, map, number, opt, punct, seq, tok, word } from './kit.js';
import type { Modification } from '../../state.js';
import { costChangeStatic, playerRuleStatic } from './playerRules.js';
import { COLOR_WORDS, subtypeWord } from './vocab.js';
import type { Color } from '@proxytable/shared';
import { manaRun } from './cost.js';
import { asLongAs, condition, unless } from './condition.js';
import { cost } from './cost.js';
import { granted, kwAbility } from './effect.js';
import { filterPhrase, sortFilter } from './filter.js';
import { count, equalTo, forEach } from './quantity.js';
import { staticAmount, xPump } from './staticMore.js';
import { controlStatic, entersUnder } from './control.js';
import { castOnly } from './activateOnly.js';
import { combatChange, combatStatic, otherThan } from './combatRules.js';
import { becomeChange } from './become.js';
import { skipStatic } from './turns.js';
import { monarchStatic } from './designations.js';
import { generalReplacement } from './replacement.js';
import { exception } from './copies.js';
import { revealOrTapped } from './revealLand.js';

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

export const affected: P<Affected> = alt<P<Affected>[]>(
  manyEquipment,
  map(lit('~'), () => ({ t: 'self' as const })),
  enchantedRef('creature', 'permanent', 'land', 'artifact', 'planeswalker'),
  map(lit('equipped creature'), () => ({ t: 'equipped' as const })),
  map(seq(word('each', 'all'), filterPhrase), ([, f]) => ({ filter: f.f })),
  otherThan,
  // "Skeletons you control and other Zombies you control": either.
  map(seq(filterPhrase, word('and'), filterPhrase), ([a, , b]) => (a.plural && b.plural ? { filter: { anyOf: [a.f, b.f] } } : null)),
  map(filterPhrase, (f) => (f.plural ? { filter: f.f } : null)),
);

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
const colorWord: P<Color> = tok((tk) => (tk.k === 'word' && Object.hasOwn(COLOR_WORDS, tk.w) ? (COLOR_WORDS as Record<string, Color>)[tk.w] ?? null : null));

const pumpMod = (who: Affected, [p, t]: [Quantity, Quantity]): StaticIR => ({ layer: '7c', affected: who, modify: { k: 'addPT', power: p, toughness: t } });
const grantMod = (who: Affected, abilities: AbilityIR[]): StaticIR => ({ layer: '6', affected: who, modify: { k: 'addAbilities', abilities } });
const rule = (r: RuleModIR): StaticIR => ({ rule: r });

/** One change: "gets +1/+1", "has flying and ward {2}", "can't block", "attacks each combat if able". */
const change = (who: Affected): P<StaticIR[]> => alt<P<StaticIR[]>[]>(
  combatChange(who),
  // "gets +1/+1 for each blessing counter on ~": the change, so many times over (CR 613.4c).
  map(seq(word('get', 'gets'), addPT, forEach), ([, [p, t], n]) => {
    if (!staticAmount(n) || typeof p !== 'number' || typeof t !== 'number') return null;
    const times = (k: number): Quantity => (k === 0 ? 0 : k === 1 ? n : { times: k, of: n });
    return [pumpMod(who, [times(p), times(t)])];
  }),
  // "gains +0/+4" is a slip for "gets".
  map(seq(word('get', 'gets', 'gain', 'gains'), addPT), ([, pt]) => [pumpMod(who, pt)]),
  map(seq(word('have', 'has', 'gain', 'gains'), granted), ([, ab]) => [grantMod(who, ab)]),
  map(lit("can't attack or block"), () => [rule({ k: 'cantAttack', affected: who }), rule({ k: 'cantBlock', affected: who })]),
  map(lit("can't block"), () => [rule({ k: 'cantBlock', affected: who })]),
  map(seq(lit("can't attack you"), opt(alt(lit('or planeswalkers you control'), lit('or a planeswalker you control')))), ([, pw]) =>
    [rule({ k: 'cantAttack', affected: who, defender: 'you', ...(pw !== undefined ? { planeswalkers: true as const } : {}) })]),
  map(lit("can't attack"), () => [rule({ k: 'cantAttack', affected: who })]),
  map(lit('(is|are) goaded'), () => [rule({ k: 'mustAttack', affected: who, goad: true })]),
  map(seq(lit("can't be blocked by"), filterPhrase), ([, f]) => (f.plural ? [rule({ k: 'cantBeBlockedBy', affected: who, by: f.f })] : null)),
  // "except by creatures with flying": whatever is not one of those can't block it (CR 509.1b).
  map(seq(lit("can't be blocked except by"), filterPhrase), ([, f]) => (f.plural && !f.f.not && Object.keys(f.f).length > 1 ? [rule({ k: 'cantBeBlockedBy', affected: who, by: { not: f.f } })] : null)),
  map(lit('(is|are) every basic land type in addition to (its|their) other types'), () =>
    [{ layer: '4' as const, affected: who, modify: { k: 'addTypes' as const, supertypes: [], types: [], subtypes: ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'] } }]),
  map(lit('(has|have) all activated abilities of all creature cards exiled with ~'), () => [{ layer: '6' as const, affected: who, modify: { k: 'addLinkedActivated' as const } }]),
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
  map(seq(word('is', 'are'), opt(word('a', 'an')), subtypes1, alt(lit('in addition to (its|their) other types'), lit('in addition to (its|their) other creature types'))), ([, , subs]) =>
    [{ layer: '4' as const, affected: who, modify: { k: 'addTypes' as const, supertypes: [], types: [], subtypes: subs } }]),
  map(seq(word('is', 'are'), colorWord, lit('in addition to (its|their) other colors')), ([, color]) =>
    [{ layer: '5' as const, affected: who, modify: { k: 'addColors' as const, colors: [color] } }]),
  map(lit("can't be blocked"), () => [rule({ k: 'cantBeBlocked', affected: who })]),
  map(lit("its activated abilities can't be activated"), () => [rule({ k: 'cantActivate', affected: who })]),
  map(seq(alt(lit('crews vehicles as though its power were'), lit('saddles mounts and crews vehicles as though its power were')), number, word('greater')), ([, n]) => [rule({ k: 'crewBonus', affected: who, n })]),
  map(lit('(attacks|attack) each combat if able'), () => [rule({ k: 'mustAttack', affected: who })]),
  map(lit('(blocks|block) each combat if able'), () => [rule({ k: 'mustBlock', affected: who })]),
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
    const next = change(who)(t, j.i, c) ?? bareGrant(who)(t, j.i, c);
    if (!next) break;
    mods.push(...next.v);
    at = next.i;
  }
  return { v: mods, i: at };
};

export type StaticRead = { mods: StaticIR[]; cond?: ConditionIR; zone?: 'stack' | 'graveyard' };

/** "<affected> <changes> [as long as <condition>]", or the condition first. */
const affectedChanges: P<StaticRead> = alt<P<StaticRead>[]>(
  (t, i, c) => {
    const a = affected(t, i, c);
    if (!a) return null;
    const ch = changes(a.v)(t, a.i, c);
    if (!ch) return null;
    const cond = opt(asLongAs)(t, ch.i, c) as { v: ConditionIR | undefined; i: number };
    return { v: cond.v ? { mods: ch.v, cond: cond.v } : { mods: ch.v }, i: cond.i };
  },
  (t, i, c) => {
    const cond = seq(asLongAs, punct(','))(t, i, c);
    if (!cond) return null;
    const rest = affectedChanges(t, cond.i, c);
    if (rest) return !rest.v.cond ? { v: { mods: rest.v.mods, cond: cond.v[0] }, i: rest.i } : null;
    // "As long as ~ is renowned, it has double strike": after the condition "it" is the card itself.
    // After "as long as enchanted creature is a Warrior" it is that creature.
    const k = cond.v[0];
    if (k.c !== 'is' || (k.what.t !== 'self' && k.what.t !== 'enchanted' && k.what.t !== 'equipped')) return null;
    const it = word('it')(t, cond.i, c);
    const ch = it ? changes({ t: k.what.t })(t, it.i, c) : null;
    return ch ? { v: { mods: ch.v, cond: cond.v[0] }, i: ch.i } : null;
  },
);

const spellsYouCast: P<{ spells: ObjectFilter; who: 'you' | 'eachOpponent' }> = map(
  seq(filterPhrase, alt(map(lit('you cast'), () => 'you' as const), map(lit('your opponents cast'), () => 'eachOpponent' as const), map(lit('opponents cast'), () => 'eachOpponent' as const))),
  ([f, w]) => {
    if (f.f.zone !== 'stack') return null;
    const spells = { ...f.f };
    delete spells.zone;
    return { spells: sortFilter(spells), who: w };
  },
);

/** Rule changes that are not about one group of objects (CR 305.2, 402.2, 601.2f). */
const ruleChange: P<StaticRead> = alt<P<StaticRead>[]>(
  map(seq(lit('spells you cast that share a card type with the exiled card'), word('cost', 'costs'), manaRun, word('less'), opt(lit('to cast'))), ([, , delta]) =>
    ({ mods: [rule({ k: 'costChange', spells: { typeOfExiled: true }, who: 'you', delta, reduce: true })] })),
  map(seq(spellsYouCast, word('cost', 'costs'), manaRun, word('less', 'more'), opt(lit('to cast'))), ([s, , delta, dir]) =>
    ({ mods: [rule({ k: 'costChange', spells: s.spells, who: s.who, delta, reduce: dir === 'less' })] })),
  map(lit('you may play an additional land on each of your turns'), () => ({ mods: [rule({ k: 'extraLandDrops', who: 'you', n: 1 })] })),
  map(seq(lit('you may play'), number, lit('additional lands on each of your turns')), ([, n]) => ({ mods: [rule({ k: 'extraLandDrops', who: 'you', n })] })),
  map(seq(lit('if you would draw a card while your library has no cards in it'), punct(','), lit('you win the game instead')), () => ({ mods: [rule({ k: 'winOnEmptyDraw', who: 'you' })] })),
  map(lit('you have no maximum hand size'), () => ({ mods: [rule({ k: 'maxHandSize', who: 'you', n: null })] })),
  map(seq(lit('your maximum hand size is'), number), ([, n]) => ({ mods: [rule({ k: 'maxHandSize', who: 'you', n })] })),
  ...castStatics,   // "as though they had flash", "look at the top card of your library any time" (grammar/casts.ts)
);

/** "~ isn't a creature unless you control two or more Dragons" (CR 205.1b, 611.3a). */
const notCreature: P<StaticRead> = map(seq(lit("~ isn't a creature"), unless), ([, cond]) =>
  ({ mods: [{ layer: '4', affected: { t: 'self' }, modify: { k: 'removeTypes', supertypes: [], types: ['creature'], subtypes: [] } }], cond }));

/** "~'s power and toughness are each equal to ...": a characteristic-defining ability (CR 604.3, 613.4a). */
const definedSize: P<StaticRead> = map(
  seq(alt(map(lit("~ 's power and toughness are each"), () => 'both' as const), map(lit("~ 's power is"), () => 'power' as const), map(lit("~ 's toughness is"), () => 'toughness' as const)), equalTo),
  ([which, q]) => (staticAmount(q)
    ? { mods: [{ layer: '7a' as const, affected: { t: 'self' as const }, modify: { k: 'setPT' as const, power: which === 'toughness' ? null : q, toughness: which === 'power' ? null : q } }] }
    : null));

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

const PROTECTED_TYPES: readonly [string, string, CardType][] = [['artifacts', 'artifact', 'artifact'], ['creatures', 'creature', 'creature'], ['enchantments', 'enchantment', 'enchantment'], ['instants', 'instant', 'instant'], ['lands', 'land', 'land'], ['planeswalkers', 'planeswalker', 'planeswalker'], ['sorceries', 'sorcery', 'sorcery'], ['battles', 'battle', 'battle']];
/** "You and creatures you control have protection from artifacts" (CR 702.16). */
const allProtected: P<StaticRead> = alt<P<StaticRead>[]>(...PROTECTED_TYPES.map(([many, , type]) => map(lit('you and creatures you control have protection from ' + many), (): StaticRead => ({ mods: [
  { layer: '6', affected: { filter: { types: ['creature'], controller: 'you' } }, modify: { k: 'addAbilities', abilities: [{ kind: 'keyword', kw: 'protection', conf: 'understood', span: { line: 0, from: 0, to: 0, text: '' }, filter: { types: [type] } }] } },
  rule({ k: 'playerCant', who: 'you', what: 'protected', filter: { types: [type] } }),
] }))));

/** "As long as your devotion to white is less than five, ~ isn't a creature" (CR 700.5, 205.1b). */
const littleDevotion: P<StaticRead> = map(
  seq(lit('as long as your devotion to'), word('white', 'blue', 'black', 'red', 'green'), lit('is less than'), number, punct(','), lit("~ isn't a creature")),
  ([, c, , n]) => ({
    mods: [{ layer: '4' as const, affected: { t: 'self' as const }, modify: { k: 'removeTypes' as const, supertypes: [], types: ['creature' as const], subtypes: [] } }],
    cond: { c: 'compare' as const, a: { devotion: (COLOR_WORDS as Record<string, Color>)[c] as Color }, cmp: '<' as const, b: n },
  }));

/** "Creatures you control are every creature type. The same is true for creature spells you control and creature cards you own that aren't on the battlefield." */
/** "Each land is a Swamp in addition to its other land types." (CR 205.3, 305.7: it gets that type's mana ability too.) */
const everyLandIs: P<StaticRead> = map(
  seq(lit('each land is a'), alt(map(word('plains'), () => 'Plains'), map(word('island'), () => 'Island'), map(word('swamp'), () => 'Swamp'), map(word('mountain'), () => 'Mountain'), map(word('forest'), () => 'Forest')), lit('in addition to its other land types')),
  ([, type]): StaticRead => ({ mods: [{ layer: '4', affected: { filter: { types: ['land'] } }, modify: { k: 'addTypes', supertypes: [], types: [], subtypes: [type] } }] }));

const noLegendRule: P<StaticRead> = map(seq(alt(lit('the "legend rule" doesn\'t apply to permanents you control'), lit("the legend rule doesn't apply to permanents you control"))), (): StaticRead => ({ mods: [rule({ k: 'noLegendRule', affected: { filter: { controller: 'you' } } })] }));

const everyTypeEverywhere: P<StaticRead> = map(
  seq(lit('creatures you control are every creature type'), punct('.'), lit("the same is true for creature spells you control and creature cards you own that aren't on the battlefield")),
  (): StaticRead => ({ mods: [{ layer: '4', affected: { filter: { types: ['creature'], controller: 'you' } }, modify: { k: 'everyCreatureType', elsewhere: true } }] }));

/** "Untap all artifacts you control during each other player's untap step." */
const attackedByFew: P<StaticRead> = map(seq(lit('no more than'), number, word('creature', 'creatures'), lit('can attack ~ each combat')), ([, n]): StaticRead => ({ mods: [rule({ k: 'attackLimit', affected: { t: 'self' }, n })] }));
const drawInOthers: P<StaticRead> = map(seq(lit("you draw a card during each opponent's draw step")), (): StaticRead => ({ mods: [rule({ k: 'drawInOthers' })] }));
const untapInOthers: P<StaticRead> = map(
  seq(word('untap'), alt<P<Affected>[]>(map(lit('~'), (): Affected => ({ t: 'self' })), map(seq(opt(word('all', 'each')), filterPhrase), ([, f]): Affected => ({ filter: f.f }))),
    lit("during each other player's untap step")),
  ([, who]): StaticRead => ({ mods: [rule({ k: 'untapInOthers', affected: who })] }));
const untapInOpponents: P<StaticRead> = map(
  seq(lit('untap all permanents you control during each'), lit("opponent's untap step")),
  (): StaticRead => ({ mods: [rule({ k: 'untapInOthers', affected: { filter: { controller: 'you' } } })] }));

/** "Activated abilities of artifacts and creatures can't be activated unless they're mana abilities." */
const noActivating: P<StaticRead> = map(
  seq(lit('activated abilities of'), filterPhrase, lit("can't be activated"), opt(lit("unless they're mana abilities"))),
  ([, f, , except]): StaticRead => ({ mods: [rule({ k: 'cantActivate', affected: { filter: f.f }, ...(except !== undefined ? { exceptMana: true as const } : {}) })] }));

export const staticAbility: P<StaticRead> = longest(noLegendRule, everyLandIs, noActivating, attackedByFew, drawInOthers, untapInOthers, untapInOpponents, everyTypeEverywhere, definedSize, asleep, littleDevotion, notCreature, attachedAsleep, lifeAndLimb, allProtected, alt(affectedChanges, ruleChange, combatStatic(affected), xPump, controlStatic), lazy(() => playerRuleStatic as P<StaticRead>), lazy(() => costChangeStatic as P<StaticRead>), lazy(() => skipStatic as P<StaticRead>), lazy(() => monarchStatic as P<StaticRead>));

/**
 * Rules about casting the card itself, which an instant or sorcery can have too: "~ can't be
 * countered" (CR 101.2) and an additional cost (CR 601.2b, 601.2f). The cost is read whole or not at all.
 */
export const spellRule: P<StaticRead> = alt<P<StaticRead>[]>(
  map(seq(lit('as long as ~ is attached to a creature'), punct(','), lit("~ can't be attacked")), () => ({ mods: [rule({ k: 'cantBeAttacked', affected: { t: 'self' } })], cond: { c: 'is' as const, what: { t: 'equipped' as const }, filter: { types: ['creature' as const] } } })),
  map(lit('mana abilities of ~ cost an additional 1 life to activate'), () => ({ mods: [rule({ k: 'manaLifeCost', n: 1 })] })),
  map(seq(lit('as an additional cost to cast'), alt(lit('~'), lit('this spell')), punct(','), lit('you may sacrifice any number of nonland permanents'), punct(','), lit('each taking'), manaRun, lit('off')), () => ({ mods: [rule({ k: 'sacrificeForLess' })] })),
  map(seq(lit('as long as ~ is attached to a creature'), punct(','), lit('the first time you would create one or more tokens each turn'), punct(','), lit('you may instead create that many tokens that are copies of equipped creature')), () => ({ mods: [rule({ k: 'copyEquippedTokens' })] })),
  map(lit('~ has a companion condition'), () => ({ mods: [rule({ k: 'companion', text: 'This card has a companion condition' })] })),
  map(seq(lit('you may cast'), alt(lit('~'), lit('this spell')), lit('as though it had flash if it targets a commander')), () => ({ mods: [rule({ k: 'flashIfTargets', filter: { commander: true } })] })),
  map(seq(alt(lit("~ can't be countered"), lit("this spell can't be countered")), opt(lit('by spells or abilities'))), () => ({ mods: [rule({ k: 'cantBeCountered' })] })),
  map(seq(lit('you may cast'), alt(lit('~'), lit('this spell')), lit('as though it had flash if you pay'), manaRun, word('more'), lit('to cast it')), ([, , , mana]) => ({ mods: [rule({ k: 'additionalCost', cost: { parts: [], mana }, forFlash: true })] })),
  map(seq(lit('as an additional cost to cast'), alt(lit('~'), lit('this spell')), punct(','), cost, lit('or pay'), manaRun), ([, , , c, , mana]) => ({ mods: [rule({ k: 'additionalCost', cost: c, or: { parts: [], mana } })] })),
  map(seq(lit('as an additional cost to cast'), alt(lit('~'), lit('this spell')), punct(','), cost, word('or'), cost), ([, , , c, , other]) => ({ mods: [rule({ k: 'additionalCost', cost: c, or: other })] })),
  map(seq(lit('as an additional cost to cast'), alt(lit('~'), lit('this spell')), punct(','), cost), ([, , , c]) => ({ mods: [rule({ k: 'additionalCost', cost: c })] })),
  // What the card says of its own cost (CR 113.6d), and a spell's rule that works on the stack (CR 113.6): grammar/playerRules.ts.
  map(lazy(() => costChangeStatic as P<StaticRead>), (r) => (r.mods.every((m) => 'rule' in m && m.rule.k === 'costChange' && m.rule.self) ? r : null)),
  map(lazy(() => playerRuleStatic as P<StaticRead>), (r) => (r.zone === 'stack' ? r : null)),
  lazy(() => castOnly as P<StaticRead>),
  ...castSpellRules.map((p) => lazy(() => p)),   // an optional additional cost, another cost on a condition (grammar/casts.ts)
);

const counterKind: P<string> = tok((tk) => (tk.k === 'pt' ? tk.p + '/' + tk.t : tk.k === 'word' && !['counter', 'counters'].includes(tk.w) && tk.n === undefined ? tk.w : null));

/** One exception to a copy made as a permanent enters (CR 707.9). 'own': "it has ~'s other abilities". */
const copyException: P<Modification[] | 'own'> = alt<P<Modification[] | 'own'>[]>(
  map(seq(lit('it has ~'), word("'s"), lit('other abilities')), () => 'own' as const),
  map(seq(lit("it's a vehicle artifact with crew"), number, lit('and it loses all other card types')), ([, n]): Modification[] =>
    [{ k: 'setTypes', supertypes: null, types: ['artifact'], subtypes: ['Vehicle'] }, { k: 'addAbilities', abilities: [kwAbility({ kw: 'crew', n })] }]),
  map(lazy(() => exception), (m) => [m]),
);
const copyExceptions = seq(punct(','), word('except'), many(copyException, alt(seq(punct(','), word('and')), word('and'), punct(',')), 1));
/** "any creature on the battlefield", "another creature you control", "any land card in a graveyard". */
const copied: P<ObjectFilter> = alt<P<ObjectFilter>[]>(
  map(seq(word('another'), filterPhrase), ([, f]) => ({ ...f.f, other: true as const })),
  map(seq(word('any', 'a', 'an'), filterPhrase), ([, f]) => f.f),
);
const asCopy = (of: ObjectFilter, except: readonly (Modification[] | 'own')[], more: { tapped?: true; untilEOT?: true }): ReplacementIR[] => [{
  event: 'enter', match: { what: 'self' }, optional: true,
  apply: { k: 'entersAsCopy', of, mods: except.flatMap((x) => (x === 'own' ? [] : x)), ...more, ...(except.includes('own') ? { keepOwn: true as const } : {}) },
}];
const entersAsCopy: P<ReplacementIR[]> = alt<P<ReplacementIR[]>[]>(
  map(seq(lit('you may have ~ enter'), opt(word('tapped')), lit('as a copy of'), copied, opt(copyExceptions)),
    ([, tapped, , of, except]) => asCopy(of, except ? except[2] : [], tapped !== undefined ? { tapped: true } : {})),
  map(seq(lit('as ~ enters'), punct(','), lit('you may have it become a copy of'), copied, lit('until end of turn'), opt(copyExceptions)),
    ([, , , of, , except]) => asCopy(of, except ? except[2] : [], { untilEOT: true })),
);

/** "~ enters tapped", "~ enters with N <kind> counters on it" (CR 614.1c). */
export const entersReplacement: P<ReplacementIR[]> = alt<P<ReplacementIR[]>[]>(
  map(seq(lit('~ enters tapped with'), count, counterKind, word('counter', 'counters'), lit('on it')), ([, n, kind]) => [
    { event: 'enter', match: { what: 'self' }, apply: { k: 'entersTapped' } },
    { event: 'enter', match: { what: 'self' }, apply: { k: 'entersWithCounters', kind, n } },
  ]),
  // "~ enters tapped unless you control ..." (CR 614.1c): only with a condition that is read.
  map(seq(lit('~ enters tapped'), opt(punct(',')), word('unless'), condition), ([, , , unless]) =>
    [{ event: 'enter' as const, match: { what: 'self' as const }, apply: { k: 'entersTapped' as const }, unless }]),
  map(lit('~ enters tapped'), () => [{ event: 'enter', match: { what: 'self' }, apply: { k: 'entersTapped' } }]),
  map(lit('~ enters prepared'), () => [{ event: 'enter', match: { what: 'self' }, apply: { k: 'entersPrepared' } }]),
  lazy(() => entersAsCopy),
  // "If ~ would die, exile it instead" (CR 614.1a, 614.6).
  map(seq(lit('if ~ would die'), opt(punct(',')), lit('exile it instead')), () =>
    [{ event: 'zoneChange' as const, match: { what: 'self' as const, to: ['graveyard' as const] }, apply: { k: 'moveInstead' as const, to: 'exile' as const } }]),
  // "Prevent all (combat) damage that would be dealt to ~" (CR 615.1a).
  map(seq(lit('prevent all'), opt(word('combat')), lit('damage that would be dealt to'), alt(map(lit('~'), () => 'self' as const), map(filterPhrase, (f) => (f.plural ? f.f : null)))), ([, combat, , what]) =>
    [{ event: 'damage' as const, match: combat ? { what, combat: true } : { what }, apply: { k: 'prevent' as const, n: 'all' as const } }]),
  map(seq(filterPhrase, lit('enter untapped')), ([f]) => (f.plural ? [{ event: 'enter' as const, match: { what: f.f }, apply: { k: 'entersUntapped' as const } }] : null)),
  map(seq(filterPhrase, lit('enter tapped')), ([f]) => (f.plural ? [{ event: 'enter' as const, match: { what: f.f }, apply: { k: 'entersTapped' as const } }] : null)),
  map(seq(lit('~ enters with a'), counterKind, lit('counter on it'), forEach), ([, kind, , n]) =>
    (staticAmount(n) ? [{ event: 'enter' as const, match: { what: 'self' as const }, apply: { k: 'entersWithCounters' as const, kind, n } }] : null)),
  map(seq(lit('~ enters with a number of'), counterKind, lit('counters on it'), equalTo), ([, kind, , n]) =>
    (staticAmount(n) ? [{ event: 'enter' as const, match: { what: 'self' as const }, apply: { k: 'entersWithCounters' as const, kind, n } }] : null)),
  map(seq(lit('~ enters with a'), counterKind, lit('counter on it for each time it was kicked')), ([, kind]) =>
    [{ event: 'enter' as const, match: { what: 'self' as const }, apply: { k: 'entersWithCounters' as const, kind, n: { timesPaid: true as const } } }]),
  map(seq(lit('~ enters with'), count, opt(word('additional')), counterKind, word('counter', 'counters'), lit('on it')), ([, n, , kind]) =>
    [{ event: 'enter', match: { what: 'self' }, apply: { k: 'entersWithCounters', kind, n } }]),
  // "Each creature you control enters with an additional +1/+1 counter on it (for each mana from an artifact source spent to cast it)."
  map(seq(word('each'), filterPhrase, lit('enters with an additional'), counterKind, lit('counter on it'), opt(lit('for each mana from an artifact source spent to cast it'))), ([, f, , kind, , each]) =>
    [{ event: 'enter' as const, match: { what: f.f }, apply: { k: 'entersWithCounters' as const, kind, n: each === undefined ? 1 : { artifactManaSpent: true as const } } }]),
  // "~ escapes with two +1/+1 counters on it" (CR 702.138d): only when it entered having escaped.
  map(seq(lit('~ escapes with'), count, counterKind, word('counter', 'counters'), lit('on it')), ([, n, kind]) =>
    [{ event: 'enter', match: { what: 'self' }, apply: { k: 'entersWithCounters', kind, n }, escaped: true }]),
  // "Instead" in general: zone changes, tokens, counters, damage, life, cards (grammar/replacement.ts).
  lazy(() => generalReplacement),
  lazy(() => entersUnder),   // "As ~ enters, choose an opponent, ~ enters under their control" (grammar/control.ts)
  lazy(() => revealOrTapped),   // "As ~ enters, you may reveal a Dragon card from your hand. ~ enters tapped unless ..." (grammar/revealLand.ts)
);

/** "~ enters tapped unless ...": the condition has no place in ReplacementIR (see gaps.ts). */
export const entersTappedUnless: P<true> = map(seq(lit('~ enters tapped'), opt(punct(',')), word('unless')), () => true);
