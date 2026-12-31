// The rarer things a description asks of an object (ir.ts Trait), judged for every matcher at once
// (filterMore.ts): face down, kicked, of two colours at once, owned by another player, its own
// numbers against each other, a coloured symbol in its mana cost.
import type { Trait } from './ir.js';
import { wasKicked } from './kicker.js';
import type { Derived, GameState, Seat } from './state.js';

/** Whether d has every trait asked for; you is whose description it is. */
export function hasTrait(state: GameState, t: Trait, d: Derived, you: Seat | undefined): boolean {
  if (t.faceDown && !d.faceDown) return false;
  if (t.kicked && !(state.objects[d.id]?.stack && wasKicked(state.objects[d.id]))) return false;
  if (t.colorsAll && !t.colorsAll.every((c) => d.colors.includes(c))) return false;
  if (t.notYours && (you === undefined || d.owner === you)) return false;
  if (t.own) {
    const [a, b] = [d[t.own.stat], d[t.own.than]];
    if (a === null || b === null) return false;
    const holds = t.own.cmp === '>' ? a > b : t.own.cmp === '<' ? a < b : t.own.cmp === '>=' ? a >= b : t.own.cmp === '<=' ? a <= b : t.own.cmp === '=' ? a === b : a !== b;
    if (!holds) return false;
  }
  const symbol = t.symbol;
  return symbol === undefined || d.manaCost.some((s) => JSON.stringify(s).includes('"' + symbol + '"'));
}
