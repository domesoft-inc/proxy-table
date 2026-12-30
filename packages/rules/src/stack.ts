// Resolving and removing stack objects (CR 405, 608, 701.6).
//
// Stage 1 has no effect executors (they are Stage 4, effects/*.ts), so the only things that
// resolve by themselves are objects with nothing to carry out: permanent spells, and spells and
// abilities whose effect is empty. Everything else becomes the 'resolveByHand' prompt of docs
// section 2.6: the controller does what the text says with fixes, then answers Done.
import type { TargetReq } from './ir.js';
import { cardOf } from './state.js';
import { newId } from './rng.js';
import { castFromHand } from './castRecord.js';
import { handOn } from './effects/context.js';
import { grantCast } from './castWays.js';
import { getDef, isAdventure, isRoom } from './library.js';
import { apartProblem } from './targetChoice.js';
import { announcedReqs } from './division.js';
import { ask, makePrompt, pushTask, takeAnswer } from './agenda.js';
import { ascendAsResolving } from './blessing.js';
import { modeLists } from './modes.js';
import { endCast, isLegalTarget, effectSteps, isPermanentSpell, targetReqs } from './casting.js';
import { fingerprint, fullyAutomatic, runEffects } from './effects.js';
import { condition, itOf } from './triggers.js';
import { noteResolving } from './turnFacts.js';
import { dataSpan, worksIn } from './ir.js';
import { chars } from './characteristics.js';
import type { StackModule } from './contracts.js';
import { emit } from './events.js';
import type { CardLibrary } from './library.js';
import { givePriority } from './priority.js';
import type { GameObject, GameState, MoveCause, ObjId, TaskOf } from './state.js';
import { findObject, getObject, makeMoveRequest, stackTop } from './state.js';
import * as zones from './zones.js';
import { markGifted, markKicked, markPaidExtra, paidExtra, wasKicked } from './kicker.js';
import { copyBecomesToken } from './copies.js';
import { SUSPEND_TAG, hasteFromSuspend } from './suspend.js';
import { DASH_TAG, WARP_TAG, dashedEnters, warpedEnters } from './dash.js';
import { carryToPermanent } from './spellEffects.js';
import { riotAfterEntering, vanishingCounters } from './keywordEnters.js';
import { putCounters } from './replaceTasks.js';
import { amountPlan, counterEffects } from './replace.js';

