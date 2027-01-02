// Changing a permanent where it is: tap, untap, pump, grant, gain control, goad, rule changes,
// transform, attach (CR 613, 701.3, 701.15, 701.27).
import { noteLinks } from '../linked.js';
import { makePrompt } from '../agenda.js';
import { isSpellOnStack } from '../spellEffects.js';
import { allChars, chars, controllerOf } from '../characteristics.js';
import { laterDuration } from '../later.js';
import { chosenFor, landsNamed, ofChosenLand } from '../chosen.js';
import { copiableValuesOf } from '../copyValues.js';
import { clone } from '../clone.js';
import { removeFromCombat } from '../combat.js';
import { emit } from '../events.js';
import type { AbilityIR, Ref, Duration, KeywordId, ObjectFilter } from '../ir.js';
import { YARD_WAYS, keywordsOfKind } from '../ir.js';
import { KEYWORDS } from '../keywords.js';
import type { CardLibrary } from '../library.js';
import { getDef, hasBack } from '../library.js';
import { matchesObjectFilter } from '../layers.js';
import { holdPhased, holdPhasedFor, phaseOut } from '../phasing.js';
import { controlForbidden, heldOn, objectCant } from '../playerRules.js';
import { canUnattach, unattach } from '../unattach.js';
import type { Answer } from '../prompts.js';
import { newId } from '../rng.js';
import { protectedFrom } from '../rules.js';
import { attachesOnly, mayEnchant } from '../sba.js';
import type { EffectDuration, GameState, ObjId, RuleEffect, Seat } from '../state.js';
import { findObject, getObject, hasType, MADE_AT, stamp, tally, untapOrUnstun } from '../state.js';
import * as zones from '../zones.js';
import type { Out, Run, StepOf } from './context.js';
import { MANUAL, addEffect, addRule, askFor, chosenOf, durationOf, filterEnv, handedOn, objectsOf, playersMeant, playersOfRef, quantity, spokenOf, tiedDur } from './context.js';
import { auraMayGoOnPlayer } from './aside.js';
import { began, noteHere } from './results.js';
import { boundToDay, showOtherFace } from '../dayNight.js';

export function tapOrUntap(run: Run, step: StepOf<'tap' | 'untap'>, answers: Answer[] | null): Out {
  const { state, memo } = run;
  const ids = [...new Set(objectsOf(run, step.what))];   // one permanent chosen for two targets is untapped once
  // "Tap or untap target permanent": the controller says which as the effect resolves (CR 608.2d).
  if (step.op === 'tap' && step.orUntap && !answers && ids.length > 0) {
    return askFor(run, makePrompt(state, {
      seat: run.you, for: run.obj.id, title: 'choosing to tap or untap',
      body: { k: 'modes', min: 1, max: 1, texts: ['Tap', 'Untap'] }, default: { k: 'modes', modes: [0] },
    }));
  }
  const first = answers?.[0];
  const untap = step.op === 'untap' || (step.orUntap === true && first?.k === 'modes' && first.modes[0] === 1);
  began(run, 'tapped', 'untapped');
  for (const id of ids) {
    const o = getObject(state, id);
    const tapped = !untap;
    if (o.zone !== 'battlefield' || o.status.tapped === tapped || (untap && objectCant(state, run.lib, id, 'becomeUntapped'))) continue;
    // CR 122.1d: a stun counter is removed instead of untapping.
    if (!tapped && !untapOrUnstun(o)) { emit(state, 'public', { k: 'counters', on: { obj: id }, kind: 'stun', delta: -1 }); continue; }
    o.status.tapped = tapped;
    emit(state, 'public', { k: untap ? 'untap' : 'tap', obj: id, by: run.you });
    // What really changed (CR 608.2c): not what was already so, nor a stun counter taken off instead.
    noteHere(run, untap ? 'untapped' : 'tapped', id);
  }
  memo.them = ids;
  return 'next';
}

const COLOR_WORDS: Readonly<Record<string, string>> = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green' };

