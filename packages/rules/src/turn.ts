// Turn structure and turn-based actions (CR 500-514, 703, 103.8).
//
// A turn is the thirteen entries of state.STEPS (the two main phases count as one step each).
// For each step priority.advance calls stepTurnBasedActions twice while nobody has priority:
// the first call performs the step's turn-based actions (CR 703.4), queueing a task for each
// one that takes decisions; the second, once those tasks are done, gives the active player
// priority (CR 117.3a) or, in the untap step, ends the step (CR 502.4). When all players pass
// with an empty stack, priority.pass queues 'endStep', which runs nextStep.
import { commanderColors, openingActions } from './opening.js';
import { ask, makePrompt, pushTask, takeAnswer } from './agenda.js';
import { allChars, chars, controlledBy } from './characteristics.js';
import * as combat from './combat.js';
import type { TurnModule } from './contracts.js';
import { settleControl } from './control.js';
import { emit } from './events.js';
import { libraryFacts, type CardLibrary } from './library.js';
import { noteBegan } from './turnFacts.js';
import { emptyPools } from './mana.js';
import { drawCards, objectCant } from './playerRules.js';
import { givePriority } from './priority.js';
import { performSBAs } from './sba.js';
import type { EffectDuration, GameState, Seat, Step, Task, TaskOf } from './state.js';
import { readTurnLog, countTurn, findObject, isPlaying, makeCombat, makeMoveRequest, nextSeat, objectsIn, phaseOf, playerOf, STEPS, task, untapOrUnstun, zoneList } from './state.js';
import type { ExtraTurnRider } from './state.js';
import type { SkipWhat } from './ir.js';
import { newId } from './rng.js';
import { addSkip, dropExtraPhases, phaseWords, seatWord, SKIP_WORDS, takeExtraTurn, takeSkip } from './turnOrder.js';
import { laterEnds } from './later.js';
import { affects, maxHandSize, ruleBoard } from './rules.js';
import { collect } from './triggers.js';
import { phasingStep } from './phasing.js';
import { runUntap, UNTAP, untapStep } from './untapStep.js';
import * as zones from './zones.js';
import { putCounters } from './replaceTasks.js';
import { checkDayNight } from './dayNight.js';

// ---------------------------------------------------------------------------------------------
// Turn-based actions
// ---------------------------------------------------------------------------------------------

export const stepTurnBasedActions: TurnModule['stepTurnBasedActions'] = (state, lib) => {
  const t = state.turn;
  if (!t.tbaDone) {
    t.tbaDone = true;
    performTurnBasedActions(state, lib, t.step);
    return;
  }
  // The step's actions are done. No player receives priority in the untap step (CR 502.4); a
  // cleanup step is ended, or given a round of priority, by its own task (CR 514.3), so
  // arriving here in one means that round is over.
  // A step chosen by hand is held open even where nobody would get priority.
  if ((t.step === 'untap' || t.step === 'cleanup') && t.held === undefined) pushTask(state, task({ k: 'endStep' }));
  else givePriority(state, t.active);
};

