// Resolving and removing stack objects (CR 405, 608, 701.6).
//
// Stage 1 has no effect executors (they are Stage 4, effects/*.ts), so the only things that
// resolve by themselves are objects with nothing to carry out: permanent spells, and spells and
// abilities whose effect is empty. Everything else becomes the 'resolveByHand' prompt of docs
// section 2.6: the controller does what the text says with fixes, then answers Done.
import type { TargetReq } from './ir.js';
import { apartProblem } from './targetChoice.js';
import { TIMES_PAID } from './copyKeywords.js';
import { announcedReqs } from './division.js';
import { ask, makePrompt, pushTask, takeAnswer } from './agenda.js';
import { ascendAsResolving } from './blessing.js';
import { modeLists } from './modes.js';
import { endCast, isLegalTarget, effectSteps, isPermanentSpell, targetReqs } from './casting.js';
import { fingerprint, fullyAutomatic, runEffects } from './effects.js';
import { matchesObjectFilter } from './layers.js';
import { condition, itOf, playerOfEvent, stillAttacking } from './triggers.js';
import { noteResolving } from './turnFacts.js';
import { dataSpan, keywordAbility, worksIn } from './ir.js';
import { clone } from './clone.js';
import { dropAtOnce } from './manaRider.js';
import { chars } from './characteristics.js';
import type { StackModule } from './contracts.js';
import { emit } from './events.js';
import { noteLinks } from './linked.js';
import type { CardLibrary } from './library.js';
import { getDef, isRoom, printedValues } from './library.js';
import { flashedBack, grantCast } from './castWays.js';
import { givePriority } from './priority.js';
import type { GameObject, GameState, MoveCause, ObjId, Seat, Target, TaskOf } from './state.js';
import { creatureTypesOf, everyCreatureType } from './creatureTypes.js';
import { putAttacking } from './effects/attackWhat.js';
import { lastSeen } from './effects/context.js';
import { cardOf, findObject, getObject, howMany, makeMoveRequest, stackTop, stamp } from './state.js';
import { newId } from './rng.js';
import * as zones from './zones.js';
import { giftOf, markGifted, markKicked, markPaidExtra, paidExtra, wasKicked } from './kicker.js';
import { copyBecomesToken } from './copies.js';
import { faceDownMark } from './faceDown.js';
import { peel } from './piles.js';
import { SUSPEND_TAG, gainsFrom, alsoOfKind, hasteFromSuspend, hasteThisTurn } from './suspend.js';
import { BESTOWED, isBestowed } from './bestow.js';
import { askOver, isMutating, mergeSpell, mutatesWith } from './mutate.js';
import { EVOKE_TAG, IMPENDING_TAG } from './keywordAbilities.js';
import { SNEAK_TAG, WARP_TAG, lateEnters, dashedEnters, hastyWay, warpedEnters } from './dash.js';
import { castMarks, controlledMarks, paidMarks } from './foretell.js';
import { carryToPermanent } from './spellEffects.js';
import { riotAfterEntering, vanishingCounters } from './keywordEnters.js';
import { putCounters } from './replaceTasks.js';
import { amountPlan, counterEffects, orderPrompt } from './replace.js';
import { isPrototyped } from './prototype.js';

