import { XMLParser, XMLValidator } from 'fast-xml-parser';
import type { Card, Printing } from './types.js';

// Elements that may occur once or many times; always read them as arrays.
const ARRAY_PATHS = new Set([
  'cockatrice_carddatabase.cards.card',
  'cockatrice_carddatabase.cards.card.related',
  'cockatrice_carddatabase.cards.card.reverse-related',
  'cockatrice_carddatabase.cards.card.set',
]);

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  textNodeName: '#text',
  // Names, numbers and collector numbers must stay strings ("1996", num="0001").
  parseTagValue: false,
  parseAttributeValue: false,
  // Card names are kept exactly as written: tokens.xml tells "Alien Token", "Alien Token "
  // and "Alien Token  " apart by trailing spaces, and custom art files carry them too.
  // Every other field is trimmed below.
  trimValues: false,
  ignoreDeclaration: true,
  jPath: true,
  isArray: (_name, jpath) => typeof jpath === 'string' && ARRAY_PATHS.has(jpath),
});

type XmlNode = string | { '#text'?: string; [key: string]: unknown } | undefined;

/** Text of an element that may carry attributes (then it parses to an object with `#text`). */
function rawText(node: unknown): string {
  if (typeof node === 'string') return node;
  if (node && typeof node === 'object') {
    const text = (node as { '#text'?: unknown })['#text'];
    if (typeof text === 'string') return text;
  }
  return '';
}

function text(node: unknown): string {
  return rawText(node).trim();
}

function attrOf(node: unknown, attribute: string): string | undefined {
  if (!node || typeof node !== 'object') return undefined;
  const value = (node as Record<string, unknown>)[`@_${attribute}`];
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

/** `<colors>WUG</colors>` becomes `['W', 'U', 'G']`. */
function letters(value: string): string[] {
  return [...value].filter((ch) => /[A-Za-z]/.test(ch));
}

function optional(value: string): string | undefined {
  return value === '' ? undefined : value;
}

function asArray(node: unknown): unknown[] {
  return Array.isArray(node) ? node : [];
}

function toCard(raw: Record<string, unknown>): Card | undefined {
  const name = rawText(raw.name);
  if (name.trim() === '') return undefined;

  const prop = (raw.prop && typeof raw.prop === 'object' ? raw.prop : {}) as Record<string, XmlNode>;
  const cmc = Number(text(prop.cmc));

  const related: Card['related'] = [];
  for (const entry of asArray(raw.related)) {
    const relatedName = rawText(entry);
    if (relatedName.trim() === '') continue;
    const attach = attrOf(entry, 'attach');
    related.push(attach === undefined ? { name: relatedName } : { name: relatedName, attach });
  }

  // A token may name the cards that make it, instead of those cards naming it.
  const madeBy = asArray(raw['reverse-related']).map(rawText).filter((n) => n.trim() !== '');

  const printings: Printing[] = [];
  for (const entry of asArray(raw.set)) {
    const set = text(entry);
    if (set === '') continue;
    const rarity = attrOf(entry, 'rarity');
    const printing: Printing = { set, num: attrOf(entry, 'num') ?? '' };
    if (rarity !== undefined) printing.rarity = rarity;
    printings.push(printing);
  }

  const card: Card = {
    name,
    text: text(raw.text),
    typeLine: text(prop.type),
    mainType: text(prop.maintype),
    manaCost: text(prop.manacost),
    cmc: Number.isFinite(cmc) ? cmc : 0,
    colors: letters(text(prop.colors)),
    colorIdentity: letters(text(prop.coloridentity)),
    layout: text(prop.layout) || 'normal',
    side: text(prop.side) === 'back' ? 'back' : 'front',
    isToken: text(raw.token) === '1',
    related,
    ...(madeBy.length ? { madeBy } : {}),
    printings,
  };
  const pt = optional(text(prop.pt));
  if (pt !== undefined) card.pt = pt;
  const loyalty = optional(text(prop.loyalty));
  if (loyalty !== undefined) card.loyalty = loyalty;
  return card;
}

/**
 * Parses a Cockatrice card database (v4 XML: `customsets/*.xml`, `cards.xml`, `tokens.xml`)
 * into cards, in file order. Cards without a name are skipped. Names and related names are
 * kept verbatim, trailing spaces included.
 */
export function parseCardDatabase(xml: string): Card[] {
  const doc = parser.parse(xml) as {
    cockatrice_carddatabase?: { cards?: { card?: unknown } };
  };
  const rawCards = doc.cockatrice_carddatabase?.cards?.card;
  if (!Array.isArray(rawCards)) return [];

  const cards: Card[] = [];
  for (const raw of rawCards) {
    if (!raw || typeof raw !== 'object') continue;
    const card = toCard(raw as Record<string, unknown>);
    if (card) cards.push(card);
  }
  return cards;
}

/** Why a piece of XML is not well formed; null when it is. */
export function validateXml(xml: string): string | null {
  const result = XMLValidator.validate(xml);
  return result === true ? null : `${result.err.msg} (line ${result.err.line})`;
}
