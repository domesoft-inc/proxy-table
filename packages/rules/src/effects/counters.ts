// Counters on permanents and players, and proliferate (CR 122, 701.34).
import { moreIsBetter } from '../plainlyBetter.js';
import { amountPlan, markUsed, orderPrompt, playerCounterEffects } from '../replace.js';
import { makePrompt } from '../agenda.js';
import { allChars, chars } from '../characteristics.js';
import { clone } from '../clone.js';
import { dividedShares } from '../division.js';
import { addMana } from '../mana.js';
import { emit } from '../events.js';
import type { Answer, Prompt } from '../prompts.js';
import type { GameState, ObjId, Seat, Target } from '../state.js';
import { matchesObjectFilter } from '../layers.js';
import { counterRoom, counterStays, countersForbidden, manaTurnsColorless, rulesInForce } from '../playerRules.js';
import { countersOn, findObject, getObject, howMany, isPlaying } from '../state.js';
import { forEach } from '../swarm.js';
import type { Out, Run, StepOf } from './context.js';
import { MANUAL, askFor, chosenOf, derivedOf, filterEnv, objectsOf, players, playersMeant, playersOfRef, quantity, speakOf, whole } from './context.js';
import { began, noteHere, resultLog } from './results.js';
import { proliferations } from '../replace.js';
import { seatWord } from '../turnOrder.js';
import { putCounters, putPlayerCounters } from '../replaceTasks.js';
import { countText } from '../text/explain.js';
import { counterChoices } from '../text/explainChance.js';

/** As many again of each counter the object has, or of one kind (CR 701.10e). */
export function doubleCounters(run: Run, step: StepOf<'doubleCounters'>): Out {
  const { state, memo } = run;
  const ids = objectsOf(run, step.on).filter((id) => findObject(state, id)?.zone === 'battlefield');
  // CR 614.17, 101.2: counters a rule in force says can't be put there are not put.
  const force = rulesInForce(state, run.lib);
  // "Each kind of counter you have" (CR 122.1, 701.10e).
  if (step.on.t === 'player') for (const seat of playersMeant(run, step.on)) {
    const p = state.players[seat];
    for (const [kind, n] of Object.entries(p ? { ...(p.poison > 0 ? { poison: p.poison } : {}), ...p.counters } : {})) {
      if (n > 0 && (step.kind === undefined || step.kind === kind) && !countersForbidden(state, run.lib, { player: seat }, kind, force)) putPlayerCounters(state, run.lib, seat, kind, n, run.you);
    }
  }
  for (const id of ids) {
    for (const [kind, n] of Object.entries(getObject(state, id).counters)) {
      if (n > 0 && (step.kind === undefined || step.kind === kind) && !countersForbidden(state, run.lib, { obj: id }, kind, force)) putCounters(state, run.lib, id, kind, n, run.you);
    }
  }
  memo.them = ids;
  return 'next';
}

/** As much mana again of each type in your pool (CR 701.10f); nothing that the first was kept for or given clings to it. */
export function doubleMana(run: Run): Out {
  const pool = run.state.players[run.you]?.pool ?? [];
  addMana(run.state, run.you, pool.map((u) => ({ type: u.type, snow: false, source: run.self, restriction: null })));
  return 'next';
}

/** Those players' unspent mana is gone (CR 106.4), or becomes colorless where a rule says so (CR 614.1a). */
export function loseMana(run: Run, step: StepOf<'loseMana'>): Out {
  const force = rulesInForce(run.state, run.lib);
  for (const seat of players(run, step.who, step.whoRef)) {
    const p = run.state.players[seat];
    if (p) p.pool = manaTurnsColorless(force, seat) ? p.pool.map((u) => ({ ...u, type: 'C' as const })) : [];
  }
  return 'next';
}