/** The counters a permanent spell's own rules and the permission it was cast by put on it as it enters (CR 614.1c). */
function startingWith(st: NonNullable<GameObject['stack']>): Record<string, number> {
  const out: Record<string, number> = { ...(st.enterWith ?? {}) };
  const more = st.way?.enterWith;
  if (more) out[more.kind] = (out[more.kind] ?? 0) + more.n;
  return out;
}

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
  // Rebound and buyback both say where the spell goes: its controller has said which applies (CR 616.1).
  // CR 702.140c: a mutating spell merges instead of entering, on top or underneath. (At stage 0 the question was dropped to be asked again, agenda.ts.)
  const over = t.phase === 'finish' && t.stage > 0 && t.memo.merging === true ? takeAnswer(state, 'yesNo').yes : null;
  const host = t.phase === 'finish' && obj ? mutatesWith(state, obj) : null;
  if (host && obj) {
    if (over === null) { askOver(state, lib, obj, host, { ...t, stage: 1, memo: { ...t.memo, merging: true } }); return; }
    emit(state, 'public', { k: 'resolve', obj: obj.id });
    mergeSpell(state, lib, obj, host, over);
    givePriority(state, state.turn.active);
    return;
  }
  const applied = t.phase === 'finish' && t.stage > 0 && over === null ? takeAnswer(state, 'replacement').choice : null;
  if (!obj || obj.zone !== 'stack' || obj.stack === null) {
    // It left the stack some other way (a fix, its controller leaving): nothing resolves.
    givePriority(state, state.turn.active);
    return;
  }
  const st = obj.stack;

  switch (t.phase) {
    case 'check': {
      // One of a pile at a time; what is done by hand is done for all of them at once.
      if (howMany(obj) > 1 ? st.confidence !== 'none' && !JSON.stringify(st.ability).includes('"op":"manual"') : state.piles) peel(state, obj.id);
      // CR 608.2b: with targets, at least one must still be legal.
      if (isBestowed(obj) && allTargetsIllegal(state, lib, obj)) {
        // CR 702.103e, 608.3b: a bestowed Aura spell with an illegal target goes on as the creature spell its card is.
        delete st.way?.tag;
        st.targets = [];
      } else if (isMutating(obj) && allTargetsIllegal(state, lib, obj)) {
        // CR 702.140b: a mutating creature spell with an illegal target goes on as an ordinary creature spell.
        delete st.way?.tag;
        st.targets = [];
      } else if (allTargetsIllegal(state, lib, obj)) {
        removeFromStack(state, lib, obj.id, 'fizzled', 'graveyard');
        givePriority(state, state.turn.active);
        return;
      }
      // CR 603.4: an intervening "if" is checked again; when it is false the ability does nothing.
      const it = st.ability?.kind === 'triggered' && st.ability.ifCond ? itOf(state, lib, st.bindings) : undefined;
      const about = playerOfEvent(st.bindings, it);
      if (st.ability?.kind === 'triggered' && st.ability.ifCond
        && condition(state, lib, st.ability.ifCond, { controller: obj.controller, source: st.source, lki: st.sourceLki, it, ...(typeof st.x === 'number' ? { x: st.x } : st.ability.when.ev === 'enters' ? { x: 0 } : {}), ...(about === undefined ? {} : { player: about, that: about }), ...(st.bindings.defender && 'player' in st.bindings.defender ? { defender: st.bindings.defender.player } : {}), ...(st.bindings.castMana && 'n' in st.bindings.castMana ? { mana: st.bindings.castMana.n } : {}), ...(st.bindings[TIMES_PAID] && 'n' in st.bindings[TIMES_PAID] ? { paid: st.bindings[TIMES_PAID].n } : {}) }) === false) return go('finish');
      if (st.ability?.kind === 'triggered' && !stillAttacking(state, lib, st.ability.when, st.bindings, obj.controller)) return go('finish');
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
      const out = playersLost(state, lib, obj);
      if (out.length > 0) st.lostPlayers = out;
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
        body: { k: 'resolveByHand', obj: obj.id, text: st.text + (howMany(obj) > 1 ? ' (This triggered ' + howMany(obj) + ' times: do it for all of them.)' : '') },
        default: { k: 'resolveByHand', done: true },
      });
      ask(state, prompt, { ...t, stage: 1, memo: { ...t.memo, mark: fingerprint(state, obj.id) } });
      return;
    }
    case 'finish':
      if (st.atOnce) {
        // CR 605.3b, 605.3c: a mana ability is over, and whoever activated it goes on as before.
        const seat = obj.controller;
        const part = st.atOnce === 'part';
        dropAtOnce(state, obj.id);
        if (part) return;
        givePriority(state, seat);
        return;
      }
      if (applied === null && st.buybackAt !== undefined && rebounds(state, lib, obj) && !flashedBack(state, lib, obj) && !exiledInstead(obj)) {
        ask(state, orderPrompt(state, { seat: obj.controller, options: ['Buyback: return it to its owner\'s hand', 'Rebound: exile it, to cast it again at the next upkeep'] }, obj.id), { ...t, stage: 1 });
        return;
      }
      leaveStackResolved(state, lib, obj, applied === 0);
      // CR 117.3b: the active player receives priority after a spell or ability resolves.
      givePriority(state, state.turn.active);
      return;
  }
};

