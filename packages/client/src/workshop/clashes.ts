// Two cards with one name, or two with one number in a set. Warned about, never refused.
import { readFields } from './fields.js';
import { cardBlocks, setCode } from './setFile.js';
import { unescapeXml } from './xmlText.js';

export interface Summary {
  name: string;
  token: boolean;
  number: string;
  manaCost: string;
  typeLine: string;
  /** Colour letters, for the list. */
  colors: string;
  /** "1/1", or '' for a card that has none. */
  stats: string;
}

const known = new Map<string, Summary>();

export function summarize(file: string): Summary[] {
  const code = setCode(file) ?? '';
  return cardBlocks(file).map((block) => {
    const key = `${code}\x01${block.xml}`;
    let summary = known.get(key);
    if (!summary) {
      const fields = readFields(block.xml, code);
      const live = block.xml.replace(/<!--[\s\S]*?-->/g, '');
      const colors = /<colors>([^<]*)<\/colors>/.exec(live)?.[1] ?? /<coloridentity>([^<]*)<\/coloridentity>/.exec(live)?.[1] ?? '';
      summary = { name: block.name, token: fields.token, number: fields.number, manaCost: fields.manaCost, typeLine: fields.typeLine, colors: unescapeXml(colors).trim().toUpperCase(), stats: fields.power === '' && fields.toughness === '' ? '' : `${fields.power}/${fields.toughness}` };
      known.set(key, summary);
    }
    return summary;
  });
}

export interface Clash {
  /** The other cards of this set with the same number. */
  number: string[];
  /** The sets that hold another card of this name. */
  name: string[];
}

/** A token's spaces at the end are part of its name (spaces.ts). */
const nameKey = (card: Summary): string => (card.token ? card.name.trimStart() : card.name.trim()).toLowerCase();
/** `007` and `7` are one number. */
const numberKey = (number: string): string => number.trim().replace(/^0+(?=.)/, '').toLowerCase();

/** One entry for each of `mine`, the cards of the set `set`. */
export function clashes(mine: readonly Summary[], others: readonly { set: string; cards: readonly Summary[] }[], set: string): Clash[] {
  const push = <T>(map: Map<string, T[]>, key: string, value: T): void => void (map.get(key)?.push(value) ?? map.set(key, [value]));
  const names = new Map<string, { set: string; at: number }[]>();
  const numbers = new Map<string, number[]>();
  mine.forEach((card, at) => {
    push(names, nameKey(card), { set, at });
    if (card.number.trim() !== '') push(numbers, numberKey(card.number), at);
  });
  for (const other of others) other.cards.forEach((card) => push(names, nameKey(card), { set: other.set, at: -1 }));
  return mine.map((card, at) => ({
    number: (card.number.trim() === '' ? [] : numbers.get(numberKey(card.number))!).filter((i) => i !== at).map((i) => mine[i]!.name),
    name: [...new Set(names.get(nameKey(card))!.filter((o) => o.set !== set || o.at !== at).map((o) => o.set))],
  }));
}