export function tapByControl(run: Run, step: StepOf<'tapByControl'>): Out {
  const { state } = run;
  began(run, 'tapped', 'untapped');
  // One permanent chosen for two of the targets is still one, and untaps once (CR 122.1d).
  for (const id of new Set(step.each.flatMap((ref) => objectsOf(run, ref)))) {
    const o = getObject(state, id);
    const untap = controllerOf(state, run.lib, o) === run.you;
    if (o.zone !== 'battlefield' || o.status.tapped !== untap || (untap && objectCant(state, run.lib, id, 'becomeUntapped'))) continue;
    if (untap && !untapOrUnstun(o)) { emit(state, 'public', { k: 'counters', on: { obj: id }, kind: 'stun', delta: -1 }); continue; }
    o.status.tapped = !untap;
    emit(state, 'public', { k: untap ? 'untap' : 'tap', obj: id, by: run.you });
    noteHere(run, untap ? 'untapped' : 'tapped', id);
  }
  return 'next';
}

export function pump(run: Run, step: StepOf<'pump'>): Out {
  const { state, memo } = run;
  // "Each attacking creature gets +1/+0 for each nonbasic land defending player controls": of whom each of them attacks (CR 508.5a, 802.2a).
  if (step.what.t === 'each' && step.what.filter.attacking && !run.st.bindings.defender && JSON.stringify([step.p, step.t]).includes('"defendingPlayer"')) {
    const them = objectsOf(run, step.what);
    for (const a of (state.turn.combat?.attackers ?? []).filter((x) => them.includes(x.id))) {
      run.st.bindings.defender = { player: a.defender };
      const [power, toughness] = [quantity(run, step.p), quantity(run, step.t)];
      delete run.st.bindings.defender;
      if (power === null || toughness === null) return MANUAL('Change the power and toughness (the engine could not work out the amount).');
      addEffect(run, '7c', [a.id], { k: 'addPT', power, toughness }, step.dur);
    }
    memo.them = them;
    return 'next';
  }
  const p = quantity(run, step.p);
  const t = quantity(run, step.t);
  if (p === null || t === null) return MANUAL('Change the power and toughness (the engine could not work out the amount).');
  const ids = objectsOf(run, step.what).filter((id) => getObject(state, id).zone === 'battlefield');
  if (step.double) {
    // CR 701.10b: each gets as much as it has now; what one of them gets does not count for another.
    const now = ids.map((id) => chars(state, run.lib, id));
    const often = step.doubleTimes === undefined ? 1 : quantity(run, step.doubleTimes);
    if (often === null) return MANUAL('Change the power and toughness (the engine could not work out how many times).');
    const by = step.triple ? 2 : 2 ** Math.min(Math.max(0, often), 40) - 1;
    for (const d of now) addEffect(run, '7c', [d.id], { k: 'addPT', power: step.double === 'toughness' ? 0 : by * (d.power ?? 0), toughness: step.double === 'power' ? 0 : by * (d.toughness ?? 0) }, step.dur);
    memo.them = ids;
    return 'next';
  }
  // CR 613.4c, 611.2c.
  if (step.perPoison) {
    for (const id of ids) {
      const n = run.state.players[controllerOf(state, run.lib, getObject(state, id))]?.poison ?? 0;
      if (n > 0) addEffect(run, '7c', [id], { k: 'addPT', power: p * n, toughness: t * n }, step.dur);
    }
  } else addEffect(run, '7c', ids, { k: 'addPT', power: p, toughness: t }, step.dur);
  memo.them = ids;
  return 'next';
}

/** "The exiled card", as an ability given by the effect that exiled it says it. */
export const EXILED_HERE = '{"t":"result","of":"exiled"}';