/** Whether a counter of that kind can come off the object, and whether another can go there (CR 101.2, 614.17). */
const mayLose = (run: Run, obj: ObjId, kind: string): boolean => !counterStays(run.state, run.lib, obj, kind);
const mayGain = (run: Run, on: Target, kind: string): boolean => !countersForbidden(run.state, run.lib, on, kind, rulesInForce(run.state, run.lib))
  && !('obj' in on && counterRoom(chars(run.state, run.lib, on.obj), kind, getObject(run.state, on.obj).counters[kind] ?? 0) <= 0);

/** One more counter of each kind it has, or of one that the player chooses, on a permanent or a player (CR 122.1, 608.2d); with none there, nothing. */
export function anotherCounter(run: Run, step: StepOf<'anotherCounter'>, answers: Answer[] | null): Out {
  const { state, lib, memo } = run;
  const obj = objectsOf(run, step.on).find((id) => { const zone = findObject(state, id)?.zone; return zone === 'battlefield' || (step.orRemove === true && zone === 'exile'); });
  if (step.orRemove && !step.each) {
    // One question: which counter, and whether it comes off or gets another beside it.
    const kinds = obj === undefined ? [] : Object.entries(getObject(state, obj).counters).flatMap(([k, n]) => (n > 0 ? [k] : []));
    if (obj === undefined) return 'next';
    // What can't be done is no choice (CR 608.2d).
    const ways = kinds.flatMap((kind) => [...(mayLose(run, obj, kind) ? [{ kind, off: true }] : []), ...(mayGain(run, { obj }, kind) ? [{ kind, off: false }] : [])]);
    if (ways.length === 0) return 'next';
    const usual = Math.max(0, ways.findIndex((w) => !w.off));
    if (!answers && ways.length > 1) {
      return askFor(run, makePrompt(state, {
        seat: run.you, for: run.obj.id, title: 'choosing a counter to remove or add',
        body: { k: 'modes', min: 1, max: 1, texts: ways.map((w) => (w.off ? 'Remove a ' + w.kind + ' counter' : 'Put another ' + w.kind + ' counter on it')) }, default: { k: 'modes', modes: [usual] },
      }));
    }
    const way = ways[(answers?.[0]?.k === 'modes' ? answers[0].modes[0] : undefined) ?? usual];
    if (way?.off) changeCounters(state, { obj }, way.kind, -1, run.you);
    else if (way) putCounters(state, lib, obj, way.kind, 1, run.you);
    memo.them = [obj];
    return 'next';
  }
  const seat = obj === undefined ? playersMeant(run, step.on)[0] : undefined;
  const p = seat === undefined ? undefined : state.players[seat];
  const held: Record<string, number> = obj !== undefined ? getObject(state, obj).counters : p ? { ...(p.poison > 0 ? { poison: p.poison } : {}), ...p.counters } : {};
  const kinds = Object.keys(held).filter((k) => (held[k] ?? 0) > 0);
  const on: Target | null = obj !== undefined ? { obj } : seat !== undefined ? { player: seat } : null;
  if (!on || kinds.length === 0) return 'next';
  if (!step.each && kinds.length > 1 && !answers) {
    return askFor(run, makePrompt(state, {
      seat: run.you, for: run.obj.id, title: 'choosing a kind of counter',
      body: { k: 'chooseType', options: kinds, free: false, text: 'Choose the kind of counter to put one more of.' }, default: { k: 'chooseType', type: kinds[0] as string },
    }));
  }
  const a = answers?.[0];
  // Of each kind what can be done; where both can, the player says which (CR 608.2d).
  const loses = obj === undefined || !step.orRemove ? [] : kinds.filter((kind) => mayLose(run, obj, kind));
  const either = loses.filter((kind) => mayGain(run, on, kind));
  if (step.each && either.length > 0 && !answers) {
    return askFor(run, makePrompt(state, {
      seat: run.you, for: run.obj.id, title: 'choosing what loses a counter',
      body: { k: 'modes', min: 0, max: either.length, texts: either.map((k) => 'Remove a ' + k + ' counter instead of putting one more.') }, default: { k: 'modes', modes: [] },
    }));
  }
  const off = new Set([...loses.filter((kind) => !either.includes(kind)), ...(step.orRemove && a?.k === 'modes' ? a.modes.map((i) => either[i]) : [])]);
  const one = a?.k === 'chooseType' && kinds.includes(a.type) ? a.type : (kinds[0] as string);
  // CR 614.17, 101.2: counters a rule in force says can't be put there are not put.
  const force = rulesInForce(state, lib);
  for (const kind of step.each ? kinds : [one]) {
    if (off.has(kind)) { changeCounters(state, on, kind, -1, run.you); continue; }
    if (countersForbidden(state, lib, on, kind, force)) continue;
    if ('obj' in on) putCounters(state, lib, on.obj, kind, 1, run.you);
    else putPlayerCounters(state, lib, on.player, kind, 1, run.you);
  }
  if (obj !== undefined) memo.them = [obj];
  return 'next';
}

