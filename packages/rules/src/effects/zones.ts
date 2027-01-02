// Moving permanents and cards: destroy, exile, sacrifice, return to hand, put somewhere (CR 701.8,
// 701.21, 400).
import { chooseAttacked, enterAttacking } from './attackWhat.js';
import { UNDER_IN_ORDER, randomizeBottom } from './looks.js';
import { noteBend } from '../bends.js';
import { makePrompt } from '../agenda.js';
import type { CardType, Derived } from '../state.js';
import { allChars, chars, controllerOf } from '../characteristics.js';
import type { ObjectFilter, Ref, StepIR } from '../ir.js';
import { matchBody, matchesObjectFilter } from '../layers.js';
import type { Answer, Prompt } from '../prompts.js';
import { clone } from '../clone.js';
import { defenderFor } from '../combat.js';
import { emit } from '../events.js';
import type { GameObject, MoveRequest, ObjId, Seat, Target } from '../state.js';
import { cantBeMadeToSacrifice } from '../playerRules.js';
import { grantCast } from '../castWays.js';
import { apnapOrder, findObject, getObject, hasKeyword, hasType, isPlaying, isToken, opponentsOf, tally } from '../state.js';
import { newId } from '../rng.js';
import { drawAtRandom } from './choices.js';
import type { Out, Run, StepOf } from './context.js';
import { noteActed } from './acted.js';
import { MANUAL, askFor, chosenOf, filterEnv, moveAll, objectsAfterCost, objectsOf, onBattlefield, players, quantity, whole, withoutObject } from './context.js';
import { asEntering, orderPrompt } from '../replace.js';
import { settleDestruction, type Saves } from '../destruction.js';
import { moveNoted, resultLog, vanished } from './results.js';
import { ableToEnter, asMade, asTurned, auraHosts, auraMayGoOn, auraMayGoOnPlayer, thenEnchant } from './aside.js';
import { ordersOf, tuck } from './tuck.js';
import { hasOtherFace, boundToDay } from '../dayNight.js';
import { attach, turnUpsideDown } from './permanents.js';
import { exileLinked } from './linked.js';
import { loosen, loosenShared, readyToChoose, refill, shownOf, single, withParts } from '../swarm.js';
import { noteLinks } from '../linked.js';
import { movedTo, playersOfRef, sourceDerived } from './context.js';

export function destroy(run: Run, step: StepOf<'destroy'>, answers: Answer[] | null): Out {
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
    return o.zone === 'battlefield' && !hasKeyword(chars(state, lib, id), 'indestructible');
  });
  // What stands in for it, and which of several (CR 616.1): asked before anything is destroyed.
  const asked = memo.scr as { saves: Saves; about: ObjId; options: string[] } | null;
  const saves: Saves = { ...asked?.saves };
  if (asked && answers?.[0]?.k === 'replacement') saves[asked.about] = asked.options[answers[0].choice] ?? '';
  const never = step.noRegenerate;
  const settled = settleDestruction(state, lib, ids, { noRegenerate: (id) => never === true || (never !== undefined && matchesObjectFilter(state, never, chars(state, lib, id), run.you, run.self, filterEnv(run))) }, saves);
  if ('ask' in settled) {
    memo.scr = { saves, about: settled.about, options: settled.options } as never;
    return askFor(run, orderPrompt(state, settled.ask, settled.about));
  }
  memo.scr = null;
  const destroyed = moveNoted(run, 'destroyed', settled.goes, 'graveyard', 'destroy');
  // What was not destroyed (indestructible, regenerated, replaced) is still what the text
  // goes on about: "Destroy target permanent. Its controller creates ..." (CR 608.2c).
  memo.them = [...destroyed, ...all.filter((id) => findObject(state, id)?.zone === 'battlefield'), ...vanished(run)];
  return 'next';
}

