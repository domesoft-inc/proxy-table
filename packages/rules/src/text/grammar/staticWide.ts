// Static abilities that speak of everybody or of a whole kind of thing: land drops and hand sizes of each player,
// limits on what untaps, "nonbasic lands are Mountains", "the same is true for creature spells you control",
// abilities used as though their creatures had haste (CR 302.6, 305.2, 305.7, 402.2, 502.3, 613.1d).
import { sweepStatics } from './staticSweep.js';
import type { ObjectFilter, RuleModIR, StaticIR } from '../../ir.js';
import type { CardType } from '../../state.js';
import { asLongAs, whileFirst } from './condition.js';
import { filterPhrase, sortFilter } from './filter.js';
import type { P } from './kit.js';
import { alt, lazy, lit, map, number, opt, punct, seq, tok, word } from './kit.js';
import type { StaticRead } from './static.js';
import { affected } from './static.js';
import { rareStatics } from './staticRare.js';
import { auraStatics } from './staticAuras.js';
import { tailStatics } from './staticTail.js';
import { typeWord } from './become.js';
import { besidesTypes, subtype } from './vocab.js';

const rule = (r: RuleModIR): StaticIR => ({ rule: r });
type Who = 'you' | 'eachOpponent' | 'eachPlayer';

const owner: P<Who> = alt<P<Who>[]>(map(word('your'), () => 'you' as const), map(lit("each opponent's"), () => 'eachOpponent' as const), map(lit("each player's"), () => 'eachPlayer' as const));
const handSize: P<StaticRead> = map(seq(owner, lit('maximum hand size is'), word('reduced', 'increased'), word('by'), number), ([who, , way, , n]) =>
  ({ mods: [rule({ k: 'maxHandSize', who, n: 0, by: way === 'reduced' ? -n : n })] }));
const noHandSize: P<StaticRead> = alt<P<StaticRead>[]>(
  map(lit("you have no maximum hand size and don't lose the game for having 0 or less life"), () => ({ mods: [rule({ k: 'maxHandSize', who: 'you', n: null }), rule({ k: 'playerCant', who: 'you', what: 'loseToLife' })] })),
  map(alt(lit('players have no maximum hand size'), lit('each player has no maximum hand size')), () => ({ mods: [rule({ k: 'maxHandSize', who: 'eachPlayer', n: null })] })),
);

const eachLandDrop: P<StaticRead> = map(alt(map(lit('each player may play an additional land on each of their turns'), () => 1), map(seq(lit('each player may play'), number, lit('additional lands on each of their turns')), ([, n]) => n)), (n) =>
  ({ mods: [rule({ k: 'extraLandDrops', who: 'eachPlayer', n })] }));

/** What lies on the battlefield, described with nobody's name on it. */
const anybodys = (f: ObjectFilter): ObjectFilter | null => {
  const { zone, ...what } = f;
  return (zone === undefined || zone === 'battlefield') && what.controller === undefined ? sortFilter(what) : null;
};

/** "You can't untap more than one land during your untap step" (CR 502.3): of what its controller controls. */
const yourUntapLimit: P<StaticRead> = map(seq(lit("you can't untap more than"), number, filterPhrase, lit('during your untap step')), ([, n, f]) =>
  (f.f.controller === undefined || f.f.controller === 'you' ? { mods: [rule({ k: 'untapLimit', filter: f.f, n, who: 'you' })] } : null));
/** "You can't choose an untapped creature as ~'s target as you cast it" (CR 601.2c): said by the spell, of its own casting. */
const neverAimed: P<StaticRead> = map(seq(lit("you can't choose"), word('a', 'an'), filterPhrase, lit('as'), alt(lit('~'), lit('this spell')), lit("'s target as you cast it")), ([, , { f, plural }]) =>
  (plural || f.controller !== undefined || (f.zone ?? 'battlefield') !== 'battlefield' ? null : { mods: [rule({ k: 'neverAimed', filter: f })], zone: 'stack' as const }));
/** "Players can't untap more than one land during their untap steps" (CR 502.3). */
const untapLimit: P<StaticRead> = map(seq(opt(whileFirst), alt(map(lit("players can't untap more than"), () => undefined), map(lit("your opponents can't untap more than"), () => 'opponents' as const)), number, filterPhrase, lit('during their untap (step|steps)')), ([cond, who, n, f]) => {
  const filter = anybodys(f.f);
  return filter === null ? null : { mods: [rule({ k: 'untapLimit', filter, n, ...(who ? { who } : {}) })], ...(cond ? { cond } : {}) };
});

