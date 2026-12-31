// "You may have ~ enter as a copy of any creature on the battlefield, except ..." and "As ~ enters,
// you may have it become a copy of ... until end of turn" (CR 614.1c, 707.5, 707.9). The exceptions are
// those of any copy (copies.ts), "its name is ~", "it's a legendary Elf in addition to its other types"
// and counters it enters with. Each is read whole or the line is not read.
import type { ObjectFilter, Quantity, ReplacementIR, ReplacementOutcome } from '../../ir.js';
import type { CardType, Modification } from '../../state.js';
import { exception, sizeException } from './copies.js';
import { filterPhrase } from './filter.js';
import { alt, lit, many, map, opt, punct, seq, tok, word, type P } from './kit.js';
import { count } from './quantity.js';
import { staticAmount } from './staticMore.js';

type AsCopy = Extract<ReplacementOutcome, { k: 'entersAsCopy' }>;
type Counters = NonNullable<AsCopy['counters']>[number];
type Except = { mod: Modification } | { name: true } | { counters: Counters };

const counterKind: P<string> = tok((tk) => (tk.k === 'pt' ? tk.p + '/' + tk.t : tk.k === 'word' && !['counter', 'counters', 'additional'].includes(tk.w) && tk.n === undefined ? tk.w : null));
const TYPES: readonly string[] = ['artifact', 'creature', 'enchantment', 'land', 'planeswalker', 'battle'];
const cardType: P<CardType> = tok((tk) => (tk.k === 'word' && TYPES.includes(tk.w) ? tk.w as CardType : null));

/** "It enters with an additional +1/+1 counter on it (if it's a creature)". */
const withCounters: P<Counters> = map(
  seq(lit('it enters with'), alt(map(lit('an additional'), (): Quantity => 1), map(seq(count, opt(word('additional'))), ([n]): Quantity => n)), counterKind, word('counter', 'counters'), lit('on it'),
    opt(seq(lit("if it's"), word('a', 'an'), cardType))),
  ([, n, kind, , , when]): Counters | null => (typeof n === 'number' || (typeof n === 'object' && 'x' in n) || staticAmount(n) ? { kind, n, ...(when ? { ifType: when[2] } : {}) } : null));

const one: P<Except> = alt<P<Except>[]>(
  map(alt(lit('its name is ~'), lit("it's named ~")), () => ({ name: true as const })),
  map(withCounters, (counters) => ({ counters })),
  map(alt(exception, sizeException), (mod) => ({ mod })),
);
const exceptions = map(seq(opt(punct(',')), word('except'), many(one, alt(seq(punct(','), word('and')), word('and'), punct(',')), 1)), ([, , l]) => l);

/** Permanents on the battlefield, or cards in graveyards everybody can see. */
const model: P<ObjectFilter> = map(seq(word('any', 'a', 'an'), filterPhrase), ([, f]) =>
  (!f.plural && (f.f.zone === undefined || f.f.zone === 'battlefield' || f.f.zone === 'graveyard') ? f.f : null));

const rule = (of: ObjectFilter, said: readonly Except[] | undefined, dur: boolean, tapped = false): ReplacementIR[] | null => {
  const list = said ?? [];
  const mods = list.flatMap((x) => ('mod' in x ? [x.mod] : []));
  const counters = list.flatMap((x) => ('counters' in x ? [x.counters] : []));
  const names = list.filter((x) => 'name' in x).length;
  if (names > 1) return null;
  return [{ event: 'enter', match: { what: 'self' }, apply: {
    k: 'entersAsCopy', of, may: true, ...(tapped ? { tapped: true as const } : {}), ...(mods.length > 0 ? { except: mods } : {}), ...(names > 0 ? { keepName: true as const } : {}),
    ...(counters.length > 0 ? { counters } : {}), ...(dur ? { dur: 'untilEOT' as const } : {}),
  } }];
};

export const enterCopy: P<ReplacementIR[]> = alt<P<ReplacementIR[]>[]>(
  map(seq(lit('you may have ~ enter'), opt(word('tapped')), lit('as a copy of'), model, opt(exceptions)), ([, tapped, , of, except]) => rule(of, except, false, tapped !== undefined)),
  map(seq(lit('as ~ enters'), opt(punct(',')), lit('you may have it become a copy of'), model, lit('until end of turn'), opt(exceptions)), ([, , , of, , except]) => rule(of, except, true)),
);
