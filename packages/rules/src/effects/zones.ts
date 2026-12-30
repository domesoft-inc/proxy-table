// Moving permanents and cards: destroy, exile, sacrifice, return to hand, put somewhere (CR 701.8,
// 701.21, 400).
import { noteBend } from '../bends.js';
import { makePrompt } from '../agenda.js';
import { allChars, chars, controllerOf } from '../characteristics.js';
import { putCounters } from '../replaceTasks.js';
import type { StepIR } from '../ir.js';
import { matchesObjectFilter } from '../layers.js';
import type { Answer, Prompt } from '../prompts.js';
import { clone } from '../clone.js';
import { defenderFor } from '../combat.js';
import type { MoveRequest, ObjId, Seat, Target } from '../state.js';
import { cantBeSacrificed } from '../playerRules.js';
import { grantCast } from '../castWays.js';
import { findObject, getObject, hasKeyword, hasType, opponentsOf } from '../state.js';
import type { Out, Run, StepOf } from './context.js';
import { MANUAL, askFor, chosenOf, filterEnv, moveAll, objectsOf, players, quantity, whole } from './context.js';
import { useRegeneration } from '../replace.js';
import { moveNoted } from './results.js';
import { turnOver } from './permanents.js';
import { exileLinked } from './linked.js';

export function destroy(run: Run, step: StepOf<'destroy'>): Out {
  const { state, lib, memo } = run;
  // CR 701.8, 702.12b.
  const all = objectsOf(run, step.what);
  if (step.andSameName) {
    // A face-down permanent has no name, and shares none (CR 708.2).
    const names = new Set(all.map((id) => chars(state, lib, id).name).filter((n) => n !== ''));
    all.push(...state.zones.battlefield.filter((id) => !all.includes(id) && names.has(chars(state, lib, id).name)));
  }
  const ids = all.filter((id) => {
    if (step.spareThem && memo.them.includes(id)) return false;
    const o = getObject(state, id);
    return o.zone === 'battlefield' && !hasKeyword(chars(state, lib, id), 'indestructible') && (step.noRegenerate || !useRegeneration(state, id));
  });
  const destroyed = moveNoted(run, 'destroyed', ids, 'graveyard', 'destroy');
  // What was not destroyed (indestructible, regenerated, replaced) is still what the text
  // goes on about: "Destroy target permanent. Its controller creates ..." (CR 608.2c).
  memo.them = [...destroyed, ...all.filter((id) => findObject(state, id)?.zone === 'battlefield')];
  return 'next';
}

/** "Regenerate target creature": one shield for this turn (CR 701.19a). */
export function regenerate(run: Run, step: StepOf<'regenerate'>): Out {
  const { state, memo } = run;
  const ids = objectsOf(run, step.what).filter((id) => findObject(state, id)?.zone === 'battlefield');
  for (const id of ids) {
    const o = getObject(state, id);
    o.regeneration = { turn: state.turn.number, n: (o.regeneration?.turn === state.turn.number ? o.regeneration.n : 0) + 1 };
  }
  memo.them = ids;
  return 'next';
}

export function exile(run: Run, step: StepOf<'exile'>): Out {
  const { memo } = run;
  // "until ~ leaves the battlefield", "exiled with ~", "face down" (effects/linked.ts).
  if (step.until || step.linked || step.faceDown) return exileLinked(run, step);
  memo.them = moveNoted(run, 'exiled', objectsOf(run, step.what), 'exile', 'effect');
  if (step.thenDraw && memo.them.length > 0) return [{ op: 'draw', who: step.thenDraw, n: 1 }];
  if (step.castFor) {
    noteBend(run.state, run.you, 'air');
    // Each card for its own owner; what is not a card (a token, a spell's copy) ceases to exist and is offered nothing.
    for (const id of memo.them) {
      const o = findObject(run.state, id);
      if (o?.kind === 'card' && o.zone === 'exile') grantCast(run.state, [id], o.owner, 'permanent', { cost: step.castFor, spellsOnly: true });
    }
  }
  return 'next';
}

