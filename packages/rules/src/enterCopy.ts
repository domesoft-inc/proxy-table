// "You may have ~ enter as a copy of any creature on the battlefield" (CR 614.1c, 614.12, 707.5).
//
// The rules have the copy chosen before the permanent is on the battlefield, so that what the copied
// card says of its own entering ("enters tapped", "enters with two counters", a planeswalker's
// loyalty, "as ~ enters, choose ...") is done, and whatever else changes how permanents enter looks at
// it as the copy it is (CR 614.12, 616.1). Here, as for the other choices made as a permanent
// enters (enterChoice.ts), it is put on the battlefield first with nothing applied to it, and the
// question is the next thing the agenda runs: before state-based actions and before any trigger is
// put on the stack. Only once it is answered zones.ts applies everything about how it enters, to
// what the permanent has become. A permanent a fix places is not asked.
import { ask, makePrompt, takeAnswers } from './agenda.js';
import { allChars, chars, controllerOf } from './characteristics.js';
import { dataSpan } from './ir.js';
import { clone } from './clone.js';
import { withExceptions } from './copies.js';
import { copiableValuesOf } from './copyValues.js';
import { emit } from './events.js';
import type { ReplacementIR, ReplacementOutcome } from './ir.js';
import { matchBody, matchesObjectFilter } from './layers.js';
import type { CardLibrary } from './library.js';
import { mayReplace, printedName } from './library.js';
import { asEntering, enteredTogether, entryExcused, without } from './replace.js';
import type { CopiableValues, Derived, GameObject, GameState, ObjId, StackData, Task } from './state.js';
import { newId } from './rng.js';
import { findObject, stamp } from './state.js';

type AsCopy = Extract<ReplacementOutcome, { k: 'entersAsCopy' }>;

/** The first ability by which it enters as a copy; null for none. */
function copyAbility(d: Pick<Derived, 'abilities'>, applies: (rep: ReplacementIR) => boolean = () => true): AsCopy | null {
  for (const a of d.abilities) {
    const ir = a.ir;
    if (ir.kind === 'replacement' && ir.conf === 'understood' && ir.rep.event === 'enter' && ir.rep.apply.k === 'entersAsCopy' && ir.rep.apply.fixed === undefined && applies(ir.rep)) return ir.rep.apply;
  }
  return null;
}

/** What it could be a copy of, seen by the player it enters under. Never itself: it is not on the battlefield yet (CR 614.12a). */
function models(state: GameState, lib: CardLibrary, c: AsCopy, seat: number, self: ObjId): Derived[] {
  return allChars(state, lib, c.of.zone ?? 'battlefield').filter((d) => d.id !== self && (d.kind === 'card' || d.kind === 'token')
    && matchesObjectFilter(state, c.of, d, seat, self, { lib }));
}

/** An effect of another permanent by which this one enters as a copy, and what it is then a copy of. */
interface Imposed { c: AsCopy; model: ObjId; /** What it says and whose it is: two with the same apply to the same. */ says: string }

/** "Creatures you control enter as a copy of ~" on other permanents (CR 614.12): all that say so of this one, which enters under seat's control. */
function imposed(state: GameState, lib: CardLibrary, obj: GameObject, seat: number, from: GameObject | null, beside: readonly ObjId[] = []): Imposed[] {
  const before = without(state, [obj.id, ...beside]);
  if (!mayReplace(before, lib, 'enters as a copy of it')) return [];
  // As it would be there, with what the permanents make of it (CR 614.12).
  let d: Derived | null = null;
  const out: Imposed[] = [];
  // (Of the battlefield as it was before they came: an entrant that takes abilities away has not done so yet.)
  for (const src of allChars(before, lib, 'battlefield')) {
    for (const { ir } of src.abilities) {
      if (ir.kind !== 'replacement' || ir.conf !== 'understood' || ir.rep.apply.k !== 'entersAsCopy' || ir.rep.apply.fixed === undefined || typeof ir.rep.match.what !== 'object') continue;
      if (!matchBody(state, ir.rep.match.what, d ??= asEntering(without(state, beside), lib, obj, seat), src.controller, src.id)) continue;
      // "If you control an Island, creatures you control enter as a copy of ~" (CR 614.1c, 611.3a).
      if (entryExcused(before, lib, ir.rep, from, src.controller, src.id)) continue;
      const on = findObject(state, src.id)?.attachedTo;
      const model = ir.rep.apply.fixed === 'self' ? src.id : on && 'obj' in on ? on.obj : undefined;
      if (model !== undefined && model !== obj.id && findObject(state, model)?.zone === 'battlefield') out.push({ c: ir.rep.apply, model, says: JSON.stringify([ir.rep, src.controller, model]) });
    }
  }
  return out;
}

