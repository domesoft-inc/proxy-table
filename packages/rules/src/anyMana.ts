// "You may spend mana as though it were mana of any color", "You can spend mana of any type to cast creature spells":
// permissions about paying (CR 609.4b), asked wherever a mana cost is planned or paid. The cost itself does not change,
// nor does the mana: only what is allowed to pay for what.
import type { CostSymbol } from '@proxytable/shared';
import { payableWith } from './castWays.js';
import { chosenFor } from './chosen.js';
import type { CardLibrary } from './library.js';
import { type PayTarget, maySpend, restrictionWith } from './mana.js';
import { ruleBoard } from './rules.js';
import type { GameState, Seat } from './state.js';

/** The symbols as this player's mana may pay them now, for what is paid for (null: a cost of nothing on the stack). */
export function asPaid(state: GameState, lib: CardLibrary, seat: Seat, target: PayTarget | null, symbols: readonly CostSymbol[]): readonly CostSymbol[] {
  if (symbols.every((s) => s.kind === 'generic' || s.kind === 'x')) return symbols;
  let color = false;
  for (const { rule, src } of ruleBoard(state, lib).mods) {
    if (rule.k !== 'anyMana' || (rule.who === 'you' && src.controller !== seat)) continue;
    if (rule.only && !maySpend({ type: 'C', snow: false, source: null, restriction: restrictionWith(rule.only, chosenFor(state, src.id)) }, target)) continue;
    if (!rule.color) return payableWith({ cost: 'normal', label: '', anyMana: true }, symbols);
    color = true;
  }
  return color ? payableWith({ cost: 'normal', label: '', anyMana: true, anyColor: true }, symbols) : symbols;
}