/** The turn-based actions that begin a step (CR 703.4a-p); the ones with decisions are queued as tasks. */
function performTurnBasedActions(state: GameState, lib: CardLibrary, step: Step): void {
  const t = state.turn;
  // CR 800.4j: the turn of a player who left carries on without an active player.
  const active = isPlaying(state, t.active) ? t.active : null;
  switch (step) {
    case 'untap':
      // CR 502.1, 502.2, 502.3.
      if (active !== null) {
        phasingStep(state, lib, active);
        if (t.castBefore !== undefined) { checkDayNight(state, lib, t.castBefore); delete t.castBefore; }
        untapStep(state, lib, active);
      }
      return;
    case 'draw':
      // CR 504.1; the player who goes first may skip their first draw (CR 103.8a, settings.skipFirstDraw).
      if (active !== null && !(state.settings.skipFirstDraw && t.number === 1)) drawCards(state, lib, active, 1);
      // "You draw a card during each opponent's draw step".
      if (active !== null) for (const m of ruleBoard(state, lib).mods) if (m.rule.k === 'drawInOthers' && m.src.controller !== active && isPlaying(state, m.src.controller)) drawCards(state, lib, m.src.controller, 1);
      return;
    case 'main1': {
      // CR 715.3c: as the precombat main phase begins, each Saga the active player controls gets a lore counter.
      if (active === null) return;
      const rb = ruleBoard(state, lib);
      for (const obj of controlledBy(state, lib, active)) {
        if (!rb.byId.get(obj.id)?.subtypes.includes('Saga')) continue;
        // A turn-based action, no effect: "if you would put counters" is about it, "if an effect would" is not (CR 122.6, 703.4g).
        putCounters(state, lib, obj.id, 'lore', 1, active, 0, undefined, true);
      }
      return;
    }
    case 'beginCombat':
      // CR 506.1: the combat phase begins; combat.ts fills this in.
      t.combat = makeCombat();
      t.combats = (t.combats ?? 0) + 1;
      return;
    case 'declareAttackers':
      // CR 508.1.
      if (t.combat === null) t.combat = makeCombat();
      if (active !== null) pushTask(state, task({ k: 'declareAttackers' }));
      return;
    case 'declareBlockers': {
      // CR 509.1; each defending player declares in APNAP order (CR 802.4).
      const defenders = combat.defendingPlayers(state);
      if (defenders.length > 0) pushTask(state, task({ k: 'declareBlockers', defenders }));
      return;
    }
    case 'firstStrikeDamage':
      // CR 510.4.
      pushTask(state, task({ k: 'combatDamage', firstStrike: true, phase: 'assign' }));
      return;
    case 'combatDamage':
      // CR 510.1-510.2.
      pushTask(state, task({ k: 'combatDamage', firstStrike: false, phase: 'assign' }));
      return;
    case 'cleanup':
      // CR 514.1-514.3.
      pushTask(state, task({ k: 'cleanup', phase: 'discard' }));
      return;
    default:
      // Upkeep, the main phases, end of combat and the end step have none that Stage 1 knows
      // (CR 503.1, 505, 511.1, 513.1).
      return;
  }
}


// ---------------------------------------------------------------------------------------------
// Moving between steps and turns
// ---------------------------------------------------------------------------------------------

export const nextStep: TurnModule['nextStep'] = (state, lib) => {
  const t = state.turn;
  const ending = t.step;
  // CR 500.5: effects that last until the end of this step end, then mana pools empty.
  expire(state, (d) => typeof d === 'object' && 'untilStep' in d && d.untilStep === ending && d.turn <= t.number);
  // Mana an effect lets a player keep stays until the turn ends.
  emptyPools(state, ending === 'cleanup', lib, ending === 'endCombat');

  switch (ending) {
    case 'cleanup':
      if (t.extraCleanup) {
        // CR 514.3a: players had priority in this cleanup step, so another one follows.
        t.extraCleanup = false;
        enterStep(state, 'cleanup');
      } else {
        beginNextTurn(state, lib);
      }
      return;
    case 'declareAttackers':
      // CR 508.8: with no attackers, the declare blockers and combat damage steps are skipped.
      enterStep(state, t.combat !== null && t.combat.attackers.length > 0 ? 'declareBlockers' : 'endCombat');
      return;
    case 'declareBlockers': {
      // CR 510.4: a first-strike damage step happens only when a creature in combat needs one.
      const first = t.combat !== null && combat.needsFirstStrikeStep(state, lib);
      if (t.combat !== null) t.combat.firstStrikeStep = first;
      enterStep(state, first ? 'firstStrikeDamage' : 'combatDamage');
      return;
    }
    case 'endCombat':
      // CR 506.4, 511.3: everything is removed from combat as the combat phase ends.
      noteLastCombat(state);
      t.combat = null;
      // "this combat" rules of resolved effects end with it (CR 611.2a).
      endThisCombat(state);
      leavePhase(state, lib, 'main2');
      return;
    default: {
      // CR 500.9: another end step directly after this one. CR 500.10: of this beginning phase the draw step is skipped.
      if (ending === 'end' && t.extraEnds) {
        if (t.extraEnds > 1) t.extraEnds -= 1; else delete t.extraEnds;
        t.laterEnd = true;
        emit(state, 'public', { k: 'note', text: 'An extra end step begins.' });
        goTo(state, lib, 'end');
        return;
      }
      if (ending === 'upkeep' && t.extraUpkeeps) {
        if (t.extraUpkeeps > 1) t.extraUpkeeps -= 1; else delete t.extraUpkeeps;
        emit(state, 'public', { k: 'note', text: 'An extra upkeep step begins.' });
        goTo(state, lib, 'upkeep');
        return;
      }
      if (ending === 'upkeep' && t.extraPhase?.only) { leavePhase(state, lib, 'main1'); return; }
      const next = STEPS[STEPS.indexOf(ending) + 1];
      if (next === undefined) throw new Error('no step follows ' + ending);
      if (phaseOf(next) !== phaseOf(ending)) leavePhase(state, lib, next);
      else goTo(state, lib, next);
    }
  }
};

