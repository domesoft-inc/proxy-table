// Static abilities of Auras one or two cards print: of the player they are on, of who controls or owns what they are on, and what it is instead
// of what it was (CR 205.1a, 303.4, 502.3, 508.1, 509.1, 601.2f, 613.1, 702.16).
import type { AbilityIR, ConditionIR, ObjectFilter, Quantity, RuleModIR, StaticIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lazy, lit, map, opt, punct, seq, tok, word } from './kit.js';
import { filterPhrase } from './filter.js';
import { granted } from './effect.js';
import type { StaticRead } from './static.js';

const rule = (r: RuleModIR): StaticIR => ({ rule: r });
const HOST = { t: 'enchanted' as const };
const FOE: ObjectFilter = { types: ['creature'], trait: { attackingHost: true } };
const given = (abilities: AbilityIR[]): StaticIR => ({ layer: '6', affected: HOST, modify: { k: 'addAbilities', abilities } });
const enchantedThing = alt(lit('enchanted creature'), lit('enchanted permanent'));

const byTheirHand: P<StaticRead> = map(lit("enchanted creature gets +1/+1 for each card in its controller's hand"), () => {
  const n: Quantity = { count: { zone: 'hand' }, of: HOST };
  return { mods: [{ layer: '7c' as const, affected: HOST, modify: { k: 'addPT' as const, power: n, toughness: n } }] };
});

/** "Enchanted creature can't block creatures with power equal to or greater than the enchanted creature's toughness" (CR 509.1b). */
const overItsToughness: P<StaticRead> = map(lit("enchanted creature can't block creatures with power equal to or greater than the enchanted creature's toughness"), () =>
  ({ mods: [rule({ k: 'cantBlockThose', affected: HOST, attackers: { types: ['creature'], powerVs: { cmp: '>=', of: HOST, ofStat: 'toughness' } } })] }));

/** "All creatures attack enchanted creature's controller each combat if able" (CR 508.1d). */
const attackTheirs: P<StaticRead> = map(lit("all creatures attack enchanted creature's controller each combat if able"), () =>
  ({ mods: [rule({ k: 'mustAttackMost', affected: { filter: { types: ['creature'] } }, who: 'hostController' })] }));

const noCasting: P<StaticRead> = map(seq(lit("enchanted creature's controller can't cast"), filterPhrase), ([, f]) => {
  const { zone, ...filter } = f.f;
  return !f.plural || zone !== 'stack' || filter.controller !== undefined ? null : { mods: [rule({ k: 'playerCant', who: 'hostController', what: 'cast', ...(Object.keys(filter).length > 0 ? { filter } : {}) })] };
});

/** "The monarch controls enchanted creature" (CR 613.1b, 726.1): nobody's gain while there is no monarch. */
const monarchs: P<StaticRead> = map(lit('the monarch controls enchanted creature'), () => ({ mods: [{ layer: '2' as const, affected: HOST, modify: { k: 'control' as const, to: -1, who: 'monarch' as const } }] }));

const attackersHave: P<StaticRead> = map(seq(lit('creatures attacking enchanted player have'), lazy(() => granted)), ([, abilities]) =>
  ({ mods: [{ layer: '6', affected: { filter: FOE }, modify: { k: 'addAbilities', abilities } }] }));

/** "Spells with the chosen name enchanted player casts cost {2} more to cast" (CR 201.4, 601.2f). */
const namedCostMore: P<StaticRead> = map(seq(lit('spells with the chosen name enchanted player casts cost'), tok((tk) => (tk.k === 'sym' && /^\d+$/.test(tk.s) ? Number(tk.s) : null)), lit('more to cast')), ([, n]) =>
  ({ mods: [rule({ k: 'costChange', spells: { chosenName: true }, who: 'enchantedPlayer', delta: [{ kind: 'generic', n }], reduce: false })] }));

