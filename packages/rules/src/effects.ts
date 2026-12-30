// Carrying out effects (CR 608.2c-m, 609, 610, 701): the executor of the ability IR.
//
// stack.ts hands a resolving spell or ability here once it is known to resolve (its targets are
// checked, its reading confirmed). The instructions run in order (CR 608.2c). Each one is a
// small resumable piece of work, because any of them may have to ask a player something in the
// middle: which card to discard, what to put on the bottom, whether they "may", which mode. The
// program counter lives in the 'resolveTop' task's memo, as plain JSON:
//   q      the instructions still to carry out, the next first; "may", "modal", "pay" and "if"
//          replace themselves by the instructions that follow from the answer
//   sub    how far into the first instruction we are; scr is that instruction's scratch data
//   asked  the task stage at which the answers to an open question arrive (agenda.ts, "the stage
//          rule": run one stage earlier, the instruction asks again for the board as it then is)
//   them   what "it" and "them" mean now: the objects the trigger or the last instruction was about
//
// What the engine cannot do never stalls and never throws: an instruction it has no executor
// for, or whose amount or object it cannot work out, becomes a 'resolveByHand' prompt for that
// part only, and the rest carries on (docs/RULES-ENGINE.md section 2.6).
//
// This file is the driver and the table of executors; the executors themselves are in effects/,
// one file per group of ops, and context.ts there has what they share.
import { pushTask, takeAnswers } from './agenda.js';
import { effectSteps, isPermanentSpell } from './casting.js';
import { chars } from './characteristics.js';
import { clone } from './clone.js';
import { emit, eventsSince } from './events.js';
import type { StepIR } from './ir.js';
import { modesFor, modesSettled } from './modes.js';
import type { CardLibrary } from './library.js';
import { givePriority } from './priority.js';
import type { Answer } from './prompts.js';
import type { GameObject, GameState, Json, ObjId, TaskOf } from './state.js';
import { findObject } from './state.js';
import type { Executor, Memo, Out, QStep, Run } from './effects/context.js';
import { describe, handedOn } from './effects/context.js';
import { byHand } from './effects/byHand.js';
import { draw, mill, shuffle, impulse, discard, scry, search, dig, wheel } from './effects/cards.js';
import { shuffleInto, shuffleLibraries } from './effects/shuffleInto.js';
import { becomeCopy } from './effects/becomeCopy.js';
import { myriad, myriadExile, myriadToken } from './effects/myriad.js';
import { destroy, regenerate, exile, sacrifice, playerSacrifices, returnToHand, move } from './effects/zones.js';
import { tapOrUntap, tapByControl, pump, grant, goad, rule, transform, attachStep, phaseOutStep, unattachStep, prepare } from './effects/permanents.js';
import { control, exchangeControl } from './effects/control.js';
import { become } from './effects/become.js';
import { counters, doubleCounters, proliferate, loseCounters } from './effects/counters.js';
import { makeTokens, tokenAt } from './effects/tokens.js';
import { mana } from './effects/mana.js';
import { life, damage, fight, prevent } from './effects/damage.js';
import { lifeToCreatures } from './effects/damage.js';
import { keepOnly } from './effects/keepOnly.js';
import { chosenModal, modal, ownList, may, choosePlayer, playerChooses } from './effects/choices.js';
import { ifStep, flip, reflexive, delayed, rebound, grantRebound } from './effects/flow.js';
import { bindPlayer, counter, pay } from './effects/counterspells.js';
import { pick, splitOneOf } from './effects/pick.js';
import { gameEnd, playerRule } from './effects/gameEnd.js';
import { chooseValue, roll } from './effects/chance.js';
import { combatRule, becomeBlocked } from './effects/combat.js';
import { becomeMonarchStep, designate, emblem } from './effects/designations.js';
import { endLooks, look, revealUntil } from './effects/looks.js';
import { endTurn, extraPhase, extraTurn, removeFromCombat, skip } from './effects/turns.js';
import { castNow, mayCast, ownerMayCast } from './effects/casts.js';
import { hideaway } from './effects/hideaway.js';
import { castSuspended, suspend } from './effects/suspend.js';
import { replace } from './effects/replace.js';
import { cascade, changeTarget, copySpell } from './effects/copies.js';
import { keepOnePerColor, xOfExiled, vault, animate, stationCharge, pair, warpExile, transformIfAllBent, returnPaidWith, colorShield, splitCopy, blightToll, collectTops, exiledToGrave, opponentSplits, setPlayer, spreadCounters, temptingLands, threeGifts, threeOffers } from './effects/oneOffs.js';
import { link } from './effects/linked.js';
import { ENTER_REVEAL, PAY_LIFE } from './enterReveal.js';
import { cloak } from './cloak.js';
import { meld } from './meld.js';