/** CR 122.5: a counter is moved only if it can be taken off the one and put onto the other, two different objects; otherwise nothing happens. */
/**
 * "Move any number of +1/+1 counters from ~ onto other creatures" (CR 122.5, 608.2d): one division
 * of what is on it among itself and the others; its own share stays where it is.
 */
export function spreadCounters(run: Run, step: StepOf<'spreadCounters'>, answers: Answer[] | null): Out {
  const { state, lib } = run;
  const from = objectsOf(run, step.from)[0];
  if (from === undefined || findObject(state, from)?.zone !== 'battlefield') return 'next';
  const total = counterStays(state, lib, from, step.kind) ? 0 : getObject(state, from).counters[step.kind] ?? 0;
  const force = rulesInForce(state, lib);
  const onto = allChars(state, lib, 'battlefield').filter((d) => d.id !== from && matchesObjectFilter(state, step.onto, d, run.you, run.self, filterEnv(run)) && !countersForbidden(state, lib, { obj: d.id }, step.kind, force)).map((d) => d.id);
  if (total <= 0 || onto.length === 0) return 'next';
  const among = [from, ...onto];
  if (!answers) {
    return askFor(run, makePrompt(state, {
      seat: run.you, for: run.obj.id, title: 'moving ' + step.kind + ' counters (its own share stays on it)',
      body: { k: 'divide', total, among: among.map((obj) => ({ obj })), min: 0 }, default: { k: 'divide', amounts: among.map((_id, k) => (k === 0 ? total : 0)) },
    }));
  }
  const a = answers[0];
  const amounts = a && a.k === 'divide' ? a.amounts : [];
  const moved = onto.flatMap((id, k) => { const n = Math.max(0, Math.floor(amounts[k + 1] ?? 0)); return n > 0 ? [{ id, n }] : []; });
  const sum = moved.reduce((s, m) => s + m.n, 0);
  if (sum <= 0 || sum > total) return 'next';
  changeCounters(state, { obj: from }, step.kind, -sum, run.you);
  for (const m of moved) putCounters(state, lib, m.id, step.kind, m.n, run.you);
  run.memo.them = moved.map((m) => m.id);
  return 'next';
}

/** Counters of one kind moved from several permanents onto one (CR 122.5): all of them arrive at once. any: how many from each is chosen as it is done. */
function gatherCounters(run: Run, kind: string, all: readonly ObjId[], to: ObjId | undefined, any: boolean, answers: Answer[] | null): Out {
  const { state, lib, memo } = run;
  if (to === undefined || countersForbidden(state, lib, { obj: to }, kind, rulesInForce(state, lib))) return 'next';
  const held = (id: ObjId): number => getObject(state, id).counters[kind] ?? 0;
  const from = all.filter((id) => held(id) > 0 && !counterStays(state, lib, id, kind));
  if (from.length === 0) return 'next';
  if (any && !answers) {
    return askFor(run, from.map((id) => makePrompt(state, {
      seat: run.you, for: run.obj.id, title: 'moving ' + kind + ' counters',
      body: { k: 'chooseNumber', min: 0, max: held(id), text: 'Move how many ' + kind + ' counters from ' + chars(state, lib, id).name + '?' }, default: { k: 'chooseNumber', n: held(id) },
    })));
  }
  const taken = from.map((id, i) => { const a = answers?.[i]; return any && a?.k === 'chooseNumber' ? Math.max(0, Math.min(held(id), Math.floor(a.n))) : held(id); });
  from.forEach((id, i) => { if (taken[i]) changeCounters(state, { obj: id }, kind, -(taken[i] as number), run.you); });
  const sum = taken.reduce((a, b) => a + b, 0);
  if (sum > 0) putCounters(state, lib, to, kind, sum, run.you);
  memo.them = [to];
  return 'next';
}

