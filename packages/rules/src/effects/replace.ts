// Replacement effects a resolving spell or ability makes for a while (CR 614.1, 611.2): "If that
// creature would die this turn, exile it instead", "Until your next upkeep, if a red source you
// control would deal damage, it deals that much damage plus 1 instead". Stored in
// state.replacements like a continuous effect; replace.ts applies them, and turn.ts ends them.
import { newId } from '../rng.js';
import type { Answer } from '../prompts.js';
import type { Seat } from '../state.js';
import { findObject, isPlaying, lifeAfter } from '../state.js';
import { chars } from '../characteristics.js';
import { drawCards, lifeLocked } from '../playerRules.js';
import { emit } from '../events.js';
import type { Applicable } from '../replace.js';
import { chooseNext, markUsed, orderPrompt, scryEffects } from '../replace.js';
import type { Out, Run, StepOf } from './context.js';
import { askFor, durationOf, objectsOf, players, sourceDerived } from './context.js';

export function replace(run: Run, step: StepOf<'replace'>): Out {
  const { state } = run;
  // CR 611.2c: the objects it speaks of are fixed as it begins. One that names objects and finds none does nothing.
  const named = step.what ? objectsOf(run, step.what) : undefined;
  // (One that has left the battlefield is nothing that could die any more.)
  const objs = step.creature ? named?.filter((id) => findObject(state, id)?.zone !== 'battlefield' || chars(state, run.lib, id).types.includes('creature')) : named;
  const sources = step.from ? objectsOf(run, step.from) : undefined;
  if ((objs && objs.length === 0) || (sources && sources.length === 0)) return 'next';
  // "That player or a permanent that player controls": this player from now on.
  const side = step.rep.match.sideOf === 'thatPlayer' ? players(run, 'thatPlayer')[0] : undefined;
  if (step.rep.match.sideOf === 'thatPlayer' && side === undefined) return 'next';
  const drawer = step.rep.match.drawer === 'thatPlayer' ? players(run, 'thatPlayer')[0] : undefined;
  if (step.rep.match.drawer === 'thatPlayer' && drawer === undefined) return 'next';
  const match = { ...step.rep.match, ...(side === undefined ? {} : { sideOf: side }), ...(drawer === undefined ? {} : { drawer }) };
  state.replacements.push({
    id: newId(state, 'rp', (id) => state.replacements.some((e) => e.id === id)),
    source: run.self, controller: run.you, event: step.rep.event, match, apply: step.rep.apply,
    optional: false, self: false, repeatable: false, duration: durationOf(run, step.dur), createdTurn: state.turn.number,
    ...(step.once ? { once: true as const } : {}), ...(objs ? { objs } : {}), ...(sources ? { sources } : {}), sourceName: sourceDerived(run)?.name ?? 'an effect',
  });
  if (objs && objs.length > 0) run.memo.them = objs;
  else if (sources && sources.length > 0) run.memo.them = sources;
  return 'next';
}

/**
 * What becomes of this player's scry of n cards (CR 614.1a, 616.1), each effect once, in the order that player chooses
 * where two or more could apply (picks: what they said so far). The number of cards looked at; null when something else
 * was carried out in its place (CR 614.6: the scry does not happen), of which only "that player loses N life", "that
 * player gains N life" and "draw that many cards" get through the reader as automatic; 'asked'.
 */
export function scryBecomes(run: Run, seat: Seat, n: number, picks: number[]): number | null | 'asked' {
  const { state, lib } = run;
  const p = { picks, used: 0 };
  let left = scryEffects(state, lib, seat);
  const more: Applicable[] = [];
  for (;;) {
    const next = chooseNext(left, p);
    if (!next) break;
    if ('ask' in next) return askFor(run, orderPrompt(state, { seat, options: next.ask.map((o) => o + ' (scry ' + n + ')') }));
    const a = next.one.rep.apply;
    if (a.k !== 'change') {
      for (const c of more) markUsed(state, c);
      carryOut(run, next.one, seat, n);
      return null;
    }
    more.push(next.one);
    n += typeof a.by === 'number' ? a.by : 0;
    left = left.filter((c) => c !== next.one);
  }
  for (const c of more) markUsed(state, c);
  return n;
}

function carryOut(run: Run, c: Applicable, seat: Seat, scried: number): void {
  const { state, lib } = run;
  markUsed(state, c);
  if (c.rep.apply.k !== 'instead') return;
  for (const s of c.rep.apply.effect.steps) {
    // "Draw that many cards instead": that many is what they would have looked at.
    if (s.op === 'draw') { drawCards(state, lib, seat, scried); continue; }
    if ((s.op !== 'loseLife' && s.op !== 'gainLife') || typeof s.n !== 'number' || s.n <= 0) continue;
    const p = state.players[seat];
    if (!p || !isPlaying(state, seat) || lifeLocked(state, lib, seat, s.op === 'gainLife' ? 'gain' : 'lose')) continue;
    p.life = lifeAfter(p.life, s.op === 'gainLife' ? s.n : -s.n);
    emit(state, 'public', { k: 'life', seat, delta: s.op === 'gainLife' ? s.n : -s.n, cause: s.op === 'gainLife' ? 'gain' : 'loss' });
  }
}
