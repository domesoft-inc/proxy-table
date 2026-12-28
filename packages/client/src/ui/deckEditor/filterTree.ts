// The filter builder: a list of terms, each for one card attribute and joined by AND, OR, AND NOT or
// OR NOT, as Cockatrice's "Filters" panel builds them.
//
// Ported from Cockatrice (https://github.com/Cockatrice/Cockatrice), licensed GPL-2.0:
//   libcockatrice_filters/libcockatrice/filters/filter_tree.cpp (how terms combine, how each attribute matches)
//   libcockatrice_filters/libcockatrice/filters/filter_card.cpp (the names of the attributes and types)
//   libcockatrice_filters/libcockatrice/filters/filter_mode.cpp (the colour buttons' five modes)
// Format and Tag are left out of the attribute list: this app's card reader keeps neither.
import type { DbCard } from './cardDb.js';

export const FILTER_TYPES = ['AND', 'OR', 'AND NOT', 'OR NOT'] as const;
export type FilterType = (typeof FILTER_TYPES)[number];

export const FILTER_ATTRS = [
  'Mana Value', 'Color', 'Color Identity', 'Loyalty', 'Mana Cost', 'Name', 'Name (Exact)', 'Power', 'Rarity', 'Set', 'Text', 'Toughness', 'Type', 'Main Type', 'Sub Type',
  // Ours, for what Cockatrice has no attribute for.
  'Layout',
] as const;
export type FilterAttr = (typeof FILTER_ATTRS)[number];

export interface FilterTerm {
  attr: FilterAttr;
  type: FilterType;
  term: string;
  enabled: boolean;
  /** Which control made the term (the colour buttons, a popup), so that it can take its own back. */
  source?: string;
}

/** "5", "<5", "<=5", ">5", ">=5", "=5" against a number. */
function relationCheck(term: string, value: number): boolean {
  const whole = /^\s*[+-]?\d+\s*$/;
  if (whole.test(term)) return value === Number.parseInt(term, 10);
  const pair = /^(<=|>=|<|>|=)\s*([+-]?\d+)\s*$/.exec(term.trim());
  if (!pair) return false;
  const arg = Number.parseInt(pair[2] ?? '', 10);
  switch (pair[1]) {
    case '=':
      return value === arg;
    case '<':
      return value < arg;
    case '<=':
      return value <= arg;
    case '>':
      return value > arg;
    default:
      return value >= arg;
  }
}

const toInt = (text: string): number => (/^\s*[+-]?\d+\s*$/.test(text) ? Number.parseInt(text, 10) : Number.NaN);

function colorTerm(term: string): string {
  return term
    .toLowerCase()
    .replace(/green|grn/g, 'g')
    .replace(/blue|blu/g, 'u')
    .replace(/black|blk/g, 'b')
    .replace(/red/g, 'r')
    .replace(/white|wht/g, 'w')
    .replace(/colorless|colourless|none/g, 'c')
    .replace(/ /g, '');
}

function acceptColor(term: string, colors: string): boolean {
  const wanted = colorTerm(term);
  if (wanted === 'c' && colors.length === 0) return true;
  const have = colors.toLowerCase();
  if (wanted === '') return true;
  for (const letter of wanted) if (!have.includes(letter)) return false;
  return true;
}

const sortedUpper = (text: string): string => [...text.toUpperCase()].sort().join('');

function acceptManaCost(term: string, cost: string): boolean {
  const wanted = sortedUpper(term);
  // A split card's cost matches by either half.
  return cost.split('//').some((half) => sortedUpper(half.trim()).includes(wanted));
}

function acceptCmc(term: string, card: DbCard): boolean {
  if (relationCheck(term, card.cmc)) return true;
  // A split card also matches by either half's own mana value.
  const halves = card.card.manaCost.split('//');
  if (halves.length < 2) return false;
  return halves.some((half) => {
    let value = 0;
    for (const symbol of half.match(/\{[^}]*\}|\d+|[A-Za-z]/g) ?? []) {
      const s = symbol.replace(/[{}]/g, '').toUpperCase();
      if (/^\d+$/.test(s)) value += Number(s);
      else if (s !== 'X' && s !== 'Y' && s !== 'Z') value += /^2\//.test(s) ? 2 : 1;
    }
    return relationCheck(term, value);
  });
}

function acceptRarity(term: string, card: DbCard): boolean {
  let wanted = term.toLowerCase();
  if (wanted.length <= 3) {
    if (wanted === 'mr' || wanted === 'm r' || wanted === 'm') wanted = 'mythic';
    else if (wanted === 'c') wanted = 'common';
    else if (wanted === 'u') wanted = 'uncommon';
    else if (wanted === 'r') wanted = 'rare';
    else if (wanted === 's') wanted = 'special';
  }
  return card.card.printings.some((p) => (p.rarity ?? '').toLowerCase() === wanted);
}

function acceptPt(term: string, pt: string, side: 0 | 1): boolean {
  const slash = pt.indexOf('/');
  const part = side === 0 ? (slash < 0 ? pt : pt.slice(0, slash)) : slash < 0 ? '' : pt.slice(slash + 1);
  if (part === '') return false;
  if (part.trim() === term.trim()) return true;
  const value = toInt(part);
  return !Number.isNaN(value) && relationCheck(term, value);
}

