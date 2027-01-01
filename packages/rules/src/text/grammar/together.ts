// Limits on what is chosen taken together: "with total power 10 or less" (CR 601.2c, 608.2d),
// "with equal toughness", "controlled by different players". They stand in the middle of a
// description, which is read as though they were not there.
import type { TargetReq, TotalStat } from '../../ir.js';
import type { Token } from '../lexer.js';
import type { P, ParseCtx } from './kit.js';
import { alt, lit, map, number, opt, seq, word } from './kit.js';

export type Together = Pick<TargetReq, 'atMost' | 'equal' | 'apartPlayers' | 'apartBy'>;

const stat: P<TotalStat> = alt<P<TotalStat>[]>(
  map(lit('mana value'), () => 'manaValue' as const), map(word('power', 'toughness'), (w) => w as TotalStat),
);
export const together: P<Together> = alt<P<Together>[]>(
  map(seq(lit('with total'), stat, number, lit('or less')), ([, s, n]) => ({ atMost: { stat: s, n } })),
  map(seq(lit('with total'), stat, word('x'), lit('or less')), ([, s]) => ({ atMost: { stat: s, n: 0, by: { x: true as const } } })),
  map(seq(lit('with equal'), stat), ([, s]) => ({ equal: { stat: s } })),
  map(alt(lit('controlled by the same player'), lit('with the same controller')), () => ({ equal: { stat: 'controller' as const } })),
  map(lit('from a single graveyard'), () => ({ equal: { stat: 'graveyard' as const } })),
  map(seq(lit('with different'), alt<P<TotalStat | 'name'>[]>(map(word('names'), () => 'name' as const), map(lit('mana values'), () => 'manaValue' as const), map(word('powers'), () => 'power' as const))), ([, apartBy]) => ({ apartBy })),
  map(alt(lit('controlled by different players'), lit('with different controllers')), () => ({ apartPlayers: true as const })),
);

const limited = seq(together, opt(lit('')));
/** What p reads, with such a limit somewhere in its words; null when there is none, or p stops before it. */
export function withTogether<T>(p: P<T>, t: readonly Token[], i: number, c: ParseCtx): { v: T; limit: Together; i: number } | null {
  for (let k = i + 1; k < t.length; k++) {
    const tk = t[k] as Token;
    if (tk.k === 'quote' || (tk.k === 'punct' && tk.p !== ',' && tk.p !== '/')) return null;
    const r = limited(t, k, c);
    if (!r) continue;
    const cut = r.i - k;
    const read = p([...t.slice(0, k), ...t.slice(r.i)], i, c);
    return read && read.i >= k ? { v: read.v, limit: r.v[0], i: read.i + cut } : null;
  }
  return null;
}
