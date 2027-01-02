// When and by whom an ability may be activated, and when a spell may be cast, beyond the usual
// timing (CR 602.5b-d, 602.2, 601.3): "Activate only during combat and only once each turn",
// "Activate only during your turn and only if you have more life than each opponent", "Any player
// may activate this ability", "Cast this spell only if you control a Wizard". A restriction is read
// whole or not at all: a part with no words here leaves the sentence to the players.
import { quantityPhrase } from './quantity.js';
import type { ConditionIR, StaticIR } from '../../ir.js';
import type { Step } from '../../state.js';
import type { Token } from '../lexer.js';
import type { P, ParseCtx } from './kit.js';
import { alt, lazy, lit, many, map, number, opt, punct, seq, word } from './kit.js';
import { condition } from './condition.js';
import { counterKind } from './counterWords.js';

/** What "Activate only ..." says: the fields of an activated ability it sets. */
export interface ActivationRead { sorcery?: true; oncePerTurn?: true; /** "As an instant", of a mana ability: with priority only, never while a cost is being paid. */ asInstant?: true; /** "If this card is in your graveyard". */ inYard?: true; /** "If ~ is on the battlefield or in your graveyard". */ yardToo?: true; /** "If this card is suspended". */ suspended?: true; perTurn?: number; cond?: ConditionIR; during?: Step[]; /** "Activate only once": never again, for as long as it is that object. */ onlyOnce?: true }

/** The steps of the combat phase (CR 506.1). */
export const COMBAT: readonly Step[] = ['beginCombat', 'declareAttackers', 'declareBlockers', 'firstStrikeDamage', 'combatDamage', 'endCombat'];
/** From the start of combat until blocks are declared: once they are, the declare blockers step has begun (CR 509.1). */
const BEFORE_BLOCKS: Step[] = ['beginCombat', 'declareAttackers'];
const BEFORE_DAMAGE: Step[] = ['untap', 'upkeep', 'draw', 'main1', 'beginCombat', 'declareAttackers', 'declareBlockers'];
const yourTurn = (): ConditionIR => ({ c: 'yourTurn' });

/** Every step but those of combat, as "You can't activate this ability during combat" leaves them. */
const OUT_OF_COMBAT: readonly Step[] = ['untap', 'upkeep', 'draw', 'main1', 'main2', 'end', 'cleanup'];
/** The steps a restriction can name, in the words explain.ts writes and this file reads back. */
const STEP_WORDS: readonly (readonly [Step, string])[] = [
  ['upkeep', 'the upkeep'], ['draw', 'the draw step'], ['beginCombat', 'the beginning of combat'], ['declareAttackers', 'the declare attackers step'],
  ['declareBlockers', 'the declare blockers step'], ['firstStrikeDamage', 'the first-strike damage step'], ['combatDamage', 'the combat damage step'],
  ['endCombat', 'the end of combat'], ['end', 'the end step'], ['main1', 'the first main phase'], ['main2', 'the second main phase'],
  ['untap', 'the untap step'], ['cleanup', 'the cleanup step'],
];
/** After an opponent's upkeep, to the end of their turn. */
const AFTER_UPKEEP: readonly Step[] = ['draw', 'main1', 'beginCombat', 'declareAttackers', 'declareBlockers', 'firstStrikeDamage', 'combatDamage', 'endCombat', 'main2', 'end', 'cleanup'];
// (A hyphen is no part of a word by then: normalize.ts.)
const stepName: P<Step> = alt<P<Step>[]>(...STEP_WORDS.map(([step, words]) => map(lit(words.replace('-', ' ')), () => step)));

/** "combat", "combat after blockers are declared", "the declare blockers step": the steps of a restriction in words. */
export function duringText(during: readonly Step[]): string {
  const same = (steps: readonly Step[]): boolean => steps.length === during.length && steps.every((s) => during.includes(s));
  if (same(COMBAT)) return 'combat';
  if (same(OUT_OF_COMBAT)) return 'outside combat';
  if (same(BEFORE_BLOCKS)) return 'combat before blockers are declared';
  if (same(COMBAT.slice(2))) return 'combat after blockers are declared';
  return during.map((s) => STEP_WORDS.find(([step]) => step === s)?.[1] ?? s).join(' or ');
}

