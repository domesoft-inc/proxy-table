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
import { printedValues } from './library.js';
import { givePriority } from './priority.js';
import type { Answer } from './prompts.js';
import type { GameObject, GameState, Json, ObjId, StackData, TaskOf } from './state.js';
import { cardOf, findObject, isPlaying, readTurnLog } from './state.js';
import { newId } from './rng.js';
import type { Executor, Memo, Out, QStep, Run } from './effects/context.js';
import { goneHost, handedOn, objectsOf, openly, describe, sourceOver, tiedDur } from './effects/context.js';
import { setEffectsRunner } from './effectsRunner.js';
import { byHand } from './effects/byHand.js';
import { drew, draw, mill, shuffle, impulse, discard, discardOrSacrifice, discardTogether, scry, scryRest, search, searchTogether, dig, wheel } from './effects/cards.js';
import { friendOrFoe, side } from './effects/friendOrFoe.js';
import { ownerTucks, shuffleInto, shuffleLibraries } from './effects/shuffleInto.js';
import { becomeCopy } from './effects/becomeCopy.js';
import { encore, encoreToken } from './effects/encore.js';
import { myriad, myriadExile, myriadToken } from './effects/myriad.js';
import { destroy, regenerate, exile, sacrifice, playerSacrifices, sacrificeKinds, sacrificeTogether, returnToHand, move } from './effects/zones.js';
import { exileEach, keepOut, revealSwap } from './effects/raceExile.js';
import { again, clash, process } from './effects/clash.js';
import { tapOrUntap, tapByControl, pump, grant, shareKeywords, goad, phaseOutStep, rule, transform, flipOver, attachStep, unattachStep } from './effects/permanents.js';
import { control, exchangeControl } from './effects/control.js';
import { behold, revealCards } from './effects/behold.js';
import { exchangeLife } from './effects/exchangeLife.js';
import { edgeCard } from './effects/edgeCard.js';
import { windUp } from './effects/windUp.js';
import { exchangeZones } from './effects/exchangeZones.js';
import { become } from './effects/become.js';
import { unlock } from './effects/doors.js';
import { anotherCounter, counters, doubleCounters, doubleMana, gotCounters, loseMana, moveCounters, proliferate, spreadCounters } from './effects/counters.js';
import { takeCounters } from './effects/takeCounters.js';
import { makeTokens, tokenAt } from './effects/tokens.js';
import { mana } from './effects/mana.js';
import { gather, life, lives, lifeToCreatures, setLife, damage, fight, prevent, redirect } from './effects/damage.js';
import { keepOnly } from './effects/keepOnly.js';
import { chosenModal, modal, ownList, may, choosePlayer, playerChooses } from './effects/choices.js';
import { searchTheirs } from './effects/searchTheirs.js';
import { chosenOf, pinChosen } from './chosen.js';
import { ifStep, flip, reflexive, delayed, grantRebound, uncounterable } from './effects/flow.js';
import { bindPlayer, counter, pay } from './effects/counterspells.js';
import { pick, splitOneOf, splitToken, whichToken } from './effects/pick.js';
import { gameEnd, playerRule } from './effects/gameEnd.js';
import { chooseValue, eachNames, roll } from './effects/chance.js';
import { combatRule, becomeBlocked } from './effects/combat.js';
import { outside } from './effects/outside.js';
import { drawn, takeInitiativeStep, venture } from './effects/dungeons.js';
import { becomeMonarchStep, dayNightStep, speedUpStep, designate, emblem } from './effects/designations.js';
import { eachDoes, eachOne, inTurn, setIt } from './effects/inTurn.js';
import { atOnce, carry, holds, loop, speakAgain } from './effects/loop.js';
import { attackWhat } from './effects/attackWhat.js';
import { endLooks, look, revealUntil } from './effects/looks.js';
import { piles } from './effects/piles.js';
import { endTurn, extraPhase, extraTurn, removeFromCombat, skip } from './effects/turns.js';
import { acted, did } from './effects/acted.js';
import { order } from './effects/tuck.js';
import { explore } from './effects/explore.js';
import { reselect } from './effects/reselect.js';
import { ringTempts } from './effects/ring.js';
import { castNow, mayCast, ownerMayCast } from './effects/casts.js';
import { aim, auraTokens, putRest, recall } from './effects/aside.js';
import { dealOut } from './effects/dealOut.js';
import { handOut } from './effects/handOut.js';
import { cipher } from './effects/cipher.js';
import { hideaway } from './effects/hideaway.js';
import { haunt } from './effects/haunt.js';
import { castSuspended, gainSuspend, suspend, timeTravel } from './effects/suspend.js';
import { replace } from './effects/replace.js';
import { cascade, changeTarget, copySpell, newTargets } from './effects/copies.js';
import { asideToo, backAfterwards, copyEvery, copyOfTargeted, flipEach, orWalker, randomCounter, copySummed, counterPerColor, exileUnlike, ownAndLesser, mirror, passAround, rollOff } from './effects/laterPlayed.js';
import { adaptsFresh, doubleX, noteMana, exileUntilAlike, exileUpToTotal, hold, keptForLife, takeFromExile, tradeWithYard } from './effects/mostPlayed.js';
import { keepOnePerColor, xOfExiled, vault, animate, stationCharge, pair, warpExile, transformIfAllBent, returnPaidWith, colorShield, splitCopy, blightToll, collectTops, exiledToGrave, opponentSplits, setPlayer, shareCounters, temptingLands, threeGifts, threeOffers } from './effects/oneOffs.js';
import { link } from './effects/linked.js';
import { ENTER_REVEAL } from './enterReveal.js';
import { PILE_ORDER } from './pileOrder.js';
import { SHUFFLE } from './zones.js';
import { vote } from './effects/vote.js';
import { secretly } from './effects/secretly.js';
import { auraInYard } from './auraYard.js';
import { cloak, peek, turnFace } from './cloak.js';
import { enterWith } from './spellEffects.js';
import { meld } from './meld.js';

