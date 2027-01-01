// "You may spend mana as though it were mana of any color", "You can spend mana of any type to cast creature spells":
// permissions about paying (CR 609.4b), asked wherever a mana cost is planned or paid. The cost itself does not change,
// nor does the mana: only what is allowed to pay for what.
import type { Color, CostSymbol } from '@proxytable/shared';
import { payableWith } from './castWays.js';
import { chosenFor } from './chosen.js';
import type { CardLibrary } from './library.js';
import { type PayTarget, maySpend, restrictionWith } from './mana.js';
import { ruleBoard } from './rules.js';
import { type Unit, exactlyPays } from './payment.js';
import type { GameState, Seat } from './state.js';

/** The colors whose symbols a rule lets this player pay with life. */
export const lifeColors = (state: GameState, lib: CardLibrary, seat: Seat): Color[] =>
  ruleBoard(state, lib).mods.flatMap(({ rule, src }) => (rule.k === 'lifeForColor' && src.controller === seat ? [rule.color] : []));

/**
 * "For each {B} in a cost, you may pay 2 life rather than pay that mana" (CR 107.4e-f, 118.9): each such symbol, and the half
 * of a hybrid symbol that is one, may be paid with life, as a Phyrexian symbol may. What bars paying life bars this too.
 */
function lifeInstead(state: GameState, lib: CardLibrary, seat: Seat, symbols: readonly CostSymbol[]): readonly CostSymbol[] {
  const colors = lifeColors(state, lib, seat);
  if (colors.length === 0) return symbols;
  return symbols.map((s) => {
    if (s.kind === 'color') return colors.includes(s.c) ? { kind: 'phyrexian', c: s.c } : s;
    return s.kind === 'hybrid' && s.options.some((o) => colors.includes(o as Color)) ? { kind: 'phyrexian', options: s.options } : s;
  });
}

/** "You may spend white mana as though it were red mana" (CR 609.4b): what asks for red may be paid with either. */
function spentAs(state: GameState, lib: CardLibrary, seat: Seat, symbols: readonly CostSymbol[]): readonly CostSymbol[] {
  const leaves = ruleBoard(state, lib).mods.flatMap(({ rule, src }) => (rule.k === 'colorAs' && src.controller === seat ? [rule] : []));
  if (leaves.length === 0) return symbols;
  // White as though it were blue, and blue as though it were red: white pays for red as well, whichever came first (CR 609.4a).
  const widened = <T extends Color | 'C' | number>(options: readonly T[]): (T | Color)[] => {
    const out: (T | Color)[] = [...options];
    for (let i = 0; i < out.length; i++) for (const r of leaves) if (r.as === out[i] && !out.includes(r.mana)) out.push(r.mana);
    return out;
  };
  return symbols.map((s) => {
    const options = s.kind === 'color' ? [s.c] : s.kind === 'hybrid' ? s.options : s.kind === 'phyrexian' ? s.options ?? (s.c === undefined ? [] : [s.c]) : [];
    const wide = widened(options);
    // A Phyrexian symbol still takes the life instead (CR 107.4f).
    return wide.length === options.length ? s : { kind: s.kind === 'phyrexian' ? 'phyrexian' : 'hybrid', options: wide };
  });
}

/** The symbols as this player's mana may pay them now, for what is paid for (null: a cost of nothing on the stack). */
export function asPaid(state: GameState, lib: CardLibrary, seat: Seat, target: PayTarget | null, printed: readonly CostSymbol[]): readonly CostSymbol[] {
  if (printed.every((s) => s.kind === 'generic' || s.kind === 'x')) return printed;
  return manaFor(state, lib, seat, target, lifeInstead(state, lib, seat, printed));
}

/** The symbols with every other mana a rule lets pay for them (CR 609.4b). */
function manaFor(state: GameState, lib: CardLibrary, seat: Seat, target: PayTarget | null, asked: readonly CostSymbol[]): readonly CostSymbol[] {
  const symbols = spentAs(state, lib, seat, asked);
  let color = false;
  for (const { rule, src } of ruleBoard(state, lib).mods) {
    if (rule.k !== 'anyMana' || (rule.who === 'you' && src.controller !== seat)) continue;
    if (rule.own && (target?.kind !== 'ability' || target.d?.id !== src.id)) continue;
    if (rule.only && !maySpend({ type: 'C', snow: false, source: null, restriction: restrictionWith(rule.only, chosenFor(state, src.id)) }, target)) continue;
    if (!rule.color) return payableWith({ cost: 'normal', label: '', anyMana: true }, symbols);
    color = true;
  }
  return color ? payableWith({ cost: 'normal', label: '', anyMana: true, anyColor: true }, symbols) : symbols;
}

/** A Phyrexian symbol with its life left out: the mana it asks for (CR 107.4f). */
const manaOnly = (s: CostSymbol): CostSymbol =>
  (s.kind !== 'phyrexian' ? s : s.options ? { kind: 'hybrid', options: s.options } : s.c === undefined ? { kind: 'generic', n: 1 } : { kind: 'color', c: s.c });

/** Every way to take n of these. */
function* taking<T>(of: readonly T[], n: number, from = 0): Generator<T[]> {
  if (n === 0) { yield []; return; }
  for (let i = from; i <= of.length - n; i++) for (const rest of taking(of, n - 1, i + 1)) yield [of[i] as T, ...rest];
}

/**
 * How many Phyrexian symbols of the cost were paid with life (CR 702.150a), where byLife symbols were and this mana paid for the
 * rest. A rule may have let other symbols take life too: of the ways that come to the same payment, the one with the fewest
 * Phyrexian symbols counts, which is what a player who may choose would say.
 */
export function phyrexianByLife(state: GameState, lib: CardLibrary, seat: Seat, target: PayTarget | null, printed: readonly CostSymbol[], x: number, units: readonly Unit[], byLife: number): number {
  const own = printed.flatMap((s, i) => (s.kind === 'phyrexian' ? [i] : []));
  const payable = lifeInstead(state, lib, seat, printed);
  const ruled = printed.flatMap((s, i) => (s.kind !== 'phyrexian' && payable[i]?.kind === 'phyrexian' ? [i] : []));
  const most = Math.min(byLife, own.length);
  if (ruled.length === 0) return most;
  for (let n = Math.max(0, byLife - ruled.length); n < most; n++) {
    for (const p of taking(own, n)) for (const r of taking(ruled, byLife - n)) {
      const rest = printed.filter((_s, i) => !p.includes(i) && !r.includes(i)).map(manaOnly);
      if (exactlyPays(manaFor(state, lib, seat, target, rest), x, units, 0)) return n;
    }
  }
  return most;
}