export function moveCounters(run: Run, step: StepOf<'moveCounters'>, answers: Answer[] | null): Out {
  const { state, memo } = run;
  const on = (id: ObjId | undefined): id is ObjId => id !== undefined && findObject(state, id)?.zone === 'battlefield';
  const from = objectsOf(run, step.from)[0];
  const to = objectsOf(run, step.to)[0];
  if (step.any && step.from.t === 'each') {
    if (!on(to)) return 'next';
    // "Any number of counters from among creatures you control": of each of them, all asked at once (CR 122.5, 608.2d).
    const force = rulesInForce(state, run.lib);
    const all = objectsOf(run, step.from).filter((id) => on(id) && id !== to).flatMap((id) => Object.entries(getObject(state, id).counters)
      .filter(([k, n]) => n > 0 && (step.kind === undefined || step.kind === k) && !countersForbidden(state, run.lib, { obj: to }, k, force) && !counterStays(state, run.lib, id, k)).map(([kind, n]) => ({ id, kind, n })));
    if (all.length === 0) return 'next';
    if (!answers) {
      return askFor(run, all.map(({ id, kind, n }) => makePrompt(state, {
        seat: run.you, for: run.obj.id, title: 'moving ' + kind + ' counters',
        body: { k: 'chooseNumber', min: 0, max: n, text: 'Move how many ' + kind + ' counters from ' + chars(state, run.lib, id).name + '?' }, default: { k: 'chooseNumber', n },
      })));
    }
    const sum: Record<string, number> = {};
    for (const [i, x] of all.entries()) {
      const a = answers[i];
      const n = a?.k === 'chooseNumber' ? Math.max(0, Math.min(x.n, Math.floor(a.n))) : x.n;
      if (n <= 0) continue;
      changeCounters(state, { obj: x.id }, x.kind, -n, run.you);
      sum[x.kind] = (sum[x.kind] ?? 0) + n;
    }
    for (const [kind, n] of Object.entries(sum)) putCounters(state, run.lib, to, kind, n, run.you);
    memo.them = [to];
    return 'next';
  }
  if (step.from.t === 'each' && step.kind !== undefined) return gatherCounters(run, step.kind, objectsOf(run, step.from).filter((id) => id !== to && on(id)), on(to) ? to : undefined, step.any === true, answers);
  if (!on(from) || !on(to) || from === to) return 'next';
  const force = rulesInForce(state, run.lib);
  const held = getObject(state, from).counters;
  const kinds = Object.keys(held).filter((k) => (held[k] ?? 0) > 0 && (step.kind === undefined || step.kind === k) && !countersForbidden(state, run.lib, { obj: to }, k, force)).sort();
  if (kinds.length === 0) return 'next';
  let moved = kinds;
  if (!step.all && !step.any && kinds.length > 1) {
    if (!answers) {
      return askFor(run, makePrompt(state, {
        seat: run.you, for: run.obj.id, title: 'choosing a kind of counter',
        body: { k: 'chooseType', options: kinds, free: false, text: 'Choose the kind of counter to move.' }, default: { k: 'chooseType', type: kinds[0] as string },
      }));
    }
    const a = answers[0];
    moved = [a && a.k === 'chooseType' && kinds.includes(a.type) ? a.type : (kinds[0] as string)];
  }
  if (step.any) {
    // How many of each kind, all asked at once (CR 608.2d); the number is what there is or less.
    if (!answers) {
      return askFor(run, kinds.map((kind) => makePrompt(state, {
        seat: run.you, for: run.obj.id, title: 'moving ' + kind + ' counters',
        body: { k: 'chooseNumber', min: 0, max: held[kind] ?? 0, text: 'Move how many ' + kind + ' counters?' }, default: { k: 'chooseNumber', n: held[kind] ?? 0 },
      })));
    }
  }
  const asked = (i: number, most: number): number => { const a = answers?.[i]; return a?.k === 'chooseNumber' ? Math.max(0, Math.min(most, Math.floor(a.n))) : most; };
  for (const [i, kind] of moved.entries()) {
    const n = step.any ? asked(i, held[kind] ?? 0) : step.all ? (held[kind] ?? 0) : 1;
    if (n <= 0 || counterStays(state, run.lib, from, kind)) continue;
    changeCounters(state, { obj: from }, kind, -n, run.you);
    putCounters(state, run.lib, to, kind, n, run.you);
  }
  memo.them = [to];
  return 'next';
}

