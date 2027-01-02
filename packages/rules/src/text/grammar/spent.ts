// Mana spent on a spell or an ability (CR 106.4, 601.2h, 602.2b): "for each {R} spent to activate
// this ability", "the amount of mana spent to cast it", "if you spent mana from a Treasure to
// activate this ability". quantity.ts and condition.ts list these among theirs.
//
// "To cast it" in an ability of a permanent is the spell that permanent was (Quantity spent of
// 'source'); "to activate this ability" is the payment of the ability itself (of 'this').
import type { Color } from '@proxytable/shared';
import type { ConditionIR, Quantity } from '../../ir.js';
import type { P } from './kit.js';
import { ahead, alt, lit, map, number, opt, seq, tok, word } from './kit.js';
import { colorWord } from './vocab.js';
import { filterPhrase } from './filter.js';

type Spent = Extract<Quantity, { spent: unknown }>;

/** One mana symbol that names a type of mana: {W}, {U}, {B}, {R}, {G} or {C}. */
const manaType: P<Color | 'C' | 'snow'> = (t, i, c) => symbolType(t, i, c) ?? wordType(t, i, c);
/** "Red mana", "snow mana" and {S} (CR 107.4h): the mana a snow permanent made. */
const wordType: P<Color | 'C' | 'snow'> = alt<P<Color | 'C' | 'snow'>[]>(map(seq(colorWord, ahead(word('mana'))), ([c]) => c), map(seq(word('snow'), ahead(word('mana'))), () => 'snow' as const), tok((tk) => (tk.k === 'sym' && tk.s === 'S' ? 'snow' as const : null)));
const symbolType: P<Color | 'C'> = tok((tk) => (tk.k === 'sym' && ['W', 'U', 'B', 'R', 'G', 'C'].includes(tk.s) ? (tk.s as Color | 'C') : null));

/** What the mana paid for: the spell this object is or was, or this very ability. */
const paidFor: P<'this' | 'source' | 'spell'> = alt<P<'this' | 'source' | 'spell'>[]>(
  map(lit('to cast that spell'), () => 'spell' as const),
  map(seq(lit('to cast'), alt(word('it'), lit('~'), lit('this (spell|creature|permanent|artifact|enchantment|card)'))), () => 'source' as const),
  map(lit('to activate this ability'), () => 'this' as const),
);

/** "spent"; the group also writes "used", "use" or leaves the word out ("for each {W} to cast it"). */
const spentWord = opt(word('spent', 'used', 'use'));

/** "{W}{W}": the same symbol twice. */
const twoOf: P<Color | 'C'> = map(seq(symbolType, symbolType), ([a, b]) => (a === b ? a : null));

/** "for each {R} spent to activate this ability", "for each mana spent to cast it". */
export const forEachSpent: P<Quantity> = alt<P<Quantity>[]>(
  map(seq(lit('for each'), twoOf, spentWord, paidFor), ([, type, , of]): Quantity => ({ half: { spent: type, of } })),
  map(seq(lit('for each'), manaType, opt(word('mana')), spentWord, paidFor), ([, type, , , of]): Quantity => ({ spent: type, of })),
  // "For each mana from Treasures spent to activate this ability": what made the mana (CR 106.3).
  map(seq(lit('for each mana from'), filterPhrase, lit('spent to activate this ability')), ([, f]): Quantity | null => (f.f.controller !== undefined || (f.f.zone ?? 'battlefield') !== 'battlefield' ? null : { spent: 'any', of: 'this', from: f.f })),
  map(seq(lit('for each mana'), word('spent', 'used'), paidFor), ([, , of]): Quantity => ({ spent: 'any', of })),
  // Converge and sunburst count colors (CR 105.2, 702.44a).
  map(seq(lit('for each color of mana'), word('spent', 'used'), paidFor), ([, , of]): Quantity => ({ spent: 'colors', of })),
);

/** "the amount of mana spent to cast it", "the amount of {R} spent to cast ~". */
export const amountSpent: P<Quantity> = alt<P<Quantity>[]>(
  map(seq(lit('the number of colors of mana'), word('spent', 'used'), paidFor), ([, , of]): Quantity => ({ spent: 'colors', of })),
  map(seq(alt(lit('the amount of mana'), lit('the mana'), lit('the total mana'), lit('the total amount of mana')), word('spent', 'used'), paidFor), ([, , of]): Quantity | null => of === 'spell' ? null : ({ spent: 'any', of })),
  map(seq(alt(lit('the amount of'), lit('the number of')), manaType, opt(word('mana')), word('spent', 'used'), paidFor), ([, type, , , of]): Quantity => ({ spent: type, of })),
);

/**
 * "you spent mana from a Treasure to activate this ability", "mana from a Treasure was spent to
 * cast it", "{R} was spent to cast it" (one or more of that type).
 */
/** Words that name the source itself as what was cast, never another spell. */
const CAST_SELF = /\bto cast (?:~|this (?:spell|creature|permanent|artifact|enchantment|card))/i;

/**
 * "Spent to cast it" is read of the ability's own source (Quantity spent, of 'source'): that is
 * right in an instant's or sorcery's own text and in "When ~ enters, ...". Anywhere else "it" may
 * be another spell ("Whenever you cast a spell, if mana from a Treasure was spent to cast it"),
 * and in an ability that triggers on a spell being cast it is that one (of 'spell'). An ability with
 * any other event stays unread: null.
 */
