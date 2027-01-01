// How the rules engine reads a card or a whole deck, worked out in the browser the way a rules room
// works it out on the server (packages/server/src/game/rules/cards.ts): the same compiler, the same
// three verdicts, the same Commander deck check. Nothing here is sent anywhere.
import type { Card, CardRef, RulesCard, RulesCardReport } from '@proxytable/shared';
import { cardIsAutomatic, checkDeck, compileCard, defKey, explainAbility, learnKeywords, learnNames, makeDef, makeLibrary, type AbilityIR, type CardDef, type DefKey, type WireCard } from '@proxytable/rules';
import { deckCardData, type CardSource } from '../../net/rulesCards.js';

const OWNER = 0;
const nameKey = (name: string): string => name.trim().toLowerCase().replace(/\s+/g, ' ');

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

function asWire(w: RulesCard): WireCard {
  const wire: WireCard = {
    name: w.name, text: w.text, typeLine: w.typeLine, mainType: w.mainType, manaCost: w.manaCost,
    colors: w.colors, colorIdentity: w.colorIdentity, layout: w.layout, side: w.side, isToken: w.isToken, related: [...w.related],
  };
  if (w.pt !== undefined) wire.pt = w.pt;
  if (w.loyalty !== undefined) wire.loyalty = w.loyalty;
  if (w.transform !== undefined) wire.transform = w.transform;
  return wire;
}

function readCards(list: readonly RulesCard[]): Map<DefKey, CardDef> {
  const cards = new Map(list.map((c) => [nameKey(c.name), c]));
  const backs = new Set(list.flatMap((c) => (c.transform !== undefined ? [nameKey(c.transform)] : [])));
  const book = learnKeywords(list.map(asCard), {});
  const names = [...new Set([...learnNames(list.map(asCard)), ...list.flatMap((c) => c.named ?? [])])].sort();
  const defs = new Map<DefKey, CardDef>();
  for (const listed of list) {
    const isBack = listed.side === 'back' && backs.has(nameKey(listed.name));
    const w: RulesCard = isBack ? { ...listed, side: 'front', layout: 'normal' } : listed;
    const backWire = !isBack && w.transform !== undefined ? cards.get(nameKey(w.transform)) : undefined;
    const back = backWire ? asCard(backWire) : undefined;
    const compiled = compileCard(asCard(w), null, { owner: OWNER, keywords: book, names, ...(back ? { back } : {}) });
    const def = makeDef({
      owner: OWNER,
      card: asWire(w),
      ...(backWire ? { back: asWire(backWire) } : {}),
      // The other face, or the second part of a card written in two.
      ...(compiled.faces[1] ? { extraBack: compiled.faces[1].abilities } : {}),
      extra: compiled.faces[0]?.abilities ?? [],
    });
    def.compiled = compiled;
    defs.set(def.key, def);
  }
  return defs;
}

function explained(a: AbilityIR): string | null {
  if (a.conf === 'none') return null;
  try {
    return explainAbility(a);
  } catch {
    return null;
  }
}

function report(def: CardDef): RulesCardReport {
  const abilities = def.faces.flatMap((f) => f.abilities);
  return {
    name: def.name,
    reading: abilities.every((a) => a.conf === 'understood') ? 'full' : abilities.every((a) => a.conf === 'none') ? 'none' : 'partly',
    automatic: cardIsAutomatic(def),
    token: def.isToken,
    abilities: abilities.map((a) => ({ text: a.span.text, conf: a.conf, reads: explained(a) })),
    notes: [...(def.compiled?.notes ?? [])],
    warnings: [...def.warnings],
  };
}

/** The three verdicts, as the waiting room words them. */
export type ReadGroup = 'auto' | 'part' | 'hand';
export const READ_WORDS: Record<ReadGroup, string> = { auto: 'done for you', part: 'partly by hand', hand: 'by hand' };
export const READ_TITLE: Record<ReadGroup, string> = {
  auto: 'The game does this card for you',
  part: 'The game reads this card, but you do part by hand',
  hand: 'You do this card by hand',
};

export function readGroup(card: RulesCardReport): ReadGroup {
  if (card.reading === 'none') return 'hand';
  return card.automatic === true ? 'auto' : 'part';
}

export interface DeckReading {
  /** One report per distinct card of the deck (commanders first), tokens left out. */
  cards: RulesCardReport[];
  counts: Record<ReadGroup, number>;
  /** The Commander deck check, in plain words; empty when nothing is wrong. Advice only. */
  warnings: string[];
  /** Deck cards that can bring in a card from outside the game (a "wish", learn). */
  outside: string[];
  /** Deck cards the card database does not have. */
  missing: string[];
}

export interface DeckToRead {
  commanders: readonly CardRef[];
  /** The main deck without the commanders, one entry per copy. */
  cards: readonly CardRef[];
}

/** Whether some instruction of the card, as the engine reads it, brings in a card from outside the game. */
const bringsIn = (def: CardDef): boolean => JSON.stringify(def.faces.map((f) => f.abilities)).includes('"op":"outside"');

export class RulesReader {
  private readonly single = new Map<string, RulesCardReport | null>();
  private deckKey = '';
  private deckDefs: Map<DefKey, CardDef> = new Map();
  private deckMissing: string[] = [];

  constructor(private readonly index: CardSource) {}

  /** How the engine reads one card, or null when it cannot be read at all (not in the database). */
  card(ref: CardRef): RulesCardReport | null {
    const key = nameKey(ref.name);
    const known = this.single.get(key);
    if (known !== undefined) return known;
    let result: RulesCardReport | null = null;
    try {
      const data = deckCardData({ cards: [ref], commanders: [] }, this.index);
      if (data.missing.length === 0) {
        const def = readCards(data.cards).get(defKey(OWNER, ref.name));
        result = def ? report(def) : null;
      }
    } catch {
      result = null;
    }
    if (this.single.size > 500) this.single.clear();
    this.single.set(key, result);
    return result;
  }

  /** The whole deck: every card's reading and the Commander deck check. The cards are read again only when the list of names changes. */
  deck(deck: DeckToRead): DeckReading {
    const names = [...new Set([...deck.commanders, ...deck.cards].map((r) => r.name))];
    const key = names.join('\x01');
    if (key !== this.deckKey) {
      const distinct = (refs: readonly CardRef[]): CardRef[] => refs.filter((r, i) => refs.findIndex((o) => o.name === r.name) === i);
      const data = deckCardData({ cards: distinct(deck.cards), commanders: distinct(deck.commanders) }, this.index);
      this.deckDefs = readCards(data.cards);
      this.deckMissing = data.missing;
      this.deckKey = key;
    }
    const defs = this.deckDefs;
    const cards = names.flatMap((name) => {
      const def = defs.get(defKey(OWNER, name));
      return def && !this.deckMissing.includes(name) ? [report(def)] : [];
    });
    const counts: Record<ReadGroup, number> = { auto: 0, part: 0, hand: 0 };
    for (const card of cards) counts[readGroup(card)] += 1;
    const has = (r: CardRef): boolean => defs.has(defKey(OWNER, r.name));
    const warnings = checkDeck(makeLibrary([...defs.values()]), {
      commanders: deck.commanders.filter(has).map((r) => defKey(OWNER, r.name)),
      cards: deck.cards.filter(has).map((r) => defKey(OWNER, r.name)),
    });
    const outside = cards.map((c) => c.name).filter((name) => bringsIn(defs.get(defKey(OWNER, name))!));
    return { cards, counts, warnings, outside, missing: [...this.deckMissing] };
  }
}