/**
 * The phase being played is over (CR 500.8): the extra phase made most recently comes next; with
 * none waiting the turn goes on where it would have, which after an extra phase is the step kept
 * when the first of them began. An extra main phase is a postcombat one (CR 505.1a).
 * skipped: the phase passed by never began (CR 500.11), so the step still named is one already left.
 */
function leavePhase(state: GameState, lib: CardLibrary, normalNext: Step, skipped = false): void {
  const t = state.turn;
  const resume = t.extraPhase ? t.extraPhase.resume : normalNext;
  // Those that wait for a main phase to end count this one, when it is one ("after the second main phase").
  if (!skipped && (t.step === 'main1' || t.step === 'main2')) for (const x of t.extraPhases ?? []) if (x.mains !== undefined && x.mains > 0) x.mains--;
  const next = (t.extraPhases ?? []).findIndex((x) => !x.mains);
  const extra = next < 0 ? undefined : t.extraPhases?.splice(next, 1)[0];
  if (t.extraPhases && t.extraPhases.length === 0) delete t.extraPhases;
  if (extra === undefined) {
    delete t.extraPhase;
    goTo(state, lib, resume);
    return;
  }
  t.extraPhase = { resume, ...(extra.onlyAttack ? { onlyAttack: extra.onlyAttack } : {}), ...(extra.phase === 'upkeep' ? { only: true as const } : {}) };
  t.hadExtraPhase = true;
  emit(state, 'public', { k: 'note', text: capital(phaseWords([extra])) + ' begins.' });
  if (extra.sent) {
    // CR 508.1c-d: in this combat alone, those of them that are still there.
    const { objs, controller } = extra.sent;
    const made = { controller, duration: { untilStep: 'endCombat' as const, turn: t.number }, createdTurn: t.number };
    state.ruleEffects.push({ id: newId(state, 'r', (id) => state.ruleEffects.some((e) => e.id === id)), rule: 'mustAttack', objs: [...objs], ...made });
    const all = state.combatRules ?? (state.combatRules = []);
    all.push({ id: newId(state, 'c', (id) => all.some((e) => e.id === id)), rule: { k: 'cantAttackYou', walkers: true }, objs: [...objs], ...made, combat: true });
  }
  for (const id of extra.untap ?? []) {
    const obj = findObject(state, id);
    if (!obj || obj.zone !== 'battlefield' || !obj.status.tapped || objectCant(state, lib, id, 'becomeUntapped')) continue;
    // CR 122.1d: a stun counter is removed instead.
    if (untapOrUnstun(obj)) emit(state, 'public', { k: 'untap', obj: id });
    else emit(state, 'public', { k: 'counters', on: { obj: id }, kind: 'stun', delta: -1 });
  }
  goTo(state, lib, extra.phase === 'combat' ? 'beginCombat' : extra.phase === 'beginning' ? 'untap' : extra.phase === 'upkeep' ? 'upkeep' : 'main2', extra.begins);
}

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** What skipping is asked about as a step would begin; the combat phase only as it begins (CR 614.10: once begun it is not skipped). */
const SKIPPED_AT: Partial<Record<Step, Exclude<SkipWhat, 'turn'>>> = { untap: 'untap', upkeep: 'upkeep', draw: 'draw', beginCombat: 'combat' };