export function grant(run: Run, step: StepOf<'grant'>, answers: Answer[] | null): Out {
  const { state, memo } = run;
  // Permanents; and cards in a graveyard for the keywords that work there ("each creature card in
  // your graveyard gains escape", "gains flashback": CR 702.34a, 702.138a; castWays.ts and spellKeywords.ts read them), or an
  // ability that says it works there ("You may cast this card from your graveyard": CR 113.6b, 601.3b).
  const inYard: readonly KeywordId[] = [...YARD_WAYS, 'unearth', 'encore', 'embalm', 'eternalize', 'dredge'];
  const castFromYard = step.abilities.length > 0 && step.abilities.every((a) => (a.kind === 'keyword' ? inYard.includes(a.kw) : 'zone' in a && a.zone === 'graveyard'));
  // And a permanent spell on the stack: the permanent it becomes keeps what it was given (CR 400.7a; spellEffects.ts).
  const ids = objectsOf(run, step.what).filter((id) => { const zone = getObject(state, id).zone; return zone === 'battlefield' || (castFromYard && zone === 'graveyard') || isSpellOnStack(state, id); });
  let abilities = step.abilities;
  if (step.oneOf && abilities.length > 1) {
    // "Gains your choice of flying, vigilance, or lifelink" (CR 608.2d): chosen now, in front of everyone.
    const names = abilities.map((a) => (a.kind === 'keyword' ? (a.kw === 'protection' && a.filter?.colors?.length === 1 ? 'protection from ' + COLOR_WORDS[a.filter.colors[0] ?? 'W'] : a.kw === 'protection' && a.filter?.colorless ? 'protection from colorless' : a.kw === 'protection' && a.filter?.types?.join() === 'artifact' ? 'protection from artifacts' : KEYWORDS[a.kw].name.toLowerCase()) : a.span.text));
    const chooser = step.chooser && ids[0] !== undefined ? controllerOf(state, run.lib, getObject(state, ids[0])) : run.you;
    if (!answers && ids.length > 0) {
      return askFor(run, makePrompt(state, {
        seat: chooser, for: run.obj.id, title: 'choosing an ability',
        body: { k: 'chooseType', options: names, free: false, text: 'Choose which one it gains.' }, default: { k: 'chooseType', type: names[0] as string },
      }));
    }
    const a = answers?.[0];
    const at = Math.max(0, a && a.k === 'chooseType' ? names.indexOf(a.type) : 0);
    abilities = abilities.slice(at, at + 1);
    if (ids.length > 0) emit(state, 'public', { k: 'choice', seat: chooser, text: names[at] as string });
  }
  // "Choose a color. ... gain protection from the chosen color": it is named outright from now on (CR 611.2c); none chosen, none given.
  if (abilities.some((a) => a.kind === 'keyword' && a.kw === 'protection' && a.filter?.chosenColor)) {
    const { color } = chosenFor(state, run.self, run.st.sourceLki);
    abilities = abilities.flatMap((a) => (a.kind !== 'keyword' || !a.filter?.chosenColor ? [a] : color === undefined ? [] : [{ ...a, filter: { colors: [color] } }]));
  }
  if (abilities.some(ofChosenLand)) abilities = landsNamed(abilities, chosenFor(state, run.self, run.st.sourceLki).types ?? chosenFor(state, run.obj.id).types);
  // "Exile it. ... create a token. It gains "when this token deals combat damage to a player, return the exiled card"": what this effect exiled, linked to the one that gets the ability (CR 607.2a), which knows nothing of this effect.
  abilities = abilities.map((a) => {
    const said = JSON.stringify(a);
    if (!said.includes(EXILED_HERE) || said.includes('"op":"exile"')) return a;
    for (const id of ids) noteLinks(state, id, 'exiled', objectsOf(run, { t: 'result', of: 'exiled' }));
    return JSON.parse(said.replaceAll(EXILED_HERE, '{"t":"linked","key":"exiled"}')) as AbilityIR;
  });
  addEffect(run, '6', ids, { k: 'addAbilities', abilities: clone(abilities) }, step.dur);
  memo.them = ids;
  return 'next';
}

/** "Creatures you control gain flying if a creature you control has flying. The same is true for ...": looked at once, as the instruction begins (CR 608.2c), and each quality of a protection by itself. */
export function shareKeywords(run: Run, step: StepOf<'shareKeywords'>): Out {
  const { state, lib, memo } = run;
  const ids = objectsOf(run, step.what).filter((id) => getObject(state, id).zone === 'battlefield');
  const kinds = new Set(step.kinds.flatMap(keywordsOfKind));
  const found = new Map<string, AbilityIR>();
  // ("If a creature card in your graveyard has flying": read where the filter looks.)
  for (const d of allChars(state, lib, step.among.zone ?? 'battlefield')) {
    if (!matchesObjectFilter(state, step.among, d, run.you, run.self, filterEnv(run))) continue;
    for (const { ir } of d.abilities) {
      if (ir.kind !== 'keyword' || !kinds.has(ir.kw)) continue;
      let filter = ir.filter;
      if (filter?.chosenColor) {
        // "Protection from the chosen color": the colour chosen for the creature that has it, not for the one that gets it.
        const color = chosenFor(state, d.id, null).color;
        const { chosenColor: _c, ...rest } = filter;
        if (color === undefined) continue;
        filter = { ...rest, colors: [color] };
      }
      const given = { ...clone(ir), ...(filter ? { filter } : {}) };
      found.set(JSON.stringify([ir.kw, filter ?? null]), given);
    }
  }
  if (found.size > 0) addEffect(run, '6', ids, { k: 'addAbilities', abilities: [...found.values()] }, step.dur);
  memo.them = ids;
  return 'next';
}