export function counters(told: Run, asked: StepOf<'counters'>, answers: Answer[] | null): Out {
  const by = asked.byThem && asked.on.t === 'each' && asked.on.of ? playersOfRef(told, asked.on.of)[0] : told.you;
  if (by === undefined) return 'next';
  const run: Run = by === told.you ? told : { ...told, you: by };
  const { state, memo } = run;
  let step = asked;
  if (asked.like || asked.samePut) {
    // The counters the permanent that left had, as it last was (CR 122.8, 603.10a), put on this one.
    const had = asked.like ? derivedOf(run, asked.like)?.counters ?? {}
      // "The same number and kind": what the event put, whatever is on it now.
      : Object.fromEntries(Object.entries(run.st.bindings).flatMap(([k, b]) => (k.startsWith('put:') && 'n' in b ? [[k.slice(4), b.n]] : [])));
    const on = objectsOf(run, asked.on).filter((id) => findObject(state, id)?.zone === 'battlefield');
    const force = rulesInForce(state, run.lib);
    for (const id of on) for (const [kind, n] of Object.entries(had)) if (n > 0 && (asked.kind === '*' || asked.samePut || asked.kind === undefined || asked.kind === kind) && !countersForbidden(state, run.lib, { obj: id }, kind, force)) putCounters(state, run.lib, id, kind, n, run.you);
    memo.them = on;
    return 'next';
  }
  if (asked.kinds && asked.kinds.length > 0 && !asked.remove) {
    // "Your choice of a flying, lifelink, or indestructible counter" (CR 608.2d): the kind is chosen now, in front of everyone.
    const kinds = asked.kinds;
    if (!answers && kinds.length > 1) {
      return askFor(run, makePrompt(state, {
        seat: run.you, for: run.obj.id, title: 'choosing a kind of counter',
        body: { k: 'chooseType', options: [...kinds], free: false, text: 'Choose the kind of counter' + (asked.amounts ? ': ' + counterChoices(kinds, asked.amounts, countText) : '') + '.' }, default: { k: 'chooseType', type: kinds[0] as string },
      }));
    }
    const a = answers?.[0];
    const kind = a && a.k === 'chooseType' && kinds.includes(a.type) ? a.type : (kinds[0] as string);
    emit(state, 'public', { k: 'choice', seat: run.you, text: (/^[aeiou]/.test(kind) ? 'an ' : 'a ') + kind + ' counter', ...(asked.withLast ? { within: true as const } : {}) });
    const many = asked.amounts?.[kinds.indexOf(kind)];
    step = { ...asked, kind, ...(many === undefined ? {} : { n: many }) };
  }
  if (step.divide && !step.remove) {
    // "Distribute three +1/+1 counters among ...": the shares announced with the targets (CR 601.2d, division.ts).
    const shares = dividedShares(state, run.lib, run.obj, step.on);
    if (shares === null) return MANUAL('Put the counters, divided as the card says (the engine could not tell how they were divided).');
    const force = rulesInForce(state, run.lib);
    const ids: ObjId[] = [];
    for (const share of shares) {
      if (countersForbidden(state, run.lib, share.to, step.kind, force)) continue;
      if ('obj' in share.to) { putCounters(state, run.lib, share.to.obj, step.kind, share.n, run.you); ids.push(share.to.obj); }
      else changeCounters(state, share.to, step.kind, share.n, run.you);
    }
    speakOf(run, step.on, ids);
    return 'next';
  }
  if (step.remove && step.all) {
    const ids = objectsOf(run, step.on);
    began(run, 'countersRemoved');
    for (const id of ids) {
      const held = getObject(state, id).counters;
      for (const kind of Object.keys(held)) {
        if ((step.kind !== '*' && kind !== step.kind) || counterStays(state, run.lib, id, kind)) continue;
        resultLog(run).countersRemoved += forEach(held[kind] ?? 0, getObject(state, id));
        changeCounters(state, { obj: id }, kind, -(held[kind] ?? 0), run.you);
      }
    }
    // "Each opponent loses all counters" (CR 122.1): poison counters are kept apart from the others.
    for (const seat of playersMeant(run, step.on)) {
      const p = state.players[seat];
      if (!p) continue;
      const held: Record<string, number> = { ...p.counters, ...(p.poison > 0 ? { poison: p.poison } : {}) };
      for (const [kind, n] of Object.entries(held)) {
        if (n <= 0 || (step.kind !== '*' && kind !== step.kind)) continue;
        resultLog(run).countersRemoved += n;
        changeCounters(state, { player: seat }, kind, -n, run.you);
      }
    }
    speakOf(run, step.on, ids);
    return 'next';
  }
  const all = whole(quantity(run, step.n));
  if (all === null) return MANUAL('Put or remove the counters (the engine could not work out how many).');
  const ids = objectsOf(run, step.on);
  // What players get, in the order each chose where two or more effects change it (CR 616.1; picks in memo.scr), before any is put.
  const picks = Array.isArray(run.memo.scr) ? [...(run.memo.scr as number[])] : [];
  if (answers?.[0]?.k === 'replacement') picks.push(answers[0].choice);
  const picker = { picks, used: 0 };
  const given = new Map<Seat, ReturnType<typeof amountPlan>>();
  if (!step.remove && !asked.kinds) {
    for (const seat of playersMeant(run, step.on)) {
      const plan = amountPlan(playerCounterEffects(state, run.lib, step.kind, run.you, seat), all, picker, () => moreIsBetter(state, run.lib, seat, { k: 'counters', kind: step.kind, on: 'player' }));
      if (plan.ask) {
        run.memo.scr = picks;
        return askFor(run, orderPrompt(state, { seat, options: plan.ask.map((o) => o + ' (' + all + ' ' + step.kind + ')') }));
      }
      given.set(seat, plan);
    }
    if (picks.length > 0) run.memo.scr = null;
  }
  // Counters that were not there were not removed (CR 609.3).
  if (step.remove) began(run, 'countersRemoved');
  if (step.remove) { for (const id of ids) if (!counterStays(state, run.lib, id, step.kind)) resultLog(run).countersRemoved += forEach(Math.min(all, countersOn(getObject(state, id), step.kind)), getObject(state, id)); }
  else began(run, 'countersPut', 'gotCounter');
  const on = (id: ObjId): number => findObject(state, id)?.counters[step.kind] ?? 0;
  const had: { id: ObjId; n: number }[] = [];
  // CR 614.17, 101.2: counters a rule in force says can't be put there are not put.
  const force = step.remove ? [] : rulesInForce(state, run.lib);
  const may = (on: Target): boolean => step.remove === true || !countersForbidden(state, run.lib, on, step.kind, force);
  // Putting counters meets "twice that many" and "that many plus one" (CR 614.1a; replaceTasks.ts asks about their order).
  const own = step.own === undefined ? null : new Map(ids.map((id) => [id, Math.max(0, chars(state, run.lib, id)[step.own as 'power'] ?? 0)]));
  for (const id of ids) {
    const n = own ? own.get(id) ?? 0 : all;
    if (n === 0 && own) continue;
    if (!may({ obj: id })) continue;
    if (step.remove) { if (!counterStays(state, run.lib, id, step.kind)) changeCounters(state, { obj: id }, step.kind, -n, run.you); }
    else {
      had.push({ id, n: on(id) });
      putCounters(state, run.lib, id, step.kind, n, run.you);
    }
  }
  for (const seat of playersMeant(run, step.on)) {
    if (!may({ player: seat })) continue;
    const plan = given.get(seat);
    for (const c of plan?.applied ?? []) markUsed(state, c);
    if (step.remove || plan) changeCounters(state, { player: seat }, step.kind, step.remove ? -all : plan?.n ?? 0, run.you);
    else putPlayerCounters(state, run.lib, seat, step.kind, all, run.you);
  }
  speakOf(run, step.on, ids);
  if (had.length === 0) return 'next';
  const then = { op: '_gotCounters' as const, kind: step.kind, had };
  // Somebody is asked first in which order two effects change their number (CR 616.1): what came of it is noted after that.
  if (!state.pending) return gotCounters(run, then);
  run.memo.q.splice(1, 0, then);
  return 'next';
}