/** "You may activate abilities of creatures you control as though those creatures had haste" (CR 302.6, 602.5a). */
const asHasty: P<StaticRead> = map(seq(lit('you may activate abilities of'), filterPhrase, lit('as though those creatures had haste')), ([, f]) =>
  (f.plural && f.f.controller === 'you' && (f.f.types ?? []).includes('creature') ? { mods: [rule({ k: 'activatesHasty', affected: { filter: f.f } })] } : null));

/** "No more than two creatures can attack you each combat" (CR 508.1c). */
const attackYouLimit: P<StaticRead> = map(seq(lit('no more than'), number, word('creature', 'creatures'), lit('can attack you each combat')), ([, n]) => ({ mods: [rule({ k: 'attackLimit', affected: { t: 'self' }, you: true, n })] }));
/** "No more than one creature can attack (block) each combat" (CR 508.1c, 509.1b): whomever, and whoever's. */
const combatLimit: P<StaticRead> = map(seq(lit('no more than'), number, word('creature', 'creatures'), word('can'), word('attack', 'block'), lit('each combat')), ([, n, , , of]) => ({ mods: [rule({ k: 'combatLimit', of: of as 'attack' | 'block', n })] }));
/** "As long as ~ is tapped, no more than one creature can attack you each combat". */
const limitWhile: P<StaticRead> = map(seq(whileFirst, alt(lazy(() => attackYouLimit), lazy(() => combatLimit))), ([cond, r]) => ({ ...r, cond }));
const attackOnce: P<StaticRead> = map(lit("~ can't attack a player it has already attacked this turn"), () => ({ mods: [rule({ k: 'cantAttack', affected: { t: 'self' }, defender: 'attackedThisTurn' })] }));

/** "Activated abilities of sources with the chosen name can't be activated unless they're mana abilities": wherever the source is (CR 602.5, 614.12). */
const namedOff: P<StaticRead> = map(seq(lit("activated abilities of sources with the chosen name can't be activated"), opt(lit("unless they're mana abilities"))), ([, mana]) =>
  ({ mods: [rule({ k: 'playerCant', who: 'eachPlayer', what: 'activate', filter: { chosenName: true }, ...(mana ? { exceptMana: true as const } : {}) })] }));

const BASIC: Readonly<Record<string, string>> = { plains: 'Plains', islands: 'Island', swamps: 'Swamp', mountains: 'Mountain', forests: 'Forest' };
/** "Nonbasic lands are Mountains": with their land types go the abilities of their rules text (CR 305.7). */
const landsAre: P<StaticRead> = map(seq(opt(whileFirst), filterPhrase, word('are'), word(...Object.keys(BASIC)), opt(asLongAs)), ([cond, f, , type, held]) => {
  const what = anybodys(f.f);
  if (what === null || !f.plural || (what.types ?? []).join() !== 'land' || (cond && held)) return null;
  const when = cond ?? held;
  return { mods: [{ layer: '4', affected: { filter: what }, modify: { k: 'setTypes', supertypes: null, types: null, subtypes: [BASIC[type] as string], landTypes: true } }], ...(when ? { cond: when } : {}) };
});

const pluralType: P<CardType> = (t, i, c) => { const r = typeWord(t, i, c); const tk = t[i]; return r && tk?.k === 'word' && tk.w.endsWith('s') ? r : null; };
/** "Assassins": a creature type of several. */
const manyOfThem: P<{ sub: string }> = (t, i, c) => { const r = subtype(t, i, c); return r?.v.plural ? { v: { sub: r.v.subtype }, i: r.i } : null; };
const intoTypes = tok((tk) => (tk.k === 'word' && tk.w === 'are' ? true : null));
type Kind = 'creature' | 'nonlandPermanent';
const elsewhereToo: P<Kind> = alt<P<Kind>[]>(
  map(lit("the same is true for creature spells you control and creature cards you own that aren't on the battlefield"), () => 'creature' as const),
  map(lit("the same is true for permanent spells you control and nonland permanent cards you own that aren't on the battlefield"), () => 'nonlandPermanent' as const),
);
/** What each of a group's descriptions says, or null when one of them is something else than yours. */
const kindOf = (f: ObjectFilter): Kind | null => {
  if (f.anyOf && Object.keys(f).length === 1) { const ks = new Set(f.anyOf.map(kindOf)); return ks.size === 1 ? [...ks][0] as Kind | null : null; }
  if (f.controller !== 'you') return null;
  if ((f.types ?? []).join() === 'creature' || f.subtypes !== undefined) return 'creature';
  return JSON.stringify(sortFilter({ ...f, zone: 'battlefield' })) === JSON.stringify(sortFilter({ controller: 'you', not: { types: ['land'] }, zone: 'battlefield' })) ? 'nonlandPermanent' : null;
};
/**
 * "Creatures you control are the chosen type in addition to their other types. The same is true for creature
 * spells you control and creature cards you own that aren't on the battlefield" (CR 205.1b, 613.1d, 614.12).
 */
