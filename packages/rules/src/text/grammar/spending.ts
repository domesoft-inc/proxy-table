// Further restrictions on what mana may be spent on (CR 106.6), after the two mana.ts reads
// ("only to cast <spells>", "only to activate abilities"):
//   "Spend this mana only to activate abilities of artifacts."
//   "Spend this mana only to cast artifact spells or activate abilities of artifacts."
//   "Spend this mana only to cast creature spells or activate abilities."
//   "Spend this mana only to cast a creature spell."
//   "Spend this mana only to cast kicked spells or to activate an ability": one purpose or another.
//   "This mana can't be spent to cast spells from your hand."
import type { ObjectFilter, SpendRestrictionIR } from '../../ir.js';
import type { CardType } from '../../state.js';
import type { P } from './kit.js';
import { alt, lit, many, map, not, opt, punct, seq, word } from './kit.js';
import { filterPhrase } from './filter.js';
import { subtype } from './vocab.js';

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

const spellWord = word('spell', 'spells');
const fromZone = alt(map(lit('from your graveyard'), () => 'graveyard' as const), map(lit('from exile'), () => 'exile' as const));
/** "a creature spell of the chosen type", "spells from exile", "a kicked spell": spells of one description, never more words than are told by it. */
const KIND_LIST = many(alt<P<{ types?: CardType[]; subtypes?: string[] }>[]>(map(word('artifact', 'creature', 'enchantment', 'instant', 'sorcery', 'planeswalker'), (w) => ({ types: [w as CardType] })), map(subtype, (w) => ({ subtypes: [w.subtype] }))),
  alt(seq(punct(','), opt(word('and', 'or'))), word('and', 'or')), 3);
const spellsSaid: P<SpendRestrictionIR> = alt<P<SpendRestrictionIR>[]>(
  // "instant, sorcery, Demon, and Spirit spells": card types and creature types in one list, any of which will do.
  map(seq(KIND_LIST, word('spells')), ([kinds]) => {
    const types = kinds.flatMap((k) => k.types ?? []);
    const subtypes = kinds.flatMap((k) => k.subtypes ?? []);
    return types.length > 0 && subtypes.length > 0 ? { k: 'spells' as const, filter: { anyOf: [{ types }, { subtypes }] } } : null;
  }),
  map(seq(opt(word('a')), word('kicked'), spellWord), () => ({ k: 'spells' as const, kicked: true as const })),
  map(seq(opt(word('a')), lit('face-down'), spellWord), () => ({ k: 'spells' as const, faceDown: true as const })),
  map(seq(opt(word('a')), spellWord, lit('from anywhere other than your hand')), () => ({ k: 'spells' as const, elsewhere: true as const })),
  map(seq(opt(word('a')), spellWord, fromZone), ([, , from]) => ({ k: 'spells' as const, from })),
  map(seq(opt(word('a', 'an')), filterPhrase), ([, r]) => {
    const f = r.f.zone === 'stack' ? bare(r.f) : null;
    return f && Object.keys(f).length > 0 ? { k: 'spells' as const, filter: f } : null;
  }),
);
/** What is no spell and no plain ability: the special actions (CR 116.2), and the abilities called by another name. */
const specialSaid: P<SpendRestrictionIR> = alt<P<SpendRestrictionIR>[]>(
  map(alt(lit('foretell cards'), lit('foretell a card from your hand')), () => ({ k: 'abilities' as const, sort: 'foretell' as const })),
  map(alt(lit('unlock doors'), lit('unlock a door')), () => ({ k: 'abilities' as const, sort: 'unlock' as const })),
  map(alt(lit('turn permanents face up'), lit('turn a permanent face up')), () => ({ k: 'abilities' as const, sort: 'turnUp' as const })),
  map(alt(lit('turn creatures face up'), lit('turn a creature face up')), () => ({ k: 'abilities' as const, sort: 'turnUp' as const, filter: { types: ['creature' as const] } })),
  map(lit('gain a class level'), () => ({ k: 'abilities' as const, sort: 'classLevel' as const })),
  map(alt(lit('activate power-up abilities'), lit('activate a power-up ability')), () => ({ k: 'abilities' as const, sort: 'powerUp' as const })),
  map(alt(lit('pay a disturb cost'), lit('pay disturb costs')), () => ({ k: 'spells' as const, disturb: true as const })),
);
/** "activate an ability", "activate abilities of artifact sources": of anything, or of sources of one description. */
const abilitiesSaid: P<SpendRestrictionIR> = alt<P<SpendRestrictionIR>[]>(map(seq(word('activate'), alt(lit('an equip ability'), lit('equip abilities'))), () => ({ k: 'abilities' as const, sort: 'equip' as const })), specialSaid, sourceAsSpell(map(seq(word('activate'), alt(lit('an ability'), word('abilities')), opt(seq(word('of'), opt(word('a', 'an')), filterPhrase))), ([, , of]): SpendRestrictionIR | null => {
  if (!of) return { k: 'abilities' };
  const f = bare(of[2].f);
  return f && Object.keys(f).length > 0 ? { k: 'abilities', filter: f } : null;
})));
const orElse = alt(seq(opt(punct(',')), word('or', 'and'), opt(word('to'))), seq(punct(','), not(word('or', 'and'))));
/** Purposes one after another, of which any will do: "cast an Elf spell or activate an ability of an Elf source", "cast instant spells, or activate abilities". */
const purposes: P<SpendRestrictionIR> = map(seq(alt<P<SpendRestrictionIR>[]>(map(seq(word('cast'), spellsSaid), ([, r]) => r), abilitiesSaid), many(seq(orElse, opt(word('cast')), alt<P<SpendRestrictionIR>[]>(abilitiesSaid, spellsSaid)))), ([first, more]): SpendRestrictionIR =>
  (more.length === 0 ? first : { k: 'oneOf', of: [first, ...more.map((m) => m[2])] }));

