// Winning and losing by an effect (CR 104.2b, 104.3e), and rules about players made for a while
// by a resolving effect (CR 611.2).
//
// "Loses the game" and "wins the game" are the riskiest words the reader takes: a misreading ends
// the game for someone. So the engine never applies them by itself. The controller is asked once,
// with the card's words and what the game makes of them, and the answer that waits by default is
// no, which leaves the game exactly as it is. When the answer is yes, the game as it stood with the
// question open is kept (GameState.verdict; engine.apply takes the copy), so that a yes given by
// mistake can be taken back with the 'undoVerdict' fix, by anyone at the table, also when the game
// is already over.
import type { CostSymbol } from '@proxytable/shared';
import { makePrompt } from '../agenda.js';
import { asksChosen, chosenFor, pinChosen } from '../chosen.js';
import { clone } from '../clone.js';
import { emit } from '../events.js';
import type { CardLibrary } from '../library.js';
import { eliminatePlayers } from '../multiplayer.js';
import { cantLose, cantWin, castThisTurn } from '../playerRules.js';
import type { Answer } from '../prompts.js';
import { newId } from '../rng.js';
import type { EffectDuration, GameState, Seat } from '../state.js';
import { isPlaying, stamp } from '../state.js';
import { refuseState } from '../stateTriggers.js';
import { syncTurnLog } from '../triggers.js';
import type { Out, Run, StepOf } from './context.js';
import { MANUAL, askFor, describe, durationOf, players, quantity, sourceDerived } from './context.js';

const seatName = (seat: Seat): string => 'Seat ' + (seat + 1);
const list = (seats: readonly Seat[]): string => seats.map(seatName).join(' and ');

/** Makes a player win (CR 104.2b): the game is over and they are its winner. */
export function winByEffect(state: GameState, winners: readonly Seat[]): void {
  state.result = { winners: [...winners].sort((a, b) => a - b), draw: false };
  state.stage = 'over';
  state.turn.priority = null;
  state.turn.passes = [];
  emit(state, 'public', { k: 'gameOver', winners: [...state.result.winners], draw: false });
}

/** The players an effect would make lose or win, after "can't lose" and "can't win" (CR 101.2); blocked: those a rule protects. */
function verdictFor(state: GameState, lib: CardLibrary, op: 'loseGame' | 'winGame', seats: readonly Seat[]): { hit: Seat[]; blocked: Seat[] } {
  const alive = seats.filter((s) => isPlaying(state, s));
  const blocked = alive.filter((s) => (op === 'loseGame' ? cantLose(state, lib, s) : cantWin(state, lib, s)));
  return { hit: alive.filter((s) => !blocked.includes(s)), blocked };
}

export function gameEnd(run: Run, step: StepOf<'loseGame' | 'winGame'>, answers: Answer[] | null): Out {
  const { state, lib } = run;
  const word = step.op === 'loseGame' ? 'lose' : 'win';
  const seats = players(run, step.who, step.whoRef);
  const { hit, blocked } = verdictFor(state, lib, step.op, seats);
  if (blocked.length > 0 && !answers) emit(state, 'public', { k: 'note', text: list(blocked) + " can't " + word + ' the game now, so that part does nothing.' });
  // A state trigger goes on being true after a no, or where nobody can win or lose now: without this it would ask again at once and without end.
  const settled = (): void => { if (run.st.ability?.kind === 'triggered' && run.st.ability.when.ev === 'state' && run.st.source !== null && run.st.abilityIndex !== null) refuseState(state, run.st.source, run.st.abilityIndex); };
  if (hit.length === 0) {
    settled();
    return 'next';
  }
  if (!answers) {
    const name = sourceDerived(run)?.name ?? 'This effect';
    const text = name + ': "' + run.st.text + '" As the game reads it, ' + list(hit) + (hit.length === 1 ? ' ' + word + 's' : ' ' + word) + ' the game now. Apply that? '
      + 'No leaves the game exactly as it is; a yes can be taken back with the fix "Take back a win or loss".';
    state.verdict = { text, applied: false };
    return askFor(run, makePrompt(state, {
      seat: run.you, for: run.obj.id, title: 'confirming that a player ' + word + 's the game',
      body: { k: 'yesNo', text }, default: { k: 'yesNo', yes: false },
    }));
  }
  const a = answers[0];
  if (!a || a.k !== 'yesNo' || !a.yes) {
    delete state.verdict;
    settled();
    emit(state, 'public', { k: 'note', text: 'Nobody ' + word + 's the game: the table said no to "' + run.st.text + '". If someone should have, use a fix or concede.' });
    return 'next';
  }
  state.verdict = { text: state.verdict?.text ?? run.st.text, applied: true };
  if (step.op === 'loseGame') eliminatePlayers(state, lib, hit.map((seat) => ({ seat, why: 'effect' as const })));   // CR 104.3e, 104.5
  else winByEffect(state, hit);                                                                                  // CR 104.2b
  return 'next';
}

