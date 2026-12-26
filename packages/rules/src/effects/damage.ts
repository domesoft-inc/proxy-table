// Life, damage, fights and prevention (CR 119, 120, 615, 701.14).
import { chars } from '../characteristics.js';
import type { Hit } from '../damage.js';
import { dealDamage, shieldPick, shieldQuestion } from '../damage.js';
import type { Answer } from '../prompts.js';
import type { Quantity } from '../ir.js';
import { newId } from '../rng.js';
import { dividedShares } from '../division.js';
import { emit } from '../events.js';
import { lifeLocked } from '../playerRules.js';
import { hasType } from '../state.js';
import type { Out, Run, StepOf } from './context.js';
import { MANUAL, askFor, derivedOf, objectsOf, players, playersOfRef, quantity, sourceDerived, whole } from './context.js';
import { began, resultLog } from './results.js';
import { hasDeathtouch } from '../keywords.js';
import { countersOn, findObject } from '../state.js';
import type { Applicable } from '../replace.js';
import { amountPlan, lifeGainEffects, markUsed, orderPrompt } from '../replace.js';

export function life(run: Run, step: StepOf<'gainLife' | 'loseLife'>, answers: Answer[] | null = null): Out {
  const { state } = run;
  const n = whole(quantity(run, step.n));
  if (n === null) return MANUAL('Change the life totals (the engine could not work out the amount).');
  // After the amount is worked out: "you gain life equal to the life gained this way" speaks of the instruction before.
  began(run, step.op === 'gainLife' ? 'lifeGained' : 'lifeLost');
  if (n === 0) return 'next';
  // CR 119.7, 119.8: a player who can't gain life, or whose life total can't change, stays where they are.
  const seats = players(run, step.who, step.whoRef).filter((seat) => state.players[seat] && !lifeLocked(state, run.lib, seat, step.op === 'gainLife' ? 'gain' : 'lose'));
  // "If you would gain life, you gain that much plus 1 instead" (CR 614.1a): each player's amount,
  // in the order that player chose when two or more effects change it (CR 616.1; picks in memo.scr).
  const amounts = seats.map(() => n);
  if (step.op === 'gainLife') {
    const picks = Array.isArray(run.memo.scr) ? [...(run.memo.scr as number[])] : [];
    if (answers && answers[0]?.k === 'replacement') picks.push(answers[0].choice);
    const p = { picks, used: 0 };
    const applied: Applicable[] = [];
    for (const [i, seat] of seats.entries()) {
      const plan = amountPlan(lifeGainEffects(state, run.lib, seat), n, p);
      if (plan.ask) {
        run.memo.scr = picks;
        return askFor(run, orderPrompt(state, { seat, options: plan.ask.map((o) => o + ' (' + n + ' life)') }));
      }
      amounts[i] = plan.n;
      applied.push(...plan.applied);
    }
    for (const c of applied) markUsed(state, c);
  }
  for (const [i, seat] of seats.entries()) {
    const p = state.players[seat];
    const gets = amounts[i] ?? n;
    if (!p || gets <= 0) continue;
    // CR 119.3.
    p.life += step.op === 'gainLife' ? gets : -gets;
    emit(state, 'public', { k: 'life', seat, delta: step.op === 'gainLife' ? gets : -gets, cause: step.op === 'gainLife' ? 'gain' : 'loss' });
    if (step.op === 'gainLife') resultLog(run).lifeGained += gets; else resultLog(run).lifeLost += gets;
  }
  return 'next';
}

/** The picks made so far about shields (memo.scr), with the answer that just came. */
function shieldPicks(run: Run, answers: Answer[] | null): number[] {
  const picks = Array.isArray(run.memo.scr) ? [...(run.memo.scr as number[])] : [];
  if (answers) picks.push(shieldPick(answers[0]));
  return picks;
}

/** Asks the affected player what a shield that is used up prevents, when that is a choice (CR 615.7, 616.1); null when settled. */
function askShields(run: Run, hits: readonly Hit[], picks: number[]): Out | null {
  const q = shieldQuestion(run.state, run.lib, hits, false, picks);
  if (!q) return null;
  run.memo.scr = picks;
  return askFor(run, q);
}