/** "You may spend mana as though it were mana of any color to pay the activation costs of ~'s abilities", "mana of any type can be spent to activate ~'s abilities" (CR 609.4b). */
export const ownAnyMana: P<{ who: 'you'; color?: true; own: true }> = alt<P<{ who: 'you'; color?: true; own: true }>[]>(
  map(seq(lit('you may spend mana as though it were mana of any color to'), alt(lit('pay the activation costs of'), word('activate')), lit("~ 's abilities")), () => ({ who: 'you' as const, color: true as const, own: true as const })),
  map(lit("mana of any type can be spent to activate ~ 's abilities"), () => ({ who: 'you' as const, own: true as const })));

/** "You may spend mana as though it were mana of any color [to cast planeswalker spells]", "you can spend mana of any type to cast creature spells" (CR 609.4b). */
export const anyMana: P<{ who: 'you' | 'eachPlayer'; color?: true; only?: SpendRestrictionIR }> = map(
  seq(alt(map(word('you'), () => 'you' as const), map(word('players'), () => 'eachPlayer' as const)), word('may', 'can'), lit('spend mana'),
    alt(map(lit('as though it were mana of any color'), () => true), map(alt(lit('of any type'), lit('as though it were mana of any type')), () => false)), opt(seq(word('to'), purposes))),
  // (Whose the source is, the check of what mana is spent on does not know.)
  ([who, , , color, only]) => (/"(?:controller|owner)":/.test(JSON.stringify(only ?? null)) ? null : { who, ...(color ? { color: true as const } : {}), ...(only ? { only: only[1] } : {}) }));

export const moreRestrictions: P<SpendRestrictionIR>[] = [
  // "Spend this mana only on costs that contain {X}" (CR 106.6, 107.3).
  map(lit('spend this mana only on costs that contain {X}'), (): SpendRestrictionIR => ({ k: 'xCosts' })),
  map(lit("this mana can't be spent to pay generic mana costs"), (): SpendRestrictionIR => ({ k: 'notGeneric' })),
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
  // "This mana can't be spent to cast spells from your hand", "... to cast a nonartifact spell".
  map(seq(lit("this mana can't be spent to cast"), alt<P<{ filter?: ObjectFilter; from?: 'hand' }>[]>(
    map(seq(opt(word('a')), spellWord, lit('from your hand')), () => ({ from: 'hand' as const })),
    map(seq(opt(word('a', 'an')), filterPhrase), ([, r]) => { const f = r.f.zone === 'stack' ? bare(r.f) : null; return f && Object.keys(f).length > 0 ? { filter: f } : null; }),
    map(word('spells'), () => ({})),
  )), ([, not]): SpendRestrictionIR => ({ k: 'notSpells', ...not })),
  // Any other list of purposes, read last: what the wordings above say in one description stays as they say it.
  map(seq(HEAD, purposes), ([, r]) => r),
];
