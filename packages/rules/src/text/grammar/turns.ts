// Extra turns and phases, skipping, ending the turn (CR 500.7, 500.8, 500.11, 614.10, 725), as
// instructions of an effect and as static abilities. Each wording is read whole or not at all: a
// turn or a phase too many, or one too few, is not something the table shrugs off.
import type { ConditionIR, ObjectFilter, PlayerRef, Quantity, SkipWhat, StaticIR, StepIR } from '../../ir.js';
import type { P } from './kit.js';
import { filterPhrase } from './filter.js';
import { alt, lazy, lit, map, number, opt, punct, seq, word } from './kit.js';
import { asLongAs } from './condition.js';
import { counterKind } from './counterWords.js';
import { clause } from './effect.js';
import { player } from './player.js';
import { objectRef } from './target.js';

type Steps = StepIR[];
type Phases = Extract<StepIR, { op: 'extraPhase' }>['phases'];
const one = (s: StepIR): Steps => [s];

// ---------------------------------------------------------------------------------------------
// Extra turns (CR 500.7)
// ---------------------------------------------------------------------------------------------

/** "Take an extra turn after this one", "target player takes two extra turns after this one". Without "after this one" nothing says where the turn goes: not read. */
const extraTurn: P<Extract<StepIR, { op: 'extraTurn' }>> = map(
  seq(opt(player), word('take', 'takes'), alt(map(lit('an extra turn'), () => 1), map(seq(number, lit('extra turns')), ([n]) => n)), lit('after this one')),
  ([p, , n]) => (n < 1 ? null : { op: 'extraTurn' as const, who: p ?? 'you', ...(n > 1 ? { n } : {}) }),
);

/**
 * "Take an extra turn after this one. At the beginning of that turn's end step, you lose the game.":
 * the second sentence is about that one turn (CR 603.7), so the two are read together; what
 * happens then is one instruction, read whole.
 */
const extraTurnWithEndStep: P<Steps> = map(
  seq(extraTurn, punct('.'), lit("at the beginning of that turn's end step"), opt(punct(',')), lazy(() => clause)),
  ([turn, , , , then]) => (then.length === 0 || then.some((s) => s.op === 'manual' || s.op === 'may') ? null : one({ ...turn, atEndStep: { steps: then } })),
);

// ---------------------------------------------------------------------------------------------
// Extra phases (CR 500.8)
// ---------------------------------------------------------------------------------------------

const afterThis = alt(lit('after this phase'), lit('after this main phase'), lit('after this combat phase'), lit('after this one'));
const thereIs = alt(lit('there is'), lit("there's"));
const secondMain = lit('after the second main phase this turn');
const phases: P<Phases> = alt<P<Phases>[]>(
  map(lit('an additional combat phase followed by an additional main phase'), () => ['combat', 'main']),
  map(lit('an additional combat phase'), () => ['combat']),
  map(lit('an additional main phase'), () => ['main']),
  map(lit('an additional beginning phase'), () => ['beginning']),
  map(lit('an additional upkeep step'), () => ['upkeep']),
);

const extraPhase: P<Steps> = alt<P<Steps>[]>(
  map(seq(thereIs, lit('an additional end step after this step')), () => one({ op: 'extraPhase', phases: ['end'] })),
  map(seq(alt(thereIs, lit('that player gets')), lit('an additional upkeep step after this step')), () => one({ op: 'extraPhase', phases: ['upkeep'], soon: true })),
  map(lit('you get an additional upkeep step after this step'), () => one({ op: 'extraPhase', phases: ['upkeep'], soon: true, yours: true })),
  map(seq(lit('you get'), alt(map(lit('that many'), (): Quantity => ({ bound: 'amount' })), number), lit('additional upkeep steps after this phase')), ([, n]) => one({ op: 'extraPhase', phases: ['upkeep'], n, yours: true })),
  map(seq(afterThis, opt(punct(',')), thereIs, phases), ([, , , list]) => one({ op: 'extraPhase', phases: list })),
  map(seq(thereIs, lit('an additional combat phase'), afterThis, opt(punct(',')), lit('followed by an additional main phase')), () => one({ op: 'extraPhase', phases: ['combat', 'main'] })),
  map(seq(thereIs, phases, afterThis), ([, list]) => one({ op: 'extraPhase', phases: list })),
  map(seq(secondMain, opt(punct(',')), thereIs, phases), ([, , , list]) => one({ op: 'extraPhase', phases: list, after: 'secondMain' })),
  // "untap it after this phase and there is an additional combat phase after this one": it untaps as that phase begins.
  map(seq(word('untap'), objectRef, lit('after this phase'), opt(punct(',')), word('and'), thereIs, phases, opt(afterThis)), ([, what, , , , , list]) =>
    one({ op: 'extraPhase', phases: list, untap: what })),
);