/** Notes the permanents that really got counters: none where there was no more room, or another effect put none (CR 608.2c, 609.3). */
export function gotCounters(run: Run, step: StepOf<'_gotCounters'>): Out {
  for (const { id, n } of step.had) {
    const more = (findObject(run.state, id)?.counters[step.kind] ?? 0) - n;
    if (more <= 0) continue;
    noteHere(run, 'gotCounter', id);
    // Only +1/+1 counters are ever asked after ("if you put two or more +1/+1 counters on creatures this way").
    if (step.kind === '+1/+1' && chars(run.state, run.lib, id).types.includes('creature')) resultLog(run).countersPut = (resultLog(run).countersPut ?? 0) + forEach(more, findObject(run.state, id));
  }
  return 'next';
}

/** Adds counters to, or removes them from, a permanent or a player (CR 122). by: the player who does it, for the event. */
export function changeCounters(state: GameState, on: Target, kind: string, delta: number, by?: Seat, source?: ObjId): void {
  if (delta === 0) return;
  let applied = 0;
  let many = 1;
  if ('player' in on) {
    const p = state.players[on.player];
    if (!p) return;
    if (kind === 'poison') {
      const next = Math.max(0, p.poison + delta);
      applied = next - p.poison;
      p.poison = next;
    } else {
      const cur = p.counters[kind] ?? 0;
      const next = Math.max(0, cur + delta);
      applied = next - cur;
      if (next === 0) delete p.counters[kind]; else p.counters[kind] = next;
    }
  } else {
    const obj = findObject(state, on.obj);
    if (!obj) return;
    many = howMany(obj);
    const cur = countersOn(obj, kind);
    const next = Math.max(0, cur + delta);
    applied = next - cur;
    if (next === 0) delete obj.counters[kind]; else obj.counters[kind] = next;
    // "Can't have its power or toughness increased" counts the counters there were as it began, as long as they are there (layers.ts).
    if (applied < 0) {
      for (const e of state.effects) {
        const had = e.modify.k === 'noIncrease' && 'locked' in e.affected && e.affected.locked.includes(obj.id) ? e.modify.counters : undefined;
        if (had && (had[kind] ?? 0) > next) had[kind] = next;
      }
    }
  }
  if (applied === 0) return;
  const event = emit(state, 'public', { k: 'counters', on: clone(on), kind, delta: applied, ...(many > 1 ? { many } : {}), ...(by === undefined ? {} : { by }) });
  if (source !== undefined) event.source = source;
}

