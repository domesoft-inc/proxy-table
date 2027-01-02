// Static abilities one to five cards print: what can't transform, be turned face up or be equipped, hand sizes and blocks by an
// amount, lands that are all one basic type, supertypes given and taken (CR 205.4, 301.5c, 305.7, 402.2, 509.1a, 701.27, 708.7).
import type { ObjectFilter, RuleModIR, StaticIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lazy, lit, many, map, number, opt, punct, seq, word } from './kit.js';
import { keywordName } from './vocab.js';
import { asLongAs, whileFirst } from './condition.js';
import { filterPhrase, sortFilter } from './filter.js';
import { equalTo, forEach } from './quantity.js';
import type { StaticRead } from './static.js';
import { affected } from './static.js';

const rule = (r: RuleModIR): StaticIR => ({ rule: r });
const cant = alt(word("can't"), lit('can not'), word('cannot'));

const objectRules: P<StaticRead> = map(seq(opt(whileFirst), lazy(() => affected), cant, alt(
  map(word('transform'), () => 'transform' as const), map(lit('be turned face up'), () => 'beTurnedUp' as const), map(lit('be equipped'), () => 'beEquipped' as const),
  map(lit('become untapped'), () => 'becomeUntapped' as const), map(lit('be enchanted by other auras'), () => 'beEnchanted' as const), map(lit('become suspected'), () => 'becomeSuspected' as const), map(lit('crew vehicles'), () => 'crewVehicles' as const)),
opt(map(lit('during your turn'), () => ({ c: 'yourTurn' as const })))), ([first, who, , what, last]) =>
  (first && last ? null : { mods: [rule({ k: 'objectCant', affected: who, what })], ...((first ?? last) ? { cond: first ?? last } : {}) } as StaticRead));

const handByAmount: P<StaticRead> = alt<P<StaticRead>[]>(
  map(seq(lit('your maximum hand size is'), lazy(() => equalTo)), ([, n]) => ({ mods: [rule({ k: 'maxHandSize', who: 'you', n })] })),
  map(seq(lit("the chosen player's maximum hand size is"), number), ([, n]) => ({ mods: [rule({ k: 'maxHandSize', who: 'chosenPlayer', n })] })),
);

const moreBlocks: P<StaticRead> = map(seq(lit('~ can block an additional creature each combat'), lazy(() => forEach)), ([, per]) => ({ mods: [rule({ k: 'extraBlocks', affected: { t: 'self' }, n: 1, per })] }));

const crewsByToughness: P<StaticRead> = map(seq(lazy(() => affected), alt(lit('crews vehicles'), lit('saddles mounts and crews vehicles'), lit('crew vehicles')), lit('using (its|their) toughness rather than (its|their) power')), ([who, how]) =>
  ({ mods: [rule({ k: 'crewBonus', affected: who, n: 0, toughness: true, ...(how.startsWith('saddles') ? { saddles: true as const } : {}) })] }));

const BASIC: Readonly<Record<string, string>> = { plains: 'Plains', islands: 'Island', swamps: 'Swamp', mountains: 'Mountain', forests: 'Forest' };
/** "All Mountains are Plains" (CR 305.7): the old type and the abilities of their rules text go. */
const oneBasicIs: P<StaticRead> = map(seq(opt(word('all')), word(...Object.keys(BASIC)), word('are'), word(...Object.keys(BASIC))), ([, from, , to]) =>
  (from === to ? null : { mods: [{ layer: '4', affected: { filter: { subtypes: [BASIC[from] as string] } }, modify: { k: 'setTypes', supertypes: null, types: null, subtypes: [BASIC[to] as string], landTypes: true } }] }));

const onBoard = (f: ObjectFilter): ObjectFilter | null => { const { zone, ...rest } = f; return zone === undefined || zone === 'battlefield' ? sortFilter(rest.types ?? rest.subtypes ? rest : { ...rest, zone: 'battlefield' }) : null; };
const supertypes: P<StaticRead> = alt<P<StaticRead>[]>(
  map(seq(opt(word('all')), filterPhrase, word('are'), word('legendary', 'snow'), opt(asLongAs)), ([, f, , s, cond]) => {
    const filter = f.plural ? onBoard(f.f) : null;
    return filter && { mods: [{ layer: '4', affected: { filter }, modify: { k: 'addTypes', supertypes: [s as 'legendary'], types: [], subtypes: [] } }], ...(cond ? { cond } : {}) };
  }),
  map(seq(opt(word('all')), filterPhrase, lit('are no longer snow')), ([, f]) => {
    const filter = f.plural ? onBoard(f.f) : null;
    return filter && { mods: [{ layer: '4', affected: { filter }, modify: { k: 'removeTypes', supertypes: ['snow'], types: [], subtypes: [] } }] };
  }),
  // "~ isn't legendary if it's a token": a card never is one, so each copy is judged by itself (CR 111.1).
  map(lit("~ isn't legendary if it's a token"), () => ({ cond: { c: 'is' as const, what: { t: 'self' as const }, filter: { token: true } }, mods: [{ layer: '4' as const, affected: { t: 'self' as const }, modify: { k: 'removeTypes' as const, supertypes: ['legendary' as const], types: [], subtypes: [] } }] })),
);

