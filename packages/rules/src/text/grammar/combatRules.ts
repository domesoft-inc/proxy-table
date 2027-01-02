// Combat restrictions, requirements, costs and damage rules, as static abilities and as what a
// resolving effect says for a turn (CR 508.1c-h, 509.1a-h, 510.1a, 611.2, 615.12). Every wording
// is read whole or not at all: a restriction half read would refuse plays the card allows.
import type { CombatRuleIR, Comparison, ConditionIR, CostIR, Duration, KeywordId, ObjectFilter, Ref, RuleModIR, StaticIR, StepIR } from '../../ir.js';
import type { P } from './kit.js';
import { ahead, alt, lit, map, not, number, opt, punct, seq, word } from './kit.js';
import { costPart, manaRun } from './cost.js';
import { counterKind } from './counterWords.js';
import { duration } from './duration.js';
import { filterPhrase, sortFilter } from './filter.js';
import { itRef, objectRef, target } from './target.js';
import { effectIf } from './condition.js';
import { keywordName, LANDWALKS, subtype } from './vocab.js';
import { forEach, whereX } from './quantity.js';
import { staticAmount } from './staticMore.js';

type Affected = { filter: ObjectFilter } | { t: 'self' } | { t: 'enchanted' } | { t: 'equipped' };
type By = { by: ObjectFilter; unlessBy?: ObjectFilter[]; byPower?: Comparison };

const pluralFilter: P<ObjectFilter> = map(filterPhrase, (f) => (f.plural ? f.f : null));

/** A list of keywords read as one description ("with flying or reach", filterMore.ts) is a kind for each here. */
const eachKind = ({ anyOf, ...f }: ObjectFilter): ObjectFilter[] => {
  if (!anyOf) return [f];
  if (anyOf.every((g) => Object.keys(g).join() === 'keyword')) return anyOf.map((g) => sortFilter({ ...f, ...g }));
  // "Walls and/or creatures with flying": two kinds (filter.ts leaves the Walls without the keyword).
  return Object.keys(f).length === 0 ? anyOf : [{ ...f, anyOf }];
};

/** "except by creatures with flying or reach", "except by creatures with flying or Dragons": two or more kinds that may block. */
const exceptList: P<By> = (t, i, c) => {
  const first = seq(lit('except by'), pluralFilter)(t, i, c);
  if (!first) return null;
  const kinds = eachKind(first.v[1]);
  let at = first.i;
  for (;;) {
    const or = alt(seq(word('and'), punct('/'), word('or')), word('or'))(t, at, c);
    if (!or) break;
    // A bare keyword goes on from the kind before it: "creatures with flying or reach".
    const before = kinds[kinds.length - 1] as ObjectFilter;
    const next = pluralFilter(t, or.i, c) ?? map(keywordName, (kw) => (before.keyword !== undefined ? sortFilter({ ...before, keyword: kw as KeywordId }) : null))(t, or.i, c);
    if (!next) return null;
    kinds.push(...eachKind(next.v));
    at = next.i;
  }
  return kinds.length > 1 && kinds.every((k) => !k.not && k.zone === undefined) ? { v: { by: {}, unlessBy: kinds }, i: at } : null;
};

/** Who can't block it, in the forms static.ts does not read itself (CR 509.1b). */
const blockedBy: P<By> = alt<P<By>[]>(
  map(lit('except by creatures with greater power'), () => ({ by: {}, byPower: '<=' as const })),
  map(alt(lit('by creatures with greater power'), lit('by creatures with power greater than (its|their) power')), () => ({ by: {}, byPower: '>' as const })),
  exceptList,
);

/** The same, and the plain forms: a resolving effect reads them all here. */
const anyBlockedBy: P<By> = alt<P<By>[]>(
  blockedBy,
  map(seq(lit('except by'), pluralFilter), ([, f]) => (!f.not && (Object.keys(f).length > 1 || f.subtypes !== undefined) ? { by: { not: f } } : null)),
  map(seq(word('by'), pluralFilter), ([, f]) => ({ by: f })),
);

const manaCost = (mana: CostIR['mana']): CostIR => ({ mana: mana ?? [], parts: [] });
const eachOfThem = alt(lit('for each of those creatures'), lit('for each of them'), lit('for each of those'));
/** "unless its controller pays {2} [for each of those creatures]": the cost for one creature, and whether "for each" was said. */
const unlessPaid: P<{ cost: CostIR; each: boolean }> = map(
  seq(word('unless'), lit('(its|their) (controller|controllers)'), word('pays', 'pay'), manaRun, opt(eachOfThem)),
  ([, , , mana, each]) => (mana.length > 0 ? { cost: manaCost(mana), each: each !== undefined } : null),
);