export function damage(run: Run, step: StepOf<'damage'>, answers: Answer[] | null = null): Out {
  const { state, lib, memo } = run;
  let n = whole(quantity(run, step.n));
  // "Each Dragon you control deals 1 damage to ...": every one of them deals it, at the same time (CR 120.1, 608.2c).
  const group = step.from?.t === 'each' ? objectsOf(run, step.from).map((id) => chars(state, lib, id)) : null;
  // None of them is there: nothing deals damage.
  if (group !== null && group.length === 0 && run.blind == null) return 'next';
  const src = group ? group[0] ?? null : step.from ? derivedOf(run, step.from) : sourceDerived(run);
  // "~ deals damage equal to its power" with nothing spoken of before: "its" is the source dealing it.
  if (n === null && src && typeof step.n === 'object' && 'stat' in step.n && step.n.of.t === 'it') {
    n = Math.max(0, (step.n.stat === 'manaValue' ? src.manaValue : step.n.stat === 'power' ? src.power : src.toughness) ?? 0);
  }
  // "Divided as you choose among ...": the shares announced with the targets (CR 601.2d, division.ts).
  const shares = step.divide ? dividedShares(state, lib, run.obj, step.to) : undefined;
  if (shares === null) return MANUAL('Deal the damage, divided as the card says (the engine could not tell how it was divided).');
  if ((n === null && shares === undefined) || !src) return MANUAL('Deal the damage (the engine could not work out the amount or its source).');
  // "Target creature deals damage to itself": with nothing spoken of before, "it" is the creature dealing the damage.
  const itself = step.from !== undefined && step.to.t === 'it' && memo.them.length === 0 && findObject(state, src.id)?.zone === 'battlefield';
  const objs = shares ? shares.flatMap((s) => ('obj' in s.to ? [s.to.obj] : [])) : itself ? [src.id] : objectsOf(run, step.to);
  const fixed = step.unpreventable ? { unpreventable: true as const } : {};
  const all = n ?? 0;
  const sources = group ?? [src];
  const hits: Hit[] = shares ? shares.map((s) => ({ src, to: s.to, n: s.n, ...fixed })) : sources.flatMap((from) => [
    ...objs.map((id) => ({ src: from, to: { obj: id }, n: all, ...fixed })),
    ...playersOfRef(run, step.to).map((seat) => ({ src: from, to: { player: seat }, n: all, ...fixed })),
  ]);
  // CR 120.10: what would have been enough, as each permanent is before the damage: lethal damage
  // for a creature (1 from a source with deathtouch, CR 120.4a), the loyalty of a planeswalker; the
  // greater excess for a permanent that is both.
  // (Several sources hitting one permanent at once: what the hits before in the list deal counts first.)
  const before: Record<string, number> = {};
  const enough = hits.map((h): number | null => {
    const o = 'obj' in h.to ? findObject(state, h.to.obj) : undefined;
    if (!o) return null;
    const d = chars(state, lib, o.id);
    const sofar = before[o.id] ?? 0;
    before[o.id] = sofar + h.n;
    const lethal = hasType(d, 'creature') ? Math.max(0, (d.toughness ?? 0) - o.damage - sofar) : null;
    const forCreature = lethal === null ? null : hasDeathtouch(h.src.keywords) ? Math.min(lethal, 1) : lethal;
    const forWalker = hasType(d, 'planeswalker') ? Math.max(0, countersOn(o, 'loyalty') - sofar) : hasType(d, 'battle') ? Math.max(0, countersOn(o, 'defense') - sofar) : null;
    return forCreature === null ? forWalker : forWalker === null ? forCreature : Math.min(forCreature, forWalker);
  });
  const picks = shieldPicks(run, answers);
  const asked = askShields(run, hits, picks);
  if (asked) return asked;
  began(run, 'damage');
  const dealt = dealDamage(state, lib, hits, false, picks);
  // Only damage really dealt counts for "this way" (prevented damage was not dealt, CR 615.6).
  hits.forEach((h, i) => {
    const n1 = dealt[i] ?? 0;
    const need = enough[i];
    if (n1 > 0) resultLog(run).damage.push({ to: h.to, n: n1, excess: need === null || need === undefined ? 0 : Math.max(0, n1 - need) });
  });
  if (objs.length > 0) memo.them = objs;
  return 'next';
}

export function fight(run: Run, step: StepOf<'fight'>, answers: Answer[] | null = null): Out {
  const { state, lib } = run;
  // CR 701.14a: each deals damage equal to its power to the other.
  const a = objectsOf(run, step.a)[0];
  const b = objectsOf(run, step.b)[0];
  if (a === undefined || b === undefined || a === b) return 'next';   // CR 701.14b
  const da = chars(state, lib, a);
  const db = chars(state, lib, b);
  if (!hasType(da, 'creature') || !hasType(db, 'creature')) return 'next';
  const hits: Hit[] = [{ src: da, to: { obj: b }, n: Math.max(0, da.power ?? 0) }, { src: db, to: { obj: a }, n: Math.max(0, db.power ?? 0) }];
  const picks = shieldPicks(run, answers);
  const asked = askShields(run, hits, picks);
  if (asked) return asked;
  dealDamage(state, lib, hits, false, picks);
  return 'next';
}

export function prevent(run: Run, step: StepOf<'prevent'>): Out {
  const { state, memo } = run;
  if (step.n !== undefined) return shield(run, step, step.n);
  // CR 615.1: lasts for this turn; shields of earlier turns are dropped as a new one is made.
  const objs = step.what ? objectsOf(run, step.what) : null;
  if (objs !== null && objs.length === 0) return 'next';
  state.shields = [...(state.shields ?? []).filter((s) => s.turn === state.turn.number), { turn: state.turn.number, combat: step.combat === true, objs, side: step.side ?? 'both' }];
  // After "creatures other than target creature", "it" is that creature.
  const left = step.what?.t === 'each' ? step.what.filter.notRef : undefined;
  if (left) memo.them = objectsOf(run, left);
  else if (objs) memo.them = objs;
  return 'next';
}

/**
 * "Prevent the next N damage that would be dealt to ... this turn" (CR 615.7): a shield that is
 * used up, for the permanents and players named as it is made. The instruction after may wait on
 * it ("when damage is prevented this way": memo.shield).
 */
function shield(run: Run, step: StepOf<'prevent'>, amount: Quantity): Out {
  const { state, memo } = run;
  memo.shield = null;
  const n = whole(quantity(run, amount));
  if (n === null) return MANUAL('Prevent that damage (the engine could not work out how much).');
  const objs = step.what ? objectsOf(run, step.what) : [];
  const seats = [...(step.player ? players(run, step.player) : []), ...(step.what ? playersOfRef(run, step.what) : [])];
  if (n <= 0 || (objs.length === 0 && seats.length === 0)) return 'next';
  const id = newId(state, 'sh', (x) => (state.shields ?? []).some((s) => s.id === x));
  state.shields = [...(state.shields ?? []).filter((s) => s.turn === state.turn.number), {
    turn: state.turn.number, combat: step.combat === true, objs, side: 'to', left: n, id,
    ...(seats.length > 0 ? { seats } : {}), ...(step.andPermanents ? { withPermanents: true as const } : {}),
  }];
  memo.shield = id;
  if (objs.length > 0) memo.them = objs;
  return 'next';
}