export const resolveTop: StackModule['resolveTop'] = (state, lib, t) => {
  // CR 608.2c-m: the instructions are carried out by effects.ts, which keeps its own place.
  if (t.phase === 'effects') return runEffects(state, lib, t);
  // The object is remembered by id: while a prompt waits, a fix may add to or take from the stack.
  const id = t.phase === 'check' ? stackTop(state)?.id : typeof t.memo.obj === 'string' ? t.memo.obj : undefined;
  const obj = id === undefined ? undefined : findObject(state, id);
  const go = (phase: TaskOf<'resolveTop'>['phase']): void => {
    pushTask(state, { ...t, phase, stage: 0, memo: { ...t.memo, obj: id ?? null } });
  };

  if ((t.phase === 'confirm' || t.phase === 'byHand') && t.stage > 0) {
    // A prompt of this task was answered; take the answer even when the object is gone.
    if (t.phase === 'confirm') {
      const apply = takeAnswer(state, 'confirmReading').apply;
      if (obj && obj.zone === 'stack') return go(apply ? 'effects' : 'byHand');
    } else {
      takeAnswer(state, 'resolveByHand');
      if (obj && obj.zone === 'stack') {
        // Done pressed with the game as it was: said in the log (events.ts 'noEffect').
        if (typeof t.memo.mark === 'number' && t.memo.mark === fingerprint(state, obj.id) && !isPermanentSpell(chars(state, lib, obj.id))) emit(state, 'public', { k: 'noEffect', obj: obj.id });
        return go('finish');
      }
    }
  }
  if (!obj || obj.zone !== 'stack' || obj.stack === null) {
    // It left the stack some other way (a fix, its controller leaving): nothing resolves.
    givePriority(state, state.turn.active);
    return;
  }
  const st = obj.stack;

  switch (t.phase) {
    case 'check': {
      // CR 608.2b: with targets, at least one must still be legal.
      if (allTargetsIllegal(state, lib, obj)) {
        removeFromStack(state, lib, obj.id, 'fizzled', 'graveyard');
        givePriority(state, state.turn.active);
        return;
      }
      // CR 603.4: an intervening "if" is checked again; when it is false the ability does nothing.
      if (st.ability?.kind === 'triggered' && st.ability.ifCond
        && condition(state, lib, st.ability.ifCond, { controller: obj.controller, source: st.source, lki: st.sourceLki, it: itOf(state, lib, st.bindings), ...(st.bindings.defender && 'player' in st.bindings.defender ? { defender: st.bindings.defender.player } : {}), ...(st.bindings.player && 'player' in st.bindings.player ? { that: st.bindings.player.player } : {}) }) === false) return go('finish');
      // "..., if ~ is in the command zone or on the battlefield, ..." is read as where the ability
      // works (alsoIn, set by nothing else on a trigger), and it is an intervening "if" too: looked
      // at again here. Its source moved is a new object (CR 400.7), so the source must still be there.
      if (st.ability?.kind === 'triggered' && st.ability.alsoIn !== undefined) {
        const source = st.source === null ? undefined : findObject(state, st.source);
        if (!source || !worksIn(st.ability, source.zone)) return go('finish');
      }
      // A target already gone or illegal now is not affected, even by what reads where it last was (CR 608.2b).
      const lost = lostAsResolving(state, lib, obj);
      if (lost.length > 0) st.lostTargets = lost;
      // "if this is the second time this ability has resolved this turn": counted as it starts to resolve (turnFacts.ts).
      noteResolving(state, st);
      // CR 702.131a: a spell with ascend looks as it resolves.
      ascendAsResolving(state, lib, obj);
      const steps = effectSteps(state, lib, obj);
      // What nobody read is resolved by hand as a whole: a stack item made by hand, an ability
      // without data, text the compiler understood nothing of (docs section 2.6).
      const noAbility = st.kind !== 'spell' && st.ability === null;
      if (st.kind === 'manual' || noAbility || st.confidence === 'none') return go('byHand');
      // The reader hands over a line with unread words as one by-hand step of confidence 'none'
      // (the whole-line rule, docs section 3.1), so nothing of it runs here. A partial reading has
      // every instruction read and its doubt elsewhere: it is shown to its controller first.
      if (st.confidence === 'partial' && !state.settings.trustPartial && fullyAutomatic(steps)) return go('confirm');
      return go('effects');
    }
    case 'confirm': {
      const prompt = makePrompt(state, {
        seat: obj.controller,
        for: obj.id,
        title: 'checking how a card was read',
        body: { k: 'confirmReading', obj: obj.id, explained: st.text },
        default: { k: 'confirmReading', apply: true },
      });
      ask(state, prompt, { ...t, stage: 1 });
      return;
    }
    case 'byHand': {
      const prompt = makePrompt(state, {
        seat: obj.controller,
        for: obj.id,
        title: 'resolving by hand',
        body: { k: 'resolveByHand', obj: obj.id, text: st.text },
        default: { k: 'resolveByHand', done: true },
      });
      ask(state, prompt, { ...t, stage: 1, memo: { ...t.memo, mark: fingerprint(state, obj.id) } });
      return;
    }
    case 'finish':
      leaveStackResolved(state, lib, obj);
      // CR 117.3b: the active player receives priority after a spell or ability resolves.
      givePriority(state, state.turn.active);
      return;
  }
};

/** The places in the list of targets whose targets had to share a type and no longer do (CR 608.2b). */
function unshared(state: GameState, lib: CardLibrary, obj: GameObject, reqs: readonly TargetReq[]): Set<number> {
  const out = new Set<number>();
  const chosen = obj.stack?.targets ?? [];
  if (!reqs.some((r) => r.share)) return out;
  const asked = announcedReqs(state, lib, obj);
  asked.forEach((req, i) => {
    if (!req.share) return;
    const from = req.shareWithPrevious ? i - 1 : i;
    const pair = { ...req, apart: false, groups: [] };
    const problem = apartProblem(from < i ? [{ ...pair, share: undefined }, pair] as TargetReq[] : [pair as TargetReq], chosen.slice(from, i + 1));
    if (problem !== null) for (let k = from; k <= i; k++) out.add(k);
  });
  return out;
}