// ---------------------------------------------------------------------------------------------
// The driver
// ---------------------------------------------------------------------------------------------

/** The questions of the zones module that a permanent's controller answers as it enters (enterChoice.ts, enterReveal.ts, keywordEnters.ts). */
const AS_ENTERS: ReadonlySet<string> = new Set(['enterChoice', ENTER_REVEAL, 'riot', PILE_ORDER]);
/** What an instruction leaves to be done as soon as it is over: a library shuffled (zones.ts shuffleLater), cards drawn instead of life gained (replaceTasks.ts drawsLater). */
const leftToDo = (name: string): boolean => name === SHUFFLE || name === 'replUntap';   // (Asked as it runs: zones.ts and this file import each other.)

/** What "~" is while a spell or ability resolves: the spell, the ability's source, or null when that is gone (CR 400.7). */
function ownObject(state: GameState, id: ObjId, st: StackData, card?: ObjId | null): ObjId | null {
  if (st.kind === 'spell') return card === undefined ? id : openly(state, card);
  return st.source !== null && findObject(state, st.source) ? st.source : auraInYard(state, st);
}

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
  let answeredBy: readonly number[] = [];
  if (typeof memo.asked === 'number') {
    // An open question of ours: its answers, unless a fix asked for it to be put again.
    if (state.pending && t.stage >= memo.asked) { const taken = takeAnswers(state); answers = taken.answers; answeredBy = taken.prompts.map((p) => p.seat); }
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
      if (s.op !== 'modal' || s.who !== undefined) return s;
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
    state, lib, t, memo, obj, st, you: obj.controller, answeredBy,
    self: ownObject(state, obj.id, st, memo.card),
  };
  for (;;) {
    const step = memo.q[0];
    // Damage gathered for an instruction that did not come (a part left to the players) is dealt all the same.
    if (!step && memo.gathered && memo.gathered.length > 0) { memo.q.push({ op: '_gather', on: false }); continue; }
    if (!step) break;
    // An instruction of a loop that is done to all of them at once waits for the others (effects/loop.ts).
    if (holds(run, step)) { memo.q.shift(); continue; }
    // "One of them": the pick first, then the instruction about what was picked (effects/pick.ts).
    const split = answers === null ? splitOneOf(step) ?? splitToken(run, step) : null;
    if (split) { memo.q.splice(0, 1, ...split); continue; }
    if (step.op === 'if' && step.cond.c === 'couldNot' && typeof memo.pre === 'number') {
      memo.did = fingerprint(state, run.obj.id) !== memo.pre;
      memo.pre = null;
    }
    const below = state.agenda.length;
    const queued = (is: (name: string) => boolean): boolean => state.agenda.slice(below).some((x) => x.k === 'custom' && x.module === 'zones' && is((x as { name?: string }).name ?? ''));
    run.blind = null;
    // "If you can't, ..." next (ConditionIR couldNot): whether this instruction changes anything is kept for it.
    const next = memo.q[1];
    const watched = next !== undefined && next.op === 'if' && next.cond.c === 'couldNot';
    if (watched && typeof memo.pre !== 'number') memo.pre = fingerprint(state, run.obj.id);
    const before = state.eventSeq;
    const host = goneHost(run, step);
    let out = exec(run, step, answers);
    answers = null;
    if (host !== null && out === 'next') memo.them = [host];
    // Whatever this instruction did, this spell or ability's card did it.
    const source = run.st.kind === 'spell' ? run.obj.id : run.st.source;
    if (source !== null) for (const ev of eventsSince(state, before)) ev.source ??= source;
    if (run.st.asEnters !== undefined) for (const ev of eventsSince(state, before)) ev.asEnters = [...new Set([...(ev.asEnters ?? []), run.st.asEnters, ...(run.st.asAlso ?? [])])];
    if (out === 'asked') return;
    if (FINDS.has(step.op) && run.blind === null) memo.none = memo.them.length === 0;
    if (watched) {
      // An instruction that became others (a choice, a part by hand) is not judged here: the controller says.
      const judged = out === 'next' && run.blind === null && findObject(state, run.obj.id) !== undefined;
      // Its work may still wait for an answer (the order of two effects on the counters, CR 616.1), or be left to do:
      // memo.pre stays, and the "if" compares with it once that is done.
      const waits = judged && (state.pending !== null || queued(leftToDo));
      memo.did = judged && !waits ? fingerprint(state, run.obj.id) !== memo.pre : null;
      if (!waits) memo.pre = null;
    }
    // The instruction speaks of someone or something the engine could not find out (not: found
    // nothing): it is never skipped in silence, the controller does it by hand.
    if (run.blind !== null && !step.op.startsWith('_') && step.op !== 'manual' && !(Array.isArray(out) && out.some((s) => s.op === 'manual'))) {
      out = [...(out === 'next' ? [] : out), { op: 'manual', text: 'The game could not tell ' + run.blind + ' here, so it has not done this: ' + describe({ steps: [step as StepIR] }) }];
    }
    if (out === 'next') memo.q.shift();
    else memo.q.splice(0, 1, ...out);
    // "{2}{W}: Choose a color. ...": an ability writes what was chosen into the instructions still to come (CR 608.2d).
    if (step.op === 'chooseValue' && out === 'next') memo.q = pinChosen(memo.q, chosenOf(findObject(state, run.obj.id)), step.kind);
    memo.sub = 0;
    memo.scr = null;
    if (!findObject(state, run.obj.id) && !goesOn(run, before)) {
      endLooks(state, memo);
      givePriority(state, state.turn.active);
      return;
    }
    // "Sacrifice ~. Return ~ to the battlefield": where this ability itself put its source, or put it after that (CR 400.7j).
    if (run.st.kind !== 'spell' || memo.card !== undefined) {
      const was = memo.card ?? run.st.source;
      if (was !== null && !findObject(state, was)) for (const ev of eventsSince(state, before)) if (ev.e.k === 'zone' && ev.e.old === was) memo.card = ev.e.new;
    }
    // A permanent this instruction put onto the battlefield has a choice to make as it enters (a card
    // to reveal, a color to choose: CR 614.12): that is settled before the instructions after this one,
    // which could change what there is to choose from.
    // So is what this instruction left to do: the next one finds the cards drawn and the library shuffled (CR 608.2c).
    if (state.pending || queued((name) => AS_ENTERS.has(name)) || queued(leftToDo)) {
      // Another module asked on the way (a commander's owner choosing its zone, CR 903.9b):
      // carry on beneath whatever it queued, once that is answered.
      state.agenda.splice(below, 0, { ...t, memo: memo as unknown as Record<string, Json> });
      return;
    }
    // The source may have gone meanwhile.
    run.self = ownObject(state, run.obj.id, run.st, memo.card);
  }
  // What the instructions showed of hidden cards stops being shown (CR 701.20a; effects/looks.ts).
  endLooks(state, memo);
  // Instructions that left the game exactly as it was: said in the log, so that a silent miss is seen.
  if (typeof memo.mark === 'number' && memo.mark === fingerprint(state, run.obj.id)) emit(state, 'public', { k: 'noEffect', obj: run.obj.id });
  pushTask(state, { ...t, phase: 'finish', stage: 0, memo: { obj: run.obj.id } });
}