/** A rule about players for a while (CR 611.2): kept in GameState.playerRules, read by playerRules.ts. */
export function playerRule(run: Run, step: StepOf<'playerRule'>): Out {
  const { state } = run;
  const seats = players(run, step.who, step.whoRef);
  if (seats.length === 0) return 'next';
  const list = state.playerRules ?? [];
  let rule = clone(step.rule);
  // (Undaunted, given to the next spell, counts the opponents as that one is cast, CR 702.125a.)
  const asCast = step.rule.k === 'costChange' && typeof step.rule.per === 'object'
    && ('ofSpell' in step.rule.per || 'targets' in step.rule.per || (step.rule.next === true && 'players' in step.rule.per));
  if (rule.k === 'costChange' && rule.per !== undefined && !asCast) {
    // "... cost {X} less to cast, where X is ...": how much is worked out once, now (CR 611.2d), also for "the next spell".
    const { per, ...rest } = rule;
    const n = quantity(run, per);
    if (n === null) return MANUAL(describe({ steps: [step] }));
    if (n <= 0) return 'next';
    rule = { ...rest, delta: rest.delta.flatMap((s): CostSymbol[] => (s.kind === 'generic' ? [{ ...s, n: s.n * n }] : Array.from({ length: n }, () => clone(s)))) };
  }
  if ((rule.k === 'costChange' || rule.k === 'nextSpell' || rule.k === 'spellsHave') && rule.next) {
    // "The next artifact spell you cast this turn": the one after those already cast.
    syncTurnLog(state, run.lib);
    const before = seats.length === 1 ? castThisTurn(state, seats[0] as Seat, rule.spells) : null;
    if (before === null) return MANUAL(describe({ steps: [step] }));
    const { next: _next, ...rest } = rule;
    rule = { ...rest, nth: before + 1 };
  } else if (rule.k === 'playerCant' && rule.more) {
    syncTurnLog(state, run.lib);
    const before = seats.length === 1 ? castThisTurn(state, seats[0] as Seat, rule.filter) : null;
    if (before === null) return MANUAL(describe({ steps: [step] }));
    const { more: _more, ...rest } = rule;
    rule = { ...rest, limitPerTurn: before + (rule.limitPerTurn ?? 1) };
  }
  else if (rule.k === 'extraLandDrops' && rule.of !== undefined) {
    const n = quantity(run, rule.of);
    if (n === null) return MANUAL(describe({ steps: [step] }));
    if (n <= 0) return 'next';
    rule = { k: 'extraLandDrops', who: rule.who, n };
  }
  // What a spell chose is written into the rule: the spell is gone when the rule is asked (CR 608.2d, 611.2c).
  if (rule.k === 'playerCant' && rule.filter && asksChosen(rule.filter)) rule = pinChosen(rule, chosenFor(state, run.self, run.st.sourceLki));
  // "You gain protection from that player" (CR 702.16k): who that is, is settled now.
  if (rule.k === 'playerCant' && rule.what === 'protected' && rule.filter?.controller === 'thatPlayer') {
    const from = players(run, 'thatPlayer')[0];
    if (from === undefined) { run.blind = 'which player is meant'; return 'next'; }
    rule = { ...rule, filter: { ofSeat: from } };
  }
  const made = { rule, controller: run.you, source: run.self, sourceName: sourceDerived(run)?.name ?? '', createdTurn: state.turn.number, ...(rule.k === 'maxHandSize' ? { at: stamp(state) } : {}) };
  const push = (to: typeof seats, duration: EffectDuration, thatTurnOnly?: true): void => {
    list.push({ ...clone(made), id: newId(state, 'u', (id) => list.some((e) => e.id === id)), seats: [...to], duration, ...(thatTurnOnly ? { thatTurnOnly } : {}) });
  };
  // "During that player's next turn": each has their own turn to wait for.
  if (step.dur === 'theirNextTurn') for (const seat of seats) push([seat], { untilTurnOf: seat, step: 'cleanup', after: state.turn.number }, true);
  // "Until that player's next turn" ends as that turn begins (CR 611.2a), whoever made the effect.
  else if (step.dur === 'untilTheirNextTurn') for (const seat of seats) push([seat], { untilTurnOf: seat, step: 'untap', after: state.turn.number });
  else push(seats, durationOf(run, step.dur));
  state.playerRules = list;
  return 'next';
}