const lifeCost = (n: number): CostIR => ({ parts: [{ k: 'life', n }] });
/** "1 life", "{1}": what is paid for each creature. */
const manaOrLife: P<CostIR> = alt(map(seq(number, word('life')), ([n]) => lifeCost(n)), map(manaRun, (mana) => (mana.length > 0 && !mana.some((m) => m.kind === 'x') ? manaCost(mana) : null)));
/** "sacrifice a land", "return an enchantment you control to its owner's hand": what the attacking or blocking player gives up (CR 508.1g). */
const deedCost: P<CostIR> = map(costPart, (p) => ('part' in p && p.part && !('also' in p) && (p.part.k === 'life' || ((p.part.k === 'sacrifice' || p.part.k === 'returnToHand') && p.part.what.t === 'choose')) && typeof p.part.n === 'number' ? { parts: [p.part] } : null));
/** "for each green creature they control that's attacking": the very creatures the rule speaks of. */
const thoseSame = (who: Affected, deed: P<unknown>): P<true> => map(seq(lit('for each'), filterPhrase, lit('they control'), deed), ([, f]) =>
  ('filter' in who && !f.plural && JSON.stringify(sortFilter(f.f)) === JSON.stringify(sortFilter(who.filter)) ? true : null));

/** "can't attack planeswalkers you control", "can't attack Jaces you control": which of your permanents, and not you. */
const cantAttackThese: P<ObjectFilter> = map(seq(lit("can't attack"), alt<P<ObjectFilter>[]>(map(word('planeswalkers'), () => ({ types: ['planeswalker' as const] })), map(subtype, (s) => ({ subtypes: [s.subtype] }))), lit('you control')), ([, f]) => sortFilter(f));
/** "can't attack you", "can't attack you or planeswalkers you control". */
const cantAttackYours: P<'you' | 'yours'> = map(seq(lit("can't attack you"), opt(lit('or planeswalkers you control'))), ([, walkers]) => (walkers === undefined ? 'you' as const : 'yours' as const));
/** "... planeswalkers you control unless their controller pays {1} for each creature they control that's attacking a planeswalker you control": the two places named alike. */
const cantAttackWalkers: P<'yours' | 'walkers'> = alt(map(lit("can't attack planeswalkers you control"), () => 'walkers' as const), map(lit("can't attack you or planeswalkers you control"), () => 'yours' as const));
const attackingWalkers: P<'yours' | 'walkers'> = map(seq(lit("for each creature they control that's attacking"), opt(lit('you or')), lit('a planeswalker you control')), ([, you]) => (you === undefined ? 'walkers' as const : 'yours' as const));

const rule = (r: RuleModIR): StaticIR => ({ rule: r });

/** "Can't attack alone" (CR 506.5, 508.1c): not unless a creature is also attacking. */
const notAlone = (who: Affected): RuleModIR => ({ k: 'cantAttackUnless', affected: who, cond: { c: 'controls', filter: { types: ['creature'], attacking: true } } });

