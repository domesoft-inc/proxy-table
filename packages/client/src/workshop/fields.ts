// The fields of one <card> block. Writing rewrites only the elements behind the fields that differ
// from what the block already says; everything else in it stays as it was.
import { colorIdentityOf, parseCardDatabase } from '@proxytable/shared';
import { parseCost } from './cost.js';
import { CARD_OPEN, tagsOnly } from './setFile.js';

export interface CardFields {
  name: string;
  /** As the set file writes it: `2WU`. */
  manaCost: string;
  typeLine: string;
  text: string;
  flavorText: string;
  power: string;
  toughness: string;
  loyalty: string;
  rarity: string;
  number: string;
  token: boolean;
  /** Colour letters, in WUBRG order. */
  colors: string;
  /** Colour identity letters, in WUBRG order. */
  identity: string;
  layout: string;
  side: 'front' | 'back';
}

const escape = (text: string): string => text.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const attribute = (text: string): string => escape(text).replaceAll('"', '&quot;');
const unescape = (text: string): string =>
  text.replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos);/gi, (whole, name: string) => {
    if (name.startsWith('#')) return String.fromCodePoint(parseInt(name.slice(name[1] === 'x' ? 2 : 1), name[1] === 'x' ? 16 : 10));
    return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[name.toLowerCase()] ?? whole;
  });
const lf = (text: string): string => text.replaceAll('\r\n', '\n');

/** Where an element is, `skip` blanked out first so that a child of the same name is not taken for it. */
function find(block: string, tag: string, keep: (element: string) => boolean = () => true, inside = ''): { start: number; end: number; source: string } | null {
  let search = tagsOnly(block);
  const prop = /<prop>[\s\S]*?<\/prop>/.exec(search);
  if (inside === 'prop') {
    if (!prop) return null;
    search = ' '.repeat(prop.index) + prop[0];
  } else if (prop && tag !== 'prop') search = search.slice(0, prop.index) + ' '.repeat(prop[0].length) + search.slice(prop.index + prop[0].length);
  for (const m of search.matchAll(new RegExp(`<${tag}(?:\\s[^>]*?)?(?:/>|>[\\s\\S]*?</${tag}>)`, 'g'))) {
    const source = block.slice(m.index, m.index + m[0].length);
    if (keep(source)) return { start: m.index, end: m.index + m[0].length, source };
  }
  return null;
}