/** "Regenerate target creature": one shield for this turn (CR 701.19a). */
export function regenerate(run: Run, step: StepOf<'regenerate'>): Out {
  const { state, memo } = run;
  const ids = objectsOf(run, step.what).filter((id) => findObject(state, id)?.zone === 'battlefield');
  // "When it regenerates this way" (CR 603.7c): the shield has a name the trigger after it waits for.
  const told = step.told && ids.length === 1 ? newId(state, 'rg', () => false) : null;
  if (step.told) memo.shield = told;
  // Two of the same words of the same player come to the same: nobody is asked which is used (destruction.ts).
  const next = JSON.stringify(memo.q[1] ?? null);
  const mark = told === null ? [] : [{ id: told, how: JSON.stringify([run.you, next, next.includes('"self"') ? run.self : null]), by: sourceDerived(run)?.name ?? '' }];
  for (const id of ids) {
    const o = getObject(state, id);
    const now = o.regeneration?.turn === state.turn.number ? o.regeneration : undefined;
    o.regeneration = { turn: state.turn.number, n: (now?.n ?? 0) + (step.cant ? 0 : 1), ...(step.cant || now?.cant ? { cant: true as const } : {}), ...(told || now?.told ? { told: [...(now?.told ?? []), ...mark] } : {}) };
  }
  memo.them = ids;
  return 'next';
}

export function exile(run: Run, step: StepOf<'exile'>): Out {
  const { memo } = run;
  // "until ~ leaves the battlefield", "exiled with ~", "face down" (effects/linked.ts).
  if (step.until || step.linked || step.faceDown) return exileLinked(run, step);
  // "From your graveyard": a card is in its owner's (CR 404.2).
  const ids = objectsOf(run, step.what).filter((id) => { const o = findObject(run.state, id); return step.from === undefined || (o?.zone === step.from && o.owner === run.you); });
  if (step.tokensToo) {
    // Counted before anything moves, so that all go at once; what is face down has no name (CR 201.2a, 708.2).
    const like = ids.map((id) => chars(run.state, run.lib, id)).filter((d) => d.name !== '');
    for (const d of allChars(run.state, run.lib, 'battlefield')) if (isToken(getObject(run.state, d.id)) && !ids.includes(d.id) && like.some((x) => x.name === d.name && x.controller === d.controller)) ids.push(d.id);
  }
  memo.them = moveNoted(run, 'exiled', ids, 'exile', 'effect');
  memo.them.push(...vanished(run));
  if (step.castFor) {
    noteBend(run.state, run.you, 'air');
    // Each card for its own owner; what is not a card (a token, a spell's copy) ceases to exist and is offered nothing.
    for (const id of memo.them) {
      const o = findObject(run.state, id);
      if (o?.kind === 'card' && o.zone === 'exile') grantCast(run.state, [id], o.owner, 'permanent', { cost: step.castFor, spellsOnly: true });
    }
  }
  if (step.thenDraw && memo.them.length > 0) return [{ op: 'draw', who: step.thenDraw, n: 1 }];
  return 'next';
}

export function sacrifice(run: Run, step: StepOf<'sacrifice'>): Out {
  const { state, lib, memo } = run;
  // CR 701.21a: only its controller can sacrifice a permanent.
  const ids = objectsOf(run, step.what).filter((id) => {
    const o = getObject(state, id);
    return o.zone === 'battlefield' && (step.byController === true || controllerOf(state, lib, o) === run.you) && !cantBeMadeToSacrifice(state, lib, id);   // CR 101.2
  });
  memo.them = moveNoted(run, 'sacrificed', ids, 'graveyard', 'sacrifice');
  memo.them.push(...vanished(run));
  return 'next';
}

/** Of some permanents those tied for the greatest power or mana value among them; all of them when nothing is asked. */
export function ofGreatest(all: Derived[], stat: 'power' | 'manaValue' | undefined, among: Derived[] = all): Derived[] {
  if (!stat || all.length === 0) return all;
  const most = Math.max(...among.map((d) => d[stat] ?? 0));
  return all.filter((d) => (d[stat] ?? 0) === most);
}

// --- sacrifice by choice ---------------------------------------------------------------------

/** A sacrifice several players make at the same time as it stands: of permanents each of them controls, with nothing else hanging on it. */
export const sacrificedTogether = (s: StepIR | undefined): s is Extract<StepIR, { op: 'playerSacrifices' }> =>
  s?.op === 'playerSacrifices' && s.who === 'thatPlayer' && !s.whoRef && typeof s.n === 'number' && !s.rest && !s.exploits && s.elseDiscard === undefined;