export function sacrifice(run: Run, step: StepOf<'sacrifice'>): Out {
  const { state, lib, memo } = run;
  // CR 701.21a: only its controller can sacrifice a permanent.
  const ids = objectsOf(run, step.what).filter((id) => {
    const o = getObject(state, id);
    return o.zone === 'battlefield' && (step.byController === true || controllerOf(state, lib, o) === run.you) && !cantBeSacrificed(state, lib, id);   // CR 101.2
  });
  memo.them = moveNoted(run, 'sacrificed', ids, 'graveyard', 'sacrifice');
  return 'next';
}

// --- sacrifice by choice ---------------------------------------------------------------------

export function playerSacrifices(run: Run, step: Extract<StepIR, { op: 'playerSacrifices' }>, answers: Answer[] | null): Out {
  const { state, lib, memo } = run;
  // "sacrifices all ...": more than any battlefield holds, so every one that fits and nothing to choose.
  const n = step.all ? Number.MAX_SAFE_INTEGER : whole(quantity(run, step.n));
  if (n === null) return MANUAL('Each of those players sacrifices (the engine could not work out how many).');
  const seats = players(run, step.who, step.whoRef);
  const fitting = (seat: Seat) => {
    const all = allChars(state, lib, 'battlefield').filter((d) => d.controller === seat && matchesObjectFilter(state, { ...step.filter, controller: 'any' }, d, seat, run.self, filterEnv(run)));
    const size = (d: (typeof all)[number]): number => (step.greatest === 'manaValue' ? d.manaValue : d.power ?? 0);
    const most = step.greatest ? Math.max(...all.map(size)) : null;
    return most === null ? all : all.filter((d) => (d.power ?? 0) === most);
  };
  const options = (seat: Seat): ObjId[] => fitting(seat).map((d) => d.id)
    .filter((id) => !cantBeSacrificed(state, lib, id));   // CR 101.2: what can't be sacrificed is not among the choices
  if (!answers) {
    // CR 701.21a, 101.4: each player chooses, in APNAP order, then all are sacrificed at once.
    const prompts: Prompt[] = [];
    const asked: Seat[] = [];
    for (const seat of seats) {
      const from = options(seat);
      if (from.length <= n || n === 0) continue;
      asked.push(seat);
      prompts.push(makePrompt(state, {
        seat, title: 'choosing what to sacrifice',
        body: { k: 'chooseObjects', from, min: n, max: n, text: 'Sacrifice ' + (n === 1 ? 'one of these' : n + ' of these') + '.' },
        default: { k: 'chooseObjects', objs: from.slice(0, n) },
      }));
    }
    if (prompts.length > 0) {
      memo.scr = asked;
      return askFor(run, prompts);
    }
  }
  const asked = Array.isArray(memo.scr) ? (memo.scr as Seat[]) : [];
  const all: ObjId[] = [];
  for (const seat of seats) {
    const from = options(seat);
    const k = asked.indexOf(seat);
    let chosen = k >= 0 ? [...new Set(chosenOf(answers, k))].filter((id) => from.includes(id)) : [];
    if (chosen.length < Math.min(n, from.length)) chosen = [...chosen, ...from.filter((id) => !chosen.includes(id))].slice(0, Math.min(n, from.length));
    all.push(...chosen.slice(0, n));
  }
  const without = step.elseDiscard === undefined ? [] : seats.filter((seat) => options(seat).length === 0);
  memo.them = moveNoted(run, 'sacrificed', all, 'graveyard', 'sacrifice');
  if (without.length === 0) return 'next';
  return without.map((seat) => {
    run.st.bindings['cant' + seat] = { player: seat };
    return { op: 'discard' as const, who: 'thatPlayer' as const, whoRef: { t: 'bound' as const, name: 'cant' + seat }, n: step.elseDiscard as number };
  });
}

/**
 * CR 508.4: a creature put onto the battlefield attacking, in its controller's combat, attacks
 * what the source attacks, else what the first attacker attacks, else the first opponent. It was
 * never declared as an attacker, so there is no 'attack' event. Outside that combat it just enters.
 */
function enterAttacking(run: Run, ids: readonly ObjId[]): void {
  const { state, lib } = run;
  const combat = state.turn.combat;
  if (!combat) return;
  for (const id of ids) {
    const d = findObject(state, id)?.zone === 'battlefield' ? chars(state, lib, id) : null;
    if (!d || d.controller !== state.turn.active || !hasType(d, 'creature') || combat.attackers.some((a) => a.id === id)) continue;
    const src = combat.attackers.find((a) => a.id === (run.self ?? run.st.source)) ?? combat.attackers[0];
    const first = opponentsOf(state, d.controller)[0];
    const target: Target | null = src?.target ?? (first !== undefined ? { player: first } : null);
    const defender = target === null ? null : defenderFor(state, lib, target);
    if (target !== null && defender !== null) combat.attackers.push({ id, target: clone(target), defender, blockedBy: [], blocked: false });
  }
}