/** A restriction whose condition and steps are one thing said, or need each other, in one sentence; null when they are said apart. */
export function whenTogether(during: readonly Step[] | undefined, cond: ConditionIR | undefined, condWords: (c: ConditionIR) => string): string | null {
  if (!during || !cond) return null;
  if (JSON.stringify(cond) === '{"c":"not","cond":{"c":"yourTurn"}}' && during.length === AFTER_UPKEEP.length && AFTER_UPKEEP.every((s) => during.includes(s))) return "during an opponent's turn after their upkeep step";
  return JSON.stringify(cond).includes('"beenAttacked"') ? 'during ' + duringText(during) + ' and only ' + condWords(cond) : null;
}

const part: P<ActivationRead> = alt<P<ActivationRead>[]>(
  map(lit('during combat on your turn before blockers are declared'), () => ({ during: BEFORE_BLOCKS, cond: yourTurn() })),
  map(lit("during the declare blockers step on an opponent's turn"), () => ({ during: ['declareBlockers'] as Step[], cond: { c: 'not' as const, cond: yourTurn() } })),
  // "after blockers are declared": the declare blockers step and what is left of combat (CR 509, 510, 511).
  map(lit('during combat after blockers are declared'), () => ({ during: COMBAT.slice(2) })),
  map(lit('during combat before blockers are declared'), () => ({ during: BEFORE_BLOCKS })),
  map(lit("during combat on an opponent's turn"), () => ({ during: [...COMBAT], cond: { c: 'not' as const, cond: yourTurn() } })),
  // CR 510.4: with first strike there are two combat damage steps, and this is before either.
  map(lit('before the combat damage step'), () => ({ during: BEFORE_DAMAGE })),
  map(lit("during an opponent's upkeep"), () => ({ during: ['upkeep' as const], cond: { c: 'not' as const, cond: yourTurn() } })),
  map(lit("if you've been attacked this step"), () => ({ cond: { c: 'beenAttacked' as const } })),
  map(lit('during combat on your turn'), () => ({ during: [...COMBAT], cond: yourTurn() })),
  map(alt(lit('during combat'), lit('during the combat phase')), () => ({ during: [...COMBAT] })),
  map(lit('during the end of combat step'), () => ({ during: ['endCombat' as const] })),
  map(seq(word('during'), many(stepName, word('or'), 1)), ([, steps]) => (new Set(steps).size === steps.length ? { during: steps } : null)),
  map(lit('before the end of combat step'), () => ({ during: [...BEFORE_DAMAGE, 'firstStrikeDamage', 'combatDamage'] as Step[] })),
  map(lit('outside combat'), () => ({ during: [...OUT_OF_COMBAT] })),
  map(lit('as an instant'), () => ({ asInstant: true as const })),
  // Then it works from there and nowhere else (CR 113.6).
  map(alt(lit('if this card is in your graveyard'), lit('if ~ is in your graveyard')), () => ({ inYard: true as const })),
  map(lit('if ~ is on the battlefield or in your graveyard'), () => ({ yardToo: true as const })),
  // In exile with a time counter on it (CR 702.62b); every card that says so has suspend itself.
  map(alt(lit('if this card is suspended'), lit('if ~ is suspended')), () => ({ suspended: true as const })),
  // "It" is what has the ability: nothing else has been spoken of in this sentence.
  map(seq(lit('if it has no'), counterKind, lit('counters on it')), ([, kind]) => ({ cond: { c: 'compare' as const, a: { countersOn: { t: 'self' as const }, kind }, cmp: '<=' as const, b: 0 } })),
  map(lit('during any upkeep step'), () => ({ during: ['upkeep' as const] })),
  // Said of whoever activates it (whoAndWhen).
  map(lit('during their turn before the end step'), () => ({ during: ['upkeep', 'draw', 'main1', ...COMBAT, 'main2'] as Step[], cond: yourTurn() })),
  map(lit('during their turn'), () => ({ cond: yourTurn() })),
  map(lit('during their draw step'), () => ({ during: ['draw' as const], cond: yourTurn() })),
  map(lit('during your upkeep'), () => ({ during: ['upkeep' as const], cond: yourTurn() })),
  map(lit('during your end step'), () => ({ during: ['end' as const], cond: yourTurn() })),
  // "during your turn, before attackers are declared" (CR 508.1): every step up to and with the beginning of combat.
  map(lit('during your turn , before attackers are declared'), () => ({ during: ['upkeep', 'draw', 'main1', 'beginCombat'] as Step[], cond: yourTurn() })),
  map(lit("during an opponent's turn , before attackers are declared"), () => ({ during: ['upkeep', 'draw', 'main1', 'beginCombat'] as Step[], cond: { c: 'not' as const, cond: yourTurn() } })),
  map(lit('before attackers are declared'), () => ({ during: ['upkeep', 'draw', 'main1', 'beginCombat'] as Step[] })),
  map(lit('before blockers are declared'), () => ({ during: ['upkeep', 'draw', 'main1', 'beginCombat', 'declareAttackers'] as Step[] })),
  map(lit('after combat'), () => ({ during: ['main2', 'end', 'cleanup'] as Step[] })),
  map(lit("during an opponent's turn after their upkeep step"), () => ({ during: [...AFTER_UPKEEP], cond: { c: 'not' as const, cond: yourTurn() } })),
  map(lit('during your declare attackers step'), () => ({ during: ['declareAttackers'] as Step[], cond: yourTurn() })),
  map(lit('during your turn'), () => ({ cond: yourTurn() })),
  map(alt(lit("during an opponent's turn"), lit("during your opponents' turns")), () => ({ cond: { c: 'not' as const, cond: yourTurn() } })),
  map(alt(lit('as a sorcery'), lit('any time you could cast a sorcery')), () => ({ sorcery: true as const })),
  map(seq(word('once'), alt(lit('each turn'), lit('per turn'))), () => ({ oncePerTurn: true as const })),
  map(seq(word('twice'), alt(lit('each turn'), lit('per turn'))), () => ({ perTurn: 2 })),
  map(seq(number, word('times'), alt(lit('each turn'), lit('per turn'))), ([n]) => (n >= 2 ? { perTurn: n } : null)),
  // "if ~ entered this turn or if you control a basic land": either will do.
  map(seq(word('if'), lazy(() => condition), many(seq(lit('or if'), lazy(() => condition)))), ([, cond, more]) => ({ cond: more.length === 0 ? cond : { c: 'any' as const, conds: [cond, ...more.map((m) => m[1])] } })),
  // Said last, so that "once each turn" is never taken for it.
  map(word('once'), () => ({ onlyOnce: true as const })),
);