/**
 * What makes seat skip this now: a skip waiting for them, which is used up (CR 614.10a), or else a
 * static ability ("skip your draw step"). The name of what says so, or null.
 */
function skipping(state: GameState, lib: CardLibrary, seat: Seat, what: SkipWhat | 'extraTurn'): string | null {
  const used = what === 'extraTurn' ? null : takeSkip(state, seat, what);
  if (used !== null) return used === '' ? 'an effect' : used;
  if (what === 'turn') return null;
  for (const m of ruleBoard(state, lib).mods) {
    if (m.rule.k !== 'skip' || m.rule.what !== what) continue;
    const who = m.rule.who;
    if (who === 'eachPlayer' || (who === 'you' && m.src.controller === seat) || (who === 'eachOpponent' && m.src.controller !== seat)) return m.src.name;
  }
  return null;
}

/**
 * Begins a step, or passes it by when the active player skips it (CR 500.11, 614.10): a skipped
 * step or phase has no turn-based actions, nothing triggers "at the beginning of" it and nobody
 * gets priority in it; the game goes on with what would follow. begins: what triggers as it begins.
 */
function goTo(state: GameState, lib: CardLibrary, step: Step, begins?: ExtraTurnRider): void {
  const t = state.turn;
  const what = SKIPPED_AT[step];
  const by = what !== undefined && isPlaying(state, t.active) ? skipping(state, lib, t.active, what) : null;
  if (what === undefined || by === null) {
    if (step === 'upkeep') markEcho(state, lib, t.active);
    if (begins) delay(state, begins, step);
    enterStep(state, step);
    return;
  }
  if (what === 'upkeep') { const p = playerOf(state, t.active); p.lastUpkeep ??= p.prevTurn ?? 0; }
  emit(state, 'public', { k: 'note', text: seatWord(t.active) + ' skips their ' + (t.extraPhase && what === 'combat' ? 'extra ' : '') + SKIP_WORDS[what] + ' (' + by + ').' });
  if (what === 'combat') {
    leavePhase(state, lib, 'main2', true);
    return;
  }
  const next = STEPS[STEPS.indexOf(step) + 1] as Step;
  if (phaseOf(next) !== phaseOf(step) || (step === 'upkeep' && t.extraPhase?.only)) leavePhase(state, lib, next);
  else goTo(state, lib, next);
}

/**
 * CR 702.30a: echo asks what came under its controller's control since the beginning of their last
 * upkeep. That is the last one they had, not one they skipped, and it is worked out as this one
 * begins, once what was phased out is back (nothing comes in the untap step before it but by
 * phasing in, which changes no control).
 */
function markEcho(state: GameState, lib: CardLibrary, seat: Seat): void {
  const p = playerOf(state, seat);
  const since = p.lastUpkeep ?? p.prevTurn ?? 0;
  for (const o of controlledBy(state, lib, seat)) {
    if (o.controlSinceTurn >= 0 && o.controlSinceTurn >= since && chars(state, lib, o.id).keywords.includes('echo')) o.echoTurn = state.turn.number;
  }
  delete p.lastUpkeep;
}

/** Makes the delayed trigger that waits for this turn's next step of that name (CR 603.7). */
function delay(state: GameState, { skips: _, ...rider }: ExtraTurnRider, step: Step): void {
  state.delayed.push({
    id: newId(state, 'd', (id) => state.delayed.some((d) => d.id === id)), created: state.eventSeq,
    ...rider, when: { ev: 'step', step, whose: 'each' }, once: true, duration: 'untilEOT',
  });
}