setEffectsRunner(runEffects);

/**
 * A spell whose own card an instruction put elsewhere ("Exile ~. Draw a card", "Return ~ to its owner's
 * hand, then discard a card") is still resolving, and does the rest (CR 608.2c). Its place on the stack is
 * kept by an object with every decision made for the spell and no card, of the kind a copy of a spell is
 * (it ceases to exist as the resolution ends), and "~" is the card where it went, if everyone can see it
 * there (CR 400.7j). Nothing is created or cast, so nobody hears of it. False when there is nothing left to
 * do, or when the spell is gone for good (its controller left the game).
 */
function goesOn(run: Run, since: number): boolean {
  const { state, lib, memo, obj, st } = run;
  if (memo.q.length === 0 || st.kind !== 'spell' || !isPlaying(state, obj.controller) || state.stage !== 'playing') return false;
  const left = eventsSince(state, since).find((ev) => ev.e.k === 'zone' && ev.e.old === obj.id)?.e;
  const values = printedValues(state, lib, obj);
  if (left?.k !== 'zone' || left.from !== 'stack' || values === null) return false;
  const id = newId(state, 'o', (x) => state.objects[x] !== undefined);
  const stays: GameObject = { ...clone(obj), id, kind: 'spellCopy', card: null, copyOf: clone(values) };
  stays.stack = { ...(stays.stack as StackData), copy: { def: cardOf(state, obj)?.def ?? st.copy?.def ?? null }, left: true };
  state.objects[id] = stays;
  state.zones.stack.push(id);
  memo.obj = id;
  memo.card = left.new;
  run.obj = stays;
  run.st = stays.stack;
  run.self = ownObject(state, id, run.st, memo.card);
  return true;
}