/** What static.ts's change() reads first: combat rules about the affected objects. */
export const combatChange = (who: Affected): P<StaticIR[]> => {
  const many = 'filter' in who;
  // One creature's cost needs no "for each"; a group's must say it, or the cost could be for all of them together.
  const itself = 't' in who && who.t === 'self';
  const paid: P<CostIR> = alt(map(unlessPaid, (p) => (many && !p.each ? null : p.cost)),
    // "~ can't attack or block unless you pay {2}": its controller, who alone attacks or blocks with it.
    map(seq(word('unless'), lit('you pay'), manaRun, not(word('for'))), ([, , mana]) => (itself && mana.length > 0 ? manaCost(mana) : null)));
  return alt<P<StaticIR[]>[]>(
    map(seq(lit("can't be blocked"), blockedBy), ([, b]) => [rule({ k: 'cantBeBlockedBy', affected: who, ...b })]),
    // CR 609.4, 509.1b: judged as though a keyword were not there, or were.
    map(seq(lit("can be blocked as though (it|they) didn't have"), keywordName), ([, kw]) => [rule({ k: 'blockedAsWithout', affected: who, kws: [kw as KeywordId] })]),
    map(seq(lit('can block creatures with'), keywordName, lit('as though'), alt(lit("they didn't have"), lit('(it|they) had')), keywordName), ([, kw, , , same]) =>
      ((kw === 'shadow' || kw === 'horsemanship') && kw === same ? [rule({ k: 'blocksAs', affected: who, kw: kw as KeywordId, attackers: { types: ['creature'], keyword: kw as KeywordId } })] : null)),
    map(seq(lit('can block'), filterPhrase, lit('as though (it|they) had'), word('reach', 'flying')), ([, f, , kw]) =>
      (f.plural && f.f.zone === undefined ? [rule({ k: 'blocksAs', affected: who, kw: kw as KeywordId, attackers: f.f })] : null)),
    // CR 510.1a.
    map(alt(lit('(deals|deal) combat damage with (its|their) toughness rather than (its|their) power'), lit('(assigns|assign) combat damage equal to (its|their) toughness rather than (its|their) power')),
      () => [rule({ k: 'damageByToughness', affected: who })]),
    // CR 508.1c: checked against the declaration itself.
    map(seq(lit("can't attack unless"), word('a', 'an'), filterPhrase, alt(lit('is also attacking'), lit('also attacks'))), ([, , f]) =>
      (f.plural || f.f.zone !== undefined || f.f.attacking !== undefined ? null : [rule({ k: 'cantAttackUnless', affected: who, cond: { c: 'controls', filter: sortFilter({ ...f.f, attacking: true }) } })])),
    // "... unless a creature with greater power also attacks", "... unless at least two other creatures block": judged on the whole declaration.
    map(seq(lit("can't"), word('attack', 'block'), word('unless'), alt<P<[ObjectFilter, number] | null>[]>(
      map(lit('a creature with greater power also'), () => ('t' in who && who.t === 'self' ? [{ types: ['creature'], powerVs: { cmp: '>', of: { t: 'self' } } }, 1] as [ObjectFilter, number] : null)),
      map(seq(lit('at least'), number, lit('other creatures')), ([, n]) => [{ types: ['creature'] }, n] as [ObjectFilter, number])), word('attack', 'attacks', 'block', 'blocks')), ([, deed, , others, same]) =>
      (others === null || !same.startsWith(deed) ? null : [rule({ k: deed === 'attack' ? 'cantAttackUnless' : 'cantBlockUnless', affected: who,
        cond: { c: 'controls', filter: sortFilter({ ...others[0], ...(deed === 'attack' ? { attacking: true } : { blocking: true }) }), ...(others[1] > 1 ? { n: ['>=', others[1]] as [Comparison, number] } : {}) } })])),
    // CR 508.1c, 509.1b, 506.5: only with another creature declared beside it.
    map(lit("can't attack or block alone"), () => [rule(notAlone(who)), rule({ k: 'cantBlockAlone', affected: who })]),
    map(lit('can only attack alone'), () => [rule({ k: 'attacksAlone', affected: who })]),
    map(lit("can't attack alone"), () => [rule(notAlone(who))]),
    map(lit("can't block alone"), () => [rule({ k: 'cantBlockAlone', affected: who })]),
    map(lit('can block as though (it|they) were untapped'), () => [rule({ k: 'blocksTapped', affected: who })]),
    map(lit('must be blocked if able'), () => [rule({ k: 'mustBeBlocked', affected: who })]),
    map(seq(lit('must be blocked by two or more creatures if able')), () => [rule({ k: 'mustBeBlockedBy', affected: who, n: 2 })]),
    map(seq(lit('must be blocked by'), word('a', 'an'), filterPhrase, lit('if able')), ([, , f]) =>
      (f.plural || f.f.zone !== undefined || f.f.controller !== undefined ? null : [rule({ k: 'mustBeBlockedBy', affected: who, by: f.f })])),
    // Costs other than mana (CR 508.1g, 509.1d).
    map(seq(lit("can't attack unless you"), deedCost), ([, cost]) => (itself ? [rule({ k: 'attackCost', affected: who, cost })] : null)),
    map(seq(lit("can't attack unless their controller sacrifices a"), filterPhrase, lit('of their choice'), thoseSame(who, lit("that's attacking"))), ([, f]) =>
      (many && !f.plural && f.f.zone === undefined ? [rule({ k: 'attackCost', affected: who, cost: { parts: [{ k: 'sacrifice', what: { t: 'choose', filter: f.f }, n: 1 }] } })] : null)),
    // (One declared as an attacker or a blocker never pays this: combat.ts askDeclarationPart.)
    map(lit("can't attack or block unless you tap an untapped creature you control not declared as an attacking or blocking creature this combat"), () => {
      const cost = (): CostIR => ({ parts: [{ k: 'tapOther', what: { t: 'choose', filter: { types: ['creature'] } }, n: 1 }] });
      return itself ? [rule({ k: 'attackCost', affected: who, cost: cost() }), rule({ k: 'blockCost', affected: who, cost: cost() })] : null;
    }),
    map(seq(cantAttackYours, lit('unless their controller pays'), number, word('life'), eachOfThem), ([defender, , n]) => (many ? [rule({ k: 'attackCost', affected: who, cost: lifeCost(n), defender })] : null)),
    // "can't block creatures with power 3 or greater unless you pay {1}": only when it blocks one of those.
    map(seq(lit("can't block"), filterPhrase, lit('unless you pay'), manaOrLife), ([, f, , cost]) => (itself && f.plural ? [rule({ k: 'blockCost', affected: who, cost, whom: { filter: f.f } })] : null)),
    map(seq(lit("can't block"), filterPhrase, lit('unless their controller pays'), manaOrLife, lit('for each blocking creature they control')), ([, f, , cost]) =>
      (many && f.plural ? [rule({ k: 'blockCost', affected: who, cost, whom: { filter: f.f } })] : null)),
    map(seq(lit("can't be blocked unless defending player pays"), manaOrLife, lit("for each creature they control that's blocking it")), ([, cost]) =>
      ('t' in who ? [rule({ k: 'blockCost', affected: { filter: { types: ['creature'] } }, cost, whom: who })] : null)),
    // "... unless its controller pays {1} for each card in your hand" (CR 107.3): counted as it is declared.
    map(seq(lit("can't attack or block unless its controller pays {1}"), forEach), ([, x]) => (!many && staticAmount(x) && !(typeof x === 'object' && 'ofEach' in x)
      ? (['attackCost', 'blockCost'] as const).map((k) => rule({ k, affected: who, cost: manaCost([{ kind: 'x' }]), x })) : null)),
    // CR 508.1g, 509.1d: costs to attack and to block.
    map(seq(cantAttackWalkers, lit('unless their (controller|controllers)'), word('pays', 'pay'), manaRun, alt<P<'yours' | 'walkers' | undefined>[]>(attackingWalkers, map(eachOfThem, () => undefined))), ([defender, , , mana, each]) =>
      (many && mana.length > 0 && !mana.some((s) => s.kind === 'x') && (each === undefined || each === defender) ? [rule({ k: 'attackCost', affected: who, cost: manaCost(mana), defender })] : null)),
    map(seq(cantAttackYours, lit('unless their (controller|controllers)'), word('pays', 'pay'), manaRun, alt(eachOfThem, lit("for each creature they control that's attacking you"))), ([defender, , , mana]) =>
      (many && mana.length > 0 && !mana.some((s) => s.kind === 'x') ? [rule({ k: 'attackCost', affected: who, cost: manaCost(mana), defender })] : null)),
    // CR 509.1b: blocked by every one of them or by none.
    map(lit("can't be blocked unless all creatures defending player controls block (it|them)"), () => [rule({ k: 'minBlockers', affected: who, n: 1, all: true })]),
    // "... unless their controller pays {X} for each of those creatures, where X is the number of enchantments you control" (CR 107.3, 508.1g).
    map(seq(cantAttackYours, lit('unless their (controller|controllers)'), word('pays', 'pay'), manaRun, alt(eachOfThem, lit("for each creature they control that's attacking you")), whereX), ([defender, , , mana, , x]) =>
      (many && mana.some((s) => s.kind === 'x') && staticAmount(x) && !(typeof x === 'object' && 'ofEach' in x) ? [rule({ k: 'attackCost', affected: who, cost: manaCost(mana), defender, x })] : null)),
    // "Each creature with a counter on it can't attack you unless its controller pays {X}, where X is the number of counters on that creature."
    map(seq(cantAttackYours, lit('unless its controller pays'), manaRun, punct(','), lit('where x is the number of counters on that creature')), ([defender, , mana]) =>
      (many && mana.some((s) => s.kind === 'x') ? [rule({ k: 'attackCost', affected: who, cost: manaCost(mana), defender, perCounters: true })] : null)),
    // "~ can't attack unless you pay {1} for each +1/+1 counter on it."
    map(seq(alt(map(lit("can't attack or block"), () => ['attackCost' as const, 'blockCost' as const]), map(lit("can't attack"), () => ['attackCost' as const])), lit('unless you pay'), manaRun, lit('for each'), counterKind, lit('counter on it')), ([ks, , mana, , kind]) =>
      (itself && mana.length === 1 && mana[0]?.kind === 'generic' && mana[0].n === 1 ? ks.map((k) => rule({ k, affected: who, cost: manaCost([{ kind: 'x' }]), perCounters: kind })) : null)),
    map(seq(lit("can't attack or block"), paid), ([, cost]) => [rule({ k: 'attackCost', affected: who, cost }), rule({ k: 'blockCost', affected: who, cost })]),
    map(seq(lit("can't attack"), paid), ([, cost]) => [rule({ k: 'attackCost', affected: who, cost })]),
    map(seq(lit("can't block"), paid), ([, cost]) => [rule({ k: 'blockCost', affected: who, cost })]),
    // CR 509.1b.
    map(lit("can't be blocked by more than one creature"), () => [rule({ k: 'maxBlockers', affected: who, n: 1 })]),
    map(seq(lit("can't be blocked except by"), number, lit('or more creatures')), ([, n]) => (n >= 2 ? [rule({ k: 'minBlockers', affected: who, n })] : null)),
    // CR 509.1a.
    map(lit('can block an additional creature each combat'), () => [rule({ k: 'extraBlocks', affected: who, n: 1 })]),
    map(seq(lit('can block an additional'), number, lit('creatures each combat')), ([, n]) => (n > 0 ? [rule({ k: 'extraBlocks', affected: who, n })] : null)),
    map(lit('can block any number of creatures'), () => [rule({ k: 'extraBlocks', affected: who, n: null })]),
  );
};

