// "You may spend mana as though it were mana of any color", "You can spend mana of any type to cast creature spells":
// permissions about paying (CR 609.4b), asked wherever a mana cost is planned or paid. The cost itself does not change,
// nor does the mana: only what is allowed to pay for what.
import type { Color, CostSymbol } from '@proxytable/shared';
import { payableWith } from './castWays.js';
import { chosenFor } from './chosen.js';
import type { CardLibrary } from './library.js';
import { type PayTarget, maySpend, restrictionWith } from './mana.js';
import { ruleBoard } from './rules.js';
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
  let out = symbols;
  for (const { rule, src } of ruleBoard(state, lib).mods) {
    if (rule.k !== 'colorAs' || src.controller !== seat) continue;
    out = out.map((s) => (s.kind === 'color' && s.c === rule.as ? { kind: 'hybrid', options: [rule.as, rule.mana] }
      : s.kind === 'hybrid' && s.options.includes(rule.as) && !s.options.includes(rule.mana) ? { ...s, options: [...s.options, rule.mana] } : s));
  }
  return out;
}

/** How many of the symbols a rule lets this player pay with life: what a true Phyrexian symbol took is the rest (CR 702.150a). */
export const lifeSymbols = (state: GameState, lib: CardLibrary, seat: Seat, symbols: readonly CostSymbol[]): number => {
  const colors = lifeColors(state, lib, seat);
  return colors.length === 0 ? 0 : symbols.filter((s) => ('c' in s && colors.includes(s.c as Color)) || ('options' in s && (s.options ?? []).some((o) => colors.includes(o as Color)))).length;
};

/** The symbols as this player's mana may pay them now, for what is paid for (null: a cost of nothing on the stack). */
export function asPaid(state: GameState, lib: CardLibrary, seat: Seat, target: PayTarget | null, printed: readonly CostSymbol[]): readonly CostSymbol[] {
  if (printed.every((s) => s.kind === 'generic' || s.kind === 'x')) return printed;
  const symbols = spentAs(state, lib, seat, lifeInstead(state, lib, seat, printed));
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
