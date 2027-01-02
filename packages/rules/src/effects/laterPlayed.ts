// What more of the well-played cards do that no other instruction does (text/grammar/laterPlayed.ts reads them).
import { makePrompt } from '../agenda.js';
import { chars, controllerOf } from '../characteristics.js';
import { giveControl, mayTake, type ControlChange } from '../control.js';
import { copiableValuesOf } from '../copyValues.js';
import type { Answer } from '../prompts.js';
import { newId, nextInt } from '../rng.js';
import { countersForbidden, rulesInForce } from '../playerRules.js';
import { putCounters } from '../replaceTasks.js';
import type { ObjId, Seat } from '../state.js';
import { forEach } from '../swarm.js';
import { apnapOrder, COLORS, countersOn, findObject, getObject, isPlaying, nextSeat } from '../state.js';
import { rollDice } from './chance.js';
import { flippedBefore } from './flow.js';
import { COINS_TITLE } from '../promptTitles.js';
import { emit } from '../events.js';
import { ruleBoard } from '../rules.js';
import type { Out, Run, StepOf } from './context.js';
import { askFor, chosenOf, lastSeen, MANUAL, movedTo, moveAll, objectsOf, players, quantity } from './context.js';
import { shareCreatureType } from '../creatureTypes.js';
import { matchesObjectFilter } from '../layers.js';

const COLOR_WORDS: Readonly<Record<string, string>> = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green' };

/** The next creatures or planeswalkers to enter this turn do so as copies of that one (enterCopy.ts). */
export function mirror(run: Run, step: StepOf<'mirror'>): Out {
  const { state, lib } = run;
  const id = objectsOf(run, step.what)[0];
  const obj = id === undefined ? undefined : findObject(state, id);
  const values = obj ? copiableValuesOf(state, lib, obj) : null;
  if (id === undefined || obj?.zone !== 'battlefield') return 'next';
  if (values === null) return MANUAL('The next of them to enter this turn enter as copies of the chosen creature: the engine cannot tell what it is.');
  (state.mirrors ??= []).push({ model: id, values, entering: step.entering, controller: run.you, turn: state.turn.number });
  return 'next';
}

/** Everyone takes what the player beside them has, in one direction, all at once (CR 101.4). Left is the way turns go (CR 103.1). */
export function passAround(run: Run, step: StepOf<'passAround'>, answers: Answer[] | null): Out {
  const { state, lib } = run;
  if (!answers) {
    return askFor(run, makePrompt(state, {
      seat: run.you, for: run.obj.id, title: 'choosing left or right',
      body: { k: 'modes', min: 1, max: 1, texts: ['Left: each player gains control of what the next player in turn order controls', 'Right: each player gains control of what the player before them in turn order controls'] }, default: { k: 'modes', modes: [0] },
    }));
  }
  const right = answers[0]?.k === 'modes' && answers[0].modes[0] === 1;
  const taker = new Map<Seat, Seat>();
  for (const seat of players(run, 'eachPlayer')) { const next = nextSeat(state, seat); if (right) taker.set(seat, next); else taker.set(next, seat); }
  const changes = objectsOf(run, { t: 'each', filter: step.filter }).flatMap((id): ControlChange[] => {
    const o = getObject(state, id);
    const from = controllerOf(state, lib, o);
    const to = taker.get(from);
    return to === undefined || to === from || !isPlaying(state, to) || !mayTake(state, lib, o, to) ? [] : [{ obj: id, to }];
  });
  if (changes.length > 0) giveControl(state, lib, changes, { source: run.self, controller: run.you, duration: 'permanent' });
  run.memo.them = changes.map((c) => c.obj);
  return 'next';
}

/**
 * One of the filter's permanents of each color gets a counter, all chosen first and all at once (CR 608.2d, 608.2e);
 * one of several colors may be the one chosen for each of them. With so many different ones given a counter the game is won.
 */
