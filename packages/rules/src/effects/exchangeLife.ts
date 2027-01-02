// "Exchange life totals with target opponent", "exchange your life total with ~'s toughness"
// (CR 701.12c, 701.12g, 119.7-119.8).
import { emit } from '../events.js';
import { lifeLocked } from '../playerRules.js';
import type { Applicable } from '../replace.js';
import { lifeGainPlan, markUsed, orderPrompt } from '../replace.js';
import type { Answer } from '../prompts.js';
import { findObject, isPlaying, type Seat, type Task, lifeAfter } from '../state.js';
import { drawsLater } from '../replaceTasks.js';
import { began, resultLog } from './results.js';
import { pushTasks } from '../agenda.js';
import { addEffect, askFor, derivedOf, players, type Out, type Run, type StepOf } from './context.js';

/**
 * Each value becomes what the other was: a life total by a gain or a loss of the difference, a
 * power or toughness by an effect that sets it (CR 613.4b). All of it or nothing (CR 701.12a):
 * nothing when a side is gone, or when a player who would have to gain or lose life can't.
 */
export function exchangeLife(run: Run, step: StepOf<'exchangeLife'>, answers: Answer[] | null): Out {
  const { state, lib } = run;
  if (!answers) began(run, 'lifeLost');
  const nothing = (why: string): Out => { emit(state, 'public', { k: 'note', text: 'Nothing is exchanged: ' + why + '.' }); return 'next'; };
  const one = players(run, step.who, step.whoRef).filter((s) => isPlaying(state, s));
  const a = one[0];
  const both = 'both' in step.with;
  if (one.length !== (both ? 2 : 1) || a === undefined) return nothing('the player is not there');
  const life = (seat: Seat): number => state.players[seat]?.life ?? 0;
  const changes: { seat: Seat; by: number }[] = [];
  let set: (() => void) | null = null;
  if ('stat' in step.with) {
    const { stat, of } = step.with;
    const d = derivedOf(run, of);
    const value = d && findObject(state, d.id)?.zone === 'battlefield' ? d[stat] : null;
    if (!d || value === null || value === undefined) return nothing('the ' + stat + ' is not there');
    const was = life(a);
    changes.push({ seat: a, by: value - was });
    set = () => addEffect(run, '7b', [d.id], { k: 'setPT', power: stat === 'power' ? was : null, toughness: stat === 'toughness' ? was : null }, 'permanent');
  } else {
    const b = 'both' in step.with ? one[1] : players(run, step.with.who, step.with.whoRef).filter((s) => isPlaying(state, s))[0];
    if (b === undefined || b === a) return nothing('the players are not both there');
    changes.push({ seat: a, by: life(b) - life(a) }, { seat: b, by: life(a) - life(b) });
  }
  if (changes.some((c) => c.by !== 0 && lifeLocked(state, lib, c.seat, c.by > 0 ? 'gain' : 'lose'))) return nothing('a life total cannot change that way');
  // What changes an amount of life gained changes this one too (CR 701.12c); picks as in effects/damage.ts.
  const picks = Array.isArray(run.memo.scr) ? [...(run.memo.scr as number[])] : [];
  if (answers?.[0]?.k === 'replacement') picks.push(answers[0].choice);
  const seen = { picks, used: 0 };
  const applied: Applicable[] = [];
  const cards: Task[] = [];
  for (const c of changes) {
    if (c.by <= 0) continue;
    const plan = lifeGainPlan(state, lib, c.seat, c.by, seen);
    if (plan.ask) {
      run.memo.scr = picks;
      return askFor(run, orderPrompt(state, { seat: c.seat, options: plan.ask.map((o) => o + ' (' + c.by + ' life)') }));
    }
    // Turned into a loss, which may be forbidden (CR 119.8).
    if (plan.draws) cards.push(drawsLater(c.seat, plan.n, 0, []));
    c.by = plan.draws ? 0 : !plan.lost ? plan.n : lifeLocked(state, lib, c.seat, 'lose') ? 0 : -plan.n;
    applied.push(...plan.applied);
  }
  for (const c of applied) markUsed(state, c);
  pushTasks(state, cards);
  for (const { seat, by } of changes) {
    const p = state.players[seat];
    if (!p || by === 0) continue;
    p.life = lifeAfter(p.life, by);
    // "If you lost life this way": what the one told to exchange lost, and not what the other did.
    if (!both && seat === a && by < 0) resultLog(run).lifeLost -= by;
    emit(state, 'public', { k: 'life', seat, delta: by, cause: by > 0 ? 'gain' : 'loss' });
  }
  set?.();
  return 'next';
}