/** "<group> other than <group>": the first without the second. */
export const otherThan: P<{ filter: ObjectFilter }> = map(seq(filterPhrase, lit('other than'), filterPhrase), ([a, , b]) =>
  (a.plural && b.plural && !a.f.not && !b.f.not && b.f.controller === undefined && b.f.zone === undefined ? { filter: sortFilter({ ...a.f, not: b.f }) } : null));


/** Static abilities that do not start with what they affect: "All creatures able to block ~ do so" (CR 509.1c). */
export const combatStatic = (affected: P<Affected>): P<{ mods: StaticIR[] }> =>
  alt<P<{ mods: StaticIR[] }>[]>(
    map(seq(lit('all creatures able to block'), affected, lit('do so')), ([, who]) => ({ mods: [rule({ k: 'lure', affected: who })] })),
    map(seq(word('all'), filterPhrase, lit('able to block'), affected, lit('do so')), ([, f, , who]) => (!f.plural || (f.f.zone ?? 'battlefield') !== 'battlefield' ? null : { mods: [rule({ k: 'lure', affected: who, by: f.f })] })),
    // CR 702.14a, 609.4.
    map(lit("creatures with landwalk abilities can be blocked as though they didn't have those abilities"), () => ({ mods: [rule({ k: 'blockedAsWithout', affected: { filter: { types: ['creature'] } }, kws: [...LANDWALKS] })] })),
    // CR 510.1c.
    map(lit("enchanted creature's controller may have it assign its combat damage as though it weren't blocked"), () => ({ mods: [rule({ k: 'asUnblocked', affected: { t: 'enchanted' } })] })),
    map(seq(lit('you may have'), affected, lit("assign (its|their) combat damage as though (it|they) weren't blocked")), ([, who]) => ({ mods: [rule({ k: 'asUnblocked', affected: who })] })),
    // A commander's own exception to CR 903.9a.
    map(lit("~ can't be put into the command zone from exile"), () => ({ mods: [rule({ k: 'staysExiled', affected: { t: 'self' } })] })),
  );