// ---------------------------------------------------------------------------------------------
// The driver
// ---------------------------------------------------------------------------------------------

/** The questions of the zones module that a permanent's controller answers as it enters (enterChoice.ts, enterReveal.ts, keywordEnters.ts). */
const AS_ENTERS: ReadonlySet<string> = new Set(['enterChoice', 'enterCopy', ENTER_REVEAL, PAY_LIFE, 'riot', 'auraHost']);

/**
 * Runs the 'effects' phase of a 'resolveTop' task: carries out the instructions of the stack
 * object from where the memo says, until they are done (then queues the 'finish' phase) or a
 * question is open.
 */
export function runEffects(state: GameState, lib: CardLibrary, t: TaskOf<'resolveTop'>): void {
  const memo = t.memo as unknown as Memo;
  const id = typeof memo.obj === 'string' ? memo.obj : null;
  const obj = id === null ? undefined : findObject(state, id);
  let answers: Answer[] | null = null;
  if (typeof memo.asked === 'number') {
    // An open question of ours: its answers, unless a fix asked for it to be put again.
    if (state.pending && t.stage >= memo.asked) answers = takeAnswers(state).answers;
    memo.asked = null;
  }
  if (!obj || obj.zone !== 'stack' || obj.stack === null) {
    // It left the stack some other way (a fix, its controller leaving): nothing more resolves.
    endLooks(state, memo);
    givePriority(state, state.turn.active);
    return;
  }
  if (memo.started !== true) {
    memo.started = true;
    // Each list of modes announced (casting.ts, triggers.ts) is what was chosen from it, which may be
    // nothing (CR 700.2, modes.ts); one that nobody was asked about yet asks when its turn comes.
    const st = obj.stack;
    let list = 0;
    memo.q = clone(effectSteps(state, lib, obj)).map((s): QStep => {
      if (s.op !== 'modal') return s;
      const at = list++;
      return modesSettled(st, at) ? { op: '_chosen', steps: modesFor(st, at).flatMap((i) => s.modes[i]?.steps ?? []) } : { op: '_list', list: at, modal: s };
    });
    if (list > 0) memo.listed = true;
    memo.sub = 0;
    memo.scr = null;
    memo.asked = null;
    // A permanent spell changes the game by entering, after its instructions (an Aura's are only its target).
    memo.mark = memo.q.length > 0 && !(obj.stack.kind === 'spell' && isPermanentSpell(chars(state, lib, obj.id))) ? fingerprint(state, obj.id) : null;
    memo.them = handedOn(obj.stack.bindings);
  }
  const st = obj.stack;
  const run: Run = {
    state, lib, t, memo, obj, st, you: obj.controller,
    self: st.kind === 'spell' ? obj.id : selfOf(state, st),
  };
  for (;;) {
    const step = memo.q[0];
    if (!step) break;
    // "One of them": the pick first, then the instruction about what was picked (effects/pick.ts).
    const split = answers === null ? splitOneOf(step) : null;
    if (split) { memo.q.splice(0, 1, ...split); continue; }
    if (step.op === 'if' && step.cond.c === 'couldNot' && typeof memo.pre === 'number') {
      memo.did = fingerprint(state, obj.id) !== memo.pre;
      memo.pre = null;
    }
    const below = state.agenda.length;
    run.blind = null;
    // "If you can't, ..." next (ConditionIR couldNot): whether this instruction changes anything is kept for it.
    const next = memo.q[1];
    const watched = next !== undefined && next.op === 'if' && next.cond.c === 'couldNot';
    if (watched && typeof memo.pre !== 'number') memo.pre = fingerprint(state, obj.id);
    const before = state.eventSeq;
    let out = exec(run, step, answers);
    answers = null;
    // Whatever this instruction did, this spell or ability's card did it.
    const source = st.kind === 'spell' ? obj.id : st.source;
    if (source !== null) for (const ev of eventsSince(state, before)) ev.source ??= source;
    if (out === 'asked') return;
    if (watched) {
      // An instruction that became others (a choice, a part by hand) is not judged here: the controller says.
      const judged = out === 'next' && run.blind === null && findObject(state, obj.id) !== undefined;
      // Its work may still wait for an answer (the order of two effects on the counters, CR 616.1):
      // memo.pre stays, and the "if" compares with it once that is done.
      const waits = judged && state.pending !== null;
      memo.did = judged && !waits ? fingerprint(state, obj.id) !== memo.pre : null;
      if (!waits) memo.pre = null;
    }
    // The instruction speaks of someone or something the engine could not find out (not: found
    // nothing): it is never skipped in silence, the controller does it by hand.
    if (run.blind !== null && !step.op.startsWith('_') && step.op !== 'manual' && !(Array.isArray(out) && out.some((s) => s.op === 'manual'))) {
      out = [...(out === 'next' ? [] : out), { op: 'manual', text: 'The game could not tell ' + run.blind + ' here, so it has not done this: ' + describe({ steps: [step as StepIR] }) }];
    }
    if (out === 'next') memo.q.shift();
    else memo.q.splice(0, 1, ...out);
    memo.sub = 0;
    memo.scr = null;
    if (!findObject(state, obj.id)) {
      endLooks(state, memo);
      givePriority(state, state.turn.active);
      return;
    }
    // A permanent this instruction put onto the battlefield has a choice to make as it enters (a card
    // to reveal, a color to choose: CR 614.12): that is settled before the instructions after this one,
    // which could change what there is to choose from.
    const entering = state.agenda.slice(below).some((x) => x.k === 'custom' && x.module === 'zones' && AS_ENTERS.has((x as { name?: string }).name ?? ''));
    if (state.pending || entering) {
      // Another module asked on the way (a commander's owner choosing its zone, CR 903.9b):
      // carry on beneath whatever it queued, once that is answered.
      state.agenda.splice(below, 0, { ...t, memo: memo as unknown as Record<string, Json> });
      return;
    }
    // The source may have gone meanwhile.
    run.self = st.kind === 'spell' ? obj.id : selfOf(state, st);
  }
  // What the instructions showed of hidden cards stops being shown (CR 701.20a; effects/looks.ts).
  endLooks(state, memo);
  // Instructions that left the game exactly as it was: said in the log, so that a silent miss is seen.
  if (typeof memo.mark === 'number' && memo.mark === fingerprint(state, obj.id)) emit(state, 'public', { k: 'noEffect', obj: obj.id });
  pushTask(state, { ...t, phase: 'finish', stage: 0, memo: { obj: obj.id } });
}