/**
 * "Each opponent may sacrifice a creature" (CR 101.4, 701.21a): those who do choose in turn order, then
 * all of it is sacrificed together. Who really sacrificed something is kept for "each opponent who doesn't" (memo.doers).
 */
export function sacrificeTogether(run: Run, step: StepOf<'_sacrificeTogether'>, answers: Answer[] | null): Out {
  const out = playerSacrifices(run, step.step, answers, step.seats.filter((seat) => isPlaying(run.state, seat)));
  if (out !== 'next') return out;
  const log = resultLog(run);
  const gone = log.objs.filter((o) => o.of === 'sacrificed' && o.at === log.ran.sacrificed).map((o) => o.lki.controller);
  if (!run.memo.retold) run.memo.doers = step.seats.filter((seat) => gone.includes(seat));
  return 'next';
}

/** among: exactly these players sacrifice, whoever the instruction names (sacrificeTogether). */
export function playerSacrifices(run: Run, step: Extract<StepIR, { op: 'playerSacrifices' }>, answers: Answer[] | null, among?: readonly Seat[]): Out {
  const { state, lib, memo } = run;
  // "sacrifices all ...": more than any battlefield holds, so every one that fits and nothing to choose.
  const each = step.all ? Number.MAX_SAFE_INTEGER : whole(quantity(run, step.n));
  if (each === null) return MANUAL('Each of those players sacrifices (the engine could not work out how many).');
  const seats = among ?? players(run, step.who, step.whoRef);
  const fitting = (seat: Seat) => {
    // ("That dealt damage to you" is said of the controller of this ability, whoever sacrifices.)
    const theirs = (f: ObjectFilter): Derived[] => allChars(state, lib, 'battlefield').filter((d) => d.controller === seat && matchesObjectFilter(state, { ...f, controller: 'any' }, d, f.hasDealtDamage?.to === 'you' ? run.you : seat, run.self, filterEnv(run)));
    const all = theirs(step.filter);
    if (step.rest) return all.filter((d) => !memo.them.includes(d.id));
    return ofGreatest(all, step.greatest, step.greatestOf ? theirs(step.greatestOf) : all);
  };
  // "A tenth of the creatures they control, rounded up": of all of them, also one that can't be sacrificed (CR 107.1a).
  const count = (seat: Seat): number => (step.share ? Math[step.share.up ? 'ceil' : 'floor'](tally(fitting(seat)) / step.share.of) : each);
  const options = (seat: Seat): ObjId[] => fitting(seat).map((d) => d.id)
    .filter((id) => !cantBeMadeToSacrifice(state, lib, id));   // CR 101.2: what can't be sacrificed is not among the choices
  const size = (ids: readonly ObjId[]): number => tally(ids.map((id) => getObject(state, id)));
  const held = memo.scr as { asked: Seat[]; lots: Record<Seat, ObjId[]>; lotOf?: Record<Seat, number> } | null;
  /** What goes without being asked about: parts of a swarm (swarm.ts). */
  const lots: Record<Seat, ObjId[]> = answers ? held?.lots ?? {} : {};
  if (!answers) {
    // CR 701.21a, 101.4: each player chooses, in APNAP order, then all are sacrificed at once.
    const prompts: Prompt[] = [];
    const asked: Seat[] = [];
    for (const seat of seats) {
      const most = count(seat);
      if (most === 0 || size(options(seat)) <= most) continue;
      // One out of a swarm is one creature sacrificed, not all of it (swarm.ts).
      const lot = lots[seat] = readyToChoose(state, options(seat), most);
      const n = most - size(lot);
      const from = options(seat).filter((id) => !lot.includes(id));
      if (n === 0) continue;
      asked.push(seat);
      prompts.push(makePrompt(state, {
        seat, title: 'choosing what to sacrifice',
        body: { k: 'chooseObjects', from, min: n, max: n, text: 'Sacrifice ' + (n === 1 ? 'one of these' : n + ' of these') + '.' },
        default: { k: 'chooseObjects', objs: from.slice(0, n) },
      }));
    }
    if (prompts.length > 0) {
      memo.scr = { asked, lots, lotOf: Object.fromEntries(Object.entries(lots).map(([seat, lot]) => [seat, size(lot)])) };
      return askFor(run, prompts);
    }
  }
  const asked = answers ? held?.asked ?? [] : [];
  const all: ObjId[] = [];
  // "Each opponent who can't loses 3 life": who has too few of them.
  memo.missed = seats.filter((seat) => size(options(seat)) < (step.all ? 1 : count(seat)));
  for (const seat of seats) {
    const most = count(seat);
    if (size(options(seat)) <= most) { all.push(...options(seat)); continue; }
    const k = asked.indexOf(seat);
    const lot = refill(state, lots[seat] ?? [], held?.lotOf?.[seat] ?? size((lots[seat] ?? []).filter((id) => options(seat).includes(id))), options(seat), k >= 0 ? chosenOf(answers, k) : []);
    all.push(...lot);
    const from = options(seat).filter((id) => !lot.includes(id));
    const n = most - size(lot);
    const chosen = k >= 0 ? [...new Set(chosenOf(answers, k))].filter((id) => from.includes(id)).slice(0, n) : [];
    // What was chosen and is gone by a fix is made up for, out of a swarm with no more than is missing.
    all.push(...refill(state, chosen, n, from, []));
  }
  const without = step.elseDiscard === undefined ? [] : seats.filter((seat) => options(seat).length === 0);
  // Told before the creature goes, so that one that exploits itself still sees it (CR 702.110b).
  if (step.exploits && all.length > 0 && run.self !== null && findObject(state, run.self)?.zone === 'battlefield') noteActed(state, run.self, 'exploits', { given: all[0] as ObjId });
  const gone = moveNoted(run, 'sacrificed', all, 'graveyard', 'sacrifice');
  if (!step.rest) memo.them = [...gone, ...vanished(run)];
  if (without.length === 0) return 'next';
  return without.map((seat) => {
    run.st.bindings['cant' + seat] = { player: seat };
    return { op: 'discard' as const, who: 'thatPlayer' as const, whoRef: { t: 'bound' as const, name: 'cant' + seat }, n: step.elseDiscard as number };
  });
}

