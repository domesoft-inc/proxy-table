// "Each spell that would cost less than three mana to cast costs three mana to cast" of a cost that is not one amount of mana
// yet: a Phyrexian symbol may be paid with life and {2/W} with one mana or two. Which it is, is chosen before the total cost
// is worked out (CR 601.2b, 601.2f), but here it is known only as the payment is made. So the cost carries the least mana it
// takes, on its generic symbol, and payment.ts requirementsOf adds to each way of paying what that way lacks.
import type { Color, CostSymbol } from '@proxytable/shared';

const options = (s: CostSymbol): (Color | 'C' | number)[] => ((s.kind === 'hybrid' || s.kind === 'phyrexian') ? s.options ?? [] : []);
/** A Phyrexian symbol that life is to pay for: it takes no mana (CR 107.4f, 601.2b). It keeps a color only to be shown by. */
export const byLife = (s: Extract<CostSymbol, { kind: 'phyrexian' }>): CostSymbol => {
  const c = s.c ?? s.options?.find((o): o is Color => typeof o === 'string' && o !== 'C');
  return { kind: 'phyrexian', ...(c === undefined ? {} : { c }), options: [], ...(s.byRule ? { byRule: s.byRule } : {}) };
};
/**
 * The ways to pay a symbol that take less mana than it may, each as a symbol paid only so: the one mana of {2/W}, and the life of a
 * Phyrexian symbol or of a color a rule lets be paid so (lifeFor). Which it is, is chosen before the total cost is known (CR 601.2b).
 */
export function smaller(s: CostSymbol, lifeFor: readonly Color[]): CostSymbol[] {
  const out: CostSymbol[] = [];
  const own = options(s);
  const plain = own.filter((o): o is Color | 'C' => typeof o === 'string');
  const byRule = s.kind === 'color' ? lifeFor.includes(s.c) : s.kind === 'hybrid' && plain.some((o) => o !== 'C' && lifeFor.includes(o));
  if (plain.length > 0 && plain.length < own.length) out.push({ kind: 'hybrid', options: plain });
  if (s.kind === 'phyrexian') out.push(byLife(s));
  else if (byRule) out.push({ kind: 'phyrexian', ...(s.kind === 'color' ? { c: s.c } : {}), options: [], byRule: true });
  return out;
}
/** The most mana one symbol that is not generic takes. */
export const most = (s: CostSymbol): number => (s.kind === 'phyrexian' && s.options?.length === 0 ? 0 : Math.max(1, ...options(s).map((o) => (typeof o === 'number' ? o : 1))));

/** Whether a symbol may take less mana than most says. lifeFor: the colors a rule lets the payer pay life for (anyMana.ts). */
const varies = (s: CostSymbol, lifeFor: readonly Color[]): boolean =>
  s.kind === 'phyrexian' || (s.kind === 'color' && lifeFor.includes(s.c)) || options(s).some((o) => typeof o === 'number' || (o !== 'C' && lifeFor.includes(o)));

/** The least mana a cost takes however it is paid, where it carries that. */
export const leastOf = (symbols: readonly CostSymbol[]): number => symbols.reduce((n, s) => (s.kind === 'generic' ? Math.max(n, s.least ?? 0) : n), 0);

/** This cost made to take at least so much mana. It carries the least only where a way of paying it could take less. */
export function withLeast(symbols: readonly CostSymbol[], least: number, lifeFor: readonly Color[] = [], carried = false): CostSymbol[] {
  let generic = 0;
  let typed = 0;
  const rest: CostSymbol[] = [];
  for (const s of symbols) if (s.kind === 'generic') { generic += s.n; typed += s.typed ?? 0; } else rest.push(s);
  const n = Math.max(generic, least - rest.reduce((sum, s) => sum + most(s), 0));
  const carry = least > 0 && rest.length > 0 && (carried || rest.some((s) => varies(s, lifeFor)));
  if (n === 0 && !carry) return rest;
  return [{ kind: 'generic', n, ...(typed > 0 ? { typed } : {}), ...(carry ? { least } : {}) }, ...rest];
}