export function counterPerColor(run: Run, step: StepOf<'counterPerColor'>, answers: Answer[] | null): Out {
  const { state, lib, memo } = run;
  const at = (memo.scr ??= { chosen: [], n: 0 }) as { chosen: ObjId[]; n: number };
  let said = answers;
  for (; at.n < COLORS.length; at.n++) {
    const color = COLORS[at.n] as typeof COLORS[number];
    const from = objectsOf(run, { t: 'each', filter: { ...step.filter, colors: [color] } });
    if (from.length === 0) continue;
    if (from.length > 1 && !said) {
      return askFor(run, makePrompt(state, {
        seat: run.you, for: run.obj.id, title: 'choosing for an effect',
        body: { k: 'chooseObjects', from, min: 1, max: 1, text: 'Choose the ' + COLOR_WORDS[color] + ' one that gets a ' + step.kind + ' counter.' }, default: { k: 'chooseObjects', objs: from.slice(0, 1) },
      }));
    }
    at.chosen.push(chosenOf(said, 0).find((id) => from.includes(id)) ?? from[0] as ObjId);
    said = null;
  }
  const ids = [...new Set(at.chosen)];
  const before = ids.map((id) => countersOn(getObject(state, id), step.kind));
  for (const id of ids) if (!countersForbidden(state, lib, { obj: id }, step.kind, rulesInForce(state, lib))) putCounters(state, lib, id, step.kind, at.chosen.filter((x) => x === id).length, run.you);
  const given = ids.filter((id, i) => countersOn(getObject(state, id), step.kind) > (before[i] ?? 0));
  memo.scr = null;
  memo.them = given;
  return step.winAt !== undefined && given.length >= step.winAt ? [{ op: 'winGame', who: 'you' }] : 'next';
}

/** Everything of yours on the stack of that kind is copied, in the order its controller says, each copy with targets of its own (CR 707.10, 707.10c). */
export function copyEvery(run: Run, step: StepOf<'copyEvery'>, answers: Answer[] | null): Out {
  const { state, lib } = run;
  const was = run.st.bindings.it ?? null;
  const ids = state.zones.stack.filter((id) => {
    const o = findObject(state, id);
    return id !== run.obj.id && o?.controller === run.you && o.stack !== null && (o.stack?.kind === 'spell') === (step.of === 'spells');
  });
  if (ids.length === 0) return 'next';
  // Objects one player puts onto the stack at the same time go there in the order that player says (CR 405.3). What is alike in everything needs none.
  const alike = (id: ObjId): string => { const o = getObject(state, id); return JSON.stringify([o.kind === 'ability' ? null : chars(state, lib, id).name, o.stack]); };
  if (!answers && ids.some((id) => alike(id) !== alike(ids[0] as ObjId))) {
    const items = ids.map((id) => { const o = getObject(state, id); return { id, source: o.kind === 'ability' ? o.stack?.source ?? null : id, text: o.kind === 'ability' ? o.stack?.text ?? 'an ability' : 'a copy of this spell' }; });
    return askFor(run, makePrompt(state, { seat: run.you, for: run.obj.id, title: 'ordering the copies', body: { k: 'orderTriggers', items }, default: { k: 'orderTriggers', order: ids } }));
  }
  const said = answers?.[0]?.k === 'orderTriggers' ? answers[0].order : [];
  const order = [...said.filter((id) => ids.includes(id)), ...ids.filter((id) => !said.includes(id))];
  return [...order.flatMap((id) => [{ op: '_it' as const, binding: { obj: id } }, { op: 'copySpell' as const, what: { t: 'bound' as const, name: 'it' }, newTargets: true as const }]), { op: '_it', binding: was }];
}

/** All at once; a creature that helped and is gone counts as it last was (CR 608.2h, 702.51c). */
export function exileUnlike(run: Run, step: StepOf<'exileUnlike'>): Out {
  const { state, lib } = run;
  const helped = (run.obj.stack?.convoked ?? []).flatMap((id) => (findObject(state, id)?.zone === 'battlefield' ? [chars(state, lib, id)] : lastSeen(state, id) ?? []));
  const ids = state.zones.battlefield.filter((id) => {
    const d = chars(state, lib, id);
    return step.also.some((f) => matchesObjectFilter(state, f, d, run.you, run.self)) || (d.types.includes('creature') && !helped.some((h) => shareCreatureType(d, h)));
  });
  run.memo.them = moveAll(run, ids, 'exile', 'effect');
  return 'next';
}

export function backAfterwards(run: Run, step: StepOf<'backAfterwards'>): Out {
  for (const id of objectsOf(run, step.what)) { const spell = findObject(run.state, id); if (spell?.zone === 'stack' && spell.stack?.kind === 'spell') spell.stack.backTo = run.you; }
  return 'next';
}