/**
 * "Sacrifice an artifact, a creature, and a land" (CR 701.21a): a different permanent for each, chosen one after the other, then all
 * sacrificed at once. As many as there can be (CR 609.3): an artifact creature is no choice for the artifact where nothing else is a creature and another artifact is there.
 */
export function sacrificeKinds(run: Run, step: StepOf<'_sacrificeKinds'>, answers: Answer[] | null): Out {
  const { state, lib, memo, you } = run;
  const held = (memo.scr ?? null) as { done: (ObjId | null)[]; at: number } | null;
  const mine = (): Derived[] => allChars(state, lib, 'battlefield').filter((d) => d.controller === you && !cantBeMadeToSacrifice(state, lib, d.id));
  // One out of a swarm is one permanent given up, and there may be another of it for the next kind (swarm.ts).
  if (held === null && !answers) loosen(state, allChars(state, lib, 'battlefield').filter((d) => d.controller === you && step.kinds.some((k) => d.types.includes(k))).map((d) => d.id), step.kinds.length);
  /** What was chosen for each kind so far; null where nothing is, or what was is no choice any more (a fix while another kind was asked about). */
  const now = mine();
  const done = step.kinds.map((k, i) => { const id = held?.done[i] ?? null; return now.some((d) => d.id === id && d.types.includes(k)) ? id : null; });
  let at = answers && held ? held.at : null;
  for (;;) {
    const could = mine().filter((d) => !done.includes(d.id));
    // The kind the answer is about, then the first that has nothing yet and something for it.
    const i = at ?? step.kinds.findIndex((k, j) => done[j] === null && could.some((d) => d.types.includes(k)));
    const kind = step.kinds[i];
    if (kind === undefined) break;
    const later = step.kinds.filter((_k, j) => j !== i && done[j] === null);
    const from = could.filter((d) => d.types.includes(kind));
    const filled = (without: ObjId | null): number => mostOfKinds(later, could.filter((d) => d.id !== without).map((d) => later.map((k) => d.types.includes(k))));
    const rest = from.map((d) => filled(d.id));
    const most = Math.max(...rest);
    const options = from.filter((_d, j) => rest[j] === most).map((d) => d.id);
    const said = at === null ? undefined : chosenOf(answers, 0)[0];
    if (at !== null || options.length < 2) { done[i] = said !== undefined && options.includes(said) ? said : options[0] ?? null; at = null; continue; }
    memo.scr = { done, at: i };
    return askFor(run, makePrompt(state, {
      seat: you, for: run.obj.id, title: 'choosing what to sacrifice',
      body: { k: 'chooseObjects', from: options, min: 1, max: 1, text: 'Sacrifice one of these for the ' + kind + '.' },
      default: { k: 'chooseObjects', objs: options.slice(0, 1) },
    }));
  }
  const all = done.filter((id): id is ObjId => id !== null && findObject(state, id)?.zone === 'battlefield');
  for (const id of all) single(state, id);
  memo.them = [...moveNoted(run, 'sacrificed', all, 'graveyard', 'sacrifice'), ...vanished(run)];
  return 'next';
}