/** "Enchanted land is a Swamp", "... is a Mountain, Forest, and Plains" (CR 305.7): its land types and the abilities of its rules text go. */
const basicType: P<string> = map(word('plains', 'island', 'swamp', 'mountain', 'forest'), (w) => w.charAt(0).toUpperCase() + w.slice(1));
const attachedLandIs: P<StaticRead> = map(seq(lit('enchanted land is'), word('a', 'an'), many(basicType, alt(seq(punct(','), word('and')), punct(','), word('and')), 1)), ([, , subtypes]) =>
  ({ mods: [{ layer: '4', affected: { t: 'enchanted' }, modify: { k: 'setTypes', supertypes: null, types: null, subtypes, landTypes: true } }] }));
/** "Enchanted land is the chosen type", "lands you control are the chosen type in addition to their other types" (CR 305.7, 205.1b). */
const landsOfChosen: P<StaticRead> = alt<P<StaticRead>[]>(
  map(lit('enchanted land is the chosen type'), () => ({ mods: [{ layer: '4' as const, affected: { t: 'enchanted' as const }, modify: { k: 'setTypes' as const, supertypes: null, types: null, subtypes: [], landTypes: true as const, chosen: true as const } }] })),
  map(lit('lands you control are the chosen type in addition to their other types'), () => ({ mods: [{ layer: '4' as const, affected: { filter: { types: ['land' as const], controller: 'you' as const } }, modify: { k: 'addTypes' as const, supertypes: [], types: [], subtypes: [], chosen: true as const } }] })));
/** "Enchanted permanent is legendary", "enchanted land is snow" (CR 205.4b). */
const attachedSupertype: P<StaticRead> = map(seq(lazy(() => affected), word('is'), word('legendary', 'snow')), ([who, , s]) =>
  ('t' in who ? { mods: [{ layer: '4', affected: who, modify: { k: 'addTypes', supertypes: [s as 'legendary'], types: [], subtypes: [] } }] } : null));
/** "Enchanted creature can block only creatures with flying", "can't block creatures you control" (CR 509.1b). */
const attachedBlocks: P<StaticRead> = map(seq(opt(whileFirst), lit('enchanted creature'), alt<P<ObjectFilter>[]>(
  map(seq(lit('can block only creatures with'), keywordName), ([, kw]) => ({ types: ['creature' as const], not: { keyword: kw } })),
  map(seq(lit("can't block"), filterPhrase), ([, f]) => (f.plural && (f.f.zone ?? 'battlefield') === 'battlefield' ? f.f : null)))), ([cond, , attackers]) => ({ mods: [rule({ k: 'cantBlockThose', affected: { t: 'enchanted' }, attackers })], ...(cond ? { cond } : {}) }));

/** "Enchanted creature's activated abilities can't be activated" (CR 602.5). */
const attachedOff: P<StaticRead> = map(seq(lit("enchanted (creature's|permanent's|artifact's|land's) activated abilities can't be activated"), opt(lit("unless they're mana abilities"))), ([, mana]) =>
  ({ mods: [rule({ k: 'cantActivate', affected: { t: 'enchanted' }, ...(mana ? { exceptMana: true as const } : {}) })] }));

/** The land types that are no basic one (CR 205.3i). */
const NONBASIC = ['Cave', 'Desert', 'Gate', 'Lair', 'Locus', 'Mine', 'Planet', 'Power-Plant', 'Sphere', 'Tower', 'Town', "Urza's"];
const everyNonbasic: P<StaticRead> = map(lit('~ is every nonbasic land type'), () => ({ mods: [{ layer: '4' as const, affected: { t: 'self' as const }, modify: { k: 'addTypes' as const, supertypes: [], types: [], subtypes: NONBASIC } }] }));

export const tailStatics: P<StaticRead>[] = [objectRules, handByAmount, moreBlocks, crewsByToughness, oneBasicIs, attachedLandIs, landsOfChosen, attachedSupertype, attachedBlocks, attachedOff, supertypes, everyNonbasic];