export function settleSpent<T extends { kind: string }>(body: T, text: string): T | null {
  const own = JSON.stringify(body);
  // (Or of the target spell an instant or sorcery speaks of first: "the amount of mana spent to cast that spell".)
  const first = (body as unknown as { effect?: { steps?: { op?: string; what?: { req?: { filter?: { zone?: string } } } }[] } }).effect?.steps?.[0];
  if (own.includes('"of":"spell"') && !/"ev":"cast"/.test(own) && !(body.kind === 'spell' && first?.op === 'aim' && first.what?.req?.filter?.zone === 'stack')) return null;
  const when = (body as unknown as { when?: { ev?: string; filter?: { nameIsSelf?: boolean }; or?: unknown[] } }).when;
  // "Whenever you cast a spell, ... for each {R} spent to cast ~": of the source, not of that spell, and what was paid for a permanent is not kept.
  if (body.kind === 'triggered' && when?.ev === 'cast' && when.filter?.nameIsSelf !== true && /"of":"(?:spell|source)"/.test(own) && CAST_SELF.test(text.replace(/"[^"]*"/g, ''))) return null;
  if (!own.includes('"of":"source"')) return body;
  if (body.kind === 'spell') return body;
  // "~ enters with a counter on it for each color of mana spent to cast it": the spell that is entering (replace.ts).
  const rep = (body as unknown as { rep?: { event?: string; match?: { what?: unknown } } }).rep;
  // Mana from a permanent: only from a Treasure, which the mana itself remembers (ManaUnit treasure); of others entering too.
  if (body.kind === 'replacement') {
    const fromTreasure = own.includes('"of":"source","from":{"subtypes":["Treasure"]}');
    return rep?.event === 'enter' && (fromTreasure || (rep.match?.what === 'self' && !own.includes('"of":"source","from"'))) ? body : null;
  }
  if (body.kind === 'triggered' && when?.ev === 'cast' && !when.or) return JSON.parse(JSON.stringify(body).replaceAll('"of":"source"', '"of":"spell"')) as T;
  return body.kind === 'triggered' && when?.ev === 'enters' && when.filter?.nameIsSelf === true && !when.or ? body : null;
}

export const spentCondition: P<ConditionIR> = alt<P<ConditionIR>[]>(
  map(seq(number, lit('or more colors of mana were spent'), paidFor), ([n, , of]): ConditionIR => ({ c: 'compare', a: { spent: 'colors', of }, cmp: '>=', b: n })),
  map(seq(lit('you spent mana from'), word('a', 'an'), filterPhrase, paidFor), ([, , f, of]): ConditionIR | null => (f.plural ? null : { c: 'spentFrom', filter: f.f, of })),
  map(seq(lit('mana from'), word('a', 'an'), filterPhrase, lit('was spent'), paidFor), ([, , f, , of]): ConditionIR | null => (f.plural ? null : { c: 'spentFrom', filter: f.f, of })),
  // Adamant (an ability word, CR 207.2c): "at least three white mana was spent to cast it", "... mana of the same color ...".
  map(seq(lit('at least'), number, lit('colorless mana was spent'), paidFor), ([, n, , of]): ConditionIR => ({ c: 'compare', a: { spent: 'C', of }, cmp: '>=', b: n })),
  map(seq(lit('at least'), number, colorWord, lit('mana was spent'), paidFor), ([, n, type, , of]): ConditionIR => ({ c: 'compare', a: { spent: type, of }, cmp: '>=', b: n })),
  map(seq(lit('at least'), number, lit('mana of the same color was spent'), paidFor), ([, n, , of]): ConditionIR =>
    ({ c: 'any', conds: (['W', 'U', 'B', 'R', 'G'] as const).map((spent) => ({ c: 'compare' as const, a: { spent, of }, cmp: '>=' as const, b: n })) })),
  // "{R}{G} was spent to cast this spell": of each at least one.
  map(seq(manaType, manaType, lit('was spent'), paidFor), ([a, b, , of]): ConditionIR | null => (a === b ? null : { c: 'all', conds: [a, b].map((spent) => ({ c: 'compare' as const, a: { spent, of }, cmp: '>=' as const, b: 1 })) })),
  map(seq(manaType, lit('was spent'), paidFor), ([type, , of]): ConditionIR => ({ c: 'compare', a: { spent: type, of }, cmp: '>=', b: 1 })),
  // "Three or more mana from creatures was spent to cast it" (CR 106.3).
  map(seq(number, lit('or more mana from'), filterPhrase, lit('was spent'), paidFor), ([n, , f, , of]): ConditionIR | null => (!f.plural || f.f.controller !== undefined || (f.f.zone ?? 'battlefield') !== 'battlefield' ? null : { c: 'compare', a: { spent: 'any', of, from: f.f }, cmp: '>=', b: n })),
  map(seq(twoOf, lit('was spent'), paidFor), ([type, , of]): ConditionIR => ({ c: 'compare', a: { spent: type, of }, cmp: '>=', b: 2 })),
  // "If {G}{W} was spent to cast it": at least one of each.
  map(seq(manaType, manaType, lit('was spent'), paidFor), ([a, b, , of]): ConditionIR | null => (a === b ? null : { c: 'all', conds: [a, b].map((spent) => ({ c: 'compare' as const, a: { spent, of }, cmp: '>=' as const, b: 1 })) })),
  map(seq(manaType, lit("wasn't spent"), paidFor), ([type, , of]): ConditionIR => ({ c: 'compare', a: { spent: type, of }, cmp: '=', b: 0 })),
  map(seq(lit('no colored mana was spent'), paidFor), ([, of]): ConditionIR => ({ c: 'all', conds: (['W', 'U', 'B', 'R', 'G'] as const).map((spent) => ({ c: 'compare' as const, a: { spent, of }, cmp: '=' as const, b: 0 })) })),
);
