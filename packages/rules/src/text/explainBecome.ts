// Words for "becomes", "loses", base power and toughness and switching them (StepIR become, and
// the same Modifications in a static ability): the ones grammar/become.ts reads back.
import type { AbilityIR, BecomeMod, Quantity } from '../ir.js';
import { LANDWALKS } from './grammar/vocab.js';
import { KEYWORDS } from '../keywords.js';
import type { Modification } from '../state.js';
import { keywordText } from './explain.js';
import { COLOR_NAMES } from './grammar/vocab.js';

const and = (items: readonly string[]): string =>
  (items.length <= 2 ? items.join(' and ') : items.slice(0, -1).join(', ') + ', and ' + items[items.length - 1]);
const num = (q: Quantity | null): string => (typeof q === 'number' ? String(q) : '?');
const article = (words: string): string => (/^[aeiou]/i.test(words) ? 'an ' : 'a ') + words;
/** "flying", "protection from red". */
const keywordWords = (a: Extract<AbilityIR, { kind: 'keyword' }>): string => (a.filter || a.quality || a.n !== undefined || a.kw === 'protection' ? keywordText(a).replace(/^[A-Z]/, (c) => c.toLowerCase()) : KEYWORDS[a.kw].name.toLowerCase());

type Types = Extract<Modification, { k: 'setTypes' | 'addTypes' }>;
const typeWords = (m: Types): string => [...(m.supertypes ?? []), ...(m.subtypes ?? []), ...(m.types ?? [])].join(' ');

/**
 * One Modification as a predicate, or null for the ones explain.ts words itself (a pump, a
 * grant, a subtype or a colour "in addition"). verb: "becomes" in an effect, "is" in a static
 * ability; many: the subject is several objects.
 */
export function becomeModText(m: Modification, verb: 'becomes' | 'is', many: boolean, say?: (q: Quantity) => string): string | null {
  const be = verb === 'is' ? (many ? 'are' : 'is') : many ? 'become' : 'becomes';
  switch (m.k) {
    case 'removeAbilities': return (many ? 'lose ' : 'loses ') + (m.which === 'all' ? 'all abilities' + (m.exceptMana ? ' except mana abilities' : '') : LANDWALKS.every((k) => m.which.includes(k)) ? 'all landwalk abilities' : and(m.which.map((k) => KEYWORDS[k].name.toLowerCase()))) + (m.barred && m.which !== 'all' ? " and can't have " + m.which.map((k) => KEYWORDS[k].name.toLowerCase()).join(' or ') : '');
    case 'setPT':
      // A size that is counted ("X/X", "equal to its mana value"): said as the amount it is.
      // The permanent's own number ("its mana value"): each affected permanent's, which is how the layers read "self" here (CR 613.4b).
      if (m.power !== null && typeof m.power === 'object' && 'stat' in m.power && m.power.of.t === 'self') return (many ? 'have' : 'has') + (m.toughness === null ? ' base power equal to ' : ' base power and base toughness each equal to ') + (many ? 'their ' : 'its ') + (m.power.stat === 'manaValue' ? 'mana value' : m.power.stat);
      // "Equal to that creature's power and toughness": each its own number.
      if (say && m.power !== null && typeof m.power === 'object' && 'stat' in m.power && m.power.stat === 'power' && m.toughness !== null && typeof m.toughness === 'object' && 'stat' in m.toughness && m.toughness.stat === 'toughness') return (many ? 'have' : 'has') + ' base power and toughness equal to ' + say(m.power) + ' and toughness';
      if (say && m.power !== null && typeof m.power !== 'number') return (many ? 'have' : 'has') + (m.toughness === null ? ' base power equal to ' : ' base power and toughness each equal to ') + say(m.power);
      if (m.power !== null && m.toughness !== null) return (many ? 'have' : 'has') + ' base power and toughness ' + num(m.power) + '/' + num(m.toughness);
      return (many ? 'have' : 'has') + (m.power !== null ? ' base power ' + num(m.power) : ' base toughness ' + num(m.toughness));
    case 'setName': return be + ' named ' + m.name;
    case 'setColors': return be + ' ' + (m.chosenColor ? 'the chosen color' : m.colors.length === 5 ? 'all colors' : m.colors.length === 0 ? 'colorless' : and(m.colors.map((c) => COLOR_NAMES[c])));
    case 'setTypes': if (m.landTypes && m.subtypes?.length === 0) return (many ? 'lose' : 'loses') + ' all land types';
      if (m.creatureTypes && m.subtypes?.length === 0) return (many ? 'lose' : 'loses') + ' all creature types';
      return be + ' ' + article(typeWords(m));
    case 'addTypes': if (m.chosen) return be + ' the chosen type in addition to ' + (many ? 'their' : 'its') + ' other types';
      return be + ' ' + article(typeWords(m)) + ' in addition to ' + (many ? 'their' : 'its') + ' other types';
    case 'addColors': return be + ' ' + and(m.colors.map((c) => COLOR_NAMES[c])) + ' in addition to ' + (many ? 'their' : 'its') + ' other colors';
    case 'everyCreatureType': return many ? 'have all creature types' : 'has all creature types';
    case 'noIncrease': return "can't have " + (many ? 'their' : 'its') + ' power or toughness increased';
    case 'switchPT': return 'has its power and toughness switched';
    case 'addAbilities': return verb === 'becomes' && m.abilities.every((a) => a.kind === 'keyword') ? 'gains ' + and(m.abilities.map((a) => (a.kind === 'keyword' ? keywordWords(a) : ''))) : null;
    default: return null;
  }
}