/** CR 701.34a: the controller chooses any number of permanents and players that have counters; each gets one more of each kind it has. */
export function proliferate(run: Run, step: StepOf<'proliferate'>, answers: readonly Answer[] | null): Out {
  const { state, memo } = run;
  // "Proliferate X times": one after the other, each with choices of its own.
  if (step.n !== undefined && !answers) {
    const n = whole(quantity(run, step.n));
    if (n === null) return MANUAL('How many times to proliferate is not known here.');
    memo.q.splice(1, 0, ...Array.from({ length: Math.min(n, 100) }, () => ({ op: 'proliferate' as const })));
    return 'next';
  }
  const kinds = (c: Record<string, number>): string[] => Object.keys(c).filter((k) => (c[k] ?? 0) > 0);
  if (!answers && !step.settled) {
    const times = Math.min(proliferations(state, run.lib, run.you), 100);
    if (times > 1) return Array.from({ length: times }, () => ({ op: 'proliferate' as const, settled: true as const }));
  }
  if (!answers) {
    const from = state.zones.battlefield.filter((id) => kinds(getObject(state, id).counters).length > 0);
    const seats = state.players.filter((p) => isPlaying(state, p.seat) && (p.poison > 0 || kinds(p.counters).length > 0)).map((p) => p.seat);
    memo.scr = { from, seats };
    const prompts: Prompt[] = [];
    if (from.length > 0) {
      prompts.push(makePrompt(state, {
        seat: run.you, for: run.obj.id, title: 'proliferating',
        // Any number may be chosen, so a swarm is chosen as a whole (swarm.ts).
        body: { k: 'chooseObjects', from, min: 0, max: from.length, whole: true, text: 'Choose the permanents that get one more of each kind of counter they have.' + (from.some((id) => howMany(getObject(state, id)) > 1) ? ' A stack of tokens is chosen whole.' : '') },
        default: { k: 'chooseObjects', objs: [] },
      }));
    }
    for (const seat of seats) {
      prompts.push(makePrompt(state, {
        seat: run.you, for: run.obj.id, title: 'proliferating',
        body: { k: 'yesNo', text: 'Does ' + seatWord(seat) + ' get one more of each kind of counter they have?' }, default: { k: 'yesNo', yes: false },
      }));
    }
    if (prompts.length > 0) return askFor(run, prompts);
    emit(state, 'public', { k: 'proliferated', seat: run.you });
    memo.them = [];
    return 'next';
  }
  const asked = memo.scr as { from: ObjId[]; seats: Seat[] };
  const offset = asked.from.length > 0 ? 1 : 0;
  const chosen = offset === 1 ? [...new Set(chosenOf([...answers], 0))].filter((id) => asked.from.includes(id) && findObject(state, id) !== undefined) : [];
  const force = rulesInForce(state, run.lib);
  const may = (on: Target, kind: string): boolean => !countersForbidden(state, run.lib, on, kind, force);
  // "That had a counter put on them this way": only where one really was put.
  const given = chosen.filter((id) => {
    const before = clone(getObject(state, id).counters);
    for (const kind of kinds(before)) if (may({ obj: id }, kind)) putCounters(state, run.lib, id, kind, 1, run.you);
    return Object.entries(getObject(state, id).counters).some(([kind, n]) => n > (before[kind] ?? 0));
  });
  emit(state, 'public', { k: 'proliferated', seat: run.you });
  asked.seats.forEach((seat, k) => {
    const a = answers[offset + k];
    if (a?.k !== 'yesNo' || !a.yes) return;
    const p = state.players[seat];
    if (!p) return;
    for (const kind of [...(p.poison > 0 ? ['poison'] : []), ...kinds(p.counters)]) if (may({ player: seat }, kind)) putPlayerCounters(state, run.lib, seat, kind, 1, run.you);
  });
  memo.them = given;
  return 'next';
}
