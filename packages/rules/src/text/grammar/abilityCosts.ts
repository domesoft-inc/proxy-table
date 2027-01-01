// What activated abilities cost more or less (CR 601.2f, 602.2b): "Activated abilities of creatures you control
// cost {2} less to activate", "Cycling abilities you activate cost {2} less to activate", "Activated abilities
// cost {2} more to activate unless they're mana abilities"; costs.ts abilitiesLess works them out.
import type { ConditionIR, ObjectFilter, PricedKeyword, Quantity, RuleModIR, StaticIR } from '../../ir.js';
import { manaRun } from './cost.js';
import { whileFirst } from './condition.js';
import { filterPhrase } from './filter.js';
import { alt, lazy, lit, map, opt, punct, seq, word } from './kit.js';
import type { P } from './kit.js';
import { forEach, quantityPhrase } from './quantity.js';

type Change = Extract<RuleModIR, { k: 'abilitiesLess' }>;
const HOLDER = word('creature', 'artifact', 'permanent', 'land', 'planeswalker');
const holder = map(seq(word('enchanted'), HOLDER), () => 'holder' as const);
const there = (f: { f: ObjectFilter; plural: boolean }, plural: boolean): boolean => (f.plural === plural || (plural && ['Equipment', 'Merfolk'].includes(f.f.subtypes?.[0] ?? ''))) && (f.f.zone === undefined || f.f.zone === 'battlefield');

/** "Of creatures you control", "of enchanted creature". */
const ofThese: P<NonNullable<Change['sources']>> = map(seq(word('of'), alt<P<ObjectFilter | 'holder' | null>[]>(holder,
  // Wherever the card is: also cycling from a hand.
  map(lit('sources with the chosen name'), () => ({ chosenName: true as const })),
  map(filterPhrase, (f) => (there(f, true) || (f.plural && f.f.zone === 'graveyard') ? f.f : null)))), ([, s]) => s);
const activatedBy: P<'you' | 'opponents'> = alt(map(lit('you activate'), () => 'you' as const), map(lit('your opponents activate'), () => 'opponents' as const));
/** "That target ~", "that target a Merfolk you control", "that target enchanted creature". */
const aimed: P<NonNullable<Change['aimed']>> = map(seq(lit('that target'), alt<P<ObjectFilter | 'self' | 'holder' | null>[]>(map(lit('~'), () => 'self' as const), holder,
  map(seq(word('a', 'an'), filterPhrase), ([, f]) => (there(f, false) ? f.f : null)))), ([, a]) => a);
const sort: P<NonNullable<Change['sort']> | 'any'> = alt<P<NonNullable<Change['sort']> | 'any'>[]>(
  map(seq(word('boast', 'cycling', 'equip', 'exhaust', 'loyalty', 'ninjutsu', 'power-up'), word('abilities')), ([w]) => (w === 'power-up' ? 'powerUp' : w) as NonNullable<Change['sort']>),
  map(alt(lit('activated abilities'), word('abilities')), () => 'any' as const));
const amount: P<number | 'x'> = alt<P<number | 'x'>[]>(
  map(manaRun, (m): number | 'x' | null => (m.length !== 1 ? null : m[0]?.kind === 'generic' ? m[0].n : m[0]?.kind === 'x' ? 'x' as const : null)), map(word('x'), () => 'x' as const));
const floorSaid = lit("this effect can't reduce the mana in that cost to less than one mana");

const less = (sort: NonNullable<Change['sort']>, n: number, more: object): { mods: StaticIR[] } => ({ mods: [{ rule: { k: 'abilitiesLess', n, sort, ...more } }] });
/** A plain number of generic mana. */
const some: P<number> = map(amount, (n) => (n === 'x' ? null : n));

const abilityCostChange: P<{ mods: StaticIR[] }> = map(seq(
  alt<P<Partial<Change>>[]>(
    map(lit("abilities you activate that aren't mana abilities"), () => ({ notMana: true as const })),
    map(seq(alt(lit("~ 's"), lit("this (artifact|equipment) 's")), lit('equip ability')), () => ({ sort: 'equip' as const, sources: 'self' as const })),
    map(lit("enchanted artifact's activated abilities"), () => ({ sources: 'holder' as const })),
    map(seq(sort, opt(activatedBy), opt(ofThese), opt(lazy(() => aimed))), ([s, who, sources, at]): Partial<Change> =>
      ({ ...(s === 'any' ? {} : { sort: s }), ...(sources !== undefined ? { sources } : {}), ...(who !== undefined ? { who } : {}), ...(at !== undefined ? { aimed: at } : {}) }))),
  word('cost', 'costs'), amount, word('less', 'more'), lit('to activate'), opt(map(seq(lit('if it targets'), word('a', 'an'), filterPhrase), ([, , f]) => (there(f, false) ? f.f : null))),
  opt(alt<P<Quantity>[]>(map(seq(punct(','), lit('where x is'), lazy(() => quantityPhrase)), ([, , q]) => q), forEach)),
  opt(lit("unless they're mana abilities")),
  opt(seq(punct('.'), floorSaid))), ([said, , n, way, , hit, q, spared, floor]) => {
  // "~'s equip ability costs {2} less to activate if it targets a colorless creature" (CR 601.2f, 602.2b).
  if (hit !== undefined && said.aimed !== undefined) return null;
  const of: Partial<Change> = hit === undefined ? said : { ...said, aimed: hit };
  if ((n === 'x' || (n !== 1 && q !== undefined)) && !(n === 'x' && q !== undefined)) return null;
  const more = way === 'more';
  const notMana = spared !== undefined || of.notMana === true;
  // Dearer mana abilities would have to be planned for by every payment; mana abilities have no targets (CR 605.1a).
  if (more && (floor !== undefined || !(notMana || of.aimed !== undefined || (of.sort !== undefined && of.sort !== 'exhaust')))) return null;
  // A loyalty ability has no mana in its cost to take off (CR 606.4).
  if (!more && of.sort === 'loyalty') return null;
  const all = of.who === undefined && of.sources === undefined && !of.notMana;
  // Everybody's: every permanent, card and so on there is, so said only of more.
  if (all && !more) return null;
  const { who, sources, ...rest } = of;
  // Whose abilities are meant when nothing says of which objects.
  const whose = all ? {} : { ...(sources !== undefined ? { sources } : {}), ...(who !== undefined && (sources !== undefined || who === 'opponents') ? { who } : {}) };
  return { mods: [{ rule: { k: 'abilitiesLess', n: q ?? (n as number), ...rest, ...whose, ...(all ? { everyone: true as const } : {}), ...(more ? { more: true as const } : {}), ...(notMana ? { notMana: true as const } : {}), ...(floor !== undefined ? { floor: true as const } : {}) } }] };
});