// ---------------------------------------------------------------------------------------------
// Skipping (CR 500.11, 614.10)
// ---------------------------------------------------------------------------------------------

const stepOrPhase: P<Exclude<SkipWhat, 'turn'>> = alt<P<Exclude<SkipWhat, 'turn'>>[]>(
  map(lit('draw (step|steps)'), () => 'draw' as const),
  map(lit('untap (step|steps)'), () => 'untap' as const),
  map(alt(lit('upkeep (step|steps)'), word('upkeep', 'upkeeps')), () => 'upkeep' as const),
  map(lit('combat (phase|phases)'), () => 'combat' as const),
);
const skipUnit: P<SkipWhat> = alt<P<SkipWhat>[]>(map(word('turn', 'turns'), () => 'turn' as const), stepOrPhase);

/** "Skip your next turn", "target player skips their next two draw steps", "... skips their next combat phase this turn". */
const skipNext: P<Steps> = map(
  seq(opt(player), word('skip', 'skips'), word('your', 'their'), word('next'), opt(alt<P<Quantity>[]>(number, map(word('x'), () => ({ x: true as const })))), skipUnit, opt(lit('this turn'))),
  ([p, , whose, , n, unit, thisTurn]) => {
    const who: PlayerRef = p ?? 'you';
    // "You skip their", "that player skips your": not a sentence about one player.
    if ((who === 'you') !== (whose === 'your')) return null;
    if (typeof n === 'number' && n < 1) return null;
    if (thisTurn !== undefined && unit === 'turn') return null;
    return one({ op: 'skip', who, unit, ...(n !== undefined && n !== 1 ? { n } : {}), ...(thisTurn !== undefined ? { thisTurn: true as const } : {}) });
  },
);

// ---------------------------------------------------------------------------------------------
// Ending the turn, leaving combat (CR 725, 506.4)
// ---------------------------------------------------------------------------------------------

const ending: P<Steps> = alt<P<Steps>[]>(
  map(lit('end the turn'), () => one({ op: 'endTurn' })),
  map(lit('end the combat phase'), () => one({ op: 'endCombat' })),
);

/**
 * "Untap all creatures that attacked this turn" (CR 508.1): what goes with an additional combat
 * phase. "You control" may follow; the creatures are those the turn's log has as declared attackers.
 */
const attackers: P<ObjectFilter> = map(
  seq(word('untap'), word('all', 'each'), word('creatures', 'creature'), opt(lit('you control')), lit('that attacked this turn')),
  ([, , , yours]) => ({ types: ['creature'], ...(yours !== undefined ? { controller: 'you' as const } : {}), attackedThisTurn: true }),
);
const untapAttacked: P<Steps> = map(attackers, (filter) => one({ op: 'untap', what: { t: 'each', filter } }));
const untapGroup: P<ObjectFilter> = alt(attackers, map(lit('untap all creatures you control'), (): ObjectFilter => ({ types: ['creature'], controller: 'you' })));

/** "... there's an additional combat phase. At the beginning of that combat, untap all creatures you control.": the two sentences read together, the untapping being part of that phase's beginning. */
const phaseWithUntap: P<Steps> = map(
  seq(extraPhase, punct('.'), lit('at the beginning of that combat'), opt(punct(',')), untapGroup),
  ([[extra], , , , filter]) => (extra?.op !== 'extraPhase' || extra.untap || extra.phases[0] !== 'combat' ? null : one({ ...extra, untapEach: filter })),
);

/** "... there is an additional combat phase. Only land creatures can attack during that combat phase" (CR 508.1c). */
const phaseForSome: P<Steps> = map(
  seq(extraPhase, punct('.'), word('only'), filterPhrase, lit('can attack during that combat phase')),
  ([[extra], , , f]) => (extra?.op !== 'extraPhase' || extra.phases[0] !== 'combat' || !f.plural || (f.f.zone ?? 'battlefield') !== 'battlefield' ? null : one({ ...extra, onlyAttack: f.f })),
);

