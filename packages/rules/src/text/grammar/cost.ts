// Costs: "{2}{R}, {T}, Sacrifice a creature:" (CR 118, 602.1, 107.5-107.6).
//
// costPart reads one comma-separated part; compile.ts keeps a part it cannot read as an
// 'unread' cost part, so the rest of the cost still counts.
import { parseManaCost } from '@proxytable/shared';
import type { CostSymbol } from '@proxytable/shared';
import type { CostIR, CostPart, Quantity } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, many, map, opt, punct, seq, tok, word } from './kit.js';
import { filterPhrase, sortFilter } from './filter.js';
import { amount, count } from './quantity.js';

/** One braced mana symbol, through the shared reader (CR 107.4). */
export const manaSymbol: P<CostSymbol> = tok((tk) => {
  if (tk.k !== 'sym' || tk.s === 'T' || tk.s === 'Q') return null;
  const parsed = parseManaCost('{' + tk.s + '}');
  return parsed && parsed.length === 1 ? parsed[0] : parsed && parsed.length === 0 ? { kind: 'generic', n: 0 } : null;
});

/** A run of mana symbols, "{2}{R}{R}"; {0} reads as an empty cost. */
export const manaRun: P<CostSymbol[]> = map(many(manaSymbol, undefined, 1), (s) => s.filter((x) => !(x.kind === 'generic' && x.n === 0)));

type Piece = { mana: CostSymbol[]; waterbend?: true } | { tap: true } | { untap: true } | { part: CostPart };

const counterKind: P<string> = tok((tk) => (tk.k === 'pt' ? tk.p + '/' + tk.t : tk.k === 'word' && !['counter', 'counters'].includes(tk.w) ? tk.w : null));