/** "~ phases out" (CR 702.26b): with what is attached, until the untap step of whoever controls it now, or until the source leaves the battlefield. */
export function phaseOutStep(run: Run, step: StepOf<'phaseOut'>): Out {
  const { state } = run;
  const ids = objectsOf(run, step.what);
  if (step.until === 'sourceLeaves') {
    // CR 610.3: nothing happens once the source has left.
    const self = run.self;
    if (self === null || findObject(state, self)?.zone !== 'battlefield') return 'next';
    const gone = phaseOut(state, run.lib, ids);
    holdPhased(state, gone);
    noteLinks(state, self, 'exiled', [], gone.map((id) => ({ id, to: 'battlefield' as const, ...(ids.includes(id) && !step.untapped ? { tapped: true as const } : {}) })));
    run.st.bindings.phasedOut = { n: tally(gone.filter((id) => ids.includes(id)).map((id) => findObject(state, id) ?? {})) };
  } else {
    const gone = phaseOut(state, run.lib, ids);
    if (step.until === 'endOfYourNextTurn') holdPhasedFor(state, gone, run.you);
  }
  run.memo.them = ids;
  return 'next';
}

export function goad(run: Run, step: StepOf<'goad'>): Out {
  const { state, memo } = run;
  // CR 701.15a-b: until your next turn they attack each combat if able, and attack a player
  // other than you if able (combat.ts reads who goaded them).
  const ids = objectsOf(run, step.what);
  began(run, 'goaded');
  if (step.dur !== 'whileYouControlSource' && step.dur !== 'whileSource') addRule(state, 'mustAttack', ids, run.you, step.dur ?? 'untilYourNextTurn', true);
  else {
    // "For as long as you control ~" (CR 611.2b): over already when that is no longer so (control.ts ends it later).
    // "As long as ~ remains on the battlefield": whoever controls it.
    const source = run.self === null ? undefined : findObject(state, run.self);
    const yours = step.dur === 'whileYouControlSource';
    if (!source || source.zone !== 'battlefield' || (yours && controllerOf(state, run.lib, source) !== run.you)) { memo.them = ids; return 'next'; }
    addRule(state, 'mustAttack', ids, run.you, 'whileSource', true, { source: source.id, ...(yours ? { youControl: true as const } : {}) });
  }
  for (const id of ids) noteHere(run, 'goaded', id);
  memo.them = ids;
  return 'next';
}

/** What a description may say that only the resolving effect knows: such a group is fixed as it resolves. */
const ONLY_NOW: readonly string[] = ['other', 'notRef', 'namedAsSelf', 'nameIsSelf', 'manaValueX', 'manaValueVs', 'powerVs', 'powerIs', 'attached', 'attachedTo', 'inCombatWith', 'linkedTo', 'chosenColor', 'chosenType'];

/**
 * "Creatures without flying can't block this turn", "creatures you control with defender can attack
 * this turn as though they didn't have defender": it changes no characteristic, so it is not fixed on
 * the creatures there are now (CR 611.2c). Detained permanents are named one by one (CR 701.35a) and
 * "during its controller's next untap step" speaks of those there are: neither is for the turn only.
 * "Until your next turn, creatures your opponents control attack each combat if able" is as open.
 * except: whether the caller can leave out single ones ("creatures other than target creature").
 */
export function openGroup(run: Run, what: Extract<Ref, { t: 'each' }>, except = false): { match: ObjectFilter; matchSeat?: Seat; except?: ObjId[] } | null {
  const { notRef, ...plain } = what.filter;
  const left = except && notRef ? objectsOf(run, notRef) : undefined;
  if (Object.keys(left ? plain : what.filter).some((k) => ONLY_NOW.includes(k))) return null;
  const of = what.of === undefined ? undefined : playersOfRef(run, what.of);
  if (of !== undefined && of.length !== 1) return null;
  const seen = spokenOf(run, left ? plain : what.filter);
  if (seen === null) return null;
  const seat = of?.[0] ?? seen.seat;
  return { match: JSON.parse(JSON.stringify(seen.filter)) as ObjectFilter, ...(seat === undefined ? {} : { matchSeat: seat }), ...(left ? { except: left } : {}) };
}