/** How many of some kinds can have a permanent of their own, of permanents that are each of some of them. */
function mostOfKinds(kinds: readonly CardType[], are: readonly boolean[][]): number {
  // Those that are the same kinds are alike, and no more of them count than there are kinds.
  const alike = new Map<string, { is: boolean[]; n: number }>();
  for (const is of are) { const had = alike.get(is.join()); if (had) had.n += 1; else alike.set(is.join(), { is, n: 1 }); }
  const groups = [...alike.values()];
  const from = (k: number): number => {
    if (k >= kinds.length) return 0;
    let best = from(k + 1);
    for (const g of groups) if (g.is[k] && g.n > 0) { g.n -= 1; best = Math.max(best, 1 + from(k + 1)); g.n += 1; }
    return best;
  };
  return from(0);
}

/** What an instruction about where things go moves. The spell or ability that is resolving goes where it does in the end (CR 608.2n), unless it is told to go by itself: "return ~ to its owner's hand". */
const movable = (run: Run, id: ObjId, what: Ref): boolean => id !== run.obj.id || (what.t === 'self' && run.st.kind === 'spell');

const toMove = (run: Run, what: Ref): ObjId[] => objectsAfterCost(run, what).filter((id) => movable(run, id, what) || id === run.st.paid.source);

export function returnToHand(run: Run, step: StepOf<'returnToHand'>): Out {
  const { state, memo } = run;
  const ids = toMove(run, step.what);
  const there = onBattlefield(state, ids);
  memo.them = moveNoted(run, 'returned', ids, 'hand', 'effect');
  memo.them.push(...withoutObject(state, there));
  return 'next';
}

/** Where the cards chosen go, for the question (CR 608.2d). */
function movedFor(step: StepOf<'move'>, many: boolean): string {
  if (step.to === 'battlefield') return ' to put onto the battlefield' + (step.tapped ? ' tapped' : '') + (step.under === 'you' ? ' under your control' : '');
  if (step.to === 'hand') return many ? " to put into their owners' hands" : " to put into its owner's hand";
  return step.to === 'exile' ? ' to exile' : step.to === 'library' ? ' to put into a library' : step.to === 'graveyard' ? ' to put into a graveyard' : '';
}

/** Whether the libraries all these cards go into are shuffled by what comes next, with nothing but more cards put there before it. */
function shuffledNext(run: Run, ids: readonly ObjId[]): boolean {
  const after = run.memo.q.slice(1).find((s) => s.op !== 'move' || s.to !== 'library');
  if (after?.op !== 'shuffle') return false;
  const seats = players(run, after.who);
  return ids.every((id) => seats.includes(getObject(run.state, id).owner));
}