/** Puts the parts together; saying one kind of thing twice in ways that cannot both hold is not read. */
function merge(parts: readonly ActivationRead[]): ActivationRead | null {
  const out: ActivationRead = {};
  for (const p of parts) {
    if (p.during) { if (out.during) return null; out.during = p.during; }
    if (p.sorcery) out.sorcery = true;
    if (p.inYard) out.inYard = true;
    if (p.yardToo) out.yardToo = true;
    if (p.suspended) out.suspended = true;
    if (p.asInstant) out.asInstant = true;
    if (p.oncePerTurn) { if (out.perTurn !== undefined) return null; out.oncePerTurn = true; }
    if (p.onlyOnce) out.onlyOnce = true;
    if (p.perTurn !== undefined) { if (out.perTurn !== undefined || out.oncePerTurn) return null; out.perTurn = p.perTurn; }
    if (p.cond) out.cond = out.cond ? { c: 'all', conds: [...(out.cond.c === 'all' ? out.cond.conds : [out.cond]), p.cond] } : p.cond;
  }
  // "This step" is the declare attackers step or the words mean something else.
  if (JSON.stringify(out.cond ?? null).includes('beenAttacked') && !(out.during?.length === 1 && out.during[0] === 'declareAttackers')) return null;
  // "As a sorcery" already says when (CR 307.1): with steps named too, the words disagree.
  return (out.sorcery && (out.during || out.asInstant)) || (out.onlyOnce && (out.oncePerTurn || out.perTurn !== undefined)) ? null : out;
}

const parts: P<ActivationRead> = map(seq(part, many(alt(map(seq(opt(punct(',')), word('and'), opt(word('only')), part), (m) => m[3]), map(seq(punct(','), word('only'), part), (m) => m[2])))), ([first, more]) => merge([first, ...more]));