/** Begins a step: nobody has priority until its turn-based actions are done (CR 117.3a). */
function enterStep(state: GameState, step: Step): void {
  const t = state.turn;
  t.step = step;
  delete t.held;
  delete t.drewInStep;
  t.tbaDone = false;
  t.priority = null;
  t.passes = [];
  // "Until your next end step", "until your next upkeep" (CR 611.2a): they end as that step begins.
  expire(state, (d) => laterEnds(state, d));
  emit(state, 'public', { k: 'step', step, turn: t.number, active: t.active });
}

/**
 * The next turn (CR 500.7, 101.4): the first waiting extra turn, else the next player in turn
 * order; a player who left takes no turn (CR 800.4k). An extra turn does not move the turn order:
 * after it the order goes on from the player whose turn it followed (CR 500.7). A turn a player
 * skips is passed by as though it did not exist (CR 500.11); what waits for that player's "next
 * turn" goes on waiting (CR 614.10a).
 */
function beginNextTurn(state: GameState, lib: CardLibrary): void {
  const t = state.turn;
  // The seat the normal order goes on from.
  let from = t.extra ? t.extra.after : t.active;
  for (;;) {
    let next: Seat | null = null;
    let rider: ExtraTurnRider | null = null;
    while (next === null && t.extraTurns.length > 0) {
      const taken = takeExtraTurn(state);
      if (taken === null) break;
      if (isPlaying(state, taken.seat)) { next = taken.seat; rider = taken.rider; }
      else endNextTurnEffects(state, taken.seat);
    }
    const extra = next !== null;
    if (next === null) {
      next = nextSeat(state, from);
      // CR 800.4m: "until your next turn" of a player who left ends when that turn would have begun.
      for (let i = 1; i < state.seats; i++) {
        const skipped = (from + i) % state.seats;
        if (skipped === next) break;
        endNextTurnEffects(state, skipped);
        offsetTableTurn(state, 1);
      }
    }
    const by = isPlaying(state, next) ? (extra ? skipping(state, lib, next, 'extraTurn') : null) ?? skipping(state, lib, next, 'turn') : null;
    if (by === null) {
      if (extra) offsetTableTurn(state, -1);
      startTurn(state, lib, next, t.number + 1, extra ? { after: from } : null, rider);
      return;
    }
    emit(state, 'public', { k: 'note', text: seatWord(next) + ' skips their ' + (extra ? 'extra ' : '') + 'turn (' + by + ').' });
    if (!extra) { from = next; offsetTableTurn(state, 1); }
  }
}

/** The count of table turns is off by this much more from here on (TurnState.offset). */
export function offsetTableTurn(state: GameState, by: number): void {
  const offset = (state.turn.offset ?? 0) + by;
  if (offset) state.turn.offset = offset; else delete state.turn.offset;
}

