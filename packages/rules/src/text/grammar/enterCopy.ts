// "You may have ~ enter as a copy of any creature on the battlefield, except ..." and "As ~ enters,
// you may have it become a copy of ... until end of turn" (CR 614.1c, 707.5, 707.9). The exceptions are
// those of any copy (copies.ts), "its name is ~", "it's a legendary Elf in addition to its other types"
// and counters it enters with. Each is read whole or the line is not read.
import type { AbilityIR, ObjectFilter, Quantity, ReplacementIR, ReplacementOutcome } from '../../ir.js';
import type { CardType, Modification, Supertype } from '../../state.js';
import { exception, sizedAsWell, sizeException } from './copies.js';
import { keywordAbility } from '../../ir.js';
import { besidesTypes, subtype, SUPERTYPES } from './vocab.js';
import { granted } from './effect.js';
import { filterPhrase } from './filter.js';
import { alt, lazy, lit, many, map, number, opt, punct, seq, tok, word, type P } from './kit.js';
import { count } from './quantity.js';
import { staticAmount } from './staticMore.js';

type AsCopy = Extract<ReplacementOutcome, { k: 'entersAsCopy' }>;
type Counters = NonNullable<AsCopy['counters']>[number];
type Except = { mods: Modification[]; counters?: Counters } | { name: true } | { counters: Counters } | { own: 'keepAbilities' | 'keepSize' };

const counterKind: P<string> = tok((tk) => (tk.k === 'pt' ? tk.p + '/' + tk.t : tk.k === 'word' && !['counter', 'counters', 'additional'].includes(tk.w) && tk.n === undefined ? tk.w : null));
const TYPES: readonly string[] = ['artifact', 'creature', 'enchantment', 'land', 'planeswalker', 'battle'];
const cardType: P<CardType> = tok((tk) => (tk.k === 'word' && TYPES.includes(tk.w) ? tk.w as CardType : null));

/** "It enters with an additional +1/+1 counter on it (if it's a creature)". */
const withCounters: P<Counters> = map(
  seq(lit('it enters with'), alt(map(lit('an additional'), (): Quantity => 1), map(seq(count, opt(word('additional'))), ([n]): Quantity => n)), counterKind, word('counter', 'counters'), lit('on it'),
    opt(alt<P<Pick<Counters, 'ifType' | 'ifYours'>>[]>(map(seq(lit("if it's"), word('a', 'an'), cardType), ([, , ifType]) => ({ ifType })), map(lit('if you control that creature'), () => ({ ifYours: true as const }))))),
  ([, n, kind, , , when]): Counters | null => (typeof n === 'number' || (typeof n === 'object' && 'x' in n) || staticAmount(n) ? { kind, n, ...(when ?? {}) } : null));

const superWord: P<Supertype> = tok((tk) => (tk.k === 'word' ? SUPERTYPES.find((s) => s === tk.w) ?? null : null));
const keywordLine: P<AbilityIR[]> = map(lazy(() => granted), (l) => ((l as AbilityIR[]).every((a) => a.kind === 'keyword') ? l as AbilityIR[] : null));

const one: P<Except> = alt<P<Except>[]>(
  map(alt(lit('its name is ~'), lit("it's named ~")), () => ({ name: true as const })),
  map(withCounters, (counters) => ({ counters })),
  // "if it's a creature, it enters with two additional +1/+1 counters on it and has changeling": both only then (CR 707.9).
  map(seq(lit("if it's"), word('a', 'an'), cardType, punct(','), withCounters, lit('and has'), keywordLine), ([, , ifType, , k, , abilities]): Except | null =>
    (k.ifType || k.ifYours ? null : { counters: { ...k, ifType }, mods: [{ k: 'addAbilities' as const, ifType, abilities }] })),
  map(lit("it has ~ 's other abilities"), () => ({ own: 'keepAbilities' as const })),
  map(alt(lit("its power and toughness are equal to ~ 's power and toughness"), lit("it has ~ 's power and toughness")), () => ({ own: 'keepSize' as const })),
  // "it's a Vehicle artifact with crew 3 and it loses all other card types": with its card types go the subtypes of those (CR 205.1a).
  map(seq(lit("it's a"), subtype, lit('artifact with'), keywordLine, lit('and it loses all other card types')), ([, sub, , abilities]) =>
    (sub.plural ? null : { mods: [{ k: 'setTypes' as const, supertypes: null, types: ['artifact' as const], subtypes: [sub.subtype] }, { k: 'addAbilities' as const, abilities }] })),
  // "it's legendary and snow in addition to its other types".
  map(seq(alt(lit("it's"), word('is')), many(superWord, word('and'), 1), besidesTypes), ([, supertypes]) => ({ mods: [{ k: 'addTypes' as const, supertypes, types: [], subtypes: [] }] })),
  // "It has vanishing 3 if that creature doesn't have vanishing" (CR 707.9).
  map(seq(lit('it has vanishing'), number, opt(lit("if that creature doesn't have vanishing"))), ([, n, unless]) => ({ mods: [{ k: 'addAbilities' as const, abilities: [keywordAbility('vanishing', { n })], ...(unless ? { unlessHas: 'vanishing' } : {}) }] })),
  map(alt<P<Modification[]>[]>(sizedAsWell, map(alt(exception, sizeException), (mod) => [mod])), (mods) => ({ mods })),
);
const exceptions = map(seq(opt(punct(',')), word('except'), many(one, alt(seq(punct(','), word('and')), seq(word('and'), punct(',')), word('and'), punct(',')), 1)), ([, , l]) => l);

