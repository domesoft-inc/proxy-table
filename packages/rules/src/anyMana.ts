// "You may spend mana as though it were mana of any color", "You can spend mana of any type to cast creature spells":
// permissions about paying (CR 609.4b), asked wherever a mana cost is planned or paid. The cost itself does not change,
// nor does the mana: only what is allowed to pay for what.
import type { Color, CostSymbol } from '@proxytable/shared';
import type { CastWay } from './state.js';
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

/**
 * A cost as the way a spell is cast lets it be paid (castWays.ts payableWith). Where mana of any type pays for the colors, which
 * symbol was black is told no more: what a rule lets be paid with life instead is noted on the symbols before that (CR 609.4b, 118.9).
 */
export function paidThisWay(state: GameState, lib: CardLibrary, seat: Seat, way: CastWay | null | undefined, mana: readonly CostSymbol[]): CostSymbol[] {
  if (!way?.anyMana) return payableWith(way, mana);
  return payableWith(way, lifeInstead(state, lib, seat, mana).map((s, i) => (s !== mana[i] && s.kind === 'phyrexian' ? { ...s, byRule: true as const } : s)));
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

/** More Phyrexian symbols than this in one cost are not told apart: 2 to that power ways are tried. */
const MAX_TOLD_APART = 8;

/**
 * For how many Phyrexian symbols life was paid (CR 702.150a), of lives symbols of any kind that were paid for with life. A rule may
 * let other symbols be paid with life too, and which were is not asked: as few Phyrexian ones as the mana spent allows, since that
 * is never worse for the payer. pays: whether what was spent, and life for that many symbols, pays exactly these.
 */
export function phyrexianPaid(state: GameState, lib: CardLibrary, seat: Seat, target: PayTarget | null, printed: readonly CostSymbol[], lives: number, pays: (symbols: readonly CostSymbol[], lives: number) => boolean): number {
  if (lifeColors(state, lib, seat).length === 0) return lives;
  const own = printed.flatMap((s) => (s.kind === 'phyrexian' && !s.byRule ? [s] : []));
  const most = Math.min(lives, own.length);
  if (own.length > MAX_TOLD_APART) return most;
  const others = asPaid(state, lib, seat, target, printed.filter((s) => s.kind !== 'phyrexian' || s.byRule));
  // One paid with mana after all: the rule is not about it, so no life is offered for it a second time.
  const withMana = own.map((s): CostSymbol => (s.options ? { kind: 'hybrid', options: s.options } : s.c === undefined ? { kind: 'generic', n: 1 } : { kind: 'color', c: s.c }));
  const taken = Array.from({ length: 2 ** own.length }, (_x, bits) => own.map((_s, i) => (bits >> i) % 2 === 1));
  for (let n = 0; n < most; n++) {
    for (const t of taken) {
      if (t.filter(Boolean).length !== n) continue;
      if (pays([...others, ...asPaid(state, lib, seat, target, withMana.filter((_s, i) => !t[i]), true)], lives - n)) return n;
    }
  }
  return most;
}

/** The symbols as this player's mana may pay them now, for what is paid for (null: a cost of nothing on the stack). manaOnly: with no life in place of a color. */
export function asPaid(state: GameState, lib: CardLibrary, seat: Seat, target: PayTarget | null, printed: readonly CostSymbol[], manaOnly = false): readonly CostSymbol[] {
  if (printed.every((s) => s.kind === 'generic' || s.kind === 'x')) return printed;
  const symbols = spentAs(state, lib, seat, manaOnly ? printed : lifeInstead(state, lib, seat, printed));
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