/**
 * One coin for each of them, in front of everyone; those with tails are destroyed together. With "flip two coins and ignore
 * one" each has two: where they differ the player who flips says which is ignored, for all of them at once (CR 614.1a, 705.3).
 */
export function flipEach(run: Run, step: StepOf<'flipEach'>, answers: Answer[] | null): Out {
  const { state, lib, memo } = run;
  const names = (of: readonly ObjId[]): string => of.map((id) => chars(state, lib, id).name || 'a face-down creature').join(', ') || 'none';
  const settle = (heads: readonly ObjId[], tails: readonly ObjId[]): Out => {
    memo.scr = null;
    emit(state, 'public', { k: 'note', text: 'A coin for each. Heads: ' + names(heads) + '. Tails: ' + names(tails) + '.' });
    memo.them = [...tails];
    return tails.length === 0 ? 'next' : [{ op: 'destroy', what: { t: 'it' } }];
  };
  const open = memo.scr as { heads: ObjId[]; tails: ObjId[]; either: ObjId[] } | null;
  if (open && answers) {
    const kept = chosenOf(answers, 0);
    return settle([...open.heads, ...open.either.filter((id) => kept.includes(id))], [...open.tails, ...open.either.filter((id) => !kept.includes(id))]);
  }
  const ids = objectsOf(run, { t: 'each', filter: step.filter });
  if (ids.length === 0) return 'next';
  const mine = ruleBoard(state, lib).mods.filter((m) => m.src.controller === run.you);
  const sure = mine.some((m) => m.rule.k === 'firstCoinsWon') && !flippedBefore(run, run.you);
  const each = 2 ** Math.min(5, mine.filter((m) => m.rule.k === 'twoCoins').length);
  emit(state, 'public', { k: 'coin', seat: run.you, won: null });
  const up = ids.map((id) => ({ id, heads: sure ? each : Array.from({ length: each }, () => nextInt(state, 2)).reduce((a, b) => a + b) }));
  const heads = up.filter((x) => x.heads === each).map((x) => x.id);
  const tails = up.filter((x) => x.heads === 0).map((x) => x.id);
  const either = up.filter((x) => x.heads > 0 && x.heads < each).map((x) => x.id);
  if (either.length === 0) return settle(heads, tails);
  memo.scr = { heads, tails, either };
  return askFor(run, makePrompt(state, {
    seat: run.you, for: run.obj.id, title: COINS_TITLE,
    body: { k: 'chooseObjects', from: either, min: 0, max: either.length, text: 'One coin came up heads and one tails for each of these. Choose those that keep heads; the others keep tails and are destroyed.' },
    default: { k: 'chooseObjects', objs: either.filter((id) => chars(state, lib, id).controller === run.you) },
  }));
}

export function randomCounter(run: Run, step: StepOf<'randomCounter'>): Out {
  const { state } = run;
  const self = run.self === null ? undefined : findObject(state, run.self);
  if (!self || self.zone !== 'battlefield') return 'next';
  const left = step.kinds.filter((k) => (self.counters[k] ?? 0) === 0);
  const kind = left[left.length === 0 ? 0 : nextInt(state, left.length)];
  if (kind === undefined) return 'next';
  emit(state, 'public', { k: 'note', text: 'Chosen at random: ' + kind + '.' });
  return [{ op: 'counters', kind, n: 1, on: { t: 'self' } }];
}

/** The player the instruction before was about, or a planeswalker of theirs: whose ability it is chooses (CR 608.2d). */
export function orWalker(run: Run, step: StepOf<'orWalker'>, answers: Answer[] | null): Out {
  const { state, lib, memo } = run;
  const seat = players(run, 'thatPlayer')[0];
  if (seat === undefined) return 'next';
  const n = quantity(run, step.n);
  if (n === null) return MANUAL('Deal the damage to that player or a planeswalker they control (the engine could not work out how much).');
  const walkers = state.zones.battlefield.filter((id) => { const d = chars(state, lib, id); return d.controller === seat && d.types.includes('planeswalker'); });
  if (!answers && walkers.length > 0) return askFor(run, makePrompt(state, {
    seat: run.you, for: run.obj.id, title: 'choosing what is dealt the damage',
    body: { k: 'chooseObjects', from: walkers, min: 0, max: 1, text: 'Choose a planeswalker to be dealt ' + n + ' damage, or none: the player is dealt it.' }, default: { k: 'chooseObjects', objs: [] },
  }));
  const one = answers?.[0]?.k === 'chooseObjects' ? answers[0].objs[0] : undefined;
  if (one !== undefined && walkers.includes(one)) { memo.them = [one]; return [{ op: 'damage', n, to: { t: 'it' } }]; }
  return [{ op: 'damage', n, to: { t: 'player', p: 'thatPlayer' } }];
}