export function move(run: Run, step: StepOf<'move'>, answers: Answer[] | null): Out {
  const { state, memo } = run;
  let ids = toMove(run, step.what);
  // "Return ~ from your graveyard": a card that is no longer there stays where it is (CR 400.7).
  if (step.from !== undefined) ids = ids.filter((id) => getObject(state, id).zone === step.from);
  // An Aura with nothing to enchant can't be the one that is put there (CR 303.4g).
  // Judged for whoever will control it there.
  if (step.pick && step.to === 'battlefield' && !step.attachTo) {
    const under = step.under === 'you' ? run.you : step.under === 'thatPlayer' ? players(run, 'thatPlayer')[0] : undefined;
    ids = ids.filter((id) => ableToEnter(run, [id], under ?? getObject(state, id).owner).length > 0);
  }
  if (step.pick) {
    // "a creature card discarded this way", "up to three ...": the controller chooses which as the
    // effect resolves (CR 608.2d); with fewer than asked for, as many as there are (CR 609.3).
    const n = whole(quantity(run, step.pick.n));
    if (n === null) return MANUAL('Choose which of them to move (the engine could not work out how many).');
    const size = (list: readonly ObjId[]): number => tally(list.map((id) => getObject(state, id)));
    // What was asked about stays what can be chosen: "them" names a swarm by its first part only, and it was divided for the question.
    const held = answers ? (memo.scr as { from?: ObjId[]; lot?: ObjId[]; lotOf?: number } | null) : null;
    if (held?.from) ids = held.from.filter((id) => findObject(state, id) !== undefined);
    // One out of a swarm is one of them (swarm.ts); of very many the rest is not asked about, and is chosen already (lot).
    let lot: ObjId[] = [];
    if (!answers && !step.pick.random) {
      const upTo = step.pick.upTo === true;
      const all = ids;
      ids = withParts(state, all, () => { if (upTo) loosenShared(state, [all], shownOf(n)); else lot = readyToChoose(state, all, n); });
    } else if (held?.lot) lot = refill(state, held.lot, held.lotOf ?? 0, ids, chosenOf(answers, 0));
    const from = ids;
    const lotOf = size(lot);
    ids = ids.filter((id) => !lot.includes(id));
    const max = Math.min(n - lotOf, step.pick.random || !step.pick.upTo ? size(ids) : ids.length);
    const min = step.pick.upTo ? 0 : max;
    if (step.pick.random) {
      ids = drawAtRandom(run, ids, max);
    } else if (!answers && max > 0 && (min < max || size(ids) > max)) {
      memo.scr = { from, lot, lotOf };
      return askFor(run, makePrompt(state, {
        seat: run.you, for: run.obj.id, title: 'choosing for an effect',
        body: { k: 'chooseObjects', from: ids, min, max, text: 'Choose ' + (min === max ? (max === 1 ? 'one of these' : max + ' of these') : 'up to ' + max + ' of these') + movedFor(step, max > 1) + '.' },
        default: { k: 'chooseObjects', objs: ids.slice(0, min) },
      }));
    }
    const all = ids;
    let chosen = step.pick.random ? ids : answers ? [...new Set(chosenOf(answers, 0))].filter((id) => all.includes(id)).slice(0, max) : all.slice(0, max);
    // What was chosen and is gone by a fix is made up for, out of a swarm with no more than is missing.
    if (min > 0 && size(chosen) < min) chosen = refill(state, chosen, min, all, []);
    ids = [...lot, ...chosen];
  }
  // "Just beneath the top X cards, where X is the result": as many cards above it as the die showed.
  const rolled = run.st.bindings.rolled;
  const over: Partial<MoveRequest> = { pos: step.pos === 'rolled' ? (rolled && 'n' in rolled ? rolled.n : 0) : step.pos ?? 'top', tapped: step.tapped === true };
  if (step.markSource && run.self !== null) over.putBy = run.self;
  // The counters each of them enters with, where that is not the same for all.
  const extra: Record<ObjId, Record<string, number>> = {};
  const made = { source: run.self, controller: run.you, cda: false, duration: 'permanent' as const, createdTurn: state.turn.number, origin: 'resolved' as const };
  if (step.to === 'battlefield') {
    if (step.onlyTypes) over.effect = { layer: '4', ...made, modify: { k: 'setTypes', supertypes: null, types: [...step.onlyTypes], subtypes: step.asAura ? ['Aura'] : null } };
    if (step.asAura) over.alsoEffects = [...(step.keeps ? [] : [{ layer: '6' as const, ...made, modify: { k: 'removeAbilities' as const, which: 'all' as const } }]), { layer: '6', ...made, modify: { k: 'addAbilities', abilities: step.asAura } }];
    if (step.under === 'you') over.controller = run.you;
    if (step.under === 'thatPlayer') {
      // "under that player's control": the player the effect speaks of; nobody told, nothing guessed.
      const that = players(run, 'thatPlayer')[0];
      if (that === undefined) return MANUAL('Put it onto the battlefield under the control of the player the card speaks of.');
      over.controller = that;
    }
    const only = step.countersIf;
    const first = ids[0];
    // What it will be there, with what the battlefield makes of it (CR 614.12), and not what it is in the graveyard.
    const entrant = (id: ObjId): GameObject => { const o = getObject(state, id); return !step.faceDown ? o : { ...o, status: { ...o.status, faceDown: true }, ...(step.faceDown === true ? {} : { downAs: step.faceDown }) }; };
    const will = first !== undefined && only !== undefined ? asEntering(state, run.lib, entrant(first), over.controller ?? getObject(state, first).owner) : null;
    const fits = only === undefined || (will !== null && matchBody(state, { ...only, controller: 'any' }, will, run.you, run.self, filterEnv(run)));
    if (step.counters && fits) over.counters = { [step.counters.kind]: step.counters.n };
    for (const x of step.entersWith ?? []) {
      const n = whole(quantity(run, x.n));
      if (n === null) return MANUAL('Put it onto the battlefield (the engine could not work out with how many counters).');
      if (n <= 0) continue;
      const fit = x.if;
      const ones = fit === undefined ? ids : ids.filter((id) => matchBody(state, { ...fit, controller: 'any' }, asEntering(state, run.lib, entrant(id), over.controller ?? getObject(state, id).owner), run.you, run.self, filterEnv(run)));
      for (const id of ones) extra[id] = { ...(extra[id] ?? over.counters), [x.kind]: (extra[id] ?? over.counters)?.[x.kind] === undefined ? n : ((extra[id] ?? over.counters)?.[x.kind] as number) + n };
    }
    if (step.faceDown) {
      // Nothing of the card itself counts as it enters, so an Aura needs nothing to enchant (CR 708.3); the counters it is to enter with it has.
      memo.them = moveNoted(run, 'entered', ids, 'battlefield', 'effect', { ...over, faceDown: true, ...(step.faceDown === true ? {} : { downAs: step.faceDown }) }, (id) => (extra[id] ? { counters: extra[id] } : {}));
      return 'next';
    }
  }
  // CR 712.14a: a card without another face to enter with stays where it is.
  if (step.transformed) ids = ids.filter((id) => hasOtherFace(state, run.lib, getObject(state, id)));
  // CR 303.4f-g: an Aura that is not told what it goes on enchants what its controller chooses, or stays where it is.
  const next = memo.q[1];
  let hosts: Map<ObjId, Target | null> | null = null;
  if (step.attachTo) {
    // CR 303.4i: an Aura that can't enchant what it would be attached to stays where it is; with nothing there, so does any Aura.
    const host = objectsOf(run, step.attachTo).find((id) => getObject(state, id).zone === 'battlefield');
    // "... attached to target opponent" (CR 303.4, 702.5d).
    const player = host === undefined ? playersOfRef(run, step.attachTo)[0] : undefined;
    // Judged as what it will be there: with its other face up, or what this instruction makes of it.
    const as = (id: ObjId): Run => {
      const seat = over.controller ?? getObject(state, id).owner;
      return step.transformed ? asTurned(run, id, seat) : step.asAura ? asMade(run, id, seat, [over.effect, ...(over.alsoEffects ?? [])]) : run;
    };
    const goesOn = (id: ObjId): Target | null => {
      const seat = over.controller ?? getObject(state, id).owner;
      if (host !== undefined) return auraMayGoOn(as(id), id, seat, host) ? { obj: host } : null;
      return player !== undefined && auraMayGoOnPlayer(as(id), id, seat, player) ? { player } : null;
    };
    hosts = new Map(ids.map((id): [ObjId, Target | null] => [id, goesOn(id)]));
    ids = ids.filter((id) => hosts?.get(id) !== null || !chars(as(id).state, run.lib, id).subtypes.includes('Aura'));
  } else if (step.to === 'battlefield' && step.pick === undefined && next?.op !== 'attach' && next?.op !== 'delayed') {
    const said = auraHosts(run, ids, (id) => over.controller ?? getObject(state, id).owner, answers, [], step.creatureHostsOnly, step.transformed ? (id, seat) => asTurned(run, id, seat) : step.asAura ? (id, seat) => asMade(run, id, seat, [over.effect, ...(over.alsoEffects ?? [])]) : undefined);
    if (said === 'asked') return said;
    if (said.size > 0) { hosts = said; ids = ids.filter((id) => said.get(id) !== null); }
  }
  // Several on top or on the bottom together: their owner says in which order (CR 401.4), unless that was settled as they were chosen.
  const end = step.to === 'library' && !step.random && (step.pos === undefined || step.pos === 'top' || step.pos === 'bottom') ? step.pos ?? 'top' : null;
  // (Not where those libraries are shuffled right after: the order is lost, and nobody is asked.)
  if (end !== null && memo.tuck === undefined && shuffledNext(run, ids)) memo.tuck = [...ids].sort();
  if (end !== null && memo.tuck === undefined && ordersOf(run, ids).length > 0) {
    const { pick: _p, from: _f, ...rest } = step;
    memo.them = ids;
    return [{ op: '_order', ids, pos: end }, { ...rest, what: { t: 'it' } }];
  }
  const tucked = memo.tuck;
  delete memo.tuck;
  const onto = new Map([...hosts ?? []].flatMap(([id, to]): [string, Target][] => (to === null ? [] : [[getObject(state, id).card ?? id, to]])));
  // Put into a hand is "returned to your hand this way" for what follows (CR 608.2c).
  const there = onBattlefield(state, ids);
  const moved = step.to === 'hand' ? moveNoted(run, 'returned', ids, 'hand', 'effect') : step.to === 'battlefield' ? moveNoted(run, 'entered', ids, 'battlefield', 'effect', over, (id) => ({ ...(extra[id] ? { counters: extra[id] } : {}), ...(step.transformed && !boundToDay(state, run.lib, id) ? { face: 'back' as const } : {}) })) : end !== null && tucked && ids.length > 1 ? tuck(run, [...tucked.filter((id) => ids.includes(id)), ...ids.filter((id) => !tucked.includes(id))], end, step.tally ? 'tucked' : undefined) : step.tally && step.to === 'library' ? moveNoted(run, 'tucked', ids, 'library', 'effect', over) : step.to === 'graveyard' ? moveNoted(run, 'buried', ids, 'graveyard', 'effect', over) : moveAll(run, ids, step.to, 'effect', over);
  for (const id of onto.size === 0 ? [] : moved) {
    const to = onto.get(getObject(state, id).card ?? id);
    if (to && 'obj' in to) attach(state, run.lib, id, to.obj);
    else if (to) getObject(state, id).attachedTo = { ...to };
  }
  if (step.to === 'library' && step.random) for (const seat of new Set(moved.map((id) => getObject(state, id).owner))) randomizeBottom(state, seat, moved.filter((id) => getObject(state, id).owner === seat));
  // "tapped and attacking that opponent": nothing to choose (CR 508.4).
  const who = step.attackingWho === undefined ? undefined : players(run, step.attackingWho)[0];
  const whom = who === undefined ? undefined : { player: who };
  if (step.to === 'battlefield' && step.attacking && !(step.asReturned && !run.st.paid.attacked)) enterAttacking(run, moved, step.asReturned ? run.st.paid.attacked : whom);
  if (step.to === 'battlefield' && step.attacking && !step.asReturned && (!whom || step.orTheirs)) chooseAttacked(run, moved, whom?.player);
  if (step.flipped) for (const id of moved) turnUpsideDown(run, id);
  // CR 702.167c: what was exiled to pay for the craft ability is what it was crafted with.
  if (step.transformed && step.what.t === 'self' && moved[0] !== undefined) {
    noteLinks(state, moved[0], 'crafted', run.st.paid.exiled.filter((id) => id !== run.st.source).flatMap((id) => movedTo(run, id) ?? []).flatMap((o) => (o.zone === 'exile' ? [o.id] : [])));
  }
  memo.them = [...moved, ...withoutObject(state, there)];
  return step.pick && step.to === 'battlefield' && !step.attachTo ? thenEnchant(run, moved) : 'next';
}