/**
 * "Enchanted permanent is a colorless Clue artifact with "..." and loses all other abilities", "is an enchantment and loses all other card types"
 * (CR 205.1a, 613.1d-f): its card types and their subtypes go; its supertypes, and its color where nothing is said of it, stay.
 */
const madeArtifact: P<StaticRead> = map(seq(enchantedThing, lit('is a'), opt(word('colorless')), word('treasure', 'clue', 'food'), lit('artifact with'), tok((tk) => (tk.k === 'quote' ? tk.text : null)), opt(punct(',')), word('and'), opt(word('it')), lit('loses all other abilities')),
  ([, , colorless, kind, , text], c) => {
    const abilities = c.compileQuoted(text);
    return abilities.length === 0 ? null : { mods: [
      { layer: '4', affected: HOST, modify: { k: 'setTypes', supertypes: null, types: ['artifact'], subtypes: [kind.charAt(0).toUpperCase() + kind.slice(1)] } },
      ...(colorless ? [{ layer: '5' as const, affected: HOST, modify: { k: 'setColors' as const, colors: [] } }] : []),
      { layer: '6', affected: HOST, modify: { k: 'removeAbilities', which: 'all' } }, given(abilities),
    ] };
  });
/** "Equipped permanent isn't a planeswalker and is a creature in addition to its other types" (CR 205.1b, 306.4): both in layer 4. */
const noWalker: P<StaticRead> = map(seq(word('equipped', 'enchanted'), lit("permanent isn't a planeswalker and is a creature in addition to its other types")), ([t]) => {
  const affected = { t: t as 'equipped' | 'enchanted', noun: 'permanent' as const };
  return { mods: [{ layer: '4', affected, modify: { k: 'removeTypes', supertypes: [], types: ['planeswalker'], subtypes: [] } }, { layer: '4', affected, modify: { k: 'addTypes', supertypes: [], types: ['creature'], subtypes: [] } }] };
});
const onlyEnchantment: P<StaticRead> = map(seq(enchantedThing, lit('is an enchantment and loses all other card types')), () =>
  ({ mods: [{ layer: '4', affected: HOST, modify: { k: 'setTypes', supertypes: null, types: ['enchantment'], subtypes: null } }] }));

/** "As long as another Aura is attached to enchanted creature, it has first strike" (CR 303.4). */
const secondAura: P<StaticRead> = map(seq(lit('as long as another aura is attached to enchanted creature'), punct(','), lit('it has'), lazy(() => granted)), ([, , , abilities]) =>
  ({ mods: [given(abilities)], cond: atLeast({ subtypes: ['Aura'], attachedTo: 'host', other: true }, 1) }));
const atLeast = (f: ObjectFilter, n: number): ConditionIR => ({ c: 'compare', a: { count: f }, cmp: '>=', b: n });

/** "You may reveal the first card you draw each turn as you draw it", "reveal the first card you draw on each of your turns". */
const firstDraw: P<StaticRead> = map(seq(opt(lit('you may')), lit('reveal the first card you draw'), alt(map(lit('each turn'), () => false), map(lit('on each of your turns'), () => true)), opt(lit('as you draw it'))), ([may, , yours]) =>
  ({ mods: [rule({ k: 'revealsFirstDraw', ...(yours ? { yourTurn: true as const } : {}), ...(may === undefined ? {} : { may: true as const }) })] }));

const facesAgain: P<StaticRead> = map(seq(lit('if an opponent would face a villainous choice'), punct(','), lit('they face that choice an additional time')), () => ({ mods: [rule({ k: 'facesAgain' })] }));

const keepsCounters: P<StaticRead> = map(lit("counters remain on ~ as it moves to any zone other than a player's hand or library"), () => ({ mods: [rule({ k: 'keepsCounters' })] }));

export const auraStatics: P<StaticRead>[] = [keepsCounters, facesAgain, firstDraw, byTheirHand, overItsToughness, attackTheirs, noCasting, monarchs, attackersHave, namedCostMore, noWalker, madeArtifact, onlyEnchantment, secondAura];