/**
 * The parts of a become instruction as one predicate: "loses all abilities and becomes a 3/3
 * green Elk creature". A type change, the colour that goes with it and a base power and
 * toughness are said together where the words allow it.
 */
export function becomeText(mods: readonly BecomeMod[], say?: (q: Quantity) => string): string {
  const out: string[] = [];
  for (let i = 0; i < mods.length; i++) {
    const m = (mods[i] as BecomeMod).modify;
    const { choice } = mods[i] as BecomeMod;
    if (!choice && m.k === 'setTypes' && m.creatureTypes && m.subtypes?.length === 0 && m.types === null) { out.push('loses all creature types'); continue; }
    if (!choice && m.k === 'setTypes' && m.landTypes && m.subtypes?.length === 0) { out.push('loses all land types'); continue; }
    if (choice) {
      out.push('becomes ' + (choice.from ? choice.from.map((t) => article(t)).join(' or ') : 'the ' + (choice.k === 'color' ? (choice.some ? 'color or colors' : 'color') : choice.k === 'landType' ? 'basic land type' : 'creature type') + ' of your choice' + (choice.other ? ' other than ' + choice.other : '')) + (m.k === 'addTypes' ? ' in addition to its other types' : ''));
      continue;
    }
    if (m.k === 'setTypes' || m.k === 'addTypes') {
      const next = mods[i + 1]?.modify;
      // The colour is said with the types when both replace, or both are "in addition".
      const color = next && ((m.k === 'setTypes' && next.k === 'setColors') || (m.k === 'addTypes' && next.k === 'addColors')) && next.colors.length > 0 ? next : null;
      const after = mods[i + (color ? 2 : 1)]?.modify;
      const pt = after && after.k === 'setPT' && typeof after.power === 'number' && typeof after.toughness === 'number' ? after : null;
      const words = (pt ? num(pt.power) + '/' + num(pt.toughness) + ' ' : '') + (color ? and(color.colors.map((c) => COLOR_NAMES[c])) + ' ' : '') + typeWords(m);
      const last = mods[i + (color ? 1 : 0) + (pt ? 1 : 0) + 1]?.modify;
      const has = last && last.k === 'addAbilities' ? last : null;
      out.push('becomes ' + article(words) + (has ? ' with ' + and(has.abilities.map((a) => (a.kind === 'keyword' ? keywordWords(a) : '"' + a.span.text + '"'))) : '')
        + (m.k === 'addTypes' ? ' in addition to its other ' + (color ? 'colors and types' : 'types') : ''));
      i += (color ? 1 : 0) + (pt ? 1 : 0) + (has ? 1 : 0);
      continue;
    }
    out.push(becomeModText(m, 'becomes', false, say) ?? (m.k === 'addAbilities' ? 'has ' + and(m.abilities.map((a) => (a.kind === 'keyword' ? keywordWords(a) : '"' + a.span.text + '"'))) : 'changes'));
  }
  return out.join(' and ');
}

/** "you may have it become ...": the verb after "have it" is bare. */
export const bareVerb = (text: string): string => text.replace(/^(it|~) (becomes|loses)\b/, (_m, who: string, verb: string) => who + ' ' + verb.slice(0, -1));
