// "You may play lands and cast spells from among <cards>" as a static ability, where the cards are those a
// permanent exiled (CR 607.2a), those in exile with a kind of counter on them (CR 122.2), or those put into
// your graveyard this turn in some way (CR 404.1); castWays.ts says which cards those are.
// Every part is read or the line is not.
import type { ConditionIR, ObjectFilter, RuleModIR, StaticIR } from '../../ir.js';
import { condition, whileFirst } from './condition.js';
import { counterKind } from './counterWords.js';
import { filterPhrase, sortFilter } from './filter.js';
import { onTop, rider } from './castFromMore.js';
import type { P } from './kit.js';
import { alt, lazy, lit, longest, many, map, opt, punct, seq, word } from './kit.js';

type CastFrom = Extract<RuleModIR, { k: 'castFrom' }>;
interface Read { mods: StaticIR[]; cond?: ConditionIR }
type What = Pick<CastFrom, 'cards' | 'play' | 'orLand'>;
type Pool = Pick<CastFrom, 'zone' | 'own' | 'came' | 'counter' | 'mine'> & { linked?: true };
type Tail = Partial<Pick<CastFrom, 'anyMana' | 'free' | 'payLife' | 'oncePerTurn' | 'after' | 'enterWith' | 'extra'>>;

/** What spells a description names, and nothing of where they are or whose. */
function spellsOf(f: ObjectFilter): ObjectFilter | null {
  const { zone, controller, ...rest } = f;
  return zone === 'stack' && controller === undefined && !(rest.types ?? []).includes('land') ? sortFilter(rest) : null;
}
const everySpell = (f: ObjectFilter): boolean => Object.keys(f).length === 0;
/** Lands besides: any card when the spells are any, else the spells said and any land (CR 305.1). */
const withLands = (f: ObjectFilter): What => (everySpell(f) ? { cards: {}, play: true } : { cards: f, play: true, orLand: true });

const several: P<What> = alt<P<What>[]>(
  map(seq(lit('play lands and cast'), filterPhrase), ([, f]) => { const s = f.plural ? spellsOf(f.f) : null; return s && withLands(s); }),
  map(seq(word('cast'), filterPhrase), ([, f]) => { const s = f.plural ? spellsOf(f.f) : null; return s && { cards: s }; }),
  map(lit('play lands'), () => ({ cards: { types: ['land' as const] }, play: true as const })),
);
const one: P<What> = alt<P<What>[]>(
  map(seq(lit('play a land or cast'), word('a', 'an'), filterPhrase), ([, , f]) => { const s = f.plural ? null : spellsOf(f.f); return s && withLands(s); }),
  map(seq(word('cast'), word('a', 'an'), filterPhrase), ([, , f]) => { const s = f.plural ? null : spellsOf(f.f); return s && { cards: s }; }),
);

const pool: P<Pool> = alt<P<Pool>[]>(
  map(seq(opt(word('the')), word('cards'), opt(lit('you own')), lit('exiled with ~'), opt(lit('this turn'))), ([, , own, , now]): Pool =>
    ({ zone: 'exile', linked: true, ...(own !== undefined ? { own: true as const } : {}), ...(now !== undefined ? { came: 'thisTurn' as const } : {}) })),
  map(seq(lit('cards you own in exile with'), counterKind, lit('counters on them')), ([, counter]): Pool => ({ zone: 'exile', counter, own: true })),
  map(seq(lit('cards you exiled that have'), counterKind, lit('counters on them')), ([, counter]): Pool => ({ zone: 'exile', counter, mine: true })),
  map(seq(lit('cards in your graveyard'), alt<P<NonNullable<CastFrom['came']>>[]>(
    map(lit('that were milled this turn'), () => 'milled' as const),
    map(seq(lit("you've"), word('surveilled'), lit('this turn')), () => 'surveilled' as const),
    map(lit('that were put there from your library this turn'), () => 'library' as const),
    map(lit('that were put there from anywhere other than the battlefield this turn'), () => 'elsewhere' as const),
  )), ([, came]): Pool => ({ zone: 'graveyard', came })),
);

