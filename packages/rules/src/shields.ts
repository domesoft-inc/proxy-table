// Prevention shields that are used up: "prevent the next 2 damage that would be dealt to you
// this turn" (CR 615.7). A shield prevents damage until its amount is gone, and damage that
// can't be prevented leaves it as it is (CR 615.12).
//
// Where there is something to decide, the affected player decides (the player the damage would
// be dealt to, or the controller of the permanent): which of several simultaneous hits a shield
// that cannot stop them all is used on (CR 615.7), and which of two prevention effects that
// both apply to one hit is applied first (CR 616.1). The decisions are a list of picks, one for
// each such moment in order; plan() replays them, so the same list gives the same outcome when the
// damage is dealt. Without an amount shield in play nothing here does anything.
//
// Kept simple: a pick applies a shield to as much of one hit as it can stop; the other prevention
// effects on a hit (static abilities, protection, "prevent all" effects) are one choice together.
import type { Derived, GameState, ObjId, PreventionShield, Seat, Target } from './state.js';
import { apnapOrder } from './state.js';
import { matchBody } from './layers.js';

/** How much a shield for the next damage of one source still stops: more than any damage (CR 615.8). */
export const ALL_OF_IT = 1_000_000_000;

/** Whether the source is the one the shield was made against, and still what was asked for (CR 609.7b); true of a shield against anything. */
export const fromChosen = (state: GameState, s: PreventionShield, src: Derived): boolean =>
  s.from === undefined || (s.from.id === src.id && matchBody(state, s.from.filter, src, s.from.you, null));

/** One hit as the planner needs it (damage.ts Hit). */
export interface ShieldHit { src: Derived; to: Target; n: number; unpreventable?: true }

interface Option { hit: number; shield: string | null; text: string }

export interface ShieldPlan {
  /** How much of each hit is prevented, parallel to the hits. */
  stop: number[];
  /** What each shield prevented, in the order it did. */
  used: { shield: string; hit: number; n: number }[];
  /** A decision the picks do not yet answer: who decides, between what. */
  ask: { seat: Seat; texts: string[] } | null;
}

const isAmount = (s: PreventionShield): s is PreventionShield & { left: number; id: string } => s.left !== undefined && s.id !== undefined;

/** Whether a shield is still there: of this turn, or until a turn that has not begun. */
export const shieldLasts = (state: GameState, s: PreventionShield): boolean => s.until !== undefined || s.turn === state.turn.number;

/** The amount shields of this turn that still prevent something. */
export function amountShields(state: GameState): (PreventionShield & { left: number; id: string })[] {
  return (state.shields ?? []).filter(isAmount).filter((s) => s.turn === state.turn.number && s.left > 0);
}

export function covers(state: GameState, s: PreventionShield, hit: ShieldHit, target: Derived | null, combat: boolean): boolean {
  if (hit.unpreventable || (s.combat && !combat) || !fromChosen(state, s, hit.src)) return false;   // CR 615.12
  // "The next time a red creature would deal damage to you": only damage from such a source (CR 615.8).
  if (s.sources && ((s.sources.only !== undefined && s.sources.only !== hit.src.id) || !matchBody(state, s.sources.filter, hit.src, s.sources.you, null))) return false;
  if (s.objs === null) return true;
  if ('player' in hit.to) return (s.seats ?? []).includes(hit.to.player);
  if (!target) return false;
  if ((s.objs ?? []).includes(target.id)) return true;
  return s.withPermanents !== undefined && (s.withPermanents === true || target.types.includes(s.withPermanents === 'creatures' ? 'creature' : 'planeswalker')) && (s.seats ?? []).includes(target.controller);
}

/**
 * What the amount shields do to these hits. other(i) is how much of hit i everything else
 * prevents (asked only where a shield applies too). picks are the decisions made so far; when
 * one is missing, ask says what it is, and the plan goes on with the first choice (so that
 * dealing the damage never waits). Null when no amount shield applies to any hit.
 */