/** Sets up turn number n for seat and enters its untap step (CR 500.1, 502). extra: it is an extra turn, and whom the order goes on from. */
function startTurn(state: GameState, lib: CardLibrary, seat: Seat, n: number, extra: { after: Seat } | null = null, rider: ExtraTurnRider | null = null): void {
  const t = state.turn;
  // CR 502.2 looks at the turn before: how many spells its player cast in it.
  if (state.dayNight !== undefined) t.castBefore = readTurnLog(state)?.spells[t.active] ?? 0; else delete t.castBefore;
  t.number = n;
  delete t.combats;
  delete t.laterEnd;
  delete t.hadExtraPhase;
  t.active = seat;
  t.combat = null;
  t.extraCleanup = false;
  if (extra) t.extra = extra; else delete t.extra;
  // Extra phases belong to the turn they were made in, and so does a skip said for "this turn".
  dropExtraPhases(state);
  if (t.skips) {
    const left = t.skips.filter((s) => s.turn === undefined).map((s) => (s.all && s.seat === seat ? { ...s, turn: n } : s));
    if (left.length > 0) t.skips = left; else delete t.skips;
  }
  // lastTurn is what summoning sickness compares against (CR 302.6, state.isSummoningSick): a
  // permanent that came under control on an earlier turn stops being sick from here on.
  countTurn(state, seat, n);
  if (libraryFacts(lib).began) noteBegan(state, allChars(state, lib, 'battlefield')); else delete t.began;
  // CR 305.2: land plays are counted per turn; so are once-per-turn abilities (CR 602.5b, 606.3).
  for (const p of state.players) p.landsPlayed = 0;
  for (const obj of Object.values(state.objects)) {
    if (obj.usedAbilities.length > 0) obj.usedAbilities = [];
  }
  endNextTurnEffects(state, seat);
  if (extra) emit(state, 'public', { k: 'note', text: seatWord(seat) + ' takes an extra turn.' });
  if (rider?.skips) addSkip(state, { seat, turn: n, ...rider.skips });
  if (rider && rider.effect.steps.length > 0) {
    // "At the beginning of that turn's end step" (CR 603.7): it waits for this turn's end step
    // only, and is gone with the turn when the end step never comes (CR 725.1e).
    delay(state, rider, 'end');
  }
  goTo(state, lib, 'untap');
}

/** The tasks that are the work of one step: gone when the step is cut short. */
const STEP_WORK: readonly string[] = ['turnBasedAction', 'declareAttackers', 'declareBlockers', 'combatDamage', 'cleanup', 'endStep'];

/** CR 725.1b-c, 725.2b-c: every object on the stack is exiled, then state-based actions are checked; nobody gets priority. */
function exileStack(state: GameState, lib: CardLibrary): void {
  const ids = [...zoneList(state, 'stack')];
  if (ids.length > 0) zones.moveObjects(state, lib, ids.map((id) => makeMoveRequest(id, 'exile', 'effect')));
  for (let i = 0; i < 40 && performSBAs(state, lib); i++);
  state.agenda = state.agenda.filter((x) => !STEP_WORK.includes(x.k));
}

/** As a combat phase ends: whom the active player's creatures attacked in it ("during your last combat"). */
function noteLastCombat(state: GameState): void {
  const p = playerOf(state, state.turn.active);
  const declared = state.turn.combat?.declared;
  if (declared) p.lastCombat = declared.map((x) => ({ ...x }));
  else delete p.lastCombat;
}

/**
 * Ends the turn (CR 725.1b-d): the stack is exiled, everything leaves combat, and the game goes
 * straight to the cleanup step, where what triggered on the way is put on the stack (CR 725.1f,
 * 514.3a). The end step is not played, so nothing triggers at its beginning (CR 725.1e). Extra
 * phases still waiting in this turn are gone with the rest of it. The caller has already dropped
 * the triggers that waited before (CR 725.1a).
 */
export function endTheTurn(state: GameState, lib: CardLibrary): void {
  const t = state.turn;
  exileStack(state, lib);
  expire(state, (d) => typeof d === 'object' && 'untilStep' in d && d.turn <= t.number);
  emptyPools(state, false, lib, true);
  if (phaseOf(t.step) === 'combat') noteLastCombat(state);
  t.combat = null;
  endThisCombat(state);
  dropExtraPhases(state);
  t.extraCleanup = false;
  enterStep(state, 'cleanup');
}

/**
 * Ends the combat phase (CR 725.2b-d): the stack is exiled, everything leaves combat, effects
 * that last until end of combat end, and the game goes to the next phase; the end of combat step
 * is not played (CR 725.2e). Outside a combat phase nothing happens (CR 725.2g).
 */
