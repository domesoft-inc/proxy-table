// Further restrictions on what mana may be spent on (CR 106.6), after the two mana.ts reads
// ("only to cast <spells>", "only to activate abilities"):
//   "Spend this mana only to activate abilities of artifacts."
//   "Spend this mana only to cast artifact spells or activate abilities of artifacts."
//   "Spend this mana only to cast creature spells or activate abilities."
//   "Spend this mana only to cast a creature spell."
// Two different kinds in one sentence ("Dragon spells or abilities of Wizards") are not read: the
// restriction holds one description.
import type { ObjectFilter, SpendRestrictionIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, map, opt, seq, word } from './kit.js';
import { filterPhrase } from './filter.js';

const HEAD = lit('spend this mana only to');
const ACTIVATE = alt(lit('activate abilities'), lit('to activate abilities'));

/** The description without where the thing is: a spell and the permanent it becomes are told the same way. */
function bare(f: ObjectFilter): ObjectFilter | null {
  const { zone, ...rest } = f;
  if (zone !== undefined && zone !== 'stack' && zone !== 'battlefield') return null;
  return rest;
}
const same = (a: ObjectFilter, b: ObjectFilter): boolean => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());

/** "a creature source of the chosen type" is told like "a creature spell of the chosen type": the same words with another noun. */
const sourceAsSpell = <T>(p: P<T>): P<T> => (t, i, c) => p(t.map((tk) => (tk.k === 'word' && (tk.w === 'source' || tk.w === 'sources') ? { ...tk, w: tk.w === 'source' ? 'spell' : 'spells', raw: tk.w === 'source' ? 'spell' : 'spells' } : tk)), i, c);

export const moreRestrictions: P<SpendRestrictionIR>[] = [
  // "Spend this mana only on costs that contain {X}" (CR 106.6, 107.3).
  map(lit('spend this mana only on costs that contain {X}'), (): SpendRestrictionIR => ({ k: 'xCosts' })),
  // "... to cast a spell from your graveyard", "... to cast spells from your graveyard".
  map(seq(HEAD, word('cast'), alt(lit('a spell'), lit('spells')), lit('from your graveyard')), (): SpendRestrictionIR => ({ k: 'spells', from: 'graveyard' })),
  // "... to cast a creature spell of the chosen type or activate an ability of a creature source of the chosen type".
  sourceAsSpell(map(seq(HEAD, word('cast'), word('a', 'an'), filterPhrase, opt(word('spell')), word('or'), opt(word('to')), lit('activate an ability of'), word('a', 'an'), filterPhrase, opt(word('spell'))), ([, , , spells, , , , , , sources]): SpendRestrictionIR | null => {
    const a = bare(spells.f);
    const b = bare(sources.f);
    return a && b && !spells.plural && !sources.plural && Object.keys(a).length > 0 && same(a, b) ? { k: 'spellsOrAbilities', filter: a } : null;
  })),
  // "... to cast your commander" (CR 903.3).
  map(seq(HEAD, lit('cast your commander')), (): SpendRestrictionIR => ({ k: 'spells', filter: { commander: true, owner: 'you' } })),
  // "... to cast spells with mana value 5 or greater or spells with {X} in their mana costs": either will do.
  map(seq(HEAD, word('cast'), filterPhrase, word('or'), filterPhrase), ([, , one, , two]): SpendRestrictionIR | null => {
    const [a, b] = [one, two].map((r) => (r.plural && r.f.zone === 'stack' ? bare(r.f) : null));
    return a && b && Object.keys(a).length > 0 && Object.keys(b).length > 0 ? { k: 'spells', filter: { anyOf: [a, b] } } : null;
  }),
  // "... to cast artifact spells or activate abilities of artifacts", "... of Elemental sources": one description for both.
  sourceAsSpell(map(seq(HEAD, word('cast'), filterPhrase, word('or'), ACTIVATE, word('of'), filterPhrase), ([, , spells, , , , sources]): SpendRestrictionIR | null => {
    const a = bare(spells.f);
    const b = bare(sources.f);
    return a && b && Object.keys(a).length > 0 && same(a, b) ? { k: 'spellsOrAbilities', filter: a } : null;
  })),
  // "... to cast creature spells or activate abilities": abilities of anything.
  map(seq(HEAD, word('cast'), filterPhrase, word('or'), ACTIVATE), ([, , spells]): SpendRestrictionIR | null => {
    const a = bare(spells.f);
    return a && Object.keys(a).length > 0 ? { k: 'spellsOrAbilities', filter: a, anyAbility: true } : null;
  }),
  // "... to activate abilities of artifacts".
  map(seq(HEAD, ACTIVATE, word('of'), filterPhrase), ([, , , sources]): SpendRestrictionIR | null => {
    const b = bare(sources.f);
    return b && Object.keys(b).length > 0 ? { k: 'abilities', filter: b } : null;
  }),
  // "... to cast a Dragon spell or an Omen spell": two kinds of spell said one by one; read when one list can hold both.
  map(seq(HEAD, word('cast'), word('a', 'an'), filterPhrase, opt(word('spell')), word('or'), word('a', 'an'), filterPhrase, opt(word('spell'))), ([, , , one, , , , two]): SpendRestrictionIR | null => {
    const a = bare(one.f);
    const b = bare(two.f);
    if (!a || !b || one.plural || two.plural) return null;
    const ka = Object.keys(a);
    const key = ka[0];
    if (ka.length !== 1 || Object.keys(b).length !== 1 || (key !== 'types' && key !== 'subtypes') || b[key] === undefined) return null;
    return { k: 'spells', filter: { [key]: [...(a[key] as string[]), ...(b[key] as string[])] } as ObjectFilter };
  }),
  // "... to cast a creature spell": said of one spell, meant of each.
  map(seq(HEAD, word('cast'), word('a', 'an'), filterPhrase, opt(word('spell'))), ([, , , spell]): SpendRestrictionIR | null => {
    const a = bare(spell.f);
    return a && !spell.plural ? (Object.keys(a).length === 0 ? { k: 'spells' } : { k: 'spells', filter: a }) : null;
  }),
];