// --- What a resolving effect says (CR 611.2) ---------------------------------------------------

type Steps = StepIR[];
const step = (what: Ref, r: CombatRuleIR, dur: Duration, thisCombat = false): StepIR => ({ op: 'combatRule', what, rule: r, dur, ...(thisCombat ? { thisCombat: true as const } : {}) });

/** "this turn" or "this combat": both end with the turn at the latest; "this combat" with the combat. */
const turnOrCombat: P<boolean> = map(seq(word('this'), word('turn', 'combat')), ([, w]) => w === 'combat');

/** "target unblocked attacking creature" (CR 509.1h). */
const unblockedTarget: P<Ref> = map(seq(lit('target unblocked'), opt(word('attacking')), word('creature')), ([, attacking]) => ({
  t: 'target' as const, i: 0,
  req: { what: 'object' as const, filter: { types: ['creature' as const], attacking: true, blocked: false }, min: 1, max: 1, text: attacking ? 'target unblocked attacking creature' : 'target unblocked creature' },
}));

const opposing: P<Ref> = map(lit('(all|each) opposing (creatures|creature)'), () => ({ t: 'each' as const, filter: { types: ['creature' as const], controller: 'opponent' as const } }));
const pronoun: P<Ref> = alt(itRef, map(word('they'), () => ({ t: 'it' as const })));
const subject: P<Ref> = alt(unblockedTarget, opposing, map(lit('each of those creatures'), (): Ref => ({ t: 'it', noun: 'creature', each: true })), objectRef, pronoun);

/** One object for sure: its cost needs no "for each". */
const single = (r: Ref): boolean => r.t === 'self' || r.t === 'enchanted' || r.t === 'equipped' || (r.t === 'target' && r.req.max === 1);