export function endTheCombat(state: GameState, lib: CardLibrary): void {
  const t = state.turn;
  if (phaseOf(t.step) !== 'combat') return;
  exileStack(state, lib);
  expire(state, (d) => typeof d === 'object' && 'untilStep' in d && phaseOf(d.untilStep) === 'combat' && d.turn <= t.number);
  emptyPools(state, false, lib, true);
  noteLastCombat(state);
  t.combat = null;
  endThisCombat(state);
  leavePhase(state, lib, 'main2');
}

/** "Until your next turn" ends as that turn begins, or would have begun (CR 611.2, 800.4m). */
function endNextTurnEffects(state: GameState, seat: Seat): void {
  state.effects = state.effects.filter((e) => !(e.duration === 'untilYourNextTurn' && e.controller === seat));
  state.replacements = state.replacements.filter((e) => !(e.duration === 'untilYourNextTurn' && e.controller === seat));
  state.delayed = state.delayed.filter((e) => !(e.duration === 'untilYourNextTurn' && e.controller === seat));
  state.ruleEffects = state.ruleEffects.filter((e) => !(e.duration === 'untilYourNextTurn' && e.controller === seat));
  if (state.playerRules) state.playerRules = state.playerRules.filter((e) => !(e.duration === 'untilYourNextTurn' && e.controller === seat));
  keepCombatRules(state, (e) => !(e.duration === 'untilYourNextTurn' && e.controller === seat));
  if (state.shields?.some((s) => s.until === seat)) state.shields = state.shields.filter((s) => s.until !== seat);
}

/** "This combat" ends with the combat phase (CR 611.2a): the combat rules and the prevention effects said for it. */
export function endThisCombat(state: GameState): void {
  keepCombatRules(state, (e) => !e.combat);
  if (state.shields?.some((s) => s.thisCombat)) state.shields = state.shields.filter((s) => !s.thisCombat);
}

/** Keeps the combat rules of resolved effects that still hold; the list goes when it is empty. */
function keepCombatRules(state: GameState, keep: (e: NonNullable<GameState['combatRules']>[number]) => boolean): void {
  if (!state.combatRules) return;
  const left = state.combatRules.filter(keep);
  if (left.length > 0) state.combatRules = left; else delete state.combatRules;
}

/** Ends every continuous effect, replacement effect and delayed trigger whose duration matches (CR 500.4-500.5, 514.2). */
export function expire(state: GameState, ends: (duration: EffectDuration) => boolean): void {
  // A permanent whose control effect ends comes under another player's control again: it has
  // not been controlled continuously (CR 302.6) and leaves combat (CR 506.4).
  for (const e of state.effects) {
    if (e.layer !== '2' || !ends(e.duration) || !('locked' in e.affected)) continue;
    for (const id of e.affected.locked) {
      const obj = findObject(state, id);
      if (!obj || obj.zone !== 'battlefield') continue;
      obj.controlSinceTurn = state.turn.number;
      combat.removeFromCombat(state, id);
    }
  }
  state.effects = state.effects.filter((e) => !ends(e.duration));
  state.replacements = state.replacements.filter((e) => !ends(e.duration));
  state.delayed = state.delayed.filter((e) => !ends(e.duration));
  state.ruleEffects = state.ruleEffects.filter((e) => e.duration === 'nextUntap' || e.duration === 'untilEndOfYourNextTurn' || !ends(e.duration));
  if (state.playerRules) state.playerRules = state.playerRules.filter((e) => !ends(e.duration));
  keepCombatRules(state, (e) => !ends(e.duration));
}

// ---------------------------------------------------------------------------------------------
// Tasks
// ---------------------------------------------------------------------------------------------

export const runTask: TurnModule['runTask'] = (state, lib, t) => {
  if ((t as Task).k === 'custom' && (t as Task & { name?: string }).name === UNTAP) { runUntap(state, lib, t as Task); return; }
  switch (t.k) {
    case 'commanderColor': return commanderColors(state, lib, t);   // CR 903.4b
    case 'beginGame': return openingActions(state, lib, t) ? undefined : beginGame(state, lib);   // CR 103.6, then 103.8
    case 'turnBasedAction': return performTurnBasedActions(state, lib, t.step);
    case 'cleanup': return cleanup(state, lib, t);
    case 'endStep': return nextStep(state, lib);
  }
};