export function rule(run: Run, step: StepOf<'rule'>): Out {
  const { state, memo } = run;
  const ids = objectsOf(run, step.what).filter((id) => getObject(state, id).zone === 'battlefield');
  if (step.nextTurn) {
    for (const id of ids) {
      const seat = controllerOf(state, run.lib, getObject(state, id));
      addRule(state, step.rule, [id], run.you, laterDuration(state, seat, 'untilEndOfYourNextTurn'), undefined, { inTurnOf: seat });
    }
    memo.them = ids;
    return 'next';
  }
  const combat: EffectDuration | null = step.thisCombat ? { untilStep: 'endCombat', turn: state.turn.number } : null;
  const open = step.what.t === 'each' && (step.dur === 'untilEOT' || (step.dur === 'untilYourNextTurn' && step.rule === 'mustAttack')) && step.rule !== 'cantActivate' ? openGroup(run, step.what) : null;
  if (open) {
    state.ruleEffects.push({ id: newId(state, 'r', (id) => state.ruleEffects.some((e) => e.id === id)), rule: step.rule, objs: [], ...open, ...(step.elsewhere ? { elsewhere: true as const } : {}), controller: run.you, duration: combat ?? durationOf(run, step.dur as Duration), createdTurn: state.turn.number });
    memo.them = ids;
    return 'next';
  }
  // "Creatures target opponent controls don't untap during their next untap step": whatever fits as that step comes (CR 611.2c).
  if (step.dur === 'nextUntap' && step.what.t === 'each' && step.what.of) {
    for (const seat of playersOfRef(run, step.what.of)) {
      state.ruleEffects.push({ id: newId(state, 'r', (id) => state.ruleEffects.some((e) => e.id === id)), rule: step.rule, objs: [], match: step.what.filter, matchSeat: seat, untapOf: seat, controller: run.you, duration: 'nextUntap', createdTurn: state.turn.number });
    }
    memo.them = ids;
    return 'next';
  }
  // The source it lasts with (CR 611.2b): control.ts ends it when that has gone.
  const lasts = tiedDur(step.dur);
  const tied = run.self !== null && lasts ? { source: run.self, ...lasts } : undefined;
  // "Next two untap steps": of each thing its own controller's, so each is told apart.
  if (step.dur === 'nextUntap' && (step.steps ?? 1) > 1) {
    for (const id of ids) {
      addRule(state, step.rule, [id], run.you, 'nextUntap');
      (state.ruleEffects[state.ruleEffects.length - 1] as RuleEffect).untapsAfter = (step.steps as number) - 1;
    }
    memo.them = ids;
    return 'next';
  }
  addRule(state, step.rule, ids, run.you, step.dur === 'nextUntap' ? 'nextUntap' : combat ?? durationOf(run, step.dur), undefined, tied);
  memo.them = ids;
  return 'next';
}

export function unattachStep(run: Run, step: StepOf<'unattach'>): Out {
  const { state, lib } = run;
  const hosts = new Set(objectsOf(run, step.from));
  // "Unattach ~": the thing named comes off what it is on (CR 701.3d).
  if (step.itself) {
    const offs = [...hosts].flatMap((id) => { const on = getObject(state, id).attachedTo; return on && 'obj' in on ? [on.obj] : []; });
    for (const id of hosts) {
      if (canUnattach(state, lib, id)) unattach(state, getObject(state, id));
    }
    // "..., then transform it": what was just named, not what the event was about (CR 608.2c).
    run.memo.them = step.thenHost ? offs : [...hosts];
    return 'next';
  }
  for (const id of state.zones.battlefield) {
    const on = getObject(state, id).attachedTo;
    if (on && 'obj' in on && hosts.has(on.obj) && chars(state, lib, id).subtypes.includes('Equipment') && !heldOn(state, lib, getObject(state, id))) {
      getObject(state, id).attachedTo = null;
      emit(state, 'public', { k: 'attach', obj: id, to: null, from: on.obj });
    }
  }
  return 'next';
}

export function transform(run: Run, step: StepOf<'transform'>): Out {
  const { memo } = run;
  const ids = objectsOf(run, step.what);
  for (const id of ids) turnOver(run, id);
  memo.them = ids;
  return 'next';
}

