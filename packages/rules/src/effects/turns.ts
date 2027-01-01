// Extra turns and phases, skipping, ending the turn or the combat phase, and leaving combat
// (CR 500.7, 500.8, 500.11, 506.4, 614.10, 725). The executors only fill the queues of
// turnOrder.ts or call turn.ts; turn.ts reads the queues where it moves on.
import { removeFromCombat as leaveCombat } from '../combat.js';
import { clone } from '../clone.js';
import { emit } from '../events.js';
import type { EffectIR } from '../ir.js';
import type { ExtraPhase, ExtraTurnRider, GameState } from '../state.js';
import { apnapOrder, getObject, isPlaying, phaseOf } from '../state.js';
import { collect } from '../triggers.js';
import { endTheCombat, endTheTurn } from '../turn.js';
import { addExtraPhases, addExtraTurn, addSkip, phaseWords, seatWord, SKIP_WORDS } from '../turnOrder.js';
import type { Out, Run, StepOf } from './context.js';
import { describe, MANUAL, objectsOf, players, quantity, sourceDerived, whole } from './context.js';

/** The most phases one instruction adds: each is played out. */
const MOST_PHASES = 50;
const sourceName = (run: Run): string => sourceDerived(run)?.name ?? 'An effect';
const times = (n: number | null): number => Math.max(0, Math.min(20, Math.floor(n ?? 1)));

/** "Take an extra turn after this one" (CR 500.7). */
export function extraTurn(run: Run, step: StepOf<'extraTurn'>): Out {
  const { state } = run;
  const named = players(run, step.who, step.whoRef).filter((s) => isPlaying(state, s));
  // CR 500.7, 101.4: several players get theirs one at a time in APNAP order, and the turn made
  // last is taken first.
  const seats = apnapOrder(state).filter((s) => named.includes(s));
  const n = times(step.n === undefined ? 1 : whole(quantity(run, step.n)));
  if (n === 0) return 'next';
  for (const seat of seats) {
    for (let i = 0; i < n; i++) {
      const bindings = clone(run.st.bindings);
      bindings.player = { player: seat };
      const later: EffectIR = step.atEndStep ?? { steps: [] };
      const rider: ExtraTurnRider | null = step.atEndStep || step.skip
        ? { controller: run.you, source: run.self, effect: clone(later), bindings, confidence: run.st.confidence, text: describe(later), ...(step.skip ? { skips: { what: step.skip, by: sourceName(run) } } : {}) }
        : null;
      addExtraTurn(state, seat, rider);
    }
    emit(state, 'public', { k: 'note', text: seatWord(seat) + ' takes ' + (n === 1 ? 'an extra turn' : n + ' extra turns') + ' after this one (' + sourceName(run) + ').' });
  }
  return 'next';
}

/** How many main phases, the one being played among them, end before the second of the turn is over; null once an extra phase has begun, for then nothing says which that is. */
function mainsUntilSecond(state: GameState): number | null {
  if (state.turn.extraPhase !== undefined || state.turn.hadExtraPhase) return null;
  return state.turn.step === 'main1' || phaseOf(state.turn.step) === 'beginning' ? 2 : 1;
}

