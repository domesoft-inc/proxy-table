// Changing a permanent where it is: tap, untap, pump, grant, gain control, goad, rule changes,
// transform, attach (CR 613, 701.3, 701.15, 701.27).
import { noteLinks } from '../linked.js';
import { phaseOut } from '../phasing.js';
import { makePrompt } from '../agenda.js';
import { isSpellOnStack } from '../spellEffects.js';
import { chars, controllerOf } from '../characteristics.js';
import { clone } from '../clone.js';
import { removeFromCombat } from '../combat.js';
import { emit } from '../events.js';
import { KEYWORDS } from '../keywords.js';
import type { CardLibrary } from '../library.js';
import { getDef } from '../library.js';
import { controlForbidden, heldOn } from '../playerRules.js';
import type { Answer } from '../prompts.js';
import { protectedFrom } from '../rules.js';
import type { GameState, ObjId } from '../state.js';
import { findObject, getObject, hasType, stamp, untapOrUnstun } from '../state.js';
import * as zones from '../zones.js';
import type { Out, Run, StepOf } from './context.js';
import { MANUAL, addEffect, addRule, askFor, durationOf, objectsOf, playersOfRef, quantity } from './context.js';
import { newId } from '../rng.js';
import { began, noteHere } from './results.js';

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
    if (o.zone !== 'battlefield' || o.status.tapped === tapped) continue;
    // CR 122.1d: a stun counter is removed instead of untapping.
    if (!tapped && !untapOrUnstun(o)) { emit(state, 'public', { k: 'counters', on: { obj: id }, kind: 'stun', delta: -1 }); continue; }
    o.status.tapped = tapped;
    emit(state, 'public', { k: untap ? 'untap' : 'tap', obj: id });
    // What really changed (CR 608.2c): not what was already so, nor a stun counter taken off instead.
    noteHere(run, untap ? 'untapped' : 'tapped', id);
  }
  memo.them = ids;
  return 'next';
}

export function tapByControl(run: Run, step: StepOf<'tapByControl'>): Out {
  const { state } = run;
  began(run, 'tapped', 'untapped');
  for (const ref of step.each) {
    for (const id of objectsOf(run, ref)) {
      const o = getObject(state, id);
      const untap = controllerOf(state, run.lib, o) === run.you;
      if (o.zone !== 'battlefield' || o.status.tapped !== untap) continue;
      if (untap && !untapOrUnstun(o)) { emit(state, 'public', { k: 'counters', on: { obj: id }, kind: 'stun', delta: -1 }); continue; }
      o.status.tapped = !untap;
      emit(state, 'public', { k: untap ? 'untap' : 'tap', obj: id });
      noteHere(run, untap ? 'untapped' : 'tapped', id);
    }
  }
  return 'next';
}