/**
 * A number that changes when the game does: every object but the resolving one, the zones, the
 * players (life, counters, mana), the effects in force and what waits to happen. Questions and
 * the log are not part of it.
 */
export function fingerprint(state: GameState, self: ObjId): number {
  const text = JSON.stringify([
    Object.entries(state.objects).filter(([id]) => id !== self), { ...state.zones, stack: state.zones.stack.filter((id) => id !== self) },
    state.players, state.effects, state.replacements, state.ruleEffects, state.shields ?? [], state.playerRules ?? [], state.combatRules ?? [], state.delayed, state.pendingTriggers,
    state.turn.combat, state.turn.extraTurns, state.turn.extraPhases ?? [], state.turn.skips ?? [], state.stage,
  ]);
  // FNV-1a, 32 bits.
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}

// ---------------------------------------------------------------------------------------------
// The instructions
// ---------------------------------------------------------------------------------------------

/**
 * The executor of each op. A new op is one line here and its function in the file of its group
 * under effects/ (docs/RULES-ENGINE.md section 1.1); the type makes every op of the IR need one.
 */
const EXECUTORS: { [K in QStep['op']]: Executor<K> } = {
  manual: byHand,
  designate,
  becomeMonarch: becomeMonarchStep,
  emblem,
  link,
  draw,
  discard,
  mill,
  scry,
  surveil: scry,
  gainLife: life,
  loseLife: life,
  lifeToCreatures: (run) => lifeToCreatures(run),
  keepOnly: (run, step, answers) => keepOnly(run, step, answers),
  damage,
  doubleCounters,
  destroy,
  regenerate,
  exile,
  sacrifice,
  playerSacrifices,
  proliferate: (run, step, answers) => proliferate(run, step, answers),
  flip,
  roll,
  chooseValue,
  prevent,
  returnToHand,
  move,
  tap: tapOrUntap,
  tapByControl,
  untap: tapOrUntap,
  counters,
  token: makeTokens,
  pump,
  grant,
  control,
  exchangeControl,
  become,
  fight,
  goad, phaseOut: phaseOutStep, ownerMayCast, wheel, loseCounters, unattach: unattachStep, prepare,
  search,
  shuffle,
  shuffleInto,
  _shuffleLibraries: shuffleLibraries,
  becomeCopy,
  myriad, _myriadToken: myriadToken, _myriadExile: myriadExile, _tokenAt: tokenAt,
  addMana: mana,
  modal, _chosen: chosenModal, _list: ownList,
  choosePlayer,
  chooses: playerChooses,
  may,
  _reflexive: reflexive,
  _pick: pick,
  _player: bindPlayer,
  delayed,
  rebound, grantRebound,
  attach: attachStep,
  counter,
  pay,
  dig,
  impulse,
  rule,
  transform,
  if: ifStep,
  loseGame: gameEnd,
  winGame: gameEnd,
  playerRule,
  combatRule,
  becomeBlocked,
  look,
  revealUntil,
  extraTurn, extraPhase, endTurn, endCombat: endTurn, _endTurn: endTurn, skip, removeFromCombat,
  mayCast,
  castNow,
  hideaway,
  replace,
  copySpell,
  changeTarget,
  keepOnePerColor, xOfExiled, vault, animate, stationCharge, pair, warpExile, transformIfAllBent, returnPaidWith, colorShield, splitCopy, blightToll, collectTops, exiledToGrave, opponentSplits, temptingLands, threeOffers, threeGifts, spreadCounters, _setPlayer: setPlayer,
  cascade,
  suspend, castSuspended,
  cloak, meld,
};

function exec(run: Run, step: QStep, answers: Answer[] | null): Out {
  return (EXECUTORS[step.op] as Executor<QStep['op']>)(run, step, answers);
}

export { MAX_BATTLEFIELD, MAX_TOKENS } from './effects/tokens.js';
export { changeCounters } from './effects/counters.js';
export { attach } from './effects/permanents.js';
export { cantBeCountered } from './effects/counterspells.js';
export { fullyAutomatic, isAutomatic } from './effects/automatic.js';
export type { ObjectFilter } from './ir.js';

/**
 * The source of an ability, if it is still there. An Aura whose "enchanted creature dies" ability
 * resolves has followed its creature to the graveyard, and is found there (CR 400.7e).
 */
function selfOf(state: GameState, st: NonNullable<GameObject['stack']>): ObjId | null {
  if (st.source !== null && findObject(state, st.source)) return st.source;
  const card = st.ability?.kind === 'triggered' && st.ability.when.ev === 'dies' && st.ability.when.subject === 'attached' ? st.sourceLki?.card : null;
  if (!card) return null;
  for (const { e } of state.events) if (e.k === 'zone' && e.old === st.source && e.to === 'graveyard') return e.new !== null && findObject(state, e.new) ? e.new : null;
  return null;
}