/** The chosen objects that are not legal targets as the spell or ability begins to resolve. */
function lostAsResolving(state: GameState, lib: CardLibrary, obj: GameObject): ObjId[] {
  const st = obj.stack;
  if (!st) return [];
  const steps = effectSteps(state, lib, obj);
  const reqs = targetReqs(steps, modeLists(steps, st));
  // Targets that had to share a type and no longer do are all illegal (CR 608.2b).
  const apart = unshared(state, lib, obj, reqs);
  return st.targets.flatMap((list, i) => (apart.has(i) ? list.flatMap((t) => ('obj' in t ? [t.obj] : [])) : [])).concat(st.targets.flatMap((list, i) => list.flatMap((t) => ('obj' in t && !apart.has(i) && !isLegalTarget(state, lib, obj, reqs[i] ?? null, t) ? [t.obj] : []))));
}

function allTargetsIllegal(state: GameState, lib: CardLibrary, obj: GameObject): boolean {
  const st = obj.stack;
  if (!st) return false;
  const steps = effectSteps(state, lib, obj);
  const reqs = targetReqs(steps, modeLists(steps, st));
  const apart = unshared(state, lib, obj, reqs);
  let any = false;
  for (let i = 0; i < st.targets.length; i++) {
    for (const target of st.targets[i] ?? []) {
      any = true;
      if (!(apart.has(i) && 'obj' in target) && isLegalTarget(state, lib, obj, reqs[i] ?? null, target)) return false;
    }
  }
  return any;
}

/**
 * What an effect gave the spell, the permanent has from now on (CR 400.7a, spellEffects.ts). Riot
 * given to the spell was not there yet when the permanent entered and its riot was counted
 * (keywordEnters.ts): the choice is asked once for each instance it has now (CR 702.136a-b), by
 * raising the count still waiting to be asked, or by asking for the first time.
 * (A quoted "As this creature enters, choose ..." given to a spell is not read, so no choice is owed here.)
 */
function carryWithRiot(state: GameState, lib: CardLibrary, spell: ObjId, permanent: ObjId): void {
  const time = (): number => vanishingCounters(chars(state, lib, permanent).abilities.map((a) => a.ir));
  const had = time();
  carryToPermanent(state, spell, permanent);
  // Vanishing given to the spell likewise: the permanent entered before it had it, so the time
  // counters it enters with (CR 702.63a) are put on it now, before anything can see it without them.
  // They are part of the one event of entering with counters (CR 614.12, 122.6a, 702.63c): an
  // effect on how many are put applies once to the printed and the given ones together.
  const given = time() - had;
  const asked = state.agenda.find((t) => t.k === 'custom' && t.name === 'replCounters' && t.memo.obj === permanent && t.memo.kind === 'time');
  if (given <= 0) { /* nothing was given */ }
  // Two or more such effects, whose order is being asked about for the printed ones (CR 616.1): the same question settles the sum.
  else if (asked && typeof asked.memo.n === 'number') asked.memo.n += given;
  else if (had <= 0) putCounters(state, lib, permanent, 'time', given);
  else {
    // What the printed ones became as it entered is on it already: only the rest is added.
    const entered = amountPlan(counterEffects(state, lib, chars(state, lib, permanent), 'time'), had, { picks: [], used: 0 }).n;
    putCounters(state, lib, permanent, 'time', had + given, undefined, entered);
  }
  const n = chars(state, lib, permanent).abilities.filter((a) => a.ir.kind === 'keyword' && a.ir.kw === 'riot').length;
  const waiting = state.agenda.find((t) => t.k === 'custom' && t.module === 'zones' && t.name === 'riot' && t.stage === 0 && t.memo.obj === permanent);
  if (waiting === undefined) riotAfterEntering(state, lib, permanent);
  else if (typeof waiting.memo.left === 'number' && waiting.memo.left < n) waiting.memo = { ...waiting.memo, left: n };
}

/** "Whenever the final chapter ability of a Saga you control resolves" hears of it here, while the Saga is still there. */
function noteFinalChapter(state: GameState, lib: CardLibrary, obj: GameObject): void {
  const ability = obj.stack?.ability as { kind: string; when?: { ev: string; chapters?: number[] } } | null | undefined;
  const saga = obj.stack?.source;
  if (ability?.kind !== 'triggered' || ability.when?.ev !== 'chapter' || !saga || !findObject(state, saga)) return;
  const last = Math.max(0, ...chars(state, lib, saga).abilities.flatMap((x) => (x.ir.kind === 'triggered' && x.ir.when.ev === 'chapter' ? x.ir.when.chapters ?? [] : [])));
  if (last > 0 && ability.when.chapters?.includes(last)) emit(state, 'public', { k: 'chapterResolved', saga });
}