/** The instructions that say what "it" is by what they find, move or take: with nothing, there is no "it" (Memo none). */
const FINDS: ReadonlySet<string> = new Set(['mill', 'tap', 'untap', 'discard', 'exile', 'sacrifice', 'playerSacrifices', 'destroy', 'returnToHand', 'move', 'chooses', 'search', 'revealUntil', 'dig', 'look']);

/**
 * A number that changes when the game does: every object but the resolving one, the zones, the
 * players (life, counters, mana), day and night, who is the monarch or has the initiative, the effects
 * in force and what waits to happen. Questions and
 * the log are not part of it.
 */
export function fingerprint(state: GameState, self: ObjId): number {
  const text = JSON.stringify([
    Object.entries(state.objects).filter(([id]) => id !== self), { ...state.zones, stack: state.zones.stack.filter((id) => id !== self) },
    state.players, state.effects, state.replacements, state.ruleEffects, state.shields ?? [], state.playerRules ?? [], state.combatRules ?? [], state.delayed, state.pendingTriggers,
    state.turn.combat, state.turn.extraTurns, state.turn.extraPhases ?? [], state.turn.skips ?? [], state.stage,
    state.dayNight, state.monarch, state.initiative, state.redirects ?? [], state.mirrors ?? [],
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
  dayNight: dayNightStep,
  speedUp: speedUpStep,
  venture,
  takeInitiative: takeInitiativeStep,
  _drawn: drawn,
  emblem,
  link,
  draw,
  discard,
  discardOrSacrifice,
  mill,
  scry,
  surveil: scry,
  _scryRest: scryRest,
  gainLife: life,
  loseLife: life,
  lifeToCreatures: (run) => lifeToCreatures(run), setLife,
  keepOnly: (run, step, answers) => keepOnly(run, step, answers),
  damage,
  doubleCounters,
  doubleMana,
  loseMana,
  anotherCounter,
  unlock: (run, step, answers) => unlock(run, step, answers),
  moveCounters,
  takeCounters,
  spreadCounters,
  destroy,
  regenerate,
  exile,
  sacrifice,
  playerSacrifices,
  _sacrificeKinds: sacrificeKinds,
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
  exchangeLife,
  exchangeZones, windUp, edgeCard,
  behold,
  become,
  fight,
  goad,
  shareKeywords,
  revealSwap,
  clash,
  process,
  again,
  exileEach,
  keepOut,
  phaseOut: phaseOutStep, ownerMayCast, wheel, eachNames, unattach: unattachStep,
  search, _searchTogether: searchTogether, _discardTogether: discardTogether, _sacrificeTogether: sacrificeTogether,
  outside,
  shuffle,
  shuffleInto,
  ownerTucks,
  friendOrFoe, side,
  redirect,
  _drew: drew,
  _shuffleLibraries: shuffleLibraries, _gotCounters: gotCounters,
  becomeCopy,
  encore, _encoreToken: encoreToken,
  discover: cascade,
  explore, acted, did, reselect, ringTempts,
  _order: order,
  myriad, _myriadToken: myriadToken, _myriadExile: myriadExile, _tokenAt: tokenAt, _attackWhat: attackWhat, _auraTokens: auraTokens,
  addMana: mana,
  modal, _chosen: chosenModal, _list: ownList,
  choosePlayer, vote, secretly, enterWith,
  chooses: playerChooses,
  may,
  _reflexive: reflexive,
  _pick: pick,
  _whichToken: whichToken,
  _player: bindPlayer,
  eachDoes, _inTurn: inTurn, eachOne, _it: setIt, _loop: loop, _atOnce: atOnce, _as: speakAgain, _carry: carry, _gather: gather, _lives: lives,
  delayed,
  grantRebound, uncounterable, searchTheirs,
  attach: attachStep,
  counter,
  pay,
  dig,
  impulse,
  rule,
  transform, flipOver,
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
  castNow, putRest, recall, aim, piles,
  hideaway, dealOut, handOut,
  replace,
  copySpell,
  changeTarget, newTargets, revealCards,
  mirror, passAround, rollOff, counterPerColor, copySummed, copyEvery, exileUnlike, ownAndLesser, asideToo, backAfterwards, orWalker, flipEach, randomCounter, copyOfTargeted,
  hold, adaptsFresh, doubleX, noteMana, exileUntilAlike, exileUpToTotal, keptForLife, tradeWithYard, takeFromExile,
  keepOnePerColor, xOfExiled, vault, animate, stationCharge, pair, warpExile, transformIfAllBent, returnPaidWith, colorShield, splitCopy, blightToll, collectTops, exiledToGrave, opponentSplits, temptingLands, threeOffers, threeGifts, shareCounters, _setPlayer: setPlayer,
  cascade,
  suspend, castSuspended, gainSuspend, timeTravel, haunt, cipher, turnFace, peek,
  cloak, meld,
};

/** The instructions whose effect may last as long as their source does; "gain control" and goad look for themselves. */
const TIED: ReadonlySet<string> = new Set(['become', 'grant', 'pump', 'shareKeywords', 'rule', 'combatRule', 'replace', 'playerRule']);

function exec(run: Run, step: QStep, answers: Answer[] | null): Out {
  // CR 611.2b: an effect "for as long as ~ remains on the battlefield" does nothing at all when that is over before it
  // begins. What it was about stays "it" for what follows. (A change of control says so itself, effects/control.ts.)
  if (TIED.has(step.op) && 'dur' in step && tiedDur(step.dur) && sourceOver(run, step.dur)) {
    if ('what' in step && step.what) run.memo.them = objectsOf(run, step.what);
    return 'next';
  }
  return (EXECUTORS[step.op] as Executor<QStep['op']>)(run, step, answers);
}

export { MAX_BATTLEFIELD, MAX_TOKENS } from './effects/tokens.js';
export { changeCounters } from './effects/counters.js';
export { attach } from './effects/permanents.js';
export { cantBeCountered } from './effects/counterspells.js';
export { cardIsAutomatic, fullyAutomatic, isAutomatic } from './effects/automatic.js';
export type { ObjectFilter } from './ir.js';
