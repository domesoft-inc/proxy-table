// What more of the well-played cards do that no other instruction does (text/grammar/laterPlayed.ts reads them).
import { makePrompt } from '../agenda.js';
import { controllerOf } from '../characteristics.js';
import { giveControl, mayTake, type ControlChange } from '../control.js';
import { copiableValuesOf } from '../copyValues.js';
import type { Answer } from '../prompts.js';
import { newId } from '../rng.js';
import type { Seat } from '../state.js';
import { apnapOrder, findObject, getObject, isPlaying, nextSeat } from '../state.js';
import { rollDice } from './chance.js';
import type { Out, Run, StepOf } from './context.js';
import { askFor, MANUAL, objectsOf, players } from './context.js';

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