/** The last part of resolving (CR 608.2n, 608.3): where the object goes. */
function leaveStackResolved(state: GameState, lib: CardLibrary, obj: GameObject): void {
  const id = obj.id;
  const there = new Set(state.zones.battlefield);
  // CR 707.10: a copy of a spell has the choices made for it, the dash cost paid among them (copySpellOnStack keeps the way).
  const dashedCopy = obj.kind === 'spellCopy' && obj.stack?.way?.tag === DASH_TAG;
  const warpedCopy = obj.kind === 'spellCopy' && obj.stack?.way?.tag === WARP_TAG;
  if (copyBecomesToken(state, lib, obj)) {
    // CR 707.10f, 608.3f: a copy of a permanent spell became a token (copies.ts).
    // CR 400.7a: what an effect gave the copy, the token it became keeps (spellEffects.ts).
    const token = state.zones.battlefield.find((x) => !there.has(x));
    if (token !== undefined) carryWithRiot(state, lib, id, token);
    // CR 702.109a: the token is the permanent that spell became: haste, and it leaves at the next end step (dash.ts).
    const made = token !== undefined && dashedCopy ? findObject(state, token) : undefined;
    if (made) dashedEnters(state, made);
    const warping = token !== undefined && warpedCopy ? findObject(state, token) : undefined;
    if (warping) warpedEnters(state, warping);
  } else if (obj.kind === 'ability') {
    noteFinalChapter(state, lib, obj);
    // CR 608.2n: an ability is removed from the stack and ceases to exist (zones deletes it whatever the zone named).
    zones.moveObject(state, lib, makeMoveRequest(id, 'graveyard', 'resolve'));
  } else if (isPermanentSpell(chars(state, lib, id))) {
    // CR 608.3: a permanent spell enters the battlefield under its controller's control;
    // CR 608.3b, 303.4f: an Aura enters attached to its target.
    const d = chars(state, lib, id);
    const target = d.subtypes.includes('Aura') ? obj.stack?.targets[0]?.[0] ?? null : null;
    const face = obj.face;
    const kicked = wasKicked(obj);
    const paid = paidExtra(obj);
    const times = obj.stack?.times ?? 0;
    const escaped = obj.stack?.way?.tag === 'escape';
    const suspended = obj.stack?.way?.tag === SUSPEND_TAG && d.types.includes('creature');
    const dashed = obj.stack?.way?.tag === DASH_TAG;
    const warped = obj.stack?.way?.tag === WARP_TAG;
    const giftTo = obj.stack?.giftTo ?? null;
    const caster = obj.controller;
    const text = d.name + ': the promised gift';
    const moved = zones.moveObject(state, lib, makeMoveRequest(id, 'battlefield', 'resolve', { controller: obj.controller, attachTo: target }));
    const now = moved.k === 'moved' && moved.obj !== null ? findObject(state, moved.obj) : undefined;
    // CR 712.10: it enters with the face up that was up on the stack.
    if (now && face === 'back') now.face = face;
    // CR 702.33e: the permanent's own abilities may ask whether it was kicked.
    if (now && kicked) markKicked(now);
    if (now && paid) markPaidExtra(now);
    // CR 702.174: likewise whether the gift was promised.
    if (now && giftTo !== null) markGifted(now);
    // CR 702.157a: the permanent's squad ability asks how often its cost was paid.
    if (now && times > 0) now.paidTimes = times;
    // CR 702.138c: a permanent "escaped" if the spell it was had been cast for its escape cost.
    if (now && escaped && !(now.designations ?? []).includes('escaped')) now.designations = [...(now.designations ?? []), 'escaped'];
    // CR 702.62a: a creature cast by suspend's last ability has haste (suspend.ts).
    // CR 400.7a: what an effect gave the spell, the permanent keeps (spellEffects.ts).
    if (now) carryWithRiot(state, lib, id, now.id);
    if (now && suspended) hasteFromSuspend(state, now);
    // CR 702.109a: cast for its dash cost, it has haste and goes back to its owner's hand at the next end step (dash.ts).
    if (now && dashed) dashedEnters(state, now);
    if (now && warped) warpedEnters(state, now);
    // CR 709.5e: it enters with the door of the half that was cast unlocked, which unlocks that door.
    const roomCard = now ? cardOf(state, now) : undefined;
    if (now && roomCard && isRoom(getDef(lib, roomCard.def))) {
      const door = face === 'back' ? 1 : 0;
      now.face = 'front';
      now.unlocked = [door];
      emit(state, 'public', { k: 'unlocked', obj: now.id, door });
    }
    if (now && now.attachedTo) emit(state, 'public', { k: 'attach', obj: now.id, to: { ...now.attachedTo } });
    // CR 702.174b: for a permanent, the gift is given by an ability that triggers as it enters.
    if (now && giftTo !== null) {
      const made = zones.createStackAbility(state, lib, {
        kind: 'triggered', controller: caster, source: now.id, abilityIndex: null, text, confidence: 'understood', bindings: {}, sourceLki: null,
        ability: { kind: 'triggered', conf: 'understood', span: dataSpan(text), when: { ev: 'step' }, optional: false, effect: { steps: [{ op: 'draw', who: 'giftee', n: 1 }] } },
      });
      const onStack = findObject(state, made)?.stack;
      if (onStack) onStack.giftTo = giftTo;
      emit(state, 'public', { k: 'trigger', obj: made, controller: caster });
    }
  } else {
    // CR 608.2n: an instant or sorcery is put into its owner's graveyard; CR 702.34a: one cast
    // with flashback is exiled instead.
    // CR 702.27a: a spell whose buyback was paid goes back to hand as it resolves.
    const bought = wasKicked(obj) && chars(state, lib, obj.id).keywords.includes('buyback');
    // CR 715.3d: a resolved Adventure is exiled, and its caster may cast the creature from there.
    const card = obj.kind === 'card' && obj.face === 'back' && obj.card !== null ? state.cards[obj.card] : undefined;
    const adventure = card !== undefined && isAdventure(getDef(lib, card.def));
    if (obj.stack?.rebound && obj.kind === 'card' && castFromHand(state, id)) {
      // CR 702.88a: exiled instead, and castable once at its controller's next upkeep.
      const out = zones.moveObject(state, lib, makeMoveRequest(id, 'exile', 'resolve'));
      if (out.k === 'moved' && out.obj !== null) {
        const bindings: NonNullable<GameObject['stack']>['bindings'] = {};
        handOn(bindings, [out.obj]);
        state.delayed.push({ id: newId(state, 'd', (x) => state.delayed.some((d) => d.id === x)), created: state.eventSeq, controller: obj.controller, source: null, when: { ev: 'step', step: 'upkeep', whose: 'your' },
          effect: { steps: [{ op: 'castNow', what: { t: 'it' }, free: true, optional: true }] }, bindings, once: true, duration: 'permanent', confidence: 'understood', text: 'rebound' });
      }
      emit(state, 'public', { k: 'resolve', obj: id });
      return;
    }
    const moved = zones.moveObject(state, lib, makeMoveRequest(id, adventure || flashedBack(state, lib, obj) ? 'exile' : bought ? 'hand' : 'graveyard', 'resolve'));
    if (adventure && moved.k === 'moved' && moved.obj !== null) grantCast(state, [moved.obj], obj.controller, 'permanent');
  }
  emit(state, 'public', { k: 'resolve', obj: id });
}