export function plan(
  state: GameState, byId: ReadonlyMap<ObjId, Derived>, hits: readonly ShieldHit[], combat: boolean, picks: readonly number[], other: (i: number) => number,
): ShieldPlan | null {
  const shields = amountShields(state);
  if (shields.length === 0) return null;
  const target = (i: number): Derived | null => { const to = (hits[i] as ShieldHit).to; return 'obj' in to ? byId.get(to.obj) ?? null : null; };
  const live = (i: number): boolean => { const h = hits[i] as ShieldHit; return h.n > 0 && ('player' in h.to || target(i) !== null); };
  const on = (s: PreventionShield, i: number): boolean => live(i) && covers(state, s, hits[i] as ShieldHit, target(i), combat);
  if (!hits.some((_h, i) => shields.some((s) => on(s, i)))) return null;

  const rem = hits.map((h) => h.n);
  const left = new Map(shields.map((s) => [s.id, s.left]));
  const otherDone = new Set<number>();
  const out: ShieldPlan = { stop: hits.map(() => 0), used: [], ask: null };
  const affected = (i: number): Seat | null => { const to = (hits[i] as ShieldHit).to; return 'player' in to ? to.player : target(i)?.controller ?? null; };
  const whom = (i: number): string => { const to = (hits[i] as ShieldHit).to; return 'player' in to ? 'you' : target(i)?.name ?? 'a permanent'; };
  const hitText = (i: number): string => rem[i] + ' damage from ' + (hits[i] as ShieldHit).src.name + ' to ' + whom(i);
  let used = 0;

  // Hits no shield applies to keep everything else that prevents them.
  hits.forEach((_h, i) => {
    if (live(i) && !(hits[i] as ShieldHit).unpreventable && !shields.some((s) => on(s, i))) { out.stop[i] = Math.min(rem[i] as number, other(i)); rem[i] = 0; otherDone.add(i); }
  });

  const seats = [...apnapOrder(state)];
  for (const i of hits.keys()) { const a = affected(i); if (a !== null && !seats.includes(a)) seats.push(a); }
  for (const seat of seats) {
    for (;;) {
      const mine = [...hits.keys()].filter((i) => affected(i) === seat && (rem[i] as number) > 0 && shields.some((s) => on(s, i)));
      const options: Option[] = [];
      for (const i of mine) {
        if (!otherDone.has(i) && other(i) > 0) options.push({ hit: i, shield: null, text: 'Apply the other prevention to ' + hitText(i) + ' first.' });
        for (const s of shields) {
          const l = left.get(s.id) ?? 0;
          if (l > 0 && on(s, i)) options.push({ hit: i, shield: s.id, text: 'Use the shield that prevents ' + (s.nextTime ? 'all of the next' : 'the next ' + l) + ' damage on ' + hitText(i) + '.' });
        }
      }
      if (options.length === 0) break;
      // Nothing to decide: one effect for each hit, and each shield stops all it applies to or applies to one hit only.
      const oneEach = mine.every((i) => options.filter((o) => o.hit === i).length <= 1);
      const enough = shields.every((s) => {
        const its = options.filter((o) => o.shield === s.id);
        return its.length <= 1 || (left.get(s.id) ?? 0) >= its.reduce((n, o) => n + (rem[o.hit] as number), 0);
      });
      let k = 0;
      if (!(oneEach && enough) && options.length > 1) {
        const pick = picks[used];
        if (pick === undefined) { if (out.ask === null) out.ask = { seat, texts: options.map((o) => o.text) }; }
        else if (Number.isInteger(pick) && pick >= 0 && pick < options.length) k = pick;
        used += 1;
      }
      const o = options[k] as Option;
      if (o.shield === null) {
        const n = Math.min(rem[o.hit] as number, other(o.hit));
        otherDone.add(o.hit);
        rem[o.hit] = (rem[o.hit] as number) - n;
        out.stop[o.hit] = (out.stop[o.hit] as number) + n;
      } else {
        const n = Math.min(rem[o.hit] as number, left.get(o.shield) ?? 0);
        left.set(o.shield, (left.get(o.shield) ?? 0) - n);
        rem[o.hit] = (rem[o.hit] as number) - n;
        out.stop[o.hit] = (out.stop[o.hit] as number) + n;
        out.used.push({ shield: o.shield, hit: o.hit, n });
      }
    }
  }
  // What is left of a hit after its shields still meets everything else that prevents it.
  hits.forEach((_h, i) => {
    if ((rem[i] as number) > 0 && !otherDone.has(i) && live(i) && !(hits[i] as ShieldHit).unpreventable) {
      const n = Math.min(rem[i] as number, other(i));
      out.stop[i] = (out.stop[i] as number) + n;
    }
  });
  return out;
}
