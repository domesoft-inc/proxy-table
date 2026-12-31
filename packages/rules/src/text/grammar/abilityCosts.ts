// What activated abilities cost more or less (CR 601.2f, 602.2b): "Activated abilities of creatures you control
// cost {2} less to activate", "Cycling abilities you activate cost {2} less to activate", "Activated abilities
// cost {2} more to activate unless they're mana abilities"; costs.ts abilitiesLess works them out.
import type { ObjectFilter, Quantity, RuleModIR, StaticIR } from '../../ir.js';
import { manaRun } from './cost.js';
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
  map(filterPhrase, (f) => (there(f, true) || (f.plural && f.f.zone === 'graveyard') ? f.f : null)))), ([, s]) => s);
const activatedBy: P<'you' | 'opponents'> = alt(map(lit('you activate'), () => 'you' as const), map(lit('your opponents activate'), () => 'opponents' as const));
/** "That target ~", "that target a Merfolk you control", "that target enchanted creature". */
const aimed: P<NonNullable<Change['aimed']>> = map(seq(lit('that target'), alt<P<ObjectFilter | 'self' | 'holder' | null>[]>(map(lit('~'), () => 'self' as const), holder,
  map(seq(word('a', 'an'), filterPhrase), ([, f]) => (there(f, false) ? f.f : null)))), ([, a]) => a);
const sort: P<NonNullable<Change['sort']> | 'any'> = alt<P<NonNullable<Change['sort']> | 'any'>[]>(
  map(seq(word('cycling', 'equip', 'exhaust', 'loyalty', 'ninjutsu', 'power-up'), word('abilities')), ([w]) => (w === 'power-up' ? 'powerUp' : w) as NonNullable<Change['sort']>),
  map(alt(lit('activated abilities'), word('abilities')), () => 'any' as const));
const amount: P<number | 'x'> = alt<P<number | 'x'>[]>(
  map(manaRun, (m): number | 'x' | null => (m.length !== 1 ? null : m[0]?.kind === 'generic' ? m[0].n : m[0]?.kind === 'x' ? 'x' as const : null)), map(word('x'), () => 'x' as const));
const floorSaid = lit("this effect can't reduce the mana in that cost to less than one mana");

export const abilitiesCost: P<{ mods: StaticIR[] }> = map(seq(
  alt<P<Partial<Change>>[]>(
    map(lit("abilities you activate that aren't mana abilities"), () => ({ notMana: true as const })),
    map(lit("enchanted artifact's activated abilities"), () => ({ sources: 'holder' as const })),
    map(seq(sort, opt(activatedBy), opt(ofThese), opt(lazy(() => aimed))), ([s, who, sources, at]): Partial<Change> =>
      ({ ...(s === 'any' ? {} : { sort: s }), ...(sources !== undefined ? { sources } : {}), ...(who !== undefined ? { who } : {}), ...(at !== undefined ? { aimed: at } : {}) }))),
  word('cost'), amount, word('less', 'more'), lit('to activate'),
  opt(alt<P<Quantity>[]>(map(seq(punct(','), lit('where x is'), lazy(() => quantityPhrase)), ([, , q]) => q), forEach)),
  opt(lit("unless they're mana abilities")),
  opt(seq(punct('.'), floorSaid))), ([of, , n, way, , q, spared, floor]) => {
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
