// Rules-mode card data: checking what a client sends, reading it with the engine's text compiler,
// and the compile report its owner sees. The card text lives only in memory, in the room's
// RulesRoom, for the room's lifetime: nothing here writes it anywhere or logs it.
import type { Card, CardRef, Reading, RulesCard, RulesCardReport } from '@proxytable/shared';
import { RULES_LIMITS } from '@proxytable/shared';
import {
  applyCharOverrides,
  compileCard,
  twoParts,
  defKey,
  explainAbility,
  isAutomatic,
  learnKeywords,
  learnNames,
  makeDef,
  type AbilityIR,
  type CardDef,
  type DefKey,
  type KeywordBook,
  type OverrideFile,
  type WireCard,
} from '@proxytable/rules';
import * as v from '../../validate.js';

const MAX_NAME = 200;
const MAX_SHORT = 200;
const MAX_RELATED = 30;
const COLOR_LETTERS = new Set(['W', 'U', 'B', 'R', 'G']);

/** Control characters become spaces; newlines stay (rules text is read line by line). */
const cleanMultiline = (s: string): string => s.replace(/\r\n?/g, '\n').replace(/[\x00-\x09\x0b-\x1f\x7f]/g, ' ');
const cleanLine = (s: string): string => s.replace(/[\x00-\x1f\x7f]/g, ' ');

function name(x: unknown): string | null {
  if (typeof x !== 'string') return null;
  const s = cleanLine(x);
  return s.trim() !== '' && s.length <= MAX_NAME ? s : null;
}

function short(x: unknown, fallback: string | null, max = MAX_SHORT): string | null {
  if (x === undefined && fallback !== null) return fallback;
  return typeof x === 'string' && x.length <= max ? cleanLine(x) : null;
}

function colors(x: unknown): string[] | null {
  if (x === undefined) return [];
  if (!Array.isArray(x) || x.length > 10) return null;
  const out: string[] = [];
  for (const c of x) {
    if (typeof c !== 'string' || c.length > 2) return null;
    const up = c.toUpperCase();
    if (COLOR_LETTERS.has(up) && !out.includes(up)) out.push(up);
  }
  return out;
}

/**
 * One card entry from a client, or null when it is malformed. Only the known fields are copied,
 * so nothing else (a picture, say) can ride along. Fields with an obvious default may be left out.
 */
export function rulesCard(x: unknown): RulesCard | null {
  if (!v.isObject(x)) return null;
  const n = name(x.name);
  const text = x.text === undefined ? '' : typeof x.text === 'string' && x.text.length <= RULES_LIMITS.maxCardText ? cleanMultiline(x.text) : null;
  const typeLine = short(x.typeLine, null);
  const mainType = short(x.mainType, '');
  const manaCost = short(x.manaCost, '', 100);
  const cs = colors(x.colors);
  const identity = colors(x.colorIdentity);
  const layout = short(x.layout, 'normal', 40);
  const side = x.side === undefined ? 'front' : x.side === 'front' || x.side === 'back' ? x.side : null;
  const isToken = x.isToken === undefined ? false : typeof x.isToken === 'boolean' ? x.isToken : null;
  const related = x.related === undefined ? [] : Array.isArray(x.related) && x.related.length <= MAX_RELATED ? x.related.map(name) : null;
  const pt = x.pt === undefined ? undefined : short(x.pt, null, 20);
  const loyalty = x.loyalty === undefined ? undefined : short(x.loyalty, null, 20);
  const transform = x.transform === undefined ? undefined : name(x.transform);
  const named = x.named === undefined ? [] : Array.isArray(x.named) && x.named.length <= MAX_RELATED ? x.named.map(name) : null;
  if (n === null || text === null || typeLine === null || mainType === null || manaCost === null || cs === null || identity === null) return null;
  if (layout === null || side === null || isToken === null || related === null || related.some((r) => r === null)) return null;
  if (pt === null || loyalty === null || transform === null || named === null || named.some((r) => r === null)) return null;
  const card: RulesCard = { name: n, text, typeLine, mainType, manaCost, colors: cs, colorIdentity: identity, layout, side, isToken, related: related as string[] };
  if (pt !== undefined) card.pt = pt;
  if (loyalty !== undefined) card.loyalty = loyalty;
  if (transform !== undefined) card.transform = transform;
  if (named.length > 0) card.named = named as string[];
  return card;
}

/** How a seat's cards are told apart: by name, as the engine's DefKey does (case and spacing aside). */
export function nameKey(cardName: string): string {
  return cardName.trim().toLowerCase().replace(/\s+/g, ' ');
}

/** The JSON size of a seat's card data, for RULES_LIMITS.maxCardBytesPerSeat. */
export function cardBytes(cards: Iterable<RulesCard>): number {
  let n = 0;
  for (const c of cards) n += JSON.stringify(c).length;
  return n;
}