/** What is said of the subject; lead is a duration written before it ("Until end of turn, ..."). */
const predicate = (what: Ref, lead: Duration | undefined): P<Steps> => {
  /** Exactly one duration, wherever it stands. */
  const one = (...ds: (Duration | undefined)[]): Duration | null => {
    const said = [lead, ...ds].filter((d): d is Duration => d !== undefined);
    return said.length === 1 ? (said[0] as Duration) : null;
  };
  const whom: P<Ref> = alt<P<Ref>[]>(map(lit('~'), () => ({ t: 'self' as const })), target, what.t === 'it' ? (() => null) : itRef);
  return alt<P<Steps>[]>(
    // "... can't be blocked by creatures with greater power this combat" ends with the combat (CR 511.3).
    map(seq(lit("can't be blocked"), anyBlockedBy, lit('this combat')), ([, b]) => (lead === undefined ? [step(what, { k: 'cantBeBlockedBy', ...b }, 'untilEOT', true)] : null)),
    map(lit("can't be blocked this combat"), () => (lead === undefined ? [step(what, { k: 'cantBeBlockedBy', by: { types: ['creature'] } }, 'untilEOT', true)] : null)),
    map(seq(lit("can't be blocked"), opt(duration), anyBlockedBy, opt(duration)), ([, d1, b, d2]) => {
      const dur = one(d1, d2);
      return dur === null ? null : [step(what, { k: 'cantBeBlockedBy', ...b }, dur)];
    }),
    // CR 510.1a, and with the duration said first "can attack as though it didn't have defender" (CR 702.3b).
    map(seq(lit('(assigns|assign) combat damage equal to (its|their) toughness rather than (its|their) power'), opt(duration)), ([, d]) => {
      const dur = one(d);
      return dur === null ? null : [step(what, { k: 'damageByToughness' }, dur)];
    }),
    map(lit("can attack as though (it|they) didn't have defender"), () => (lead === undefined ? null : [{ op: 'rule' as const, what, rule: 'ignoresDefender' as const, dur: lead }])),
    // CR 509.1b: at most one blocker.
    map(seq(lit("can't be blocked by more than one creature"), opt(duration)), ([, d]) => {
      const dur = one(d);
      return dur === null ? null : [step(what, { k: 'maxBlockers', n: 1 }, dur)];
    }),
    map(seq(lit("can't be blocked"), opt(duration), lit('except by'), number, lit('or more creatures'), opt(duration)), ([, d1, , n, , d2]) => {
      const dur = one(d1, d2);
      return dur === null || n < 2 ? null : [step(what, { k: 'minBlockers', n }, dur)];
    }),
    // CR 508.1d: "attack you this turn if able", or with the duration said first "attack you each combat if able".
    map(seq(word('attacks', 'attack'), word('you'), turnOrCombat, lit('if able')), ([, , combat]) =>
      (lead === undefined ? [step(what, { k: 'mustAttackYou' }, 'untilEOT', combat)] : null)),
    // "During target player's next turn, creatures that player controls attack ~ if able" (settled as "... during their next turn", sameWordsFew.ts).
    map(seq(word('attacks', 'attack'), alt(map(lit('you'), () => ({})), map(lit('~'), () => ({ what: 'source' as const })), map(ahead(word('during')), () => ({ what: 'any' as const }))),
      alt(map(lit('during their next turn'), () => 'thatPlayer' as const), map(lit("during its controller's next turn"), () => 'controllerOfIt' as const)), lit('if able')), ([, at, whose]) =>
      (lead !== undefined || (what.t === 'each') !== (whose === 'thatPlayer') || (what.t === 'each' && what.filter.controller !== 'thatPlayer') ? null : [step(what, { k: 'mustAttackYou', ...at, inNextTurnOf: whose }, 'untilEOT')])),
    map(seq(word('attacks', 'attack'), lit('you each combat if able')), () => (lead === undefined ? null : [step(what, { k: 'mustAttackYou' }, lead)])),
    // The same of another player: "~ attacks that player this combat if able".
    map(seq(word('attacks', 'attack'), lit('that player'), turnOrCombat, lit('if able')), ([, , combat]) =>
      (lead === undefined ? [step(what, { k: 'mustAttackYou', who: 'thatPlayer' }, 'untilEOT', combat)] : null)),
    map(seq(word('attacks', 'attack'), lit('that player each combat if able')), () => (lead === undefined ? null : [step(what, { k: 'mustAttackYou', who: 'thatPlayer' }, lead)])),
    // CR 509.1c: requirements to block.
    map(seq(alt(word('blocks', 'block'), lit('must block')), turnOrCombat, lit('if able')), ([, combat]) =>
      (lead === undefined ? [step(what, { k: 'mustBlock' }, 'untilEOT', combat)] : null)),
    map(seq(alt(word('blocks', 'block'), lit('must block')), whom, turnOrCombat, lit('if able')), ([, w, combat]) =>
      (lead === undefined && what.t !== 'self' ? [step(what, { k: 'mustBlock', whom: w }, 'untilEOT', combat)] : null)),
    // CR 509.1b: "target creature can't block ~ this turn"; it may still block another.
    map(seq(lit("can't block"), whom, turnOrCombat), ([, w, combat]) =>
      // "Creatures without defender can't block ~ this turn": also one that comes later, so it is said of ~ (CR 611.2c).
      (lead !== undefined || what.t === 'self' ? null : what.t === 'each' ? [step(w, { k: 'cantBeBlockedBy', by: what.filter }, 'untilEOT', combat)] : [step(what, { k: 'cantBlockIt', whom: w }, 'untilEOT', combat)])),
    map(seq(lit('must be blocked'), turnOrCombat, lit('if able')), ([, combat]) => (lead === undefined ? [step(what, { k: 'mustBeBlocked' }, 'untilEOT', combat)] : null)),
    // "Each combat this turn": every one there is, as "this turn" says.
    map(lit('must be blocked each combat this turn if able'), () => (lead === undefined ? [step(what, { k: 'mustBeBlocked' }, 'untilEOT')] : null)),
    map(lit('must be blocked if able'), () => (lead === undefined ? null : [step(what, { k: 'mustBeBlocked' }, lead)])),
    // CR 508.1g, 509.1d: costs to attack and to block.
    map(seq(alt(map(lit("can't attack or block"), () => 'both' as const), map(lit("can't attack"), () => 'attackCost' as const), map(lit("can't block"), () => 'blockCost' as const)), opt(duration), unlessPaid, opt(duration)),
      ([k, d1, paid, d2]) => {
        const dur = one(d1, d2);
        if (dur === null || (!paid.each && !single(what))) return null;
        return [step(what, k === 'both' ? { k: 'attackCost', cost: paid.cost, alsoBlock: true } : { k, cost: paid.cost }, dur)];
      }),
    // CR 509.1a: "can block an additional creature this turn", "each combat" with the duration said first.
    map(seq(lit('can block an additional'), word('creature'), opt(lit('each combat')), opt(duration)), ([, , , d]) => {
      const dur = one(d);
      return dur === null ? null : [step(what, { k: 'extraBlocks', n: 1 }, dur)];
    }),
    map(seq(lit('can block'), opt(lit('up to')), number, lit('additional creatures'), opt(lit('each combat')), opt(duration)), ([, , n, , , d]) => {
      const dur = one(d);
      return dur === null ? null : [step(what, { k: 'extraBlocks', n }, dur)];
    }),
    map(seq(lit('can block any number of creatures'), opt(duration)), ([, d]) => {
      const dur = one(d);
      return dur === null ? null : [step(what, { k: 'extraBlocks', n: null }, dur)];
    }),
    // CR 508.1c: the player who made the effect, not their planeswalkers.
    // "Until your next turn, creatures can't attack you unless their controller pays {2} for each of those creatures."
    map(seq(cantAttackYours, opt(duration), unlessPaid, opt(duration)), ([defender, d1, paid, d2]) => {
      const dur = one(d1, d2);
      return dur === null || what.t !== 'each' || !paid.each ? null : [step(what, { k: 'attackCost', cost: paid.cost, defender }, dur)];
    }),
    map(seq(cantAttackYours, lit('unless their controller pays'), number, word('life'), eachOfThem), ([defender, , n]) =>
      (lead === undefined || what.t !== 'each' ? null : [step(what, { k: 'attackCost', cost: lifeCost(n), defender }, lead)])),
    map(seq(cantAttackYours, lit('this combat')), ([whose]) => (lead !== undefined || what.t !== 'each' ? null : [step(what, { k: 'cantAttackYou', ...(whose === 'yours' ? { walkers: true as const } : {}) }, 'untilEOT', true)])),
    map(seq(cantAttackYours, opt(duration), not(lit('for as long as'))), ([whose, d]) => {
      const dur = one(d);
      return dur === null || dur.startsWith('whileCounter:') ? null : [step(what, { k: 'cantAttackYou', ...(whose === 'yours' ? { walkers: true as const } : {}) }, dur)];
    }),
    // "Creatures they control can't attack Jaces you control this turn", "... planeswalkers you control this turn": those permanents and not you (CR 506.2, 508.1c).
    map(seq(cantAttackThese, lit('this combat')), ([only]) => (lead !== undefined || what.t !== 'each' ? null : [step(what, { k: 'cantAttackYou', only }, 'untilEOT', true)])),
    map(seq(cantAttackThese, opt(duration), not(word('unless')), not(lit('for as long as'))), ([only, d]) => {
      const dur = one(d);
      return dur === null || dur.startsWith('whileCounter:') ? null : [step(what, { k: 'cantAttackYou', only }, dur)];
    }),
    // "... for as long as it has a vow counter on it" (CR 611.2b).
    map(seq(cantAttackYours, lit('for as long as (it|they) (has|have)'), word('a', 'an'), counterKind, lit('counter on (it|them)')), ([whose, , , kind]) =>
      (lead !== undefined || what.t === 'each' ? null : [{ ...step(what, { k: 'cantAttackYou', ...(whose === 'yours' ? { walkers: true as const } : {}) }, 'permanent'), whileCounter: kind } as StepIR])),
    // CR 509.1h.
    map(lit('becomes blocked'), () => (lead === undefined ? [{ op: 'becomeBlocked' as const, what }] : null)),
  );
};