/** One part of a cost. */
export const costPart: P<Piece> = alt<P<Piece>[]>(
  map(lit('{T}'), () => ({ tap: true as const })),
  map(lit('{Q}'), () => ({ untap: true as const })),
  map(manaRun, (mana) => ({ mana })),
  // "Waterbend {3}" (CR 701.67): mana that tapped artifacts and creatures may pay.
  map(seq(word('waterbend'), manaRun), ([, mana]) => ({ mana, waterbend: true as const })),
  // "Remove three quest counters from ~ and sacrifice it": "it" is the card whose cost this is.
  map(lit('sacrifice it'), () => ({ part: { k: 'sacrifice' as const, what: { t: 'self' as const }, n: 1 } })),
  map(lit('sacrifice ~'), () => ({ part: { k: 'sacrifice' as const, what: { t: 'self' as const }, n: 1 } })),
  // What bargain takes (CR 702.166a): a token is not a card type, so the three are said together.
  map(seq(lit('sacrifice an artifact'), punct(','), lit('enchantment'), punct(','), lit('or token')), () => ({ part: { k: 'sacrifice' as const, what: { t: 'choose' as const, filter: { anyOf: [{ types: ['artifact' as const] }, { types: ['enchantment' as const] }, { token: true as const }] } }, n: 1 } })),
  map(seq(word('sacrifice'), count, filterPhrase), ([, n, f]) => ({ part: { k: 'sacrifice' as const, what: { t: 'choose' as const, filter: f.f }, n } })),
  map(seq(word('sacrifice'), word('another'), filterPhrase),
    ([, , f]) => ({ part: { k: 'sacrifice' as const, what: { t: 'choose' as const, filter: sortFilter({ ...f.f, other: true }) }, n: 1 } })),
  // "Discard this card": the ability of a card in hand (CR 113.6).
  map(seq(word('mill'), count, word('card', 'cards')), ([, n]) => ({ part: { k: 'mill' as const, n } })),
  map(lit('discard ~'), () => ({ part: { k: 'discard' as const, what: { t: 'self' as const }, n: 1 } })),
  map(seq(word('discard'), count, filterPhrase), ([, n, f]) =>
    (f.f.zone === undefined || f.f.zone === 'hand'
      ? { part: { k: 'discard' as const, what: { t: 'choose' as const, filter: sortFilter({ ...f.f, zone: 'hand' as const }) }, n } }
      : null)),
  map(seq(word('pay'), amount, word('life')), ([, n]) => ({ part: { k: 'life' as const, n } })),
  map(lit("pay life equal to the number of colors in your commanders' color identity"), () => ({ part: { k: 'life' as const, n: { commanderColors: true as const } } })),
  map(seq(word('remove'), count, lit('counters from among other artifacts creatures and planeswalkers you control')),
    ([, n]) => ({ part: { k: 'countersFrom' as const, filter: { types: ['artifact' as const, 'creature' as const, 'planeswalker' as const], other: true }, n } })),
  map(seq(word('remove'), count, counterKind, word('counter', 'counters'), word('from'), alt(lit('~'), word('it'))),
    ([, n, kind]) => ({ part: { k: 'removeCounters' as const, kind, n } })),
  map(lit('exile ~ from your graveyard'), () => ({ part: { k: 'exile' as const, what: { t: 'self' as const }, n: 1, from: 'graveyard' as const } })),
  map(lit('exile ~'), () => ({ part: { k: 'exile' as const, what: { t: 'self' as const }, n: 1 } })),
  // "four other artifact creatures and/or Vehicles you control": either kind counts.
  map(seq(word('exile'), count, opt(word('other')), lit('artifact creatures'), opt(word('and')), opt(punct('/')), opt(word('or')), lit('vehicles you control')), ([, n, other]) =>
    ({ part: { k: 'exile' as const, what: { t: 'choose' as const, filter: { anyOf: [{ allTypes: ['artifact' as const, 'creature' as const] }, { subtypes: ['Vehicle'] }], controller: 'you' as const, ...(other !== undefined ? { other: true as const } : {}) } }, n } })),
  map(seq(word('exile'), count, filterPhrase), ([, n, f]) => ({ part: { k: 'exile' as const, what: { t: 'choose' as const, filter: f.f }, n } })),
  map(lit("return ~ to its owner's hand"), () => ({ part: { k: 'returnToHand' as const, what: { t: 'self' as const }, n: 1 } })),
  map(seq(word('return'), count, filterPhrase, lit("to its owner's hand")),
    ([, n, f]) => ({ part: { k: 'returnToHand' as const, what: { t: 'choose' as const, filter: f.f }, n } })),
  map(seq(word('untap'), count, filterPhrase), ([, n, f]) =>
    ({ part: { k: 'untapOther' as const, what: { t: 'choose' as const, filter: f.f }, n } })),
  map(seq(word('tap'), count, filterPhrase), ([, n, f]) =>
    ({ part: { k: 'tapOther' as const, what: { t: 'choose' as const, filter: sortFilter({ ...f.f, tapped: false }) }, n } })),
);

/** Pieces in the IR's field order, so equal costs are equal JSON. */
export function buildCost(pieces: readonly Piece[]): CostIR {
  const mana: CostSymbol[] = [];
  let tap = false;
  let untap = false;
  const parts: CostPart[] = [];
  let sawMana = false;
  const waterbend: CostSymbol[] = [];
  for (const p of pieces) {
    if ('mana' in p) { mana.push(...p.mana); sawMana = true; if ('waterbend' in p) waterbend.push(...p.mana); }
    else if ('tap' in p) tap = true;
    else if ('untap' in p) untap = true;
    else parts.push(p.part);
  }
  const out: CostIR = { parts };
  const ordered: CostIR = { ...(sawMana ? { mana } : {}), ...(tap ? { tap: true as const } : {}), ...(untap ? { untap: true as const } : {}), parts: out.parts };
  if (waterbend.length > 0) ordered.waterbend = waterbend;
  return ordered;
}

/** A whole cost read in one go (used by templates and keyword parameters, "Ward {2}"). */
export const cost: P<CostIR> = map(many(costPart, alt(seq(punct(','), opt(word('and'))), word('and')), 1), buildCost);

/** The unit amount for "{X}" in costs (CR 107.3). */
export const isX = (q: Quantity): boolean => typeof q === 'object' && 'x' in q;