/** "After this phase, there is an additional combat phase" (CR 500.8). */
export function extraPhase(run: Run, step: StepOf<'extraPhase'>): Out {
  const { state, memo } = run;
  const [what] = step.phases;
  // CR 500.9: another end step comes directly after the one being played.
  if (what === 'end' && state.turn.step === 'end') {
    state.turn.extraEnds = (state.turn.extraEnds ?? 0) + 1;
    emit(state, 'public', { k: 'note', text: 'After this step there is an extra end step (' + sourceName(run) + ').' });
    return 'next';
  }
  if (step.soon && what === 'upkeep' && state.turn.step === 'upkeep') {
    state.turn.extraUpkeeps = (state.turn.extraUpkeeps ?? 0) + 1;
    emit(state, 'public', { k: 'note', text: 'After this step there is an extra upkeep step (' + sourceName(run) + ').' });
    return 'next';
  }
  // CR 500.10a: "you get" one in your own turn only.
  if (step.yours && state.turn.active !== run.you) return 'next';
  // After the ending phase a turn has nothing the game could go on with by itself: the players do it.
  if (state.stage !== 'playing' || phaseOf(state.turn.step) === 'ending') {
    return MANUAL('The game does not add a phase after the ending phase by itself: ' + describe({ steps: [step] }) + '. Use "Go to a step" to play it.');
  }
  const untap = step.untap ? objectsOf(run, step.untap).filter((id) => getObject(state, id).zone === 'battlefield') : [];
  const sent = step.sent ? objectsOf(run, step.sent).filter((id) => getObject(state, id).zone === 'battlefield') : [];
  const mains = step.after ? mainsUntilSecond(state) : 0;
  if (mains === null) return MANUAL('The game cannot tell which main phase is the second one after an extra phase: ' + describe({ steps: [step] }) + '. Use "Go to a step" to play it.');
  const body: EffectIR | null = step.untapEach ? { steps: [{ op: 'untap', what: { t: 'each', filter: clone(step.untapEach) } }] } : null;
  const begins: ExtraTurnRider | null = body && { controller: run.you, source: run.self, effect: body, bindings: clone(run.st.bindings), confidence: run.st.confidence, text: describe(body) };
  const many = step.n === undefined ? 1 : whole(quantity(run, step.n));
  if (many === null) return MANUAL('The game could not work out how many: ' + describe({ steps: [step] }) + '.');
  if (many <= 0) return 'next';
  const list = Array.from({ length: Math.min(many, MOST_PHASES) }, () => step.phases).flat().filter((p) => p !== 'end');
  const phases: ExtraPhase[] = list.map((phase, i) => ({ phase, ...(step.onlyAttack && phase === 'combat' ? { onlyAttack: { filter: clone(step.onlyAttack), controller: run.you } } : {}), ...(i === 0 && untap.length > 0 ? { untap } : {}),
    ...(sent.length > 0 && phase === 'combat' ? { sent: { objs: sent, controller: run.you } } : {}), ...(i === 0 && begins ? { begins } : {}), ...(mains > 0 ? { mains } : {}) }));
  addExtraPhases(state, phases);
  if (step.untap) memo.them = untap;
  emit(state, 'public', { k: 'note', text: (step.after ? 'After the second main phase there is ' : 'After this phase there is ') + phaseWords(phases) + ' (' + sourceName(run) + ').' });
  return 'next';
}

/**
 * "End the turn", "end the combat phase" (CR 725.1, 725.2). Triggers that were waiting cease to
 * exist as the process begins (CR 725.1a, 725.2a). The effect's other instructions are carried
 * out before the stack is exiled and the game moves on: the resolving spell is exiled with the
 * stack, and what it says after "end the turn" ("take an extra turn after this one", "at the
 * beginning of your next end step ...") happens all the same.
 */
export function endTurn(run: Run, step: StepOf<'endTurn' | 'endCombat' | '_endTurn'>): Out {
  const { state, lib, memo } = run;
  const combatOnly = step.op === 'endCombat' || (step.op === '_endTurn' && step.combat);
  // CR 725.2g.
  if (combatOnly && phaseOf(state.turn.step) !== 'combat') return 'next';
  if (step.op !== '_endTurn') {
    collect(state, lib);
    state.pendingTriggers = [];
    if (memo.q.length > 1) {
      // "End the turn. ... Exile ~." on a spell: the spell is exiled with the stack (CR 725.1b);
      // exiling it before that would end its resolution with the turn still going.
      if (run.st.kind === 'spell') memo.q = memo.q.filter((s, i) => i === 0 || !(s.op === 'exile' && s.what.t === 'self'));
      memo.q.push({ op: '_endTurn', combat: combatOnly });
      return 'next';
    }
  }
  emit(state, 'public', { k: 'note', text: sourceName(run) + (combatOnly ? ' ends the combat phase.' : ' ends the turn.') });
  if (combatOnly) endTheCombat(state, lib);
  else endTheTurn(state, lib);
  return 'next';
}

/** "Target player skips their next turn" (CR 500.11, 614.10). */
export function skip(run: Run, step: StepOf<'skip'>): Out {
  const { state } = run;
  const n = times(step.n === undefined ? 1 : whole(quantity(run, step.n)));
  if (n === 0) return 'next';
  for (const seat of players(run, step.who, step.whoRef)) {
    if (!isPlaying(state, seat)) continue;
    for (let i = 0; i < n; i++) addSkip(state, { seat, what: step.unit, by: sourceName(run), ...(step.thisTurn ? { turn: state.turn.number } : {}), ...(step.allOfTurn ? { all: true as const } : {}) });
    const words = SKIP_WORDS[step.unit];
    emit(state, 'public', { k: 'note', text: seatWord(seat) + ' will skip ' + (step.allOfTurn ? 'all combat phases of ' : '') + 'their next ' + (step.allOfTurn ? 'turn' : n === 1 ? words : n + ' ' + words + 's') + (step.thisTurn ? ' this turn' : '') + ' (' + sourceName(run) + ').' });
  }
  return 'next';
}

/** "Remove target creature from combat" (CR 506.4). */
export function removeFromCombat(run: Run, step: StepOf<'removeFromCombat'>): Out {
  const { state, memo } = run;
  const ids = objectsOf(run, step.what).filter((id) => getObject(state, id).zone === 'battlefield');
  for (const id of ids) leaveCombat(state, id);
  memo.them = ids;
  return 'next';
}