/** Whether one term matches a card. */
export function termMatches(attr: FilterAttr, term: string, card: DbCard): boolean {
  const lower = term.toLowerCase();
  switch (attr) {
    case 'Name':
      return card.nameLower.includes(lower);
    case 'Name (Exact)':
      return card.name === term;
    case 'Type':
      return card.card.typeLine.toLowerCase().includes(lower);
    case 'Main Type':
      return card.mainTypes.toLowerCase().includes(lower);
    case 'Sub Type':
      return card.subTypes.toLowerCase().includes(lower);
    case 'Color':
      return acceptColor(term, card.colors);
    case 'Color Identity':
      return acceptColor(term, card.colorIdentity);
    case 'Text':
      return card.textLower.includes(lower);
    case 'Set':
      return card.setCodes.some((set) => set.toLowerCase() === lower);
    case 'Mana Cost':
      return acceptManaCost(term, card.card.manaCost);
    case 'Mana Value':
      return acceptCmc(term, card);
    case 'Rarity':
      return acceptRarity(term, card);
    case 'Power':
      return acceptPt(term, card.card.pt ?? '', 0);
    case 'Toughness':
      return acceptPt(term, card.card.pt ?? '', 1);
    case 'Loyalty': {
      const loyalty = card.card.loyalty ?? '';
      if (loyalty === '') return false;
      if (loyalty.trim() === term.trim()) return true;
      const value = toInt(loyalty);
      return !Number.isNaN(value) && relationCheck(term, value);
    }
    case 'Layout':
      return card.card.layout.toLowerCase() === lower;
  }
}

export class FilterTree {
  terms: FilterTerm[] = [];

  /** Adds a term; the same attribute, type and term twice is one term. */
  add(attr: FilterAttr, type: FilterType, term: string, source?: string): void {
    const clean = term.trim();
    if (clean === '') return;
    const known = this.terms.find((t) => t.attr === attr && t.type === type && t.term === clean);
    if (known) {
      known.enabled = true;
      return;
    }
    this.terms.push({ attr, type, term: clean, enabled: true, ...(source !== undefined ? { source } : {}) });
  }

  remove(term: FilterTerm): void {
    this.terms = this.terms.filter((t) => t !== term);
  }

  removeSource(source: string): void {
    this.terms = this.terms.filter((t) => t.source !== source);
  }

  clear(): void {
    this.terms = [];
  }

  get isEmpty(): boolean {
    return !this.terms.some((t) => t.enabled);
  }

  /**
   * A card passes when every attribute with terms accepts it. Within an attribute: every AND term
   * matches, no AND NOT term matches, and, if it has any, at least one OR term matches and at least
   * one OR NOT term does not.
   */
  accept(card: DbCard): boolean {
    return this.matcher()(card);
  }

  /** The same test, prepared once for a pass over the whole database. */
  matcher(): (card: DbCard) => boolean {
    const groups = new Map<string, FilterTerm[]>();
    for (const term of this.terms) {
      if (!term.enabled) continue;
      const key = term.attr + '\x01' + term.type;
      const list = groups.get(key);
      if (list) list.push(term);
      else groups.set(key, [term]);
    }
    const lists = [...groups.values()];
    if (lists.length === 0) return () => true;
    return (card) => {
      for (const list of lists) {
        const type = (list[0] as FilterTerm).type;
        let ok: boolean;
        if (type === 'AND') ok = list.every((t) => termMatches(t.attr, t.term, card));
        else if (type === 'AND NOT') ok = !list.some((t) => termMatches(t.attr, t.term, card));
        else if (type === 'OR') ok = list.some((t) => termMatches(t.attr, t.term, card));
        else ok = list.some((t) => !termMatches(t.attr, t.term, card));
        if (!ok) return false;
      }
      return true;
    };
  }
}

// ---- the colour buttons ---------------------------------------------------------------------

export const COLOR_MODES = ['Includes', 'Excludes', 'Include / Exclude', 'Exact match', 'Color identity'] as const;
export type ColorMode = (typeof COLOR_MODES)[number];
export const COLOR_MODE_HELP: Record<ColorMode, string> = {
  Includes: 'Cards with any of the chosen colours',
  Excludes: 'Cards with none of the chosen colours',
  'Include / Exclude': 'Cards with any of the chosen colours and none of the others',
  'Exact match': 'Cards with exactly the chosen colours',
  'Color identity': 'Cards whose colour identity fits inside the chosen colours (what a commander of those colours may play)',
};
const COLOR_SOURCE = 'colors';

/** Puts the colour buttons' terms in the tree: one for each chosen colour, and in some modes one for each colour not chosen. 'C' stands for colorless. */
export function applyColorFilter(tree: FilterTree, chosen: readonly string[], mode: ColorMode): void {
  tree.removeSource(COLOR_SOURCE);
  if (chosen.length === 0) return;
  const info: Record<ColorMode, [FilterType | null, FilterType | null, FilterAttr]> = {
    Includes: ['OR', null, 'Color'],
    Excludes: ['AND NOT', null, 'Color'],
    'Include / Exclude': ['OR', 'AND NOT', 'Color'],
    'Exact match': ['AND', 'AND NOT', 'Color'],
    'Color identity': [null, 'AND NOT', 'Color Identity'],
  };
  const [include, exclude, attr] = info[mode];
  for (const color of 'WUBRG') {
    const type = chosen.includes(color) ? include : exclude;
    if (type !== null) tree.add(attr, type, color, COLOR_SOURCE);
  }
  // Colorless only counts when chosen: left out, it must not remove the colorless cards a commander may play.
  if (chosen.includes('C') && include !== null) tree.add(attr, include, 'C', COLOR_SOURCE);
}
