// Cards out of a Card Anvil export (manifest.json), written the way a set file writes them.
import { formatCost, parseCost } from './cost.js';
import { addCard, editCard, type SetDoc } from './doc.js';
import { readFields, writeFields, type CardFields } from './fields.js';
import { cardBlocks } from './setFile.js';

export interface AnvilCard {
  group: string;
  fields: CardFields;
  /** Something was tidied or cannot be carried over, so it is worth a look. */
  check: boolean;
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
  const name = (str(raw.nickname) || str(card.name) || str(raw.cardName)).trim();
  if (name === '') return null;
  const typed = str(card.type_line);
  const typeLine = tidyType(typed);
  const { text, guessed } = joinLines(str(card.oracle_text));
  const cost = str(card.mana_cost).replace(/\s+/g, '');
  const parsed = parseCost(cost);
  const fights = /\b(creature|vehicle|spacecraft)\b/i.test(typeLine);
  const layout = str(card.layout);
  return {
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
      token: layout === 'token' || /\btoken\b/i.test(typeLine),
      colors: '',
      layout: LAYOUTS.includes(layout) ? layout : 'normal',
      side: 'front',
    },
  };
}

export function readAnvil(manifest: string): AnvilExport {
  const state = (JSON.parse(manifest) as { stores?: Record<string, { state?: { cards?: object; groups?: { id: string; name: string }[] } }> }).stores?.['render-storage']?.state;
  if (!state?.cards) throw new Error('There are no cards in this Card Anvil export.');
  return {
    groups: (state.groups ?? []).map(({ id, name }) => ({ id, name })),
    cards: Object.values(state.cards).flatMap((raw) => toCard(raw as Record<string, unknown>) ?? []),
  };
}

const key = (name: string): string => name.trim().toLowerCase();

/** `name` and which of that name it is: six tokens of one name stay six. */
export function nthNames(names: readonly string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((name) => {
    const nth = seen.get(key(name)) ?? 0;
    seen.set(key(name), nth + 1);
    return `${key(name)}\x01${nth}`;
  });
}

/**
 * Puts the cards in the set: one the set already has is rewritten where it is, keeping its number and
 * whatever the workshop does not show; the rest go at the end, numbered on from the highest.
 */
export function addFromAnvil(doc: SetDoc, cards: readonly AnvilCard[], code: string): SetDoc {
  const held = nthNames(cardBlocks(doc.xml).map((b) => b.name));
  const numbers = cardBlocks(doc.xml).map((b) => readFields(b.xml, code).number).filter((n) => /^\d+$/.test(n));
  let highest = Math.max(0, ...numbers.map(Number));
  const width = Math.max(0, ...numbers.filter((n) => n.startsWith('0')).map((n) => n.length));
  const eol = doc.xml.includes('\r\n') ? '\r\n' : '\n';
  const legal = /<format-commander>/.test(doc.xml);
  const wanted = nthNames(cards.map((c) => c.fields.name));
  let next = doc;
  cards.forEach(({ fields }, i) => {
    const at = held.indexOf(wanted[i]!);
    if (at >= 0) {
      const block = cardBlocks(next.xml)[at]!.xml;
      const was = readFields(block, code);
      const block2 = writeFields(block, { ...fields, name: was.name, number: was.number, rarity: fields.rarity || was.rarity, side: was.side, colors: was.colors }, code);
      if (block2 !== block) next = editCard(next, at, block2);
      return;
    }
    highest += 1;
    const empty = [
      '<card>', '      <name></name>', '      <prop>', '        <layout>normal</layout>', '        <side>front</side>',
      ...(legal ? ['        <format-commander>legal</format-commander>'] : []),
      '      </prop>', `      <set>${code.replaceAll('&', '&amp;').replaceAll('<', '&lt;')}</set>`, '    </card>',
    ].join(eol);
    const blank = readFields(empty, code);
    next = addCard(next, writeFields(empty, { ...fields, number: String(highest).padStart(width, '0'), colors: blank.colors }, code));
  });
  return next;
}