export const removeFromStack: StackModule['removeFromStack'] = (state, lib, id, how, to) => {
  const obj = getObject(state, id);
  if (obj.zone !== 'stack') throw new Error('removeFromStack: ' + id + ' is in ' + obj.zone + ', not on the stack');
  forget(state, id);
  // CR 701.6a: a countered spell is put into its owner's graveyard; CR 608.2b the same for one
  // with no legal target. An ability just ceases to exist (zones sees to that).
  const cause: MoveCause = how === 'countered' ? 'countered' : how === 'fix' ? 'fix' : 'effect';
  // CR 702.34a: a spell cast with flashback is exiled when it would leave the stack for anywhere.
  zones.moveObject(state, lib, makeMoveRequest(id, how !== 'fix' && flashedBack(state, lib, obj) ? 'exile' : to, cause));
  if (how !== 'fix') emit(state, 'public', { k: how, obj: id });
};

/** CR 702.34a: the spell was cast from a graveyard by its flashback ability. */
function flashedBack(state: GameState, lib: CardLibrary, obj: GameObject): boolean {
  if (obj.kind !== 'card' || obj.stack?.kind !== 'spell') return false;
  // The way it was cast says (castWays.ts): a card with flashback cast from a graveyard some other way is not exiled.
  if (obj.stack.way !== undefined) return obj.stack.way.tag === 'flashback';
  return obj.stack.castFrom === 'graveyard' && chars(state, lib, obj.id).keywords.includes('flashback');
}

/** Drops the work still queued for a stack object that is being taken away while it is cast. */
function forget(state: GameState, id: ObjId): void {
  if (state.casting?.obj === id) endCast(state, 'abandoned');
}