export function pump(run: Run, step: StepOf<'pump'>): Out {
  const { state, memo } = run;
  const p = quantity(run, step.p);
  const t = quantity(run, step.t);
  if (p === null || t === null) return MANUAL('Change the power and toughness (the engine could not work out the amount).');
  const ids = objectsOf(run, step.what).filter((id) => getObject(state, id).zone === 'battlefield');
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

export function grant(run: Run, step: StepOf<'grant'>, answers: Answer[] | null): Out {
  const { state, memo } = run;
  // Permanents; and cards in a graveyard for the keywords that work there ("each creature card in
  // your graveyard gains escape", "gains flashback": CR 702.34a, 702.138a; castWays.ts reads them).
  const castFromYard = step.abilities.length > 0 && step.abilities.every((a) => a.kind === 'keyword' && (a.kw === 'flashback' || a.kw === 'escape'));
  // And a permanent spell on the stack: the permanent it becomes keeps what it was given (CR 400.7a; spellEffects.ts).
  const ids = objectsOf(run, step.what).filter((id) => { const zone = getObject(state, id).zone; return zone === 'battlefield' || (castFromYard && zone === 'graveyard') || isSpellOnStack(state, id); });
  let abilities = step.abilities;
  if (step.oneOf && abilities.length > 1) {
    // "Gains your choice of flying, vigilance, or lifelink" (CR 608.2d): chosen now, in front of everyone.
    const names = abilities.map((a) => (a.kind === 'keyword' ? KEYWORDS[a.kw].name.toLowerCase() + ('filter' in a && a.filter?.colors ? ' from ' + a.filter.colors.map((c) => COLOR_NAMES[c]).join(' and ') : '') : a.span.text));
    if (!answers && ids.length > 0) {
      return askFor(run, makePrompt(state, {
        seat: run.you, for: run.obj.id, title: 'choosing an ability',
        body: { k: 'chooseType', options: names, free: false, text: 'Choose which one it gains.' }, default: { k: 'chooseType', type: names[0] as string },
      }));
    }
    const a = answers?.[0];
    const at = Math.max(0, a && a.k === 'chooseType' ? names.indexOf(a.type) : 0);
    abilities = abilities.slice(at, at + 1);
    if (ids.length > 0) emit(state, 'public', { k: 'choice', seat: run.you, text: names[at] as string });
  }
  addEffect(run, '6', ids, { k: 'addAbilities', abilities: clone(abilities) }, step.dur);
  memo.them = ids;
  return 'next';
}

export function goad(run: Run, step: StepOf<'goad'>): Out {
  const { state, memo } = run;
  // CR 701.15a-b: until your next turn they attack each combat if able, and attack a player
  // other than you if able (combat.ts reads who goaded them).
  const ids = objectsOf(run, step.what);
  addRule(state, 'mustAttack', ids, run.you, 'untilYourNextTurn', true);
  memo.them = ids;
  return 'next';
}

export function rule(run: Run, step: StepOf<'rule'>): Out {
  const { state, memo } = run;
  const ids = objectsOf(run, step.what).filter((id) => getObject(state, id).zone === 'battlefield');
  if (step.dur === 'nextUntap' && step.what.t === 'each' && step.what.by) {
    const seats = playersOfRef(run, step.what.by);
    if (seats.length > 0) state.ruleEffects.push({ id: newId(state, 'r', (id) => state.ruleEffects.some((e) => e.id === id)), rule: step.rule, objs: [], theirs: { seats, filter: step.what.filter }, controller: run.you, duration: 'nextUntap', createdTurn: state.turn.number });
    memo.them = ids;
    return 'next';
  }
  // "Creatures can't attack this turn" changes no characteristic: it holds for whatever fits when asked,
  // those that arrive later too (CR 611.2c).
  const what = step.what;
  if ((step.rule === 'cantAttack' || step.rule === 'cantBlock') && step.dur !== 'nextUntap' && what.t === 'each' && !what.of && !what.by
    && (what.filter.controller === undefined || what.filter.controller === 'you' || what.filter.controller === 'opponent')) {
    state.ruleEffects.push({ id: newId(state, 'r', (id) => state.ruleEffects.some((e) => e.id === id)), rule: step.rule, objs: [], theirs: { seats: state.players.map((_, s) => s), filter: what.filter }, controller: run.you, duration: durationOf(run, step.dur), createdTurn: state.turn.number });
    memo.them = ids;
    return 'next';
  }
  addRule(state, step.rule, ids, run.you, step.dur === 'nextUntap' ? 'nextUntap' : durationOf(run, step.dur));
  memo.them = ids;
  return 'next';
}

const COLOR_NAMES = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green' } as const;

/** "~ becomes prepared": it may cast a copy of its spell half (casting.ts). One already prepared stays so. */
export function prepare(run: Run, step: StepOf<'prepare'>): Out {
  for (const id of objectsOf(run, step.what)) {
    const obj = findObject(run.state, id);
    if (obj && obj.zone === 'battlefield') obj.prepared = true;
  }
  return 'next';
}

export function unattachStep(run: Run, step: StepOf<'unattach'>): Out {
  const { state, lib } = run;
  const hosts = new Set(objectsOf(run, step.from));
  // "Unattach ~": the thing named comes off what it is on (CR 701.3d).
  if (step.itself) {
    for (const id of hosts) {
      const obj = getObject(state, id);
      const on = obj.attachedTo;
      if (!on || !('obj' in on) || heldOn(state, lib, obj)) continue;
      obj.attachedTo = null;
      emit(state, 'public', { k: 'attach', obj: id, to: null, from: on.obj });
    }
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

export function phaseOutStep(run: Run, step: StepOf<'phaseOut'>): Out {
  const ids = objectsOf(run, step.what);
  if (step.until) {
    // CR 610.3: nothing happens once the source has left.
    const self = run.self;
    if (self === null || findObject(run.state, self)?.zone !== 'battlefield') return 'next';
    const gone = phaseOut(run.state, run.lib, ids);
    for (const id of gone) delete findObject(run.state, id)!.phasedBy;
    noteLinks(run.state, self, 'exiled', [], gone.map((id) => ({ id, to: 'battlefield' as const, ...(ids.includes(id) ? { tapped: true as const } : {}) })));
  } else phaseOut(run.state, run.lib, ids);
  run.memo.them = ids;
  return 'next';
}

export function transform(run: Run, step: StepOf<'transform'>): Out {
  const { memo } = run;
  const ids = objectsOf(run, step.what);
  for (const id of ids) turnOver(run, id);
  memo.them = ids;
  return 'next';
}

export function attachStep(run: Run, step: StepOf<'attach'>): Out {
  const { state, lib } = run;
  const what = objectsOf(run, step.what)[0];
  const to = objectsOf(run, step.to)[0];
  if (what === undefined || to === undefined || what === to) return 'next';
  attach(state, lib, what, to);
  return 'next';
}

/** CR 701.27: turns a two-faced permanent over; anything else stays as it is. */
export function turnOver(run: Run, id: ObjId): void {
  const o = findObject(run.state, id);
  if (!o) return;
  const card = o.card === null ? undefined : run.state.cards[o.card];
  if (!o.tokenDef?.back && (!card || getDef(run.lib, card.def).faces.length < 2)) return;
  o.face = o.face === 'front' ? 'back' : 'front';
  emit(run.state, 'public', { k: 'transform', obj: id });
  // CR 306.5b speaks only of entering: a permanent that turns into a planeswalker has no loyalty
  // counters, and its controller is asked rather than have it die at once (CR 704.5i).
  zones.loyaltyAfterTransform(run.state, run.lib, id);
}

/**
 * Attaches an Aura, Equipment or Fortification to a permanent (CR 701.3). Nothing happens when
 * the rules forbid it: protection (CR 702.16c-d), an Equipment on a noncreature (CR 301.5c).
 * The attachment gets a new timestamp (CR 613.7e).
 */
export function attach(state: GameState, lib: CardLibrary, what: ObjId, to: ObjId): boolean {
  const obj = findObject(state, what);
  const host = findObject(state, to);
  if (!obj || !host || obj.zone !== 'battlefield' || host.zone !== 'battlefield' || what === to) return false;
  const d = chars(state, lib, what);
  const h = chars(state, lib, to);
  if (protectedFrom(state, h, d)) return false;
  if (d.subtypes.includes('Equipment') && !hasType(h, 'creature')) return false;
  if (obj.attachedTo && 'obj' in obj.attachedTo && obj.attachedTo.obj === to) return true;   // CR 701.3b
  // Moving it would unattach it from where it is (CR 701.3d), which a rule may say can't happen (CR 101.2).
  if (heldOn(state, lib, obj)) return false;
  const from = obj.attachedTo && 'obj' in obj.attachedTo ? obj.attachedTo.obj : undefined;
  obj.attachedTo = { obj: to };
  obj.timestamp = stamp(state);
  emit(state, 'public', { k: 'attach', obj: what, to: { obj: to }, ...(from !== undefined ? { from } : {}) });
  return true;
}