export function returnToHand(run: Run, step: StepOf<'returnToHand'>): Out {
  const { state, memo } = run;
  memo.them = moveNoted(run, 'returned', objectsOf(run, step.what).filter((id) => getObject(state, id).zone !== 'stack' || id !== run.obj.id), 'hand', 'effect');
  return 'next';
}

export function move(run: Run, step: StepOf<'move'>, answers: Answer[] | null): Out {
  const { state, memo } = run;
  let ids = objectsOf(run, step.what).filter((id) => id !== run.obj.id);
  // "Return ~ from your graveyard": a card that is no longer there stays where it is (CR 400.7).
  if (step.from !== undefined) ids = ids.filter((id) => getObject(state, id).zone === step.from);
  if (step.pick) {
    // "a creature card discarded this way", "up to three ...": the controller chooses which as the
    // effect resolves (CR 608.2d); with fewer than asked for, as many as there are (CR 609.3).
    const n = whole(quantity(run, step.pick.n));
    if (n === null) return MANUAL('Choose which of them to move (the engine could not work out how many).');
    const max = Math.min(n, ids.length);
    const min = step.pick.upTo ? 0 : max;
    if (!answers && max > 0 && (min < max || ids.length > max)) {
      return askFor(run, makePrompt(state, {
        seat: run.you, for: run.obj.id, title: 'choosing for an effect',
        body: { k: 'chooseObjects', from: ids, min, max, text: 'Choose ' + (min === max ? (max === 1 ? 'one of these' : max + ' of these') : 'up to ' + max + ' of these') + '.' },
        default: { k: 'chooseObjects', objs: ids.slice(0, min) },
      }));
    }
    const all = ids;
    let chosen = answers ? [...new Set(chosenOf(answers, 0))].filter((id) => all.includes(id)).slice(0, max) : all.slice(0, max);
    if (chosen.length < min) chosen = [...chosen, ...all.filter((id) => !chosen.includes(id))].slice(0, min);
    ids = chosen;
  }
  // "Just beneath the top X cards, where X is the result": as many cards above it as the die showed.
  const rolled = run.st.bindings.rolled;
  const over: Partial<MoveRequest> = { pos: step.pos === 'rolled' ? (rolled && 'n' in rolled ? rolled.n : 0) : step.pos ?? 'top', tapped: step.tapped === true };
  if (step.creatureHostsOnly) over.creatureHostsOnly = true;
  if (step.markSource && run.self !== null) over.putBy = run.self;
  if (step.attachTo) {
    const host = objectsOf(run, step.attachTo)[0];
    if (host === undefined || findObject(run.state, host)?.zone !== 'battlefield') return 'next';
    over.attachTo = { obj: host };
  }
  if (step.to === 'battlefield') {
    if (step.under === 'you') over.controller = run.you;
    if (step.under === 'thatPlayer') {
      // "under that player's control": the player the effect speaks of; nobody told, nothing guessed.
      const that = players(run, 'thatPlayer')[0];
      if (that === undefined) return MANUAL('Put it onto the battlefield under the control of the player the card speaks of.');
      over.controller = that;
    }
    if (step.counters && !step.counters.ifCreature) over.counters = { [step.counters.kind]: step.counters.n };
  }
  // Put into a hand is "returned to your hand this way" for what follows (CR 608.2c).
  const moved = step.to === 'hand' ? moveNoted(run, 'returned', ids, 'hand', 'effect') : moveAll(run, ids, step.to, 'effect', over);
  if (step.to === 'battlefield' && step.attacking) enterAttacking(run, moved);
  // Judged as it is there, and put on before anything else happens.
  const late = step.counters;
  if (step.to === 'battlefield' && late?.ifCreature) for (const id of moved) if (chars(run.state, run.lib, id).types.includes('creature')) putCounters(run.state, run.lib, id, late.kind, late.n);
  if (step.transformed) for (const id of moved) turnOver(run, id);
  memo.them = moved;
  return 'next';
}
