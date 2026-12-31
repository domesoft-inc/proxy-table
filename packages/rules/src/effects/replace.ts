// Replacement effects a resolving spell or ability makes for a while (CR 614.1, 611.2): "If that
// creature would die this turn, exile it instead", "Until your next upkeep, if a red source you
// control would deal damage, it deals that much damage plus 1 instead". Stored in
// state.replacements like a continuous effect; replace.ts applies them, and turn.ts ends them.
import { newId } from '../rng.js';
import type { Answer } from '../prompts.js';
import type { Seat } from '../state.js';
import { isPlaying } from '../state.js';
import { drawCards, lifeLocked } from '../playerRules.js';
import { emit } from '../events.js';
import type { Applicable } from '../replace.js';
import { chooseNext, markUsed, orderPrompt, scryEffects } from '../replace.js';
import type { Out, Run, StepOf } from './context.js';
import { askFor, durationOf, objectsOf, sourceDerived } from './context.js';

export function replace(run: Run, step: StepOf<'replace'>): Out {
  const { state } = run;
  // CR 611.2c: the objects it speaks of are fixed as it begins. One that names objects and finds none does nothing.
  const objs = step.what ? objectsOf(run, step.what) : undefined;
  const sources = step.from ? objectsOf(run, step.from) : undefined;
  if ((objs && objs.length === 0) || (sources && sources.length === 0)) return 'next';
  state.replacements.push({
    id: newId(state, 'rp', (id) => state.replacements.some((e) => e.id === id)),
    source: run.self, controller: run.you, event: step.rep.event, match: step.rep.match, apply: step.rep.apply,
    optional: false, self: false, repeatable: false, duration: durationOf(run, step.dur), createdTurn: state.turn.number,
    ...(step.once ? { once: true as const } : {}), ...(objs ? { objs } : {}), ...(sources ? { sources } : {}), sourceName: sourceDerived(run)?.name ?? 'an effect',
  });
  if (objs && objs.length > 0) run.memo.them = objs;
  else if (sources && sources.length > 0) run.memo.them = sources;
  return 'next';
}

/**
 * What takes the place of this player's scry, carried out (CR 614.1a, 614.6: the scry does not
 * happen): only "that player loses N life", "that player gains N life" and "draw that many cards" are carried out; the
 * reader lets nothing else through as automatic. Returns false when no effect replaces it.
 * 'asked': two or more could, and the player was asked which applies (CR 616.1).
 */
export function insteadOfScry(run: Run, seat: Seat, answers: Answer[] | null, n: number): boolean | 'asked' {
  const { state, lib } = run;
  const cands = scryEffects(state, lib, seat);
  if (cands.length === 0) return false;
  const a = answers?.[0];
  const next = chooseNext(cands, { picks: a && a.k === 'replacement' ? [a.choice] : [], used: 0 });
  if (!next) return false;
  if ('ask' in next) return askFor(run, orderPrompt(state, { seat, options: next.ask }));
  carryOut(run, next.one, seat, n);
  return true;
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
    p.life += s.op === 'gainLife' ? s.n : -s.n;
    emit(state, 'public', { k: 'life', seat, delta: s.op === 'gainLife' ? s.n : -s.n, cause: s.op === 'gainLife' ? 'gain' : 'loss' });
  }
}