/** Those of them that make something different of it: two that make the same need no order. */
function distinct(state: GameState, lib: CardLibrary, all: readonly Imposed[]): Imposed[] {
  const seen = new Set<string>();
  return all.filter(({ c, model }) => {
    const of = findObject(state, model);
    const key = JSON.stringify([c, of ? copiableValuesOf(state, lib, of) : model]);
    return !seen.has(key) && seen.add(key) !== undefined;
  });
}

/** More effects than this on one permanent, with those that apply only after another, are not tried in every order. */
const MAX_IN_ORDER = 6;

/**
 * The effects that can be the last to apply (CR 616.1): each applies once, and after each it is asked again which of the
 * others still do (CR 616.1f), since a copy is no Elf where the model is none. What one makes of it is a whole copy, so what
 * applies next depends only on the one before. from: those that apply to it as it is. Of very many (MAX_IN_ORDER), all that
 * could be the last as far as that can be told without trying every order.
 */
function lastOnes(state: GameState, lib: CardLibrary, obj: GameObject, from: readonly Imposed[], spell: GameObject | null, beside: readonly ObjId[]): Imposed[] {
  const once = (all: readonly Imposed[]): Imposed[] => all.filter((x, i) => all.findIndex((y) => y.says === x.says) === i);
  const first = once(from);
  if (first.length === 0) return [];
  const after = new Map<string, Imposed[]>();
  const next = (x: Imposed): Imposed[] => {
    const known = after.get(x.says);
    if (known) return known;
    const trial = clone(state);
    const copy = findObject(trial, obj.id);
    let then: Imposed[] = [];
    if (copy) {
      become(trial, lib, copy, x.model, x.c);
      then = once(imposed(trial, lib, copy, copy.controller, spell && { ...copy, stack: spell.stack }, beside));
    }
    after.set(x.says, then);
    return then;
  };
  /** All that come to apply, one after another, from these on. */
  const reached = (start: readonly Imposed[]): Imposed[] => {
    const all = [...start];
    for (let i = 0; i < all.length; i++) for (const y of next(all[i] as Imposed)) if (!all.some((z) => z.says === y.says)) all.push(y);
    return all;
  };
  const every = reached(first);
  // One that has others apply after it is the last only where they can all have applied before it: where it can come after each of them.
  if (every.length > MAX_IN_ORDER) return distinct(state, lib, every.filter((x) => next(x).every((y) => y.says === x.says || reached([y]).some((z) => z.says === x.says))));
  const last = new Map<string, Imposed>();
  const seen = new Set<string>();
  const go = (x: Imposed, before: readonly string[]): void => {
    const applied = [...before, x.says].sort();
    const at = JSON.stringify([applied, x.says]);
    if (seen.has(at)) return;
    seen.add(at);
    const open = next(x).filter((y) => !applied.includes(y.says));
    if (open.length === 0) last.set(x.says, x);
    for (const y of open) go(y, applied);
  };
  for (const x of first) go(x, []);
  return distinct(state, lib, [...last.values()]);
}

/** What an effect says of the next ones to enter this turn: the first such effect that is still waiting, or was met by what enters with this one. */
function mirrored(state: GameState, lib: CardLibrary, obj: GameObject, seat: number): NonNullable<GameState['mirrors']>[number] | null {
  const list = (state.mirrors ?? []).filter((m) => m.turn === state.turn.number && (m.taken === undefined || m.taken.includes(obj.id)));
  if (list.length === 0) return null;
  const d = asEntering(state, lib, obj, seat);
  return list.find((m) => matchBody(state, m.entering, d, m.controller, null)) ?? null;
}

/** "If you attacked this turn, you may have ~ enter as a copy ...", "... if you cast it from your hand": judged without what is entering (CR 614.12), of the spell it is or was, null for none. */
const applies = (state: GameState, lib: CardLibrary, seat: number, from: GameObject | null) => (rep: ReplacementIR): boolean => !entryExcused(state, lib, rep, from, seat, null);

/** Whether a permanent about to enter has a copy to choose: with nothing there to copy it enters as itself. */
export function entersAsCopy(state: GameState, lib: CardLibrary, obj: GameObject, seat: number): boolean {
  const from = obj.zone === 'stack' ? obj : null;
  if (imposed(state, lib, obj, seat, from).length > 0 || mirrored(state, lib, obj, seat) !== null) return true;
  const c = copyAbility(chars(state, lib, obj.id), applies(state, lib, seat, from));
  return c !== null && models(state, lib, c, seat, obj.id).length > 0;
}

/**
 * Queues the question for a permanent that has just been put there. stack: the spell it was, for the X
 * and the mana of its own entering. batch: the number of the moves it entered with (events.ts).
 */