/** "X can't be greater than the number of players in the game" (CR 107.3a, 601.2b): of the spell's own X. */
export const mostX: P<{ mods: StaticIR[] }> = map(seq(lit("x can't be greater than"), lazy(() => quantityPhrase)), ([, n]) => ({ mods: [{ rule: { k: 'mostX' as const, n } }] }));

/** "Activate only ..." with its restrictions joined by "and only" (CR 602.5b). */
export const activateOnly: P<ActivationRead> = map(seq(alt(lit('activate this ability only'), lit('activate only')), parts), ([, r]) => r);

/** "Activate no more than twice each turn" (CR 602.5b). */
export const noMoreThan: P<ActivationRead> = map(seq(alt(lit('activate this ability no more than'), lit('activate no more than')), alt(map(word('once'), () => 1), map(word('twice'), () => 2), map(seq(number, word('times')), ([n]) => n)), lit('each turn')), ([, n]): ActivationRead =>
  (n === 1 ? { oncePerTurn: true } : { perTurn: n }));

/** "You can't cast ~ during your first, second, or third turns of the game" (CR 601.3): on another player's turn it may be. */
const notEarly: P<{ mods: StaticIR[] }> = map(seq(lit("you can't cast"), alt(lit('~'), lit('this spell')), lit('during your first'), punct(','), lit('second'), punct(','), lit('or third (turn|turns) of the game')), () =>
  ({ mods: [{ rule: { k: 'castOnlyIf' as const, cond: { c: 'any' as const, conds: [{ c: 'not' as const, cond: { c: 'yourTurn' as const } }, { c: 'compare' as const, a: { yours: 'turnsTaken' as const }, cmp: '>' as const, b: 3 }] } } }] }));

/**
 * "Cast this spell only if ...", "Cast ~ only during combat" (CR 601.3): a rule of the card about
 * its own casting. Only a condition and steps make sense for a spell.
 */
export const castOnly: P<{ mods: StaticIR[] }> = alt(notEarly, map(seq(word('cast'), alt(lit('~'), lit('this spell')), word('only'), parts), ([, , , r]) => {
  if (r.sorcery || r.asInstant || r.inYard || r.yardToo || r.suspended || r.oncePerTurn || r.perTurn !== undefined || r.onlyOnce || (!r.cond && !r.during)) return null;
  return { mods: [{ rule: { k: 'castOnlyIf' as const, ...(r.cond ? { cond: r.cond } : {}), ...(r.during ? { during: r.during } : {}) } }] };
}));

/**
 * Who else may activate it (CR 602.2). "Any opponent may activate this ability" adds the opponents
 * to the controller, who may by the rules: in a free-for-all that is every player. "Only your
 * opponents may ..." takes the controller out.
 */
const whoMay: P<'anyPlayer' | 'anyOpponent'> = alt(
  map(alt(lit('any player may activate this ability'), lit('any opponent may activate this ability'), lit('each player may activate this ability')), () => 'anyPlayer' as const),
  map(alt(lit('only your opponents may activate this ability'), lit('only an opponent may activate this ability')), () => 'anyOpponent' as const),
);

/** "Only your opponents may activate this ability and only as a sorcery" (CR 602.2, 602.5): who, and when. The player who activates it is the one the "when" is about. */
export const whoAndWhen: P<{ who: 'anyPlayer' | 'anyOpponent'; when: ActivationRead }> = map(seq(whoMay, alt(lit('and only'), lit('but only')), parts), ([who, , when]) => ({ who, when }));

const commaWho = lazy(() => seq(punct(','), whoMay));
/**
 * The sentence toks[s, e) when it says who may activate the ability, or ends in those words after
 * a comma: who, and where the instructions before them end (s when the sentence is nothing else).
 */
export function anyoneMay(toks: readonly Token[], s: number, e: number, c: ParseCtx): { who: 'anyPlayer' | 'anyOpponent'; e: number } | null {
  const t = toks.slice(0, e);
  const all = whoMay(t, s, c);
  if (all && all.i === e) return { who: all.v, e: s };
  for (let u = s + 1; u < e; u++) {
    const r = commaWho(t, u, c);
    if (r && r.i === e) return { who: r.v[1], e: u };
  }
  return null;
}