/** The types of the targets that must share one, with those of one that has left as it last was there (CR 608.2h). */
function withTheGone(state: GameState, req: TargetReq, chosen: readonly Target[]): Record<string, string[]> {
  const kinds: Record<string, string[]> = { ...req.kinds };
  for (const t of chosen) {
    const was = 'obj' in t && kinds[t.obj] === undefined && findObject(state, t.obj) === undefined ? lastSeen(state, t.obj) : null;
    if (!was) continue;
    const its = req.share === 'controller' ? ['P' + was.controller] : req.share !== 'creatureType' ? [...was.types] : creatureTypesOf(was);
    // What has every creature type has these too ('*': division.ts).
    const every = req.share === 'creatureType' && everyCreatureType(was);
    if (req.share === 'creatureType') for (const [id, list] of Object.entries(kinds)) if (list.includes('*')) kinds[id] = [...new Set([...list, ...its])];
    kinds[was.id] = every ? [...new Set([...its, ...Object.values(kinds).flat(), '*'])] : its;
  }
  return kinds;
}

/** The places in the list of targets whose targets had to share a type and no longer do (CR 608.2b). */
function unshared(state: GameState, lib: CardLibrary, obj: GameObject, reqs: readonly TargetReq[]): Set<number> {
  const out = new Set<number>();
  const chosen = obj.stack?.targets ?? [];
  if (!reqs.some((r) => r.share)) return out;
  const asked = announcedReqs(state, lib, obj);
  asked.forEach((req, i) => {
    // (Whose card one is never changes, so that is not asked again.)
    if (!req.share || req.share === 'owner') return;
    const from = req.shareWithPrevious ? i - 1 : i;
    const pair = { ...req, kinds: withTheGone(state, req, chosen.slice(from, i + 1).flat()), apart: false, groups: [] };
    const problem = apartProblem(from < i ? [{ ...pair, share: undefined }, pair] as TargetReq[] : [pair as TargetReq], chosen.slice(from, i + 1));
    if (problem !== null) for (let k = req.theirs ? i : from; k <= i; k++) out.add(k);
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

/** The players targeted who are no legal targets as it begins to resolve. */
function playersLost(state: GameState, lib: CardLibrary, obj: GameObject): Seat[] {
  const st = obj.stack;
  if (!st || !st.targets.some((list) => list.some((t) => 'player' in t))) return [];
  const steps = effectSteps(state, lib, obj);
  const reqs = targetReqs(steps, modeLists(steps, st));
  return st.targets.flatMap((list, i) => list.flatMap((t) => ('player' in t && !isLegalTarget(state, lib, obj, later(reqs[i]), t) ? [t.player] : [])));
}

/** What a target still has to be as the spell or ability resolves: not what was asked only "as you activate this ability". */
function later(req: TargetReq | undefined): TargetReq | null {
  if (!req?.asAnnounced) return req ?? null;
  const { who: _w, asAnnounced: _a, ...rest } = req;
  return rest;
}

function allTargetsIllegal(state: GameState, lib: CardLibrary, obj: GameObject): boolean {
  const st = obj.stack;
  if (!st) return false;
  const steps = effectSteps(state, lib, obj);
  const reqs = targetReqs(steps, modeLists(steps, st));
  // "This ability still resolves if its target becomes illegal."
  if (JSON.stringify(steps).includes('"still":true')) return false;
  const apart = unshared(state, lib, obj, reqs);
  let any = false;
  for (let i = 0; i < st.targets.length; i++) {
    for (const target of st.targets[i] ?? []) {
      any = true;
      if (!(apart.has(i) && 'obj' in target) && isLegalTarget(state, lib, obj, later(reqs[i]), target)) return false;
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

/** The last part of resolving (CR 608.2n, 608.3): where the object goes. toHand: its controller had buyback apply before rebound (CR 616.1). */
function leaveStackResolved(state: GameState, lib: CardLibrary, obj: GameObject, toHand = false): void {
  const id = obj.id;
  const there = new Set(state.zones.battlefield);
  // CR 707.10: a copy of a spell has the choices made for it, the dash cost paid among them (copySpellOnStack keeps the way).
  const dashedCopy = obj.kind === 'spellCopy' ? hastyWay(obj.stack?.way?.tag) : null;
  const paidFor = obj.stack?.way?.tag === EVOKE_TAG ? 'evoked' : obj.stack?.way?.tag === IMPENDING_TAG ? 'impended' : null;
  // Evoke that another permanent gave the spell as it was cast goes on to what it becomes (CR 702.74a, 400.7a; castWays.ts evokeGiven).
  if (paidFor === 'evoked' && !chars(state, lib, id).abilities.some((a) => a.ir.kind === 'keyword' && a.ir.kw === 'evoke')) {
    state.effects.push({
      id: newId(state, 'e', (x) => state.effects.some((e) => e.id === x)), layer: '6', timestamp: stamp(state), source: null, controller: obj.controller,
      affected: { locked: [id] }, modify: { k: 'addAbilities', abilities: [keywordAbility('evoke', obj.stack?.way?.alt ? { cost: clone(obj.stack.way.alt) } : {})] },
      cda: false, duration: 'permanent', createdTurn: state.turn.number, origin: 'resolved',
    });
  }
  const aura = isBestowed(obj);
  // CR 702.190b: what became of a spell whose sneak cost was paid is tapped and attacks what the creature returned for it was attacking.
  const sneaked = obj.stack?.way?.tag === SNEAK_TAG;
  const attacked = obj.stack?.paid.attacked;
  const warpedCopy = obj.kind === 'spellCopy' && obj.stack?.way?.tag === WARP_TAG;
  if (copyBecomesToken(state, lib, obj)) {
    // CR 707.10f, 608.3f: a copy of a permanent spell became a token (copies.ts).
    // CR 400.7a: what an effect gave the copy, the token it became keeps (spellEffects.ts).
    const token = state.zones.battlefield.find((x) => !there.has(x));
    if (token !== undefined) carryWithRiot(state, lib, id, token);
    // CR 702.109a: the token is the permanent that spell became: haste, and it leaves at the next end step (dash.ts).
    const made = token !== undefined && dashedCopy !== null ? findObject(state, token) : undefined;
    if (made && dashedCopy !== null) dashedEnters(state, made, dashedCopy);
    const paidToken = token !== undefined && paidFor !== null ? findObject(state, token) : undefined;
    if (paidToken && paidFor !== null) paidToken.designations = [...(paidToken.designations ?? []), paidFor];
    // CR 702.103c: the copy of a bestowed Aura spell is one too.
    const auraToken = token !== undefined && aura ? findObject(state, token) : undefined;
    if (auraToken) auraToken.designations = [...(auraToken.designations ?? []), BESTOWED];
    const warping = token !== undefined && warpedCopy ? findObject(state, token) : undefined;
    if (warping) warpedEnters(state, warping);
    const sneaking = token !== undefined && sneaked ? findObject(state, token) : undefined;
    if (sneaking) {
      sneaking.status.tapped = true;
      if (attacked) putAttacking(state, lib, [sneaking.id], attacked);
    }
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
    const down = obj.status.faceDown ? faceDownMark(printedValues(state, lib, obj)?.abilities ?? []) : null;
    const kicked = wasKicked(obj);
    const kickedBy = obj.stack?.kickedBy;
    const paid = paidExtra(obj);
    const times = obj.stack?.times ?? 0;
    const each = obj.stack?.timesEach;
    const x = obj.stack?.x;
    const escaped = obj.stack?.way?.tag === 'escape';
    const suspended = obj.stack?.way?.tag === SUSPEND_TAG && d.types.includes('creature');
    const dashed = hastyWay(obj.stack?.way?.tag);
    const said = JSON.stringify(d.abilities);
    const convoked = obj.stack?.convoked;
    const how = [...castMarks(obj.stack?.castFrom, obj.stack?.foretold, said), ...paidMarks(obj.stack?.way?.tag, said), ...controlledMarks(obj.stack?.asCast)];
    // "If you cast an artifact spell this way": of the others nothing is said.
    const thenOf = obj.stack?.way?.thenOf;
    const then = thenOf === undefined || matchesObjectFilter(state, { ...thenOf, zone: 'stack' }, d, obj.controller, obj.stack?.way?.via ?? null) ? obj.stack?.way?.then : undefined;
    const gains = obj.stack?.way?.gains;
    const kin = obj.stack?.way?.enterWith?.also;
    const warped = obj.stack?.way?.tag === WARP_TAG;
    const late = obj.stack?.castLate === true;
    const giftTo = obj.stack?.giftTo ?? null;
    const caster = obj.controller;
    const exiledFor = obj.stack?.paid.linked;
    const text = d.name + ': the promised gift';
    const abilitiesOfGift = d.abilities.map((a) => a.ir);
    // CR 709.5e: it enters with the door of the half that was cast unlocked, which unlocks that door.
    const roomCard = cardOf(state, obj);
    const door = roomCard && !obj.status.faceDown && isRoom(getDef(lib, roomCard.def)) ? (face === 'back' ? 1 : 0) : null;
    const moved = zones.moveObject(state, lib, makeMoveRequest(id, 'battlefield', 'resolve', { controller: obj.controller, ...(kin ? { effect: alsoOfKind(state, obj.controller, kin) } : {}), ...(door === null ? {} : { door }), attachTo: target, ...(obj.status.faceDown ? { faceDown: true } : {}), ...(isBestowed(obj) ? { bestowed: true as const } : {}), ...(isPrototyped(obj) ? { prototyped: true as const } : {}), ...(then === 'tapped' || sneaked ? { tapped: true } : {}), ...(obj.stack?.enterWith || obj.stack?.way?.enterWith ? { counters: startingWith(obj.stack) } : {}) }));
    const now = moved.k === 'moved' && moved.obj !== null ? findObject(state, moved.obj) : undefined;
    // CR 708.4, 702.37d: a spell cast face down becomes a face-down permanent.
    if (now && down !== null) now.designations = [...(now.designations ?? []), down];
    if (now && convoked !== undefined && said.includes('"t":"convoked"')) now.convokedBy = convoked;
    // CR 712.10: it enters with the face up that was up on the stack.
    if (now && face === 'back' && door === null) now.face = face;
    // CR 702.33e: the permanent's own abilities may ask whether it was kicked.
    if (now && kicked) markKicked(now, kickedBy);
    if (now && paid) markPaidExtra(now);
    // CR 607.2a: what was exiled to cast it is "the exiled card" of the permanent.
    if (now && exiledFor) noteLinks(state, now.id, 'exiled', exiledFor);
    // CR 702.174: likewise whether the gift was promised.
    if (now && giftTo !== null) markGifted(now);
    // CR 702.157a: the permanent's squad ability asks how often its cost was paid.
    if (now && times > 0) now.paidTimes = times;
    if (now && each) now.paidEach = each;
    if (now && typeof x === 'number') now.announcedX = x;
    // CR 702.138c: a permanent "escaped" if the spell it was had been cast for its escape cost.
    // CR 702.74a, 702.176a: "if its evoke cost was paid", asked by the abilities evoke and impending stand for (keywordAbilities.ts).
    if (now && paidFor !== null) now.designations = [...(now.designations ?? []), paidFor];
    if (now && escaped && !(now.designations ?? []).includes('escaped')) now.designations = [...(now.designations ?? []), 'escaped'];
    // CR 702.62a: a creature cast by suspend's last ability has haste (suspend.ts).
    // CR 400.7a: what an effect gave the spell, the permanent keeps (spellEffects.ts).
    if (now) carryWithRiot(state, lib, id, now.id);
    if (now && suspended) hasteFromSuspend(state, now);
    // "If you cast a creature spell this way, it gains haste until end of turn" (CR 400.7a, 611.2c).
    if (now && then === 'haste') hasteThisTurn(state, now);
    if (now && gains) gainsFrom(state, now, gains);
    // CR 702.109a: cast for its dash cost, it has haste and goes back to its owner's hand at the next end step (dash.ts).
    if (now && dashed !== null) dashedEnters(state, now, dashed);
    // "If it was cast from exile", "if it was foretold", asked by the permanent's own abilities (CR 607.2, 702.143c).
    if (now && how.length > 0) now.designations = [...(now.designations ?? []), ...how];
    if (now && warped) warpedEnters(state, now);
    if (now && sneaked && attacked) putAttacking(state, lib, [now.id], attacked);
    if (now && late) lateEnters(state, now);
    if (now && door !== null) emit(state, 'public', { k: 'unlocked', obj: now.id, door });
    if (now && now.attachedTo) emit(state, 'public', { k: 'attach', obj: now.id, to: { ...now.attachedTo } });
    // CR 702.174b: for a permanent, the gift is given by an ability that triggers as it enters.
    if (now && giftTo !== null) {
      const made = zones.createStackAbility(state, lib, {
        kind: 'triggered', controller: caster, source: now.id, abilityIndex: null, text, confidence: 'understood', bindings: {}, sourceLki: null,
        ability: { kind: 'triggered', conf: 'understood', span: dataSpan(text), when: { ev: 'step' }, optional: false, effect: { steps: giftOf(abilitiesOfGift).steps } },
      });
      const onStack = findObject(state, made)?.stack;
      if (onStack) onStack.giftTo = giftTo;
      emit(state, 'public', { k: 'trigger', obj: made, controller: caster });
    }
  } else {
    // CR 608.2n: an instant or sorcery is put into its owner's graveyard; CR 702.34a: one cast
    // with flashback is exiled instead; CR 702.88a: so is one with rebound cast from the hand.
    const again = !toHand && rebounds(state, lib, obj);
    const caster = obj.controller;
    if (insetResolved(state, lib, obj)) {
      emit(state, 'public', { k: 'resolve', obj: id });
      return;
    }
    // CR 702.27a: a spell whose buyback was paid goes back to hand as it resolves.
    const bought = obj.stack?.buybackAt !== undefined;
    const lasting = paradigmOf(state, lib, obj);
    const back = obj.kind === 'card' ? obj.stack?.backTo : undefined;
    const to = again || lasting !== null || flashedBack(state, lib, obj) || exiledInstead(obj) ? 'exile' : bought ? 'hand' : back !== undefined ? 'exile' : bottomInstead(obj) ? 'library' : 'graveyard';
    const returns = back !== undefined && !bought && !again && lasting === null && !flashedBack(state, lib, obj) && !exiledInstead(obj);
    const moved = zones.moveObject(state, lib, makeMoveRequest(id, to, 'resolve', to === 'library' ? { pos: 'bottom' } : {}));
    const now = again && moved.k === 'moved' && moved.obj !== null ? findObject(state, moved.obj) : undefined;
    if (now && now.zone === 'exile') reboundLater(state, now, caster);
    const away = returns && moved.k === 'moved' && moved.obj !== null ? findObject(state, moved.obj) : undefined;
    if (away?.zone === 'exile' && back !== undefined) backLater(state, away, back);
    const kept = lasting !== null && moved.k === 'moved' && moved.obj !== null ? findObject(state, moved.obj) : undefined;
    if (kept && lasting !== null) castEachTurn(state, kept, caster, lasting);
    // CR 702.55a: an instant or sorcery with haunt, put into a graveyard as it resolved.
    const buried = moved.k === 'moved' && moved.obj !== null && to === 'graveyard' ? findObject(state, moved.obj) : undefined;
    if (buried?.zone === 'graveyard' && chars(state, lib, buried.id).keywords.includes('haunt')) emit(state, 'public', { k: 'spellBuried', obj: buried.id });
  }
  emit(state, 'public', { k: 'resolve', obj: id });
}

export const removeFromStack: StackModule['removeFromStack'] = (state, lib, id, how, to, more = {}) => {
  const obj = getObject(state, id);
  if (obj.zone !== 'stack') throw new Error('removeFromStack: ' + id + ' is in ' + obj.zone + ', not on the stack');
  forget(state, id);
  // CR 701.6a: a countered spell is put into its owner's graveyard; CR 608.2b the same for one
  // with no legal target. An ability just ceases to exist (zones sees to that).
  const cause: MoveCause = how === 'countered' ? 'countered' : how === 'fix' ? 'fix' : 'effect';
  // CR 702.34a: a spell cast with flashback is exiled when it would leave the stack for anywhere.
  const goes = how !== 'fix' && (flashedBack(state, lib, obj) || (to === 'graveyard' && exiledInstead(obj))) ? 'exile' : how !== 'fix' && to === 'graveyard' && bottomInstead(obj) ? 'library' : to;
  zones.moveObject(state, lib, makeMoveRequest(id, goes, cause, { ...(goes === 'library' && to === 'graveyard' ? { pos: 'bottom' as const } : goes === to ? more : {}), ...(more.by === undefined ? {} : { by: more.by }) }));
  if (how !== 'fix') emit(state, 'public', { k: how, obj: id });
};

/**
 * A card cast as an Adventure is exiled as it resolves, and whoever controlled it may play it from
 * there, only not as an Adventure (CR 716.3d); one cast as an Omen is shuffled into its owner's
 * library (CR 721.3d). A copy of either is no card and just ceases to exist (CR 707.10a).
 */
function insetResolved(state: GameState, lib: CardLibrary, obj: GameObject): boolean {
  const card = obj.kind === 'card' ? cardOf(state, obj) : undefined;
  const two = card && obj.face === 'back' ? getDef(lib, card.def).two : undefined;
  if (two !== 'adventure' && two !== 'omen') return false;
  if (two === 'omen') {
    // Under the move, which may have to ask a commander's owner first (CR 903.9b).
    pushTask(state, { k: 'custom', module: 'zones', name: zones.SHUFFLE, stage: 0, memo: { seat: obj.owner } });
    zones.moveObject(state, lib, makeMoveRequest(obj.id, 'library', 'resolve'));
    return true;
  }
  const moved = zones.moveObject(state, lib, makeMoveRequest(obj.id, 'exile', 'resolve'));
  const now = moved.k === 'moved' && moved.obj !== null ? findObject(state, moved.obj) : undefined;
  if (now?.zone === 'exile') grantCast(state, [now.id], obj.controller, 'permanent', { frontOnly: true });
  return true;
}

/** CR 702.88a: a card with rebound, cast from the hand. A copy was not cast from anywhere (CR 707.10). */
function rebounds(state: GameState, lib: CardLibrary, obj: GameObject): boolean {
  return obj.kind === 'card' && obj.stack?.kind === 'spell' && obj.stack.castFrom === 'hand' && (obj.stack.rebound === true || chars(state, lib, obj.id).keywords.includes('rebound'));
}

/** CR 702.88a, 603.7: the delayed trigger that lets its caster cast the exiled card at their next upkeep. */
function reboundLater(state: GameState, card: GameObject, caster: Seat): void {
  card.revealedTo = 'all';
  state.delayed.push({
    id: newId(state, 'd', (id) => state.delayed.some((d) => d.id === id)), created: state.eventSeq, controller: caster, source: card.id,
    when: { ev: 'step', step: 'upkeep', whose: 'your' }, effect: { steps: [{ op: 'castNow', what: { t: 'it' }, free: true, optional: true }] },
    bindings: { it: { obj: card.id } }, once: true, duration: 'permanent', confidence: 'understood',
    text: 'you may cast it from exile without paying its mana cost (rebound)',
  });
}

/** CR 603.7: at the next end step the card exiled as it resolved is returned to its owner's hand. */
function backLater(state: GameState, card: GameObject, seat: Seat): void {
  card.revealedTo = 'all';
  state.delayed.push({
    id: newId(state, 'd', (id) => state.delayed.some((d) => d.id === id)), created: state.eventSeq, controller: seat, source: card.id,
    when: { ev: 'step', step: 'end', whose: 'each' }, effect: { steps: [{ op: 'returnToHand', what: { t: 'it' } }] },
    bindings: { it: { obj: card.id } }, once: true, duration: 'permanent', confidence: 'understood', text: "return it to its owner's hand",
  });
}

/** The name of a card with paradigm that is resolving, or null. A copy of one leaves it to the card: the same name has one trigger for each player. */
const paradigmOf = (state: GameState, lib: CardLibrary, obj: GameObject): string | null => {
  if (obj.kind !== 'card' || obj.stack?.kind !== 'spell') return null;
  const d = chars(state, lib, obj.id);
  return d.keywords.includes('paradigm') ? d.name : null;
};

/** CR 702.192a, 603.7: from the first time it resolves, a copy of it may be cast at the beginning of each of its caster's precombat main phases. */
function castEachTurn(state: GameState, card: GameObject, caster: Seat, name: string): void {
  if (card.zone === 'exile') card.revealedTo = 'all';
  if (state.delayed.some((d) => d.controller === caster && d.paradigm === name)) return;
  state.delayed.push({
    id: newId(state, 'd', (id) => state.delayed.some((d) => d.id === id)), created: state.eventSeq, controller: caster, source: card.id,
    when: { ev: 'step', step: 'main1', whose: 'your' }, effect: { steps: [{ op: 'castNow', what: { t: 'it' }, free: true, optional: true, copy: true }] },
    bindings: { it: { obj: card.id } }, once: false, duration: 'permanent', confidence: 'understood', paradigm: name,
    text: 'you may cast a copy of ' + name + ' without paying its mana cost (paradigm)',
  });
}

/** CR 614.1a: the effect that let the card be cast says it is exiled where it would go to a graveyard. */
const exiledInstead = (obj: GameObject): boolean => obj.kind === 'card' && obj.stack?.kind === 'spell' && obj.stack.way?.exile === true;

/** The same, for "put it on the bottom of its owner's library instead". */
const bottomInstead = (obj: GameObject): boolean => obj.kind === 'card' && obj.stack?.kind === 'spell' && obj.stack.way?.bottom === true;

/** Drops the work still queued for a stack object that is being taken away while it is cast. */
function forget(state: GameState, id: ObjId): void {
  if (state.casting?.obj === id) endCast(state, 'abandoned');
}