/** CR 103.8: mulligans are over; the starting player takes the first turn. */
function beginGame(state: GameState, lib: CardLibrary): void {
  state.stage = 'playing';
  const first = state.turn.startingPlayer;
  startTurn(state, lib, isPlaying(state, first) ? first : nextSeat(state, first), 1);
}

/** The cleanup step (CR 514). */
function cleanup(state: GameState, lib: CardLibrary, t: TaskOf<'cleanup'>): void {
  const active = state.turn.active;
  if (t.phase === 'discard') {
    if (t.stage === 0) {
      // CR 514.1: the active player discards down to their maximum hand size (CR 402.2).
      const max = isPlaying(state, active) ? maxHandSize(state, lib, active) : null;
      const hand = zoneList(state, 'hand', active);
      if (max !== null && hand.length > max) {
        const n = hand.length - max;
        const prompt = makePrompt(state, {
          seat: active,
          title: 'discarding to hand size',
          body: { k: 'chooseObjects', from: [...hand], min: n, max: n, text: 'Discard ' + n + (n === 1 ? ' card' : ' cards') + ' to get down to ' + max + '.' },
          default: { k: 'chooseObjects', objs: hand.slice(0, n) },
          private: true,
        });
        ask(state, prompt, { ...t, stage: 1 });
        return;
      }
    } else {
      const chosen = takeAnswer(state, 'chooseObjects').objs;
      // All at once would need zones.moveObjects only for simultaneous triggers; a discard is one card at a time here.
      for (const id of chosen) {
        const obj = findObject(state, id);
        if (obj && obj.zone === 'hand' && obj.owner === active) zones.moveObject(state, lib, makeMoveRequest(id, 'graveyard', 'discard'));
      }
    }
    pushTask(state, task({ k: 'cleanup', phase: 'finish' }));
    return;
  }

  // CR 514.2: at once, damage wears off and "until end of turn" and "this turn" effects end.
  const rules = ruleBoard(state, lib);
  const keeping = rules.mods.flatMap((m) => (m.rule.k === 'keepsDamage' ? [{ rule: m.rule, src: m.src }] : []));
  const keeps = keeping.length === 0 ? [] : rules.all.filter((d) => keeping.some((m) => affects(state, m.rule, m.src, d, rules.all))).map((d) => d.id);
  for (const obj of [...objectsIn(state, 'battlefield'), ...objectsIn(state, 'phased')]) {
    if (!keeps.includes(obj.id)) obj.damage = 0;
    obj.deathtouched = false;
    // CR 702.171b: saddled until end of turn.
    if (obj.designations?.includes('saddled')) obj.designations = obj.designations.filter((x) => x !== 'saddled');
  }
  expire(state, (d) => d === 'untilEOT' || laterEnds(state, d, true));
  delete state.mirrors;
  // "Until the end of your next turn": this is that turn when it is the controller's and a later one than the effect's own.
  state.ruleEffects = state.ruleEffects.filter((e) => !(e.duration === 'untilEndOfYourNextTurn' && e.controller === state.turn.active && e.createdTurn < state.turn.number));
  // Control that was for the turn goes back now, and "when you lose control of it" is among what waits (CR 108.4a, 514.3a).
  settleControl(state, lib);
  // CR 514.3a: if a state-based action is performed or a trigger is waiting, players get
  // priority in this cleanup step and another one follows. Otherwise the step just ends (514.3).
  const acted = performSBAs(state, lib);
  const triggered = collect(state, lib);
  if (acted || triggered > 0 || state.pendingTriggers.length > 0) {
    state.turn.extraCleanup = true;
    givePriority(state, active);
  } else if (state.turn.held !== undefined) {
    givePriority(state, active);
  } else {
    pushTask(state, task({ k: 'endStep' }));
  }
}