/** CR 710.4: once flipped it stays so. A permanent keeps the status whatever it becomes a copy of (CR 110.5c). */
export function turnUpsideDown(run: Run, id: ObjId): void {
  const { state, lib } = run;
  const o = findObject(state, id);
  if (!o || o.zone !== 'battlefield' || o.status.flipped || !copiableValuesOf(state, lib, o)?.lower) return;
  o.status.flipped = true;
  emit(state, 'public', { k: 'transform', obj: id, flipped: true });
}

export function flipOver(run: Run, step: StepOf<'flipOver'>): Out {
  for (const id of objectsOf(run, step.what)) turnUpsideDown(run, id);
  return 'next';
}

/** "Attach any number of Auras and Equipment you control to target permanent or player": of those that can go there and are not there yet, chosen now (CR 608.2d, 701.3b). */
function attachAny(run: Run, step: StepOf<'attach'>, answers: Answer[] | null): Out {
  const { state, lib } = run;
  const host = objectsOf(run, step.to)[0];
  const seat = host === undefined ? playersMeant(run, step.to)[0] : undefined;
  if (host === undefined && seat === undefined) return 'next';
  const on = (id: ObjId): boolean => { const to = getObject(state, id).attachedTo; return !!to && ('obj' in to ? to.obj === host : to.player === seat); };
  const from = objectsOf(run, step.what).filter((id) => id !== host && !on(id) && (host !== undefined ? mayAttach(state, lib, id, host) : auraMayGoOnPlayer(run, id, chars(state, lib, id).controller, seat as Seat)));
  if (from.length === 0) return 'next';
  if (!answers) {
    return askFor(run, makePrompt(state, {
      seat: run.you, for: run.obj.id, title: 'choosing for an effect',
      body: { k: 'chooseObjects', from, min: 0, max: from.length, text: 'Choose any number to attach to ' + (host !== undefined ? chars(state, lib, host).name : 'that player') + '.' },
      default: { k: 'chooseObjects', objs: from.filter((id) => chars(state, lib, id).subtypes.includes('Equipment')) },
    }));
  }
  for (const id of chosenOf(answers, 0).filter((x) => from.includes(x))) {
    if (host !== undefined) attach(state, lib, id, host);
    else attachToPlayer(state, lib, id, seat as Seat);
  }
  return 'next';
}

export function attachStep(run: Run, step: StepOf<'attach'>, answers: Answer[] | null): Out {
  const { state, lib, memo } = run;
  if (step.any) return attachAny(run, step, answers);
  if (memo.nobody && step.to.t === 'player') return 'next';
  // "Attach any number of target Equipment you control to target creature you control", "attach all Equipment on the battlefield to it": every one of them.
  if (step.pick === undefined && (step.what.t === 'each' || (step.what.t === 'target' && step.what.req.max > 1))) {
    const to = objectsOf(run, step.to)[0];
    for (const id of to === undefined ? [] : objectsOf(run, step.what)) attach(state, lib, id, to as ObjId);
    return 'next';
  }
  let what = objectsOf(run, step.what)[0];
  // "Return target Equipment card to the battlefield, then attach it to that token": the token the ability was handed, no longer what "it" is.
  let to = step.what.t === 'it' && step.to.t === 'it' ? handedOn(run.st.bindings).find((id) => id !== what && findObject(state, id)?.zone === 'battlefield') : objectsOf(run, step.to)[0];
  // "an Equipment you control", "to a creature you control": chosen as this is carried out, not targeted (CR 608.2d, 701.3).
  const open = step.pick === undefined ? null : step[step.pick];
  if (open) {
    const other = open === step.what ? to : what;
    const now = step.elsewhere && what !== undefined ? state.objects[what]?.attachedTo : null;
    const from = objectsOf(run, open).filter((id) => id !== other && !(now && 'obj' in now && now.obj === id) && (other === undefined || (open === step.what ? mayAttach(state, lib, id, other) : mayAttach(state, lib, other, id))));
    if (other !== undefined && !answers && from.length > 1) {
      return askFor(run, makePrompt(state, {
        seat: run.you, for: run.obj.id, title: 'choosing for an effect',
        body: { k: 'chooseObjects', from, min: 1, max: 1, text: 'Choose what ' + (open === step.what ? 'is attached to ' : '') + chars(state, lib, other).name + (open === step.what ? '.' : ' is attached to.') },
        default: { k: 'chooseObjects', objs: from.slice(0, 1) },
      }));
    }
    const chosen = chosenOf(answers, 0).find((id) => from.includes(id)) ?? from[0];
    if (open === step.what) what = chosen; else to = chosen;
  }
  // "Attach it to target creature you control. That creature gains shroud": the creature is what was spoken of last, also when nothing could be attached to it (CR 608.2c).
  if (step.to.t === 'target' && (step.what.t === 'it' || step.what.t === 'self')) memo.them = objectsOf(run, step.to);
  // "Attach ~ to target opponent": an Aura that enchants players (CR 303.4k, 701.3).
  const seat = to === undefined ? playersMeant(run, step.to)[0] : undefined;
  if (what !== undefined && seat !== undefined && auraMayGoOnPlayer(run, what, chars(state, lib, what).controller, seat)) attachToPlayer(state, lib, what, seat);
  if (what === undefined || to === undefined || what === to) return 'next';
  attach(state, lib, what, to, step.asCreature === true);
  if (step.thenWhat) memo.them = [what];
  return 'next';
}