export function askEnterCopy(state: GameState, id: ObjId, stack: StackData | null, batch: number | null): void {
  const t: Task = { k: 'custom', module: 'zones', name: 'enterCopy', stage: 0, memo: { obj: id, batch, stack: stack === null ? null : JSON.parse(JSON.stringify(stack)) } };
  if (state.pending) state.agenda.splice(Math.max(0, state.agenda.length - 1), 0, t);
  else state.agenda.push(t);
}

/** Tokens one instruction made enter together, in however many lots: those that have yet to settle what they are a copy of, or what they devour, are told of the others. */
export function madeTogether(state: GameState, ids: readonly ObjId[]): void {
  for (const t of state.agenda) if (t.k === 'custom' && (t.name === 'enterCopy' || t.name === 'devour') && ids.includes(t.memo.obj as ObjId)) t.memo.beside = [...ids];
}

/** What the default answer copies: the dearest one, but not a legend its own player already has (CR 704.5j). */
function suggest(from: readonly Derived[], seat: number, c: AsCopy): Derived | undefined {
  const legend = (d: Derived): boolean => d.controller === seat && d.zone === 'battlefield' && d.supertypes.includes('legendary') && !c.keepName && !(c.except ?? []).some((m) => m.k === 'removeTypes');
  return [...from].sort((a, b) => Number(legend(a)) - Number(legend(b)) || b.manaValue - a.manaValue)[0];
}

/** Makes the permanent the copy, and returns the counters the exceptions add. */
function become(state: GameState, lib: CardLibrary, obj: GameObject, model: ObjId, c: AsCopy, was: CopiableValues | null = null): ReplacementIR[] {
  const of = findObject(state, model);
  const seen = of ? copiableValuesOf(state, lib, of) : state.leftValues?.[model]?.values ?? was;
  const own = printedName(state, lib, obj);
  // (Its own card's, not what other effects give it just now: they apply to the copy again, CR 707.2.)
  const mine = c.keepAbilities || c.keepSize ? copiableValuesOf(state, lib, obj) : null;
  const embalmed = c.embalmed !== undefined && obj.tokenDef?.embalmed === true;   // CR 702.128a
  let values = seen === null ? null : withExceptions(seen, [...(c.except ?? []), ...(embalmed ? c.embalmed ?? [] : [])]);
  if (values !== null && c.keepName && own !== null) values = { ...values, name: own, ...(values.room === undefined ? {} : { ownName: own }) };   // CR 707.9b
  // "It has ~'s other abilities", "its power and toughness are equal to ~'s": part of what it copies as (CR 707.9b).
  if (values !== null && c.keepAbilities && mine) values = { ...values, abilities: [...values.abilities, ...mine.abilities.flatMap((ir) => (ir.kind === 'replacement' && ir.rep.apply.k === 'entersAsCopy' ? [] : [clone(ir)]))] };
  if (values !== null && c.keepSize && mine && mine.power && mine.toughness) values = withExceptions(values, [{ k: 'setPT', power: mine.power.n, toughness: mine.toughness.n }]);
  if (values === null || !seen) {
    emit(state, 'public', { k: 'note', text: (own ?? 'It') + ' enters as a copy, but the engine cannot tell of what: set what it is by hand.' });
    return [];
  }
  if (c.dur === 'untilEOT') {
    state.effects.push({
      id: newId(state, 'e', (id) => state.effects.some((e) => e.id === id)), layer: '1', timestamp: stamp(state), source: obj.id, controller: obj.controller,
      affected: { locked: [obj.id] }, modify: { k: 'copy', values }, cda: false, duration: 'untilEOT', createdTurn: state.turn.number, origin: 'resolved',
    });
  } else obj.copyOf = clone(values);
  emit(state, 'public', { k: 'choice', seat: obj.controller, text: (own ?? 'the permanent') + ' as a copy of ' + seen.name });
  const more = (c.counters ?? []).filter((x) => (x.ifType === undefined || values.types.includes(x.ifType)) && (!x.ifYours || (of !== undefined && controllerOf(state, lib, of) === obj.controller)))
    .map((x): ReplacementIR => ({ event: 'enter', match: { what: 'self' }, apply: { k: 'entersWithCounters', kind: x.kind, n: x.n } }));
  if (c.thenExile) {
    // CR 603.12: an ability of its own, which speaks of the card that was copied.
    const text = 'When you do, exile that card.';
    state.pendingTriggers.push({
      id: newId(state, 't', (id) => state.pendingTriggers.some((x) => x.id === id)), controller: obj.controller, source: obj.id, sourceLki: null, abilityIndex: null, delayed: null, builtin: null, event: state.eventSeq,
      bindings: { it: { obj: model } }, confidence: 'understood', text,
      ability: { kind: 'triggered', conf: 'understood', span: dataSpan(text), when: { ev: 'step' }, optional: false, effect: { steps: [{ op: 'move', what: { t: 'it' }, to: 'exile' }] } },
    });
  }
  return c.tapped ? [...more, { event: 'enter', match: { what: 'self' }, apply: { k: 'entersTapped' } }] : more;
}