const leading: P<Duration | undefined> = opt(map(seq(duration, punct(',')), ([d]) => d));

/** One clause of an effect about combat: "~ can't be blocked by creatures with power 3 or greater this turn". */
export const combatClause: P<Steps> = alt<P<Steps>[]>(
  (t, i, c) => {
    const lead = leading(t, i, c) as { v: Duration | undefined; i: number };
    const who = subject(t, lead.i, c);
    return who ? predicate(who.v, lead.v)(t, who.i, c) : null;
  },
  // "That player can't attack you or permanents you control during their next turn" (CR 508.1c): no creature of theirs can.
  map(seq(lit("that player can't attack you"), opt(alt(lit('or permanents you control'), lit('or planeswalkers you control'))), lit('during their next turn')), ([, walkers]) =>
    [step({ t: 'each', filter: { types: ['creature'], controller: 'thatPlayer' } }, { k: 'cantAttackYou', ...(walkers !== undefined ? { walkers: true as const } : {}), inNextTurnOf: 'thatPlayer' }, 'untilEOT')]),
  // "All creatures able to block target creature this turn do so" (CR 509.1c). The time must be said.
  map(seq(lit('all creatures able to block'), alt(map(lit('~'), () => ({ t: 'self' as const })), target, itRef), alt(map(seq(turnOrCombat, lit('do so')), ([cb]) => cb), map(seq(lit('do so'), turnOrCombat), ([, cb]) => cb))),
    ([, what, combat]) => [step(what, { k: 'lure' }, 'untilEOT', combat)]),
);

