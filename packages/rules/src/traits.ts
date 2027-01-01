// The rarer things a description asks of an object (ir.ts Trait), judged for every matcher at once
// (filterMore.ts): kicked, of two colours at once, owned by another player, its own
// numbers against each other, a coloured symbol in its mana cost.
import type { Trait } from './ir.js';
import { wasKicked } from './kicker.js';
import type { CardLibrary } from './library.js';
import { faceOf } from './library.js';
import type { Derived, GameState, Seat } from './state.js';

/** Whether d has every trait asked for; you is whose description it is. */
export function hasTrait(state: GameState, t: Trait, d: Derived, you: Seat | undefined, lib?: CardLibrary): boolean {
  if (t.kicked && !(state.objects[d.id]?.stack && wasKicked(state.objects[d.id]))) return false;
  if (t.colorsAll && !t.colorsAll.every((c) => d.colors.includes(c))) return false;
  if (t.notYours && (you === undefined || d.owner === you)) return false;
  if (t.own) {
    const [a, b] = [d[t.own.stat], d[t.own.than]];
    if (a === null || b === null) return false;
    const holds = t.own.cmp === '>' ? a > b : t.own.cmp === '<' ? a < b : t.own.cmp === '>=' ? a >= b : t.own.cmp === '<=' ? a <= b : t.own.cmp === '=' ? a === b : a !== b;
    if (!holds) return false;
  }
  if (t.base && (d.basePower !== t.base[0] || d.baseToughness !== t.base[1])) return false;
  // Its name is that of an adventurer card's own half: also a copy's (CR 707.2), and never a face-down permanent's (708.2).
  if (t.adventure && !(lib && d.name && Object.values(lib.defs).some((def) => def.two === 'adventure' && faceOf(def, 'front').name === d.name))) return false;
  if (t.taps && !d.abilities.some((a) => a.ir.kind === 'activated' && a.ir.cost.tap === true)) return false;
  const symbol = t.symbol;
  return symbol === undefined || d.manaCost.some((s) => JSON.stringify(s).includes('"' + symbol + '"'));
}