/** The 'enterCopy' task: stage 0 asks, stage 1 makes the copy; then enter applies all that is said about how it enters (zones.ts). */
export function runEnterCopy(state: GameState, lib: CardLibrary, t: Task, enter: (obj: GameObject, stack: StackData | null, more: ReplacementIR[], beside: readonly ObjId[]) => void): void {
  const memo = (t as Task & { memo: { obj: ObjId; stack: unknown; batch: number | null; beside?: ObjId[] } }).memo;
  const obj = findObject(state, memo.obj);
  const answer = (t as Task & { stage: number }).stage >= 1 && state.pending ? takeAnswers(state).answers[0] : undefined;
  if (!obj || obj.zone !== 'battlefield') return;
  const d = chars(state, lib, obj.id);
  // What enters at the same time is not there yet for it to copy (CR 614.12a).
  const beside = memo.batch === null ? memo.beside ?? [] : enteredTogether(state, memo.batch);
  const from = memo.stack === null ? null : { ...obj, stack: memo.stack as StackData };
  const c = copyAbility(d, applies(without(state, [obj.id, ...beside]), lib, d.controller, from));
  // What such a permanent says comes last, whatever it could have chosen: as a copy it is one of those too.
  const forced = answer === undefined || t.memo.imposed === true ? lastOnes(state, lib, obj, imposed(state, lib, obj, obj.controller, from, beside), from, beside) : [];
  const [only] = forced;
  if (only) {
    // Several: its controller says in which order they apply (CR 616.1), and it stays what the last of them makes of it.
    const models = [...new Set(forced.map((x) => x.model))];
    const last = answer?.k === 'chooseObjects' ? forced.find((x) => x.model === answer.objs[0]) : undefined;
    if (models.length > 1 && !last) {
      ask(state, makePrompt(state, {
        seat: obj.controller, for: obj.id, title: 'choosing what ' + d.name + ' enters as a copy of',
        body: { k: 'chooseObjects', from: models, min: 1, max: 1, text: 'More than one effect has ' + d.name + ' enter as a copy. Choose what it is a copy of once all of them have applied.' },
        default: { k: 'chooseObjects', objs: [only.model] },
      }), { ...t, stage: 1, memo: { ...t.memo, imposed: true } } as Task);
      return;
    }
    const { c: says, model } = last ?? only;
    enter(obj, memo.stack as StackData | null, become(state, lib, obj, model, says), beside);
    return;
  }
  // (What had it enter as a copy went away as the question was open.)
  if (t.memo.imposed === true && answer !== undefined) { const { imposed: _gone, ...rest } = t.memo; runEnterCopy(state, lib, { ...t, stage: 0, memo: rest } as Task, enter); return; }
  // What a spell said of the next ones to enter (CR 616.1): everything that enters with this one is meant as well, and nothing later.
  const mirror = answer === undefined ? mirrored(state, lib, obj, obj.controller) : null;
  if (mirror) {
    mirror.taken ??= [...new Set([obj.id, ...beside])];
    enter(obj, memo.stack as StackData | null, become(state, lib, obj, mirror.model, { k: 'entersAsCopy', of: {} }, mirror.values), beside);
    return;
  }
  const offered = c === null ? [] : models(state, lib, c, d.controller, obj.id).filter((x) => !beside.includes(x.id));
  if (answer === undefined && c !== null && offered.length > 0) {
    const first = suggest(offered, d.controller, c);
    ask(state, makePrompt(state, {
      seat: d.controller, for: obj.id, title: 'choosing what ' + d.name + ' enters as a copy of',
      body: { k: 'chooseObjects', from: offered.map((x) => x.id), min: c.may ? 0 : 1, max: 1, text: 'As ' + d.name + ' enters: choose what it is a copy of' + (c.may ? ', or nothing.' : '.') },
      default: { k: 'chooseObjects', objs: first ? [first.id] : [] },
    }), { ...t, stage: 1 } as Task);
    return;
  }
  const chosen = answer?.k === 'chooseObjects' ? answer.objs[0] : undefined;
  const more = c !== null && chosen !== undefined && offered.some((x) => x.id === chosen) ? become(state, lib, obj, chosen, c) : [];
  enter(obj, memo.stack as StackData | null, more, beside);
}