/** Permanents on the battlefield, or cards in graveyards everybody can see. */
const model: P<ObjectFilter> = map(seq(word('any', 'a', 'an', 'another'), filterPhrase), ([w, f]) =>
  // (Never itself, which is not there yet: "another" says nothing more, CR 614.12a.) What lies in exile face up is seen by all too.
  (!f.plural && (f.f.zone === undefined || f.f.zone === 'battlefield' || (w !== 'another' && (f.f.zone === 'graveyard' || f.f.zone === 'exile'))) ? f.f : null));

const rule = (of: ObjectFilter, said: readonly Except[] | undefined, dur: boolean, tapped = false, thenExile = false): ReplacementIR[] | null => {
  if (thenExile && of.zone !== 'graveyard') return null;
  const own = (said ?? []).flatMap((x) => ('own' in x ? [x.own] : []));
  const list = said ?? [];
  const mods = list.flatMap((x) => ('mods' in x ? x.mods : []));
  const counters = list.flatMap((x) => ('counters' in x && x.counters ? [x.counters] : []));
  const names = list.filter((x) => 'name' in x).length;
  if (names > 1) return null;
  return [{ event: 'enter', match: { what: 'self' }, apply: {
    k: 'entersAsCopy', of, may: true, ...(tapped ? { tapped: true as const } : {}), ...(mods.length > 0 ? { except: mods } : {}), ...(names > 0 ? { keepName: true as const } : {}),
    ...(counters.length > 0 ? { counters } : {}), ...(dur ? { dur: 'untilEOT' as const } : {}), ...(own.includes('keepAbilities') ? { keepAbilities: true as const } : {}), ...(own.includes('keepSize') ? { keepSize: true as const } : {}), ...(thenExile ? { thenExile: true as const } : {}),
  } }];
};

export const enterCopy: P<ReplacementIR[]> = alt<P<ReplacementIR[]>[]>(
  // "..., except if this creature was embalmed, the token has no mana cost, it's white, and it's a Zombie in addition to its other types" (CR 702.128a).
  map(seq(lit('you may have ~ enter as a copy of'), model, opt(punct(',')), lit('except if ~ was embalmed'), punct(','), lit('the token has no mana cost'), punct(','), many(one, alt(seq(punct(','), word('and')), word('and'), punct(',')), 1)), ([, of, , , , , , list]) => {
    const [r] = rule(of, undefined, false) ?? [];
    if (!r || r.apply.k !== 'entersAsCopy' || !list.every((x) => 'mods' in x)) return null;
    return [{ ...r, apply: { ...r.apply, embalmed: [{ k: 'noManaCost' as const }, ...list.flatMap((x) => ('mods' in x ? x.mods : []))] } }];
  }),
  map(seq(lit('you may have ~ enter'), opt(word('tapped')), lit('as a copy of'), model, opt(exceptions), opt(seq(punct('.'), lit('when you do'), opt(punct(',')), lit('exile that card')))), ([, tapped, , of, except, gone]) => rule(of, except, false, tapped !== undefined, gone !== undefined)),
  map(seq(lit('as ~ enters'), opt(punct(',')), lit('you may have it become a copy of'), model, lit('until end of turn'), opt(exceptions)), ([, , , of, , except]) => rule(of, except, true)),
);