const content = (element: string): string => unescape(/>([\s\S]*)<\//.exec(element)?.[1] ?? '');

function ownSet(block: string, code: string): ReturnType<typeof find> {
  return find(block, 'set', (s) => content(s).trim() === code) ?? find(block, 'set');
}

/** The attributes of an opening tag, each taken whole, so that nothing inside a value is one. */
function attributes(element: string): { name: string; value: string; source: string }[] {
  const tag = /^<[^\s/>]+((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)/.exec(element)?.[1] ?? '';
  return [...tag.matchAll(/\s+([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map((m) => ({ name: m[1]!, value: m[2] ?? m[3] ?? '', source: m[0] }));
}

const WUBRG = ['W', 'U', 'B', 'R', 'G'];

export function readFields(block: string, code: string): CardFields {
  const card = parseCardDatabase(`<cockatrice_carddatabase version="4"><cards>${block}</cards></cockatrice_carddatabase>`)[0];
  const [power = '', toughness = ''] = card?.pt?.split('/') ?? [];
  const set = ownSet(block, code)?.source ?? '';
  const said = (name: string): string => unescape(attributes(set).find((a) => a.name === name)?.value ?? '');
  const flavor = find(block, 'flavortext', undefined, 'prop');
  return {
    name: card?.name ?? '',
    manaCost: card?.manaCost ?? '',
    typeLine: card?.typeLine ?? '',
    text: lf(card?.text ?? ''),
    flavorText: flavor ? lf(content(flavor.source)).trim() : '',
    power,
    toughness,
    loyalty: card?.loyalty ?? '',
    rarity: said('rarity'),
    number: said('num'),
    token: card?.isToken ?? false,
    colors: WUBRG.filter((c) => (card?.colors as string[] | undefined)?.includes(c)).join(''),
    identity: WUBRG.filter((c) => (card?.colorIdentity as string[] | undefined)?.includes(c)).join(''),
    layout: card?.layout ?? 'normal',
    side: card?.side ?? 'front',
  };
}

/** The order elements are added in, when a card does not have one yet. */
const PROP = ['layout', 'side', 'type', 'maintype', 'manacost', 'cmc', 'colors', 'coloridentity', 'pt', 'loyalty', 'flavortext'];
const CARD = ['name', 'text', 'prop', 'set', 'related', 'reverse-related', 'token', 'tablerow'];

function openEnd(block: string, tag: RegExp): number {
  const open = tag.exec(block);
  return open ? open.index + open[0].length : 0;
}

function withProp(block: string): string {
  const eol = block.includes('\r\n') ? '\r\n' : '\n';
  const empty = `<prop>${eol}      </prop>`;
  const closed = /<prop\s*\/>/.exec(tagsOnly(block));
  if (closed) return block.slice(0, closed.index) + empty + block.slice(closed.index + closed[0].length);
  const before = find(block, 'text') ?? find(block, 'name');
  const at = before ? before.end : openEnd(block, CARD_OPEN);
  return `${block.slice(0, at)}${eol}      ${empty}${block.slice(at)}`;
}

/** Replaces, adds (on its own line, in order) or removes (with its line) one element. */
function put(block: string, tag: string, value: string | null, inside: 'prop' | '' = ''): string {
  if (inside === 'prop' && !/<prop>/.test(tagsOnly(block))) {
    if (value === null) return block;
    block = withProp(block);
  }
  const held = find(block, tag, undefined, inside);
  const eol = block.includes('\r\n') ? '\r\n' : '\n';
  const element = value === null ? null : `<${tag}>${escape(value).replace(/\r?\n/g, eol)}</${tag}>`;
  if (held) {
    if (element !== null) return block.slice(0, held.start) + element + block.slice(held.end);
    return block.slice(0, held.start).replace(/\r?\n[ \t]*$/, '') + block.slice(held.end);
  }
  if (element === null) return block;
  const order = inside === 'prop' ? PROP : CARD;
  const indent = inside === 'prop' ? '        ' : '      ';
  for (let i = order.indexOf(tag) - 1; i >= 0; i--) {
    const before = find(block, order[i]!, undefined, inside);
    if (before) return `${block.slice(0, before.end)}${eol}${indent}${element}${block.slice(before.end)}`;
  }
  const at = openEnd(tagsOnly(block), inside === 'prop' ? /<prop>/ : CARD_OPEN);
  return `${block.slice(0, at)}${eol}${indent}${element}${block.slice(at)}`;
}

function mainType(typeLine: string): string {
  const front = typeLine.split('//')[0]!;
  return ['Creature', 'Planeswalker', 'Battle', 'Land', 'Instant', 'Sorcery', 'Artifact', 'Enchantment'].find((t) => new RegExp(`\\b${t}\\b`, 'i').test(front)) ?? '';
}
const TABLEROW: Record<string, number> = { Land: 0, Creature: 2, Instant: 3, Sorcery: 3 };
const isLand = (typeLine: string): boolean => /\bland\b/i.test(typeLine);
/** Where only the front half is cast, a land on the back does not make the card one. */
const isLandCard = (fields: CardFields): boolean => isLand(FRONT_ONLY.includes(fields.layout) ? fields.typeLine.split('//')[0]! : fields.typeLine);
const BASIC: Record<string, string> = { plains: 'W', island: 'U', swamp: 'B', mountain: 'R', forest: 'G' };

/** `2{B/R}` as the braced symbols the colour and cost helpers read. */
const symbols = (cost: string): string[] => (cost.match(/\{[^{}]*\}|\d+|[A-Za-z]/g) ?? []).map((s) => s.replace(/[{}]/g, '').toUpperCase());
const colorsOf = (cost: string): string => WUBRG.filter((c) => symbols(cost).some((s) => s.includes(c))).join('');
/** Layouts whose card is, off the stack, only its first half (CR 715.4, 710.1b); a split card is both (CR 709.4b). */
const FRONT_ONLY = ['adventure', 'flip', 'modal_dfc', 'prepare'];

/** The mana value, or null for a cost that cannot be counted. */
function cmcOf(cost: string, layout: string): number | null {
  const halves = cost.split('//').map((h) => h.trim());
  let total = 0;
  for (const half of FRONT_ONLY.includes(layout) ? halves.slice(0, 1) : halves) {
    const cost = parseCost(half);
    if (!cost || cost.symbols.includes('∞')) return null;
    total += cost.symbols.reduce((sum, s) => sum + (/^[XYZ]$/.test(s) ? 0 : s.startsWith('2/') ? 2 : s === '½' || /^H[WUBRG]$/.test(s) ? 0.5 : 1), Number(cost.generic));
  }
  return total;
}

/** The colours that follow from a card: its cost, unless it has Devoid (CR 702.114a). A land has none. */
const derivedColors = (fields: CardFields): string =>
  isLandCard(fields) || /^devoid\b/im.test(fields.text) ? '' : colorsOf(FRONT_ONLY.includes(fields.layout) ? fields.manaCost.split('//')[0]! : fields.manaCost);

/** The identity colours that follow from a card's cost, colours, text and land types. */
function identityOf(fields: CardFields, colors: string): string[] {
  const basics = Object.entries(BASIC).filter(([type]) => new RegExp(`\\b${type}\\b`, 'i').test(fields.typeLine)).map(([, c]) => c);
  return colorIdentityOf({ colors: [...colors], colorIdentity: basics, manaCost: colorsOf(fields.manaCost), text: fields.text } as Parameters<typeof colorIdentityOf>[0]);
}

export function writeFields(block: string, fields: CardFields, code: string): string {
  const was = readFields(block, code);
  const differs = (...keys: (keyof CardFields)[]): boolean => keys.some((k) => fields[k] !== was[k]);
  let out = block;
  const card = (tag: string, value: string): void => void (out = put(out, tag, value === '' ? null : value));
  const prop = (tag: string, value: string): void => void (out = put(out, tag, value === '' ? null : value, 'prop'));

  if (differs('name')) out = put(out, 'name', fields.name);
  if (differs('text')) card('text', fields.text);
  if (differs('typeLine')) {
    prop('type', fields.typeLine);
    prop('maintype', mainType(fields.typeLine));
    card('tablerow', String(TABLEROW[mainType(fields.typeLine)] ?? 1));
  }
  if (differs('manaCost')) prop('manacost', fields.manaCost);
  if (differs('layout')) prop('layout', fields.layout);
  if (differs('side')) prop('side', fields.side);
  const landNow = isLandCard(fields);
  if (differs('manaCost', 'layout') || landNow !== isLandCard(was)) {
    const cmc = cmcOf(fields.manaCost, fields.layout);
    if (landNow) prop('cmc', '');
    else if (cmc !== null) prop('cmc', String(cmc));
  }
  // A colour the maker chose, one that does not follow from the card, outlives other changes.
  if (differs('colors')) prop('colors', fields.colors);
  else if (was.colors === derivedColors(was) && derivedColors(fields) !== was.colors) prop('colors', derivedColors(fields));
  if (differs('manaCost', 'text', 'typeLine', 'colors')) {
    const said = (xml: string, tag: string): string => {
      const element = find(xml, tag, undefined, 'prop');
      return element ? content(element.source).trim() : '';
    };
    const before = identityOf(was, said(block, 'colors'));
    const after = identityOf(fields, said(out, 'colors'));
    // Colours the card states that do not follow from anything on it are the maker's own: they stay.
    if (before.join('') !== after.join('')) {
      const extra = [...said(block, 'coloridentity')].filter((c) => !(before as string[]).includes(c));
      prop('coloridentity', WUBRG.filter((c) => extra.includes(c) || (after as string[]).includes(c)).join(''));
    }
  }
  if (differs('identity')) prop('coloridentity', fields.identity);
  if (differs('power', 'toughness')) prop('pt', fields.power === '' && fields.toughness === '' ? '' : `${fields.power}/${fields.toughness}`);
  if (differs('loyalty')) prop('loyalty', fields.loyalty);
  if (differs('flavorText')) prop('flavortext', fields.flavorText);
  if (differs('token')) card('token', fields.token ? '1' : '');

  if (differs('rarity', 'number')) {
    if (!ownSet(out, code) && code !== '' && (fields.rarity !== '' || fields.number !== '')) out = put(out, 'set', code);
    const set = ownSet(out, code);
    if (set) {
      const extra = attributes(set.source).filter((a) => a.name !== 'rarity' && a.name !== 'num').map((a) => a.source).join('');
      const said = (name: string, value: string): string => (value === '' ? '' : ` ${name}="${attribute(value)}"`);
      const element = `<set${said('rarity', fields.rarity)}${said('num', fields.number)}${extra}>${/>([\s\S]*)<\//.exec(set.source)?.[1] ?? ''}</set>`;
      out = out.slice(0, set.start) + element + out.slice(set.end);
    }
  }
  return out;
}
