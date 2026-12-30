// Counting a deck's cards: the odds of a draw, whether a card is a land, and the symbols a cost asks
// for. Pure, browser-safe; cards come from the caller.
//
// drawProbability is ported from Cockatrice (https://github.com/Cockatrice/Cockatrice), licensed GPL-2.0:
//   cockatrice/src/interface/widgets/deck_analytics/analyzer_modules/draw_probability/draw_probability_widget.cpp
// The rest is ours.
import { parseManaCost, type Color, type CostSymbol } from './manaCost.js';
import type { Card } from './types.js';

export type ManaLetter = Color | 'C';
export const MANA_LETTERS: readonly ManaLetter[] = ['W', 'U', 'B', 'R', 'G', 'C'];
const zeroes = (): Record<ManaLetter, number> => ({ W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 });

function logChoose(n: number, k: number): number {
  if (k < 0 || k > n) return Number.NEGATIVE_INFINITY;
  let sum = 0;
  for (let i = 1; i <= k; i++) sum += Math.log(n - k + i) - Math.log(i);
  return sum;
}

/**
 * The chance, from 0 to 1, of holding the wanted copies after drawing: the hypergeometric
 * distribution. deckSize cards hold copies of what is wanted, drawn are taken; exactly asks for
 * precisely quantity of them, otherwise for at least that many.
 */
export function drawProbability(deckSize: number, copies: number, drawn: number, quantity: number, exactly: boolean): number {
  const n = Math.min(drawn, deckSize);
  if (deckSize <= 0 || n <= 0) return 0;
  const at = (k: number): number => {
    if (k > copies || k > n || n - k > deckSize - copies) return 0;
    return Math.exp(logChoose(copies, k) + logChoose(deckSize - copies, n - k) - logChoose(deckSize, n));
  };
  if (exactly) return at(quantity);
  let total = 0;
  for (let k = quantity; k <= Math.min(n, copies); k++) total += at(k);
  return Math.min(1, total);
}

/** The front face's types, lower case ("legendary creature" of "Legendary Creature - Elf // Land"). */
function frontTypes(card: Pick<Card, 'typeLine'>): string {
  return ((card.typeLine.split(' // ')[0] ?? '').split(/\s[\u{2014}-]\s/u)[0] ?? '').toLowerCase();
}

/** Whether the card's front face is a land. */
export function isLand(card: Pick<Card, 'typeLine'>): boolean {
  return /\bland\b/.test(frontTypes(card));
}

/** The coloured (and colourless-only) symbols one cost asks for, read with the app's own cost parser. A hybrid symbol counts for each of its colours. */
export function pipsOf(manaCost: string): Record<ManaLetter, number> {
  const pips = zeroes();
  const count = (symbol: CostSymbol): void => {
    if (symbol.kind === 'color') pips[symbol.c] += 1;
    else if (symbol.kind === 'colorless') pips.C += 1;
    else if (symbol.kind === 'hybrid' || symbol.kind === 'phyrexian') {
      if (symbol.kind === 'phyrexian' && symbol.c) pips[symbol.c] += 1;
      for (const option of symbol.options ?? []) if (typeof option === 'string') pips[option] += 1;
    }
  };
  for (const symbol of parseManaCost((manaCost.split(' // ')[0] ?? '').trim()) ?? []) count(symbol);
  return pips;
}
