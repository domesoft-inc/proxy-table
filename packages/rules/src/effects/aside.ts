// The cards an effect set aside: what "from among them", "the rest" and "if you don't, put that card
// into your hand" speak of after a look, a reveal or an exile from the top of a library (CR 608.2c).
// The instruction that showed them keeps them in the memo (Memo.aside, Memo.hits); a card that has
// moved since is a new object (CR 400.7), so what is still found under its id is still where it was left.
import { ordersOf, tuck } from './tuck.js';
import { allChars, chars } from '../characteristics.js';
import { clone } from '../clone.js';
import { copiableValuesOf } from '../copyValues.js';
import type { TotalStat } from '../ir.js';
import { matchesObjectFilter } from '../layers.js';
import { makePrompt } from '../agenda.js';
import { enterForbidden } from '../playerRules.js';
import type { Answer } from '../prompts.js';
import { protectedFrom } from '../rules.js';
import type { MoveRequest, ObjId, Seat, Target, TokenDef } from '../state.js';
import { getDef, hasBack } from '../library.js';
import { attachmentsOf, cardOf, findObject, getObject, makeObject } from '../state.js';
import type { Out, Run, StepOf } from './context.js';
import { MANUAL, askFor, filterEnv, moveAll, objectsOf, playersOfRef } from './context.js';
import { randomizeBottom } from './looks.js';
import { attach } from './permanents.js';
import { resultItems, resultObjects } from './results.js';

/** What each of these has of a stat, for a choice under a total (PromptBody chooseObjects atMost). */
export function statsOf(run: Run, ids: readonly ObjId[], stat: TotalStat): Record<ObjId, number> {
  return Object.fromEntries(ids.map((id) => [id, chars(run.state, run.lib, id)[stat] ?? 0]));
}

/** "Put the rest on the bottom of your library in a random order" (CR 401.4, 400.3): each card to its owner's zone. */
/** "That card", of what was sacrificed to pay for the ability (CR 608.2k): the card where the payment put it, while it is still there. */
export function recall(run: Run): Out {
  const paid = resultItems(run, 'sacrificed', undefined, true);
  if (paid === null) return MANUAL('That card, sacrificed to pay for this (the engine no longer knows which it was).');
  run.memo.them = paid.flatMap((x) => (x.now !== null && x.to !== 'battlefield' && findObject(run.state, x.now)?.zone === x.to ? [x.now] : []));
  return 'next';
}

export function putRest(run: Run, step: StepOf<'putRest'>): Out {
  const { state, memo } = run;
  const ids = step.all ? [...new Set([...memo.hits ?? [], ...memo.aside ?? [], ...resultObjects(run, 'exiled')])].filter((id) => findObject(state, id)?.zone === 'exile') : (step.hits ? memo.hits ?? [] : memo.aside ?? []).filter((id) => findObject(state, id) !== undefined);
  if (step.to === 'hand' || step.to === 'graveyard') {
    memo.them = moveAll(run, ids, step.to, 'effect');
    return 'next';
  }
  const said = memo.tuck;
  if (step.to === 'bottom' && said === undefined && ordersOf(run, ids).length > 0) return [{ op: '_order', ids, pos: 'bottom' }, step];
  delete memo.tuck;
  if (said) { memo.them = tuck(run, [...said.filter((id) => ids.includes(id)), ...ids.filter((id) => !said.includes(id))], 'bottom'); return 'next'; }
  const found = step.itHit ? (memo.hits ?? []).flatMap((id) => findObject(state, id)?.card ?? []) : undefined;
  const moved: ObjId[] = [];
  const owners = new Map(ids.map((id) => [id, getObject(state, id).owner]));
  for (const seat of new Set(owners.values())) {
    const under = moveAll(run, ids.filter((id) => owners.get(id) === seat), 'library', 'effect', { pos: 'bottom' });
    if (step.to === 'bottomRandom') randomizeBottom(state, seat, under);
    moved.push(...under);
  }
  memo.them = found ? found.flatMap((k) => { const now = state.cards[k]?.obj; return typeof now === 'string' && moved.includes(now) ? [now] : []; }) : moved;
  return 'next';
}