/** The targets of the spell that set this off, also of one that has left the stack (CR 608.2h). */
export function copyOfTargeted(run: Run, step: StepOf<'copyOfTargeted'>): Out {
  const { state, lib } = run;
  const it = run.st.bindings.it;
  const spell = it && 'obj' in it ? findObject(state, it.obj) ?? state.leftSpells?.[it.obj] : undefined;
  const ids = (spell?.stack?.targets ?? []).flat().flatMap((t) => ('obj' in t && findObject(state, t.obj)?.zone === 'battlefield' && matchesObjectFilter(state, step.filter, chars(state, lib, t.obj), run.you, run.self) ? [t.obj] : []));
  run.memo.them = [...new Set(ids)];
  if (ids.length === 0) return 'next';
  return [{ op: 'token', n: 1, spec: { colors: [], supertypes: [], types: [], subtypes: [], abilities: [], copyOf: { t: 'oneOf', of: { t: 'it' } } } }];
}

export function asideToo(run: Run, step: StepOf<'asideToo'>): Out {
  const { state, memo } = run;
  const of = step.what.t === 'bound' ? run.st.bindings[step.what.name] : undefined;
  const now = of && 'obj' in of ? movedTo(run, of.obj) : undefined;
  if (now?.zone === 'exile' && findObject(state, now.id)) memo.aside = [...new Set([...(memo.aside ?? []), ...(memo.hits ?? []), now.id])];
  return 'next';
}

export function ownAndLesser(run: Run): Out {
  const { state, lib, memo } = run;
  const there = memo.them.filter((id) => findObject(state, id)?.zone === 'exile');
  const own = there.find((id) => getObject(state, id).owner === run.you);
  const value = own === undefined ? null : chars(state, lib, own).manaValue;
  memo.them = value === null ? [] : there.filter((id) => id === own || chars(state, lib, id).manaValue < value);
  return 'next';
}

/** A token copy of one of those creatures, with what they all have together as its power and toughness (CR 707.9). */
export function copySummed(run: Run, step: StepOf<'copySummed'>): Out {
  const { state, lib } = run;
  const those = run.memo.them.filter((id) => findObject(state, id)?.zone === 'battlefield').map((id) => chars(state, lib, id));
  if (those.length === 0) return 'next';
  const sum = (k: 'power' | 'toughness'): number => those.reduce((n, d) => n + forEach(d[k] ?? 0, d), 0);
  return [{ op: 'token', n: 1, spec: { colors: [], supertypes: [], types: [], subtypes: [], abilities: [], copyOf: { t: 'oneOf', of: { t: 'it' } }, except: { mods: [{ k: 'setPT', power: sum('power'), toughness: sum('toughness') }, ...step.more] } } }];
}

/** Every player rolls; an opponent whose result nobody beats isn't attacked by this creature in this combat, nor are their planeswalkers. */
export function rollOff(run: Run, step: StepOf<'rollOff'>): Out {
  const { state } = run;
  const results = apnapOrder(state).map((seat) => ({ seat, n: rollDice({ ...run, you: seat }, step.sides, 1)[0] ?? 0 }));
  const top = Math.max(...results.map((r) => r.n));
  const self = run.self;
  if (self === null || findObject(state, self)?.zone !== 'battlefield') return 'next';
  const all = state.combatRules ?? (state.combatRules = []);
  for (const { seat, n } of results) {
    if (n !== top || seat === run.you) continue;
    all.push({ id: newId(state, 'c', (id) => all.some((e) => e.id === id)), rule: { k: 'cantAttackYou', walkers: true }, objs: [self], controller: seat, duration: { untilStep: 'endCombat', turn: state.turn.number }, createdTurn: state.turn.number, combat: true });
  }
  return 'next';
}