const kindsEverywhere: P<StaticRead> = map(
  seq(lazy(() => affected), intoTypes, alt<P<CardType | 'chosen' | { sub: string }>[]>(map(lit('the chosen (type|creature)'), () => 'chosen' as const), pluralType, manyOfThem), opt(word('type')),
    opt(alt(besidesTypes, lit('in addition to their other creature types'))), opt(seq(punct('.'), elsewhereToo))),
  ([who, , what, , also, wide]): StaticRead | null => {
    if (!('filter' in who)) return null;
    const kind = kindOf(who.filter);
    if (kind === null || (wide && wide[1] !== kind) || (what !== 'chosen' && !also)) return null;
    if ((what === 'chosen' || typeof what === 'object') && kind !== 'creature') return null;
    const elsewhere = wide ? { elsewhere: wide[1] } : {};
    return { mods: [{ layer: '4', affected: who, modify: also
      ? { k: 'addTypes', supertypes: [], types: typeof what === 'object' || what === 'chosen' ? [] : [what], subtypes: typeof what === 'object' ? [what.sub] : [], ...(what === 'chosen' ? { chosen: true as const } : {}), ...elsewhere }
      : { k: 'setTypes', supertypes: null, types: null, subtypes: [], creatureTypes: true, chosen: true, ...elsewhere } }] };
  });

/** "All cards that aren't on the battlefield, spells, and permanents are colorless", "... are the chosen color in addition to their other colors" (CR 105.3, 613.1e). */
const colorsEverywhere: P<StaticRead> = map(
  seq(lit("all cards that aren't on the battlefield"), punct(','), word('spells'), punct(','), lit('and permanents are'), alt<P<'none' | 'chosen' | 'also'>[]>(
    map(word('colorless'), () => 'none' as const), map(lit('the chosen color in addition to their other colors'), () => 'also' as const), map(lit('the chosen color'), () => 'chosen' as const))),
  ([, , , , , how]): StaticRead => ({ mods: [{ layer: '5', affected: { filter: { zone: 'battlefield' } }, modify: how === 'also'
    ? { k: 'addColors', colors: [], chosenColor: true, elsewhere: 'all' } : { k: 'setColors', colors: [], ...(how === 'chosen' ? { chosenColor: true as const } : {}), elsewhere: 'all' } }] }));
/** "Lands you control and land cards you own that aren't on the battlefield are Deserts in addition to their other types" (CR 205.1b). */
const landsEverywhere: P<StaticRead> = map(
  seq(lit("lands you control and land cards you own that aren't on the battlefield are"), manyOfThem, besidesTypes),
  ([, what]): StaticRead => ({ mods: [{ layer: '4', affected: { filter: { types: ['land'], controller: 'you' } }, modify: { k: 'addTypes', supertypes: [], types: [], subtypes: [what.sub], elsewhere: 'land' } }] }));
/** "Creature cards you own that aren't on the battlefield have flash" (CR 702.8a): flash says only when its card may be cast, by whoever casts it. */
const flashEverywhere: P<StaticRead> = map(
  seq(lit("creature cards you own that aren't on the battlefield have flash")),
  (): StaticRead => ({ mods: [{ rule: { k: 'flashFor', spells: { types: ['creature'], owner: 'you' }, who: 'eachPlayer' } }] }));

export const wideStatics: P<StaticRead>[] = [...sweepStatics, ...auraStatics, ...tailStatics, ...rareStatics, colorsEverywhere, landsEverywhere, flashEverywhere, handSize, noHandSize, eachLandDrop, untapLimit, yourUntapLimit, neverAimed, asHasty, attackYouLimit, combatLimit, limitWhile, attackOnce, namedOff, landsAre, kindsEverywhere];