/** What an Aura put onto the battlefield could enchant: nothing is targeted, so hexproof does not matter (CR 303.4f, 702.5a). */
function hostsFor(run: Run, id: ObjId, seat: Seat, beside: readonly ObjId[] = []): Target[] | null {
  const { state, lib } = run;
  const d = chars(state, lib, id);
  if (!d.subtypes.includes('Aura')) return null;
  const enchant = d.abilities.map((a) => a.ir).find((a) => a.kind === 'keyword' && a.kw === 'enchant');
  if (!enchant || enchant.kind !== 'keyword') return null;
  const arg = (enchant.arg ?? '').toLowerCase();
  if (!enchant.filter) {
    if (!/player|opponent/.test(arg)) return null;
    return state.players.flatMap((p, i): Target[] => (p.status !== 'playing' || (arg.includes('opponent') && i === seat) ? [] : [{ player: i as Seat }]));
  }
  const f = enchant.filter;
  return (f.zone ?? 'battlefield') !== 'battlefield' ? null : allChars(state, lib, 'battlefield')
    .filter((h) => h.id !== id && !beside.includes(h.id) && matchesObjectFilter(state, f, h, seat, id, filterEnv(run)) && !protectedFrom(state, h, d)).map((h) => ({ obj: h.id }));
}

/** The same table with this card on the battlefield with its other face up: what a card returned "transformed" enchants is what that face says (CR 712.14a, 303.4i). */
export function asTurned(run: Run, id: ObjId, seat: Seat): Run {
  const obj = getObject(run.state, id);
  const card = cardOf(run.state, obj);
  if (!card || !hasBack(getDef(run.lib, card.def))) return run;
  const as = { ...obj, zone: 'battlefield' as const, controller: seat, face: 'back' as const };
  return { ...run, state: { ...run.state, objects: { ...run.state.objects, [id]: as } } };
}

/** The card as what the instruction that puts it onto the battlefield makes of it ("It's an Aura enchantment with enchant ..."). */
export function asMade(run: Run, id: ObjId, seat: Seat, effects: readonly MoveRequest['effect'][]): Run {
  const { state } = run;
  const as = { ...getObject(state, id), zone: 'battlefield' as const, controller: seat };
  const of = effects.flatMap((e, i) => (e ? [{ ...e, id: 'entering' + String(i), timestamp: state.nextTimestamp + i, affected: { locked: [id] } }] : []));
  return { ...run, state: { ...state, objects: { ...state.objects, [id]: as }, effects: [...state.effects, ...of] } };
}

/** Whether an Aura about to be put onto the battlefield attached to that permanent can enchant it (CR 303.4i); true of anything that is no Aura. */
export function auraMayGoOn(run: Run, id: ObjId, seat: Seat, host: ObjId): boolean {
  return hostsFor(run, id, seat)?.some((h) => 'obj' in h && h.obj === host) ?? true;
}

/** Whether it is an Aura that can enchant that player (CR 303.4, 702.5d). */
export const auraMayGoOnPlayer = (run: Run, id: ObjId, controller: Seat, player: Seat): boolean => hostsFor(run, id, controller)?.some((h) => 'player' in h && h.player === player) ?? false;

/** Whether a token of that kind has something to enchant as it is created; true of any that is no Aura, and of one the engine cannot judge. One that has nothing is not created (CR 303.4g). */
export function tokenHasHost(run: Run, def: TokenDef, seat: Seat): boolean {
  if (!def.values.subtypes.includes('Aura')) return true;
  const id = 'entering';
  const as = makeObject({ id, kind: 'token', owner: seat, controller: seat, zone: 'battlefield', timestamp: run.state.nextTimestamp, tokenDef: def });
  return hostsFor({ ...run, state: { ...run.state, objects: { ...run.state.objects, [id]: as } } }, id, seat)?.length !== 0;
}

/** Of cards an instruction is about to put onto the battlefield, those that can go there: not one that a rule keeps from entering (CR 614.17a), nor an Aura with nothing to enchant, which stays where it is (CR 303.4g) or goes where the instruction puts the rest. One that is attached by what follows is not judged here. */
export function ableToEnter(run: Run, ids: readonly ObjId[], seat: Seat): ObjId[] {
  const next = attachedNext(run);
  return ids.filter((id) => !enterForbidden(run.state, run.lib, getObject(run.state, id), seat) && (next || hostsFor(run, id, seat)?.length !== 0));
}

/** "Put it onto the battlefield, then attach it to ...": what an Aura enchants is said by a later instruction. */
const attachedNext = (run: Run): boolean => run.memo.q.slice(1).some((s) => s.op === 'attach');

/** What is left to do once these have been put onto the battlefield together: who controls an Aura among them says what it enchants (CR 303.4f). */
export function thenEnchant(run: Run, moved: readonly ObjId[]): Out {
  const { state, lib } = run;
  const ids = attachedNext(run) ? [] : moved.filter((id) => findObject(state, id)?.zone === 'battlefield' && !getObject(state, id).attachedTo && chars(state, lib, id).subtypes.includes('Aura'));
  return ids.length === 0 ? 'next' : [{ op: '_auraTokens', ids, beside: [...moved] }];
}