/** "The first activated ability of an artifact you activate each turn costs {2} less to activate" (CR 601.2f, 602.2b). */
const firstOfArtifact: P<{ mods: StaticIR[] }> = map(seq(lit('the first activated ability of an artifact you activate each turn costs'), lazy(() => some), lit('less to activate')), ([, n]) =>
  ({ mods: [{ rule: { k: 'abilitiesLess', n, sources: { types: ['artifact'] }, who: 'you', first: true } }] }));

/** "You pay", "your opponents pay"; nothing said: whoever pays. */
const payer: P<'you' | 'opponents'> = alt(map(lit('you pay'), () => 'you' as const), map(lit('your opponents pay'), () => 'opponents' as const));

/** What the cost of a keyword is made (CR 118.7, 118.9): "Dash costs you pay cost {2} less", "Plotting cards from your hand costs {2} less". */
const keywordCosts: P<{ mods: StaticIR[]; cond?: ConditionIR }> = alt<P<{ mods: StaticIR[]; cond?: ConditionIR }>[]>(
  // Those paid as a spell is cast.
  map(seq(word('flashback', 'buyback', 'dash', 'blitz'), word('costs'), opt(payer), word('cost'), some, word('less', 'more'), opt(forEach)), ([kw, , who, , n, way, each]) =>
    (each !== undefined && n !== 1 ? null : { mods: [{ rule: { k: 'keywordLess' as const, kw: kw as PricedKeyword, n: each ?? n, ...(way === 'more' ? { more: true as const } : {}), ...(who ? { who } : {}) } }] })),
  // Those of an ability or a special action (CR 602.2b, 116.2).
  map(seq(word('equip', 'unlock'), lit('costs you pay cost'), some, word('less')), ([kw, , n]) => less(kw as 'equip', n, {})),
  map(seq(lit('all morph costs cost'), some, word('more')), ([, n]) => less('morph', n, { more: true, everyone: true })),
  map(seq(word('plotting'), lit('cards from your hand costs'), some, word('less')), ([, , n]) => less('plot', n, {})),
  map(seq(word('foretelling'), lit('cards from your hand costs'), some, word('less'), opt(lit("and can be done on any player's turn"))), ([, , n, , any]) =>
    ({ mods: [...less('foretell', n, {}).mods, ...(any !== undefined ? [{ rule: { k: 'anyTime' as const, sort: 'foretell' as const } }] : [])] })),
  map(lit('the first card you foretell each turn costs {0} to foretell'), () => ({ mods: [{ rule: { k: 'payNothing' as const, sort: 'foretell' as const, first: 'turn' as const, must: true as const } }] })),
  // {0} in their place.
  map(seq(opt(lazy(() => whileFirst)), lit('you may pay {0} rather than pay'), alt<P<StaticIR>[]>(
    map(seq(lit('the equip cost of the first equip ability you activate'), alt(map(lit('each turn'), () => 'turn' as const), map(lit('during each of your turns'), () => 'yourTurn' as const))), ([, first]) => ({ rule: { k: 'payNothing' as const, sort: 'equip' as const, first } })),
    map(seq(lit('the power-up cost of the first power-up ability you activate'), alt(map(lit('each turn'), () => 'turn' as const), map(lit('during each of your turns'), () => 'yourTurn' as const))), ([, first]) => ({ rule: { k: 'payNothing' as const, sort: 'powerUp' as const, first } })),
    map(lit('the cycling cost of the first card you cycle each turn'), () => ({ rule: { k: 'payNothing' as const, sort: 'cycling' as const, first: 'turn' as const } })),
    map(lit('cycling costs'), () => ({ rule: { k: 'payNothing' as const, sort: 'cycling' as const } })))), ([cond, , mod]) => ({ mods: [mod], ...(cond ? { cond } : {}) })),
  map(seq(opt(seq(lit('during your turn'), punct(','))), lit('you may activate equip abilities any time you could cast an instant')), ([yours]) =>
    ({ mods: [{ rule: { k: 'anyTime' as const, sort: 'equip' as const } }], ...(yours ? { cond: { c: 'yourTurn' as const } } : {}) })),
);

export const abilitiesCost: P<{ mods: StaticIR[]; cond?: ConditionIR }> = alt(abilityCostChange, firstOfArtifact, keywordCosts);