function asCard(w: RulesCard): Card {
  const card: Card = {
    name: w.name, text: w.text, typeLine: w.typeLine, mainType: w.mainType, manaCost: w.manaCost, cmc: 0,
    colors: w.colors, colorIdentity: w.colorIdentity, layout: w.layout, side: w.side, isToken: w.isToken,
    related: w.related.map((r) => ({ name: r })), printings: [],
  };
  if (w.pt !== undefined) card.pt = w.pt;
  if (w.loyalty !== undefined) card.loyalty = w.loyalty;
  return card;
}

function asWire(card: Card, w: RulesCard): WireCard {
  const wire: WireCard = {
    name: card.name, text: card.text, typeLine: card.typeLine, mainType: card.mainType, manaCost: card.manaCost,
    colors: card.colors, colorIdentity: card.colorIdentity, layout: card.layout, side: card.side, isToken: card.isToken,
    related: [...w.related],
  };
  if (card.pt !== undefined) wire.pt = card.pt;
  if (card.loyalty !== undefined) wire.loyalty = card.loyalty;
  if (w.transform !== undefined) wire.transform = w.transform;
  return wire;
}

/** A seat's cards as the engine reads them: one CardDef per card (a back face joins its front). */
export interface SeatRead {
  defs: Map<DefKey, CardDef>;
}

/**
 * Reads every card a seat sent (docs/RULES-ENGINE.md section 3): invented keywords are learned
 * from all of them first, the room's override file applies, and each card is compiled and made a
 * CardDef keyed by its owner, so two players' cards of the same name stay apart.
 */
export function readSeat(seat: number, cards: ReadonlyMap<string, RulesCard>, overrides: OverrideFile | null): SeatRead {
  const all = [...cards.values()];
  const backs = new Set(all.flatMap((c) => (c.transform !== undefined ? [nameKey(c.transform)] : [])));
  const asRead = (w: RulesCard): Card => applyCharOverrides(asCard(w), overrides);
  const base: KeywordBook = {};
  for (const [k, val] of Object.entries(overrides?.keywords ?? {})) base[k.trim().toLowerCase()] = val;
  const book = learnKeywords(all.map(asCard), base);
  const names = [...new Set([...learnNames(all.map(asCard)), ...all.flatMap((c) => c.named ?? [])])].sort();
  const defs = new Map<DefKey, CardDef>();
  for (const listed of all) {
    // A back face joins its front's def. A deck may still list it as a card of its own (players
    // print both faces as proxies): it gets a def of its own too, read as a one-faced card.
    const isBack = listed.side === 'back' && backs.has(nameKey(listed.name));
    const w: RulesCard = isBack ? { ...listed, side: 'front', layout: 'normal' } : listed;
    const backWire = !isBack && w.transform !== undefined ? cards.get(nameKey(w.transform)) : undefined;
    // An adventurer card or a prepared creature is one card with both halves' words (CR 715).
    const parts = backWire ? null : twoParts(asRead(w));
    const front = parts ? parts.front : asRead(w);
    const back = parts ? parts.back : backWire ? asRead(backWire) : undefined;
    const otherWire = parts ? asWire(parts.back, { ...w, side: 'back' }) : backWire && back ? asWire(back, backWire) : undefined;
    const compiled = compileCard(front, overrides, { owner: seat, keywords: book, names, ...(back ? { back } : {}) });
    const def = makeDef({
      owner: seat,
      card: asWire(front, w),
      ...(otherWire ? { back: otherWire, extraBack: compiled.faces[1]?.abilities ?? [] } : {}),
      extra: compiled.faces[0]?.abilities ?? [],
    });
    def.compiled = compiled;
    defs.set(def.key, def);
  }
  return { defs };
}

function readingOf(abilities: readonly AbilityIR[]): Reading {
  if (abilities.every((a) => a.conf === 'understood')) return 'full';
  if (abilities.every((a) => a.conf === 'none')) return 'none';
  return 'partly';
}

function explained(a: AbilityIR): string | null {
  if (a.conf === 'none') return null;
  try {
    return explainAbility(a);
  } catch {
    return null;
  }
}

export function cardReport(def: CardDef): RulesCardReport {
  const abilities = def.faces.flatMap((f) => f.abilities);
  return {
    name: def.name,
    reading: readingOf(abilities),
    automatic: abilities.every(isAutomatic),
    token: def.isToken,
    abilities: abilities.map((a) => ({ text: a.span.text, conf: a.conf, reads: explained(a) })),
    notes: [...(def.compiled?.notes ?? [])],
    warnings: [...def.warnings],
  };
}

/** The report on a deck: its distinct cards (commanders first), then the tokens they make. */
export function deckReport(seat: number, read: SeatRead, deck: { cards: CardRef[]; commanders: CardRef[] }): RulesCardReport[] {
  const keys: DefKey[] = [];
  for (const r of [...deck.commanders, ...deck.cards]) {
    const key = defKey(seat, r.name);
    if (!keys.includes(key) && read.defs.has(key)) keys.push(key);
  }
  const cards = keys.map((k) => read.defs.get(k)!);
  const tokens: DefKey[] = [];
  for (const def of cards) for (const k of def.related) if (!keys.includes(k) && !tokens.includes(k) && read.defs.has(k)) tokens.push(k);
  return [...cards, ...tokens.map((k) => read.defs.get(k)!)].map(cardReport);
}
