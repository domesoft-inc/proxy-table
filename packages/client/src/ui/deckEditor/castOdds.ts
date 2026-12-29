// The chance of having both the lands and the colors to cast a card in time, found by dealing the
// deck many times. Lands only: mana rocks and creatures are not counted. Pure, and seeded, so a deck
// always shows the same numbers.
import { isLand, parseManaCost, parseManaSource, type Color, type CostSymbol } from '@proxytable/shared';
import { TURNS, type ReportRow } from './deckReport.js';

const DEALS = 4000;
const LETTERS = ['W', 'U', 'B', 'R', 'G', 'C'];
const bit = (letter: string): number => 1 << LETTERS.indexOf(letter);

export interface CastOdds {
  /** For turns 1..TURNS on the play. */
  commanders: { name: string; chances: number[] }[];
  /** Nonland cards, least likely first: the chance, holding the card, of casting it on its turn. */
  hardest: { name: string; turn: number; chance: number; copies: number }[];
}

/** What a cost asks of lands: how many, and which colors each colored symbol may be paid with. */
interface Need {
  lands: number;
  pips: number[];
}

export function needOf(raw: string): Need | null {
  // A split or two-faced card is judged by its first half.
  const cost = (raw.split(' // ')[0] ?? '').trim();
  const symbols: CostSymbol[] | null = cost === '' ? null : parseManaCost(cost);
  if (!symbols) return null;
  const need: Need = { lands: 0, pips: [] };
  for (const s of symbols) {
    if (s.kind === 'generic') need.lands += s.n;
    else if (s.kind === 'snow') need.lands += 1;
    else if (s.kind === 'color' || s.kind === 'colorless') need.pips.push(bit(s.kind === 'color' ? s.c : 'C'));
    else if (s.kind === 'hybrid') {
      const generic = s.options.find((o): o is number => typeof o === 'number');
      if (generic !== undefined) need.lands += generic;
      else need.pips.push(s.options.reduce<number>((mask, o) => mask | bit(String(o)), 0));
    }
    // X is taken as 0, and a Phyrexian symbol as paid with life.
  }
  need.lands += need.pips.length;
  return need;
}

/** Whether each colored symbol can have a land of its own (augmenting paths). */
function colorsPaid(pips: readonly number[], lands: readonly number[]): boolean {
  const taken: number[] = [];
  const place = (pip: number, tried: Set<number>): boolean => {
    for (let i = 0; i < lands.length; i++) {
      if (((lands[i] as number) & (pips[pip] as number)) === 0 || tried.has(i)) continue;
      tried.add(i);
      if (taken[i] === undefined || place(taken[i] as number, tried)) {
        taken[i] = pip;
        return true;
      }
    }
    return false;
  };
  return pips.every((_, pip) => place(pip, new Set()));
}

/** mulberry32: a small seeded generator. */
export function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A card's mana value: as its file says, or counted from its cost where the file says nothing. */
export const manaValueOf = (card: { cmc: number; manaCost: string }): number => Math.max(0, Math.trunc(card.cmc) || needOf(card.manaCost)?.lands || 0);

export function buildCastOdds(rows: readonly ReportRow[], identity?: readonly Color[]): CastOdds {
  /** One entry per card that can be drawn: its name, and for a land the colors it makes. */
  const library: { name: string; land: number | null }[] = [];
  const spells = new Map<string, { need: Need; turn: number; copies: number; hits: number }>();
  const commanders: { name: string; need: Need; hits: number[] }[] = [];
  for (const { card, count, commander } of rows) {
    const land = isLand(card);
    const need = land ? null : needOf(card.manaCost);
    if (commander) {
      if (need) commanders.push({ name: card.name, need, hits: Array.from({ length: TURNS }, () => 0) });
      continue;
    }
    let makes: number | null = null;
    if (land) {
      const source = parseManaSource(card, identity);
      makes = source.kind === 'known' ? source.choices.flat().reduce((mask, m) => mask | bit(m), 0) : 0;
    }
    for (let i = 0; i < count; i++) library.push({ name: card.name, land: makes });
    if (need && count > 0) {
      const listed = spells.get(card.name);
      if (listed) listed.copies += count;
      else spells.set(card.name, { need, turn: Math.max(1, need.lands), copies: count, hits: 0 });
    }
  }

  const random = seeded(1);
  /** The lands among the first `n` cards, not counting one copy of `held`. */
  const landsSeen = (n: number, held?: string): number[] => {
    const lands: number[] = [];
    let skip = held;
    for (let i = 0, seen = 0; i < library.length && seen < n; i++) {
      const c = library[i]!;
      if (c.name === skip) {
        skip = undefined;
        continue;
      }
      seen++;
      if (c.land !== null) lands.push(c.land);
    }
    return lands;
  };
  const castable = (need: Need, turn: number, lands: readonly number[]): boolean => need.lands <= turn && need.lands <= lands.length && colorsPaid(need.pips, lands);

  for (let deal = 0; deal < DEALS; deal++) {
    for (let i = library.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [library[i], library[j]] = [library[j]!, library[i]!];
    }
    for (const c of commanders) for (let turn = 1; turn <= TURNS; turn++) if (castable(c.need, turn, landsSeen(7 + turn - 1))) c.hits[turn - 1]!++;
    // Holding the card: it is one of the cards seen, so one fewer of the others.
    for (const [name, s] of spells) if (castable(s.need, s.turn, landsSeen(7 + s.turn - 2, name))) s.hits++;
  }

  return {
    commanders: commanders.map((c) => ({ name: c.name, chances: c.hits.map((n) => n / DEALS) })),
    hardest: [...spells]
      .map(([name, s]) => ({ name, turn: s.turn, chance: s.hits / DEALS, copies: s.copies }))
      .sort((a, b) => a.chance - b.chance || a.name.localeCompare(b.name, 'en')),
  };
}
