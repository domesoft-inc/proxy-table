// Cards out of a Card Anvil export (manifest.json), written the way a set file writes them.
import { formatCost, parseCost } from './cost.js';
import { addCard, editCard, type SetDoc } from './doc.js';
import { readFields, writeFields, type CardFields } from './fields.js';
import { cardBlocks, checkBlock } from './setFile.js';

export interface AnvilCard {
  group: string;
  fields: CardFields;
  /** Something was tidied or cannot be carried over, so it is worth a look. */
  check: boolean;
  /** Its colours in the order Card Anvil lists them, for naming. */
  painted: string;
}

export interface AnvilExport {
  groups: { id: string; name: string }[];
  cards: AnvilCard[];
}

const str = (value: unknown): string => (typeof value === 'string' ? value : '');
/** Bold and slant marks; a `*` that is a power or toughness stays. */
const unmarked = (text: string): string => text.replaceAll('\r', '').replaceAll('**', '').replace(/(?<![/+\d])\*(?![/+])/g, '');

/** Lines broken by hand to fit a card are joined; blank lines go. `guessed`: a join that could be wrong. */
function joinLines(raw: string): { text: string; guessed: boolean } {
  const out: string[] = [];
  let gap = false;
  let guessed = false;
  for (const line of unmarked(raw).split('\n').map((l) => l.trim().replace(/[ \t]+/g, ' '))) {
    if (line === '') {
      gap = true;
      continue;
    }
    const before = out.at(-1);
    // A lower-case start, or a line that cannot have ended, carries the sentence on. So, as a guess,
    // does a long unfinished line straight above.
    const sure = before !== undefined && (/^\p{Ll}/u.test(line) || /\b(?:a|an|the|of|to|for|and|or|your|its|with|from|each)$/.test(before));
    const likely = before !== undefined && !gap && before.length > 20 && !/[.!?:"”)]$/.test(before) && !/^[•{+−-]/.test(line);
    if (sure || likely) out[out.length - 1] = `${before} ${line}`;
    else out.push(line);
    guessed ||= !sure && likely;
    gap = false;
  }
  return { text: out.join('\n'), guessed };
}

export const tidyText = (raw: string): string => joinLines(raw).text;

export function tidyType(raw: string): string {
  const clean = raw.replace(/\s+-\s+/g, ' — ').replace(/\s+/g, ' ').trim();
  if (!/\bLegendary\b/i.test(clean)) return clean;
  const rest = clean.replace(/\bLegendary\b\s*/i, '').trim().replace(/\s+—$/, '');
  return rest.startsWith('Token ') ? `Token Legendary ${rest.slice(6)}` : `Legendary ${rest}`;
}

const LAYOUTS = ['split', 'adventure', 'aftermath', 'flip', 'transform', 'modal_dfc', 'meld', 'leveler', 'saga', 'class', 'case', 'mutate', 'prototype'];

function toCard(raw: Record<string, unknown>): AnvilCard | null {
  // What the player typed lies over the card they started from.
  const card = { ...(raw.scryfallCard as object), ...(raw.scryfallOverrides as object) } as Record<string, unknown>;
  const called = str(raw.nickname) || str(card.name) || str(raw.cardName);
  if (called.trim() === '') return null;
  const typed = str(card.type_line);
  const typeLine = tidyType(typed);
  const { text, guessed } = joinLines(str(card.oracle_text));
  const cost = str(card.mana_cost).replace(/\s+/g, '');
  const parsed = parseCost(cost);
  const fights = /\b(creature|vehicle|spacecraft)\b/i.test(typeLine);
  const layout = str(card.layout);
  const painted = (Array.isArray(card.color_identity) ? card.color_identity : []).filter((c): c is string => typeof c === 'string' && /^[WUBRG]$/.test(c)).join('');
  const identity = union(painted, '');
  // Its own colors where it states them; typed identity outweighs those of the card it began as.
  const typedOver = (raw.scryfallOverrides ?? {}) as Record<string, unknown>;
  const stated = typedOver.colors ?? (typedOver.color_identity ? undefined : (raw.scryfallCard as Record<string, unknown> | undefined)?.colors);
  const printed = Array.isArray(stated) ? union(stated.join(''), '') : undefined;
  const token = layout === 'token' || /\btoken\b/i.test(typeLine);
  // Spaces at a token's end are part of its name (spaces.ts).
  const name = token ? called.trimStart() : called.trim();
  return {
    painted,
    group: str(raw.groupId),
    check: guessed || !parsed || layout === 'transform',
    fields: {
      name,
      manaCost: parsed ? formatCost(parsed) : cost,
      typeLine,
      text,
      flavorText: unmarked(str(card.flavor_text)).trim(),
      power: fights ? str(card.power) : '',
      toughness: fights ? str(card.toughness) : '',
      loyalty: /\b(planeswalker|battle)\b/i.test(typeLine) ? str(card.loyalty) || str(card.defense) : '',
      rarity: str(card.rarity),
      number: '',
      token,
      colors: cost === '' && !isLand(typeLine) ? printed ?? identity : '',
      identity,
      layout: LAYOUTS.includes(layout) ? layout : 'normal',
      side: 'front',
    },
  };
}

export function readAnvil(manifest: string): AnvilExport {
  const state = (JSON.parse(manifest) as { stores?: Record<string, { state?: { cards?: object; groups?: ({ id: string; name: string } | null)[] } }> }).stores?.['render-storage']?.state;
  if (!state?.cards) throw new Error('There are no cards in this Card Anvil export.');
  // A place whose card was deleted may hold null.
  const cards = Object.values(state.cards).flatMap((raw: unknown) => (typeof raw === 'object' && raw !== null ? toCard(raw as Record<string, unknown>) ?? [] : []));
  nameTokens(cards);
  return { groups: (state.groups ?? []).flatMap((g) => (g ? [{ id: g.id, name: g.name }] : [])), cards };
}

const key = (name: string): string => name.trimStart().toLowerCase();

/** `name` and which of that name it is: six tokens of one name stay six. */
export function nthNames(names: readonly string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((name) => {
    const nth = seen.get(key(name)) ?? 0;
    seen.set(key(name), nth + 1);
    return `${key(name)}\x01${nth}`;
  });
}

const isLand = (typeLine: string): boolean => /\bland\b/i.test(typeLine);
const union = (a: string, b: string): string => ['W', 'U', 'B', 'R', 'G'].filter((c) => a.includes(c) || b.includes(c)).join('');
const said = (text: string): string => (text.toLowerCase().match(/[\p{L}\p{N}{}+/]+/gu) ?? []).join(' ');
const kinds = (typeLine: string): string => said(typeLine).split(' ').filter((w) => w !== 'legendary').sort().join(' ');

/**
 * Which card of the set each of `cards` already is, or -1. A token may go by another name in the set
 * ("White Soldier"), so it is known first by what it is: type, size, text and colour.
 */
export function matchHeld(doc: SetDoc, cards: readonly AnvilCard[], code: string): number[] {
  const blocks = cardBlocks(doc.xml);
  const held = blocks.map((b) => readFields(b.xml, code));
  const taken = new Set<number>();
  const found: number[] = cards.map(() => -1);
  const claim = (i: number, at: number): void => {
    if (at < 0) return;
    found[i] = at;
    taken.add(at);
  };
  const free = (i: number, test: (mine: CardFields) => boolean): number => (found[i]! >= 0 ? -1 : held.findIndex((mine, at) => !taken.has(at) && test(mine)));
  const alike = (card: CardFields) => (mine: CardFields): boolean => mine.token && kinds(mine.typeLine) === kinds(card.typeLine)
    && mine.power === card.power && mine.toughness === card.toughness && said(mine.text) === said(card.text) && (mine.identity === '' || mine.identity === card.identity);
  // Its own name first: tokens of one name differ only in the spaces after it.
  const named = (card: CardFields) => (mine: CardFields): boolean => mine.token && key(mine.name) === key(card.name) && kinds(mine.typeLine) === kinds(card.typeLine);
  for (const closer of [(card: CardFields) => (mine: CardFields): boolean => mine.identity === card.identity && alike(card)(mine), alike, () => (): boolean => true]) {
    cards.forEach(({ fields }, i) => {
      if (fields.token) claim(i, free(i, (mine) => named(fields)(mine) && closer(fields)(mine)));
    });
  }
  // The same colour before no colour, so that a blank one is not taken by the wrong token.
  cards.forEach(({ fields }, i) => {
    if (fields.token) claim(i, free(i, (mine) => mine.identity === fields.identity && alike(fields)(mine)));
  });
  cards.forEach(({ fields }, i) => {
    if (fields.token) claim(i, free(i, alike(fields)));
  });
  const names = nthNames(blocks.map((b) => b.name));
  const wanted = nthNames(cards.map((c) => c.fields.name));
  cards.forEach((_, i) => {
    const at = names.indexOf(wanted[i]!);
    if (found[i]! < 0 && !taken.has(at)) claim(i, at);
  });
  return found;
}

/**
 * Puts the cards in the set: one the set already has is rewritten where it is, keeping its number and
 * whatever the workshop does not show; the rest go at the end, numbered on from the highest.
 * `all` is the whole export: a card of it the set has without a colour is given its colour.
 */
export function addFromAnvil(doc: SetDoc, cards: readonly AnvilCard[], code: string, all: readonly AnvilCard[] = cards): SetDoc {
  const numbers = cardBlocks(doc.xml).map((b) => readFields(b.xml, code).number).filter((n) => /^\d+$/.test(n));
  let highest = Math.max(0, ...numbers.map(Number));
  const width = Math.max(0, ...numbers.filter((n) => n.startsWith('0')).map((n) => n.length));
  const eol = doc.xml.includes('\r\n') ? '\r\n' : '\n';
  const legal = /<format-commander>/.test(doc.xml);
  const everything = [...new Set([...all, ...cards])];
  const at = matchHeld(doc, everything, code);
  let next = doc;
  const rewrite = (index: number, change: (was: CardFields) => CardFields): void => {
    const block = cardBlocks(next.xml)[index]!.xml;
    const written = writeFields(block, change(readFields(block, code)), code);
    if (written !== block) next = editCard(next, index, written);
  };
  /** The colour a card with no cost to take one from should have. */
  const painted = (fields: CardFields): string => (fields.manaCost === '' && !isLand(fields.typeLine) ? fields.colors : '');
  everything.forEach((card, i) => {
    const { fields } = card;
    const here = at[i]!;
    const chosen = cards.includes(card);
    if (here >= 0) {
      if (chosen) rewrite(here, (was) => ({ ...fields, name: was.name, number: was.number, rarity: fields.rarity || was.rarity, side: was.side, colors: was.colors || painted(fields), identity: was.identity }));
      if (fields.identity !== '') rewrite(here, (was) => (was.identity === '' ? { ...was, colors: was.colors || painted(fields), identity: fields.identity } : was));
      return;
    }
    if (!chosen) return;
    highest += 1;
    const empty = [
      '<card>', '      <name></name>', '      <prop>', '        <layout>normal</layout>', '        <side>front</side>',
      ...(legal ? ['        <format-commander>legal</format-commander>'] : []),
      '      </prop>', `      <set>${code.replaceAll('&', '&amp;').replaceAll('<', '&lt;')}</set>`, '    </card>',
    ].join(eol);
    let block = writeFields(empty, { ...fields, number: String(highest).padStart(width, '0'), colors: painted(fields), identity: '' }, code);
    const written = readFields(block, code);
    block = writeFields(block, { ...written, identity: union(written.identity, fields.identity) }, code);
    const problem = checkBlock(block);
    if (problem !== null) throw new Error(`A card could not be added. ${problem}`);
    next = addCard(next, block);
  });
  return next;
}

const COLOR_WORDS: Record<string, string> = { W: 'White', U: 'Blue', B: 'Black', R: 'Red', G: 'Green' };
const KEYWORDS = /^(?:(?:flying|haste|menace|vigilance|trample|lifelink|deathtouch|reach|defender|first strike|double strike|hexproof|indestructible|prowess)(?:, |$))+/i;

/** The game knows a card by its name, so tokens that share one are told apart in it. */
function nameTokens(cards: AnvilCard[]): void {
  const shared = (): AnvilCard[] => {
    const count = new Map<string, number>();
    for (const c of cards) count.set(key(c.fields.name), (count.get(key(c.fields.name)) ?? 0) + 1);
    return cards.filter((c) => c.fields.token && count.get(key(c.fields.name))! > 1);
  };
  const rename = (which: AnvilCard[], to: (c: AnvilCard, n: number) => string): void => {
    for (const [n, c] of which.entries()) {
      c.fields = { ...c.fields, name: to(c, n) };
      c.check = true;
    }
  };
  const first = shared();
  const plain = new Map(first.map((c) => [c, c.fields.name]));
  rename(first, (c) => {
    const colors = [...c.painted].map((x) => COLOR_WORDS[x]).join(' and ');
    const keyword = KEYWORDS.exec(c.fields.text.split('\n')[0]!)?.[0].split(', ')[0] ?? '';
    return [keyword, colors, c.fields.name].filter(Boolean).join(' ');
  });
  // Still alike: the size goes before the plain name, then a count.
  rename(shared(), (c) => c.fields.name.replace(plain.get(c)!, `${c.fields.power}${c.fields.toughness} ${plain.get(c)!}`));
  const taken = new Set(cards.map((c) => key(c.fields.name)));
  const last = new Map<string, number>();
  rename(shared(), (c) => {
    let n = last.get(key(c.fields.name)) ?? 0;
    do n += 1;
    while (taken.has(key(`${c.fields.name} ${n}`)));
    last.set(key(c.fields.name), n);
    taken.add(key(`${c.fields.name} ${n}`));
    return `${c.fields.name} ${n}`;
  });
}

/** Cards copied out of Card Anvil as JSON: one, a list, or one after another. */
export function readPasted(pasted: string): AnvilCard[] {
  const trimmed = pasted.trim().replace(/,$/, '');
  const parse = (text: string): unknown => {
    try {
      return JSON.parse(text);
    } catch {
      return undefined;
    }
  };
  // An object that ends straight before the next one's first key: never so inside a string.
  const found = parse(trimmed) ?? parse(`[${trimmed.replace(/\}\s*,?\s*\{\s*"/g, '},{"')}]`);
  const list = (Array.isArray(found) ? found : [found]) as unknown[];
  if (list.length === 0 || !list.every((c) => typeof c === 'object' && c !== null)) throw new Error('This is not card JSON.');
  const cards = list.map((c) => toCard({ scryfallOverrides: c }));
  if (cards.some((c) => c === null)) throw new Error('A card here has no name.');
  const read = cards as AnvilCard[];
  nameTokens(read);
  return read;
}