const isCost = (steps: Steps): boolean => steps.every((s) => s.op === 'combatRule' && (s.rule.k === 'attackCost' || s.rule.k === 'blockCost'));

/**
 * What effect.ts tries at the start of a sentence, before anything else reads it:
 *  - "Choose up to one target creature. It blocks ~ this combat if able.": the target is named in
 *    one sentence and the rule said of it in the next;
 *  - a cost to attack or block, which is paid as the creature is declared (CR 508.1g, 509.1d),
 *    never as the effect resolves.
 */
export const combatSentences: P<Steps> = alt<P<Steps>[]>(
  (t, i, c) => {
    const chosen = seq(opt(word('you')), word('choose'), target, punct('.'))(t, i, c);
    if (!chosen) return null;
    const lead = leading(t, chosen.i, c) as { v: Duration | undefined; i: number };
    const it = pronoun(t, lead.i, c);
    return it ? predicate(chosen.v[2], lead.v)(t, it.i, c) : null;
  },
  map(combatClause, (steps) => (isCost(steps) ? steps : null)),
);

/** "This damage can't be prevented" (CR 615.12), said of the damage of the sentence before. */
export const noPrevention: P<unknown> = lit("(this|the) damage can't be prevented");

/** "If X is 5 or more, the damage can't be prevented". */
export const noPreventionIf: P<ConditionIR> = map(seq(effectIf, opt(punct(',')), noPrevention), ([cond]) => cond);

/** Marks the damage instruction a "can't be prevented" sentence follows; null when it is not clear which damage is meant. */
export function unpreventable(steps: readonly StepIR[]): StepIR[] | null {
  const last = steps[steps.length - 1];
  const before = steps[steps.length - 2];
  if (!last) return null;
  if (last.op === 'damage') return before?.op === 'damage' || last.unpreventable ? null : [...steps.slice(0, -1), { ...last, unpreventable: true }];
  if (last.op === 'if' && !last.otherwise) {
    const inner = unpreventable(last.then.steps);
    return inner ? [...steps.slice(0, -1), { ...last, then: { steps: inner } }] : null;
  }
  return null;
}