/** "... there is an additional combat phase. Each of those creatures attacks that combat if able. They can't attack you or planeswalkers you control that combat" (CR 508.1c-d). */
const phaseSent: P<Steps> = map(
  seq(extraPhase, punct('.'), lit('each of those creatures attacks that combat if able'), punct('.'), lit("they can't attack you or planeswalkers you control that combat")),
  ([[extra]]) => (extra?.op !== 'extraPhase' || extra.phases[0] !== 'combat' || extra.untap !== undefined ? null : one({ ...extra, sent: { t: 'it' } })),
);

const leaveCombat: P<Steps> = map(seq(word('remove'), objectRef, lit('from combat')), ([, what]) => one({ op: 'removeFromCombat', what }));

/** The clauses of this file; effect.ts lists them. */
export const turnClauses: P<Steps>[] = [map(extraTurn, one), extraPhase, skipNext, ending, leaveCombat, untapAttacked];

/** Instructions of this file that run over a full stop. */
/** "Take an extra turn after this one. Skip the untap step of that turn.": that step of that turn, and no other (CR 614.10). */
const extraTurnWithout: P<Steps> = map(
  seq(extraTurn, punct('.'), lit('skip the'), alt(map(lit('untap step'), () => 'untap' as const), map(lit('upkeep step'), () => 'upkeep' as const), map(lit('draw step'), () => 'draw' as const), map(lit('combat phase'), () => 'combat' as const)), lit('of that turn')),
  ([turn, , , skip]) => (turn.n !== undefined || turn.who !== 'you' ? null : one({ ...turn, skip })));
export const turnSentences: P<Steps> = alt(extraTurnWithEndStep, extraTurnWithout, phaseWithUntap, phaseForSome, phaseSent);

// ---------------------------------------------------------------------------------------------
// Static abilities (CR 614.10): "skip your draw step", "players skip their untap steps"
// ---------------------------------------------------------------------------------------------

type Group = 'you' | 'eachOpponent' | 'eachPlayer';
const others: P<Group> = alt<P<Group>[]>(
  map(alt(lit('all players'), lit('each player'), word('players')), () => 'eachPlayer' as const),
  map(alt(lit('your opponents'), lit('each opponent'), lit('each of your opponents'), word('opponents')), () => 'eachOpponent' as const),
);
const skipRule: P<StaticIR[]> = alt<P<StaticIR[]>[]>(
  map(seq(opt(word('you')), word('skip'), word('your'), stepOrPhase), ([, , , what]) => [{ rule: { k: 'skip' as const, who: 'you' as const, what } }]),
  map(seq(word('if'), alt(map(lit('an opponent'), () => 'eachOpponent' as const), map(lit('a player'), () => 'eachPlayer' as const)), lit('would begin an extra turn'), punct(','), lit('that player skips that turn instead')),
    ([, who]) => [{ rule: { k: 'skip' as const, who, what: 'extraTurn' as const } }]),
  map(seq(others, word('skip', 'skips'), word('their'), stepOrPhase), ([who, , , what]) => [{ rule: { k: 'skip' as const, who, what } }]),
);

/** "as long as ~ has fewer than five charge counters on it": the one condition of this kind condition.ts does not read. */
const fewerCounters: P<ConditionIR> = map(
  seq(lit('as long as ~ has fewer than'), number, counterKind, word('counter', 'counters'), lit('on it')),
  ([, n, kind]) => ({ c: 'compare' as const, a: { countersOn: { t: 'self' as const }, kind }, cmp: '<' as const, b: n }),
);

/** A static ability that makes players skip a step or the combat phase of every turn, with "as long as ..." before or after it. */
export const skipStatic: P<{ mods: StaticIR[]; cond?: ConditionIR }> = alt<P<{ mods: StaticIR[]; cond?: ConditionIR }>[]>(
  map(seq(alt(asLongAs, fewerCounters), punct(','), skipRule), ([cond, , mods]) => ({ mods, cond })),
  map(seq(skipRule, asLongAs), ([mods, cond]) => ({ mods, cond })),
  map(skipRule, (mods) => ({ mods })),
);