/** An Aura that enchants players moves to that player (CR 303.4, 701.3), with a new timestamp (CR 613.7e). */
function attachToPlayer(state: GameState, lib: CardLibrary, id: ObjId, seat: Seat): void {
  const obj = getObject(state, id);
  if (heldOn(state, lib, obj)) return;
  const from = obj.attachedTo && 'obj' in obj.attachedTo ? obj.attachedTo.obj : undefined;
  obj.attachedTo = { player: seat };
  obj.timestamp = stamp(state);
  emit(state, 'public', { k: 'attach', obj: id, to: { player: seat }, ...(from !== undefined ? { from } : {}) });
}

/** CR 701.27: turns a two-faced permanent over, unless only day and night can (CR 702.145b). */
export function turnOver(run: Run, id: ObjId): void {
  // An ability of the permanent itself does nothing to one that has transformed since the ability was put on the stack, or since the delayed trigger was made (CR 701.27f).
  const made = run.obj.stack?.bindings[MADE_AT];
  const turned = findObject(run.state, id)?.turnedAt;
  if (turned !== undefined && run.obj.kind === 'ability' && run.obj.stack?.source === id && turned >= (made && 'n' in made ? made.n : run.obj.timestamp)) return;
  if (!objectCant(run.state, run.lib, id, 'transform') && !boundToDay(run.state, run.lib, id)) showOtherFace(run.state, run.lib, id);
}

/** Whether the rules let this Aura, Equipment or Fortification go on that permanent: protection (CR 702.16c-d), an Equipment on a noncreature (CR 301.5c), what an Aura enchants (CR 303.4j). */
function mayAttach(state: GameState, lib: CardLibrary, what: ObjId, to: ObjId, asCreature = false): boolean {
  const d = chars(state, lib, what);
  const h = chars(state, lib, to);
  if (protectedFrom(state, h, d)) return false;
  if (d.subtypes.includes('Equipment') && !hasType(h, 'creature') && !asCreature) return false;
  return attachesOnly(state, lib, d, h) && (!d.subtypes.includes('Aura') || mayEnchant(state, lib, d, h));
}

/**
 * Attaches an Aura, Equipment or Fortification to a permanent (CR 701.3). Nothing happens when
 * the rules forbid it (mayAttach).
 * The attachment gets a new timestamp (CR 613.7e).
 */
export function attach(state: GameState, lib: CardLibrary, what: ObjId, to: ObjId, asCreature = false): boolean {
  const obj = findObject(state, what);
  const host = findObject(state, to);
  if (!obj || !host || obj.zone !== 'battlefield' || host.zone !== 'battlefield' || what === to) return false;
  if (!mayAttach(state, lib, what, to, asCreature)) return false;
  if (obj.attachedTo && 'obj' in obj.attachedTo && obj.attachedTo.obj === to) return true;   // CR 701.3b
  // Moving it would unattach it from where it is (CR 701.3d), which a rule may say can't happen (CR 101.2).
  if (heldOn(state, lib, obj)) return false;
  const from = obj.attachedTo && 'obj' in obj.attachedTo ? obj.attachedTo.obj : undefined;
  obj.attachedTo = { obj: to };
  obj.timestamp = stamp(state);
  emit(state, 'public', { k: 'attach', obj: what, to: { obj: to }, ...(from !== undefined ? { from } : {}) });
  return true;
}