/** Auras just created or put there: tokens that are copies of one, cards an instruction found: the player each enters under says what it enchants (CR 303.4f), and never something created with it. */
export function auraTokens(run: Run, step: StepOf<'_auraTokens'>, answers: Answer[] | null): Out {
  const { state, lib } = run;
  const hosts = auraHosts(run, step.ids.filter((id) => findObject(state, id) !== undefined), (id) => chars(state, lib, id).controller, answers, step.beside);
  if (hosts === 'asked') return hosts;
  for (const [id, to] of hosts) {
    if (to && 'obj' in to) attach(state, lib, id, to.obj);
    else if (to) getObject(state, id).attachedTo = { ...to };
  }
  return 'next';
}

/**
 * Where the Auras among cards about to be put onto the battlefield go (CR 303.4f): their controller
 * chooses what each enchants, one after the other; one with nothing to enchant stays where it is
 * (null; CR 303.4g). An Aura whose enchant ability the engine cannot judge has no entry. 'asked':
 * a question is open, and the answers so far are kept in the memo.
 */
export function auraHosts(run: Run, ids: readonly ObjId[], seatOf: (id: ObjId) => Seat, answers: Answer[] | null, beside: readonly ObjId[] = [], creaturesOnly = false, as: (id: ObjId, seat: Seat) => Run = () => run): Map<ObjId, Target | null> | 'asked' {
  const { state, memo } = run;
  const kept = memo.scr as { hosts?: [ObjId, Target | null][] } | null;
  const done = new Map<ObjId, Target | null>(kept && Array.isArray(kept.hosts) ? kept.hosts : []);
  let given = answers;
  for (const id of ids) {
    if (done.has(id)) continue;
    const seat = seatOf(id);
    const all = hostsFor(as(id, seat), id, seat, beside);
    if (all === null) continue;
    const hosts = creaturesOnly ? all.filter((h) => 'obj' in h && chars(state, run.lib, h.obj).types.includes('creature')) : all;
    const a = given?.[0];
    given = null;
    const said: Target | undefined = a?.k === 'chooseObjects' && a.objs[0] !== undefined ? { obj: a.objs[0] } : a?.k === 'choosePlayer' ? { player: a.seat } : undefined;
    const legal = said && hosts.find((h) => ('obj' in h ? 'obj' in said && h.obj === said.obj : 'player' in said && h.player === said.player));
    if (legal || hosts.length < 2) { done.set(id, legal ?? hosts[0] ?? null); continue; }
    memo.scr = { hosts: [...done] } as never;
    const text = 'Choose what ' + chars(state, run.lib, id).name + ' is attached to.';
    const objs = hosts.flatMap((h) => ('obj' in h ? [h.obj] : []));
    askFor(run, makePrompt(state, objs.length > 0
      ? { seat, for: run.obj.id, title: 'choosing what an Aura enchants', body: { k: 'chooseObjects', from: objs, min: 1, max: 1, text }, default: { k: 'chooseObjects', objs: objs.slice(0, 1) } }
      : { seat, for: run.obj.id, title: 'choosing what an Aura enchants', body: { k: 'choosePlayer', options: hosts.flatMap((h) => ('player' in h ? [h.player] : [])), text }, default: { k: 'choosePlayer', seat: (hosts[0] as { player: Seat }).player } }));
    return 'asked';
  }
  return done;
}

/** "Choose target creature you control.": what follows speaks of it (CR 608.2c); a target no longer legal is nobody's (CR 608.2b). */
export function aim(run: Run, step: StepOf<'aim'>): Out {
  run.memo.them = objectsOf(run, step.what);
  const { them } = run.memo;
  const one = step.note === 'copy' ? findObject(run.state, them[0] ?? '') : undefined;
  if (step.note === 'copy') run.memo.copied = one ? clone(copiableValuesOf(run.state, run.lib, one)) : null;
  if (step.note === 'attached') run.memo.worn = them.flatMap((id) => attachmentsOf(run.state, { obj: id }).map((o) => o.id));
  run.memo.aimed = true;
  // "~ deals 3 damage to any target at the beginning of the next end step": what waits is about that permanent or player (CR 115.4, 603.7c); no longer legal, about nobody (CR 608.2b).
  if (step.what.t === 'target' && step.what.req.what === 'any') {
    const seat = playersOfRef(run, step.what)[0];
    run.st.bindings.aimedAt = them[0] !== undefined ? { obj: them[0] } : seat !== undefined ? { player: seat } : { n: 0 };
  }
  return 'next';
}