const thisWay = seq(punct('.'), lit('if you cast a spell this way'), punct(','));
const tail: P<Tail> = alt<P<Tail>[]>(
  map(seq(opt(punct(',')), lit('and you may spend mana as though it were mana of any color to cast those spells')), () => ({ anyMana: 'color' as const })),
  map(seq(thisWay, lit('you may spend mana as though it were mana of any color to cast it')), () => ({ anyMana: 'color' as const })),
  map(seq(opt(seq(punct(','), word('and'))), opt(punct('.')), lit('mana of any type can be spent to cast those spells')), () => ({ anyMana: true as const })),
  map(seq(thisWay, opt(word('you')), lit('pay life equal to its mana value rather than'), word('pay', 'paying'), lit('its mana cost')), () => ({ payLife: true as const })),
  map(seq(punct('.'), lit("you can't cast more than one spell this way each turn")), () => ({ oncePerTurn: true as const })),
  map(onTop, (c) => ({ extra: c.parts })),
  rider,
);
const free = lit('without paying (its|their) mana (cost|costs)');

const build = (w: What, p: Pool, more: Tail & Pick<CastFrom, 'yourTurn'>, conds: ConditionIR[]): Read | null => {
  // What is asked of or becomes of a spell is not said of a land played by the same words; only the turn's one spell would be, too.
  if (w.play && (more.extra || more.after || more.enterWith)) return null;
  if (more.free && (more.payLife || more.anyMana)) return null;
  const { linked, ...where } = p;
  const cards = linked ? { ...w.cards, linkedTo: 'exiled' as const } : w.cards;
  const cond = conds.length === 0 ? undefined : conds.length === 1 ? conds[0] as ConditionIR : { c: 'all' as const, conds };
  return { mods: [{ rule: { k: 'castFrom', cards: sortFilter(cards), who: 'you', ...where, ...(w.play ? { play: true as const } : {}), ...(w.orLand ? { orLand: true as const } : {}), ...more } }], ...(cond ? { cond } : {}) };
};

const HOW_OFTEN = map(seq(alt(map(lit('once during each of your turns'), () => true), map(lit('once each turn'), () => false)), opt(punct(','))),
  ([yours]) => ({ oncePerTurn: true as const, ...(yours ? { yourTurn: true as const } : {}) }));
/** "During your turn, if an opponent lost life this turn, ...". */
const whiles: P<ConditionIR[]> = many(alt(lazy(() => whileFirst), map(seq(word('if'), lazy(() => condition), punct(',')), ([, c]) => c)));

export const castFromAmong: P<Read> = longest<P<Read>[]>(
  map(seq(whiles, lit('you may'), alt(map(seq(several, lit('from among'), pool), ([w, , p]) => ({ w, p })),
    map(lit('play cards exiled with ~'), () => ({ w: { cards: {}, play: true as const }, p: { zone: 'exile' as const, linked: true as const } }))),
  opt(free), opt(tail), opt(map(seq(lit('as long as'), lazy(() => condition)), ([, c]) => c))), ([conds, , { w, p }, gratis, more, last]) =>
    // (Alone, "you may play cards exiled with ~" is read in casts.ts.)
    // "You can't cast more than one spell this way" says nothing of the lands, which a rule's one use a turn would count too.
    w.play && more?.oncePerTurn ? null : build(w, p, { ...(more ?? {}), ...(gratis !== undefined ? { free: true as const } : {}) }, last ? [...conds, last] : conds)),
  // "Once each turn, you may cast a spell from among cards exiled with ~ without paying its mana cost."
  map(seq(HOW_OFTEN, lit('you may'), one, lit('from among'), pool, opt(free), opt(tail)), ([often, , w, , p, gratis, more]) =>
    build(w, p, { ...(more ?? {}), ...often, ...(gratis !== undefined ? { free: true as const } : {}) }, [])),
);
