// The deck dealt and played out many times, by itself: a land a turn, then mana rocks and mana
// creatures, then the biggest creatures the mana left over pays for. Colors, other spells and
// opponents are not played. Pure and seeded, so a deck always shows the same numbers.
import { isLand, parseManaSource, type Color } from '@proxytable/shared';
import type { IndexCard } from '../../data/cardIndex.js';
import { seeded } from '../../set/worlds/scene.js';
import { manaValueOf } from './castOdds.js';
import { frontType, shuffle, work } from './deckReport.js';
import { TURNS, type Group, type ReportRow } from './deckReport.js';

const DEALS = 3000;

export function tappedKind(card: Pick<IndexCard, 'text'>): 'always' | 'sometimes' | null {
  const text = card.text.toLowerCase();
  const found = /[^.\n]*\benters(?: the battlefield)? tapped\b[^.\n]*/.exec(text);
  if (!found) return null;
  return /\bunless\b|\bif\b|\bmay\b/.test(found[0]) ? 'sometimes' : 'always';
}

export interface PlayOut {
  /** The deck's lands that enter tapped. */
  tapped: { always: Group; sometimes: Group };
  /** For turns 1..TURNS: the chance the land played that turn entered tapped, having no other. */
  slowed: number[];
  /** Average mana available each turn, from lands alone. */
  landMana: number[];
  /** The same with mana rocks and mana creatures. */
  mana: number[];
  /** Average creature power on the battlefield at the end of each turn. */
  power: number[];
}

interface Sim {
  /** For a land: whether it enters tapped. A sometimes-tapped land is taken as untapped. */
  land: { tapped: boolean; mana: number } | null;
  cost: number;
  /** Mana it makes once on the battlefield; 0 for a card that makes none. */
  makes: number;
  /** Mana it makes once, by being sacrificed, if it makes none otherwise. */
  once: number;
  creature: boolean;
  /** Entered tapped, or a creature: its mana starts next turn. */
  waits: boolean;
  power: number;
  commander: boolean;
}

export function playOut(rows: readonly ReportRow[], identity?: readonly Color[]): PlayOut {
  work.games += 1;
  const tapped = { always: new Map<string, number>(), sometimes: new Map<string, number>() };
  const library: Sim[] = [];
  const commanders: Sim[] = [];
  for (const { card, count, commander } of rows) {
    if (count < 1) continue;
    if (!card) {
      // Nothing is known about it: a card that takes a draw and is never played.
      const blank: Sim = { land: null, cost: Infinity, makes: 0, once: 0, creature: false, waits: false, power: 0, commander: false };
      if (!commander) for (let i = 0; i < count; i++) library.push(blank);
      continue;
    }
    const front = frontType(card.typeLine);
    const land = isLand(card);
    const spell = /\b(?:Instant|Sorcery)\b/.test(front);
    const most = (text: string): number => {
      const source = spell ? null : parseManaSource({ ...card, text }, identity);
      return source?.kind === 'known' ? Math.max(0, ...source.choices.map((c) => c.length)) : 0;
    };
    // An ability that sacrifices for its mana works once. A land is played for its mana either way.
    const made = most(land ? card.text : card.text.split('\n').filter((line) => !/^[^:]*\bsacrifice\b[^:]*:/i.test(line)).join('\n'));
    const once = !land && made === 0 && !/\bCreature\b/.test(front) ? most(card.text) : 0;
    const kind = land ? tappedKind(card) : null;
    if (kind) tapped[kind].set(card.name, (tapped[kind].get(card.name) ?? 0) + count);
    const power = Number((card.pt ?? '').split('/')[0]);
    const sim: Sim = {
      // A land whose mana cannot be read still counts as one.
      land: land ? { tapped: kind === 'always', mana: made || 1 } : null,
      cost: manaValueOf(card),
      makes: land ? 0 : made,
      once,
      creature: !land && /\bCreature\b/.test(front),
      waits: !land && (/\bCreature\b/.test(front) || tappedKind(card) === 'always'),
      power: Number.isFinite(power) ? Math.max(0, power) : 0,
      commander: commander === true,
    };
    for (let i = 0; i < count; i++) (commander ? commanders : library).push(sim);
  }

  const zero = (): number[] => Array.from({ length: TURNS }, () => 0);
  const slowed = zero();
  const landMana = zero();
  const mana = zero();
  const power = zero();
  const random = seeded(2);
  for (let deal = 0; deal < DEALS; deal++) {
    shuffle(library, random);
    const hand = [...library.slice(0, 7), ...commanders];
    let drawn = 7;
    let fromLands = 0;
    let fromOthers = 0;
    let board = 0;
    for (let turn = 0; turn < TURNS; turn++) {
      // Going first: no draw on the first turn.
      if (turn > 0 && drawn < library.length) hand.push(library[drawn++]!);
      let at = hand.findIndex((c) => c.land && !c.land.tapped);
      if (at < 0) {
        at = hand.findIndex((c) => c.land);
        if (at >= 0) slowed[turn]!++;
      }
      let now = 0;
      let later = 0;
      if (at >= 0) {
        const land = hand.splice(at, 1)[0]!.land!;
        if (land.tapped) later = land.mana;
        else now = land.mana;
      }
      landMana[turn]! += fromLands + now;
      fromLands += now;
      let free = fromLands + fromOthers;
      // Mana first, cheapest first. A rock works at once; a creature from the next turn.
      let waking = 0;
      let burst = 0;
      for (;;) {
        let pick = -1;
        hand.forEach((c, i) => {
          if (c.makes + c.once > 0 && !c.land && c.cost <= free && (pick < 0 || c.cost < hand[pick]!.cost)) pick = i;
        });
        if (pick < 0) break;
        const c = hand.splice(pick, 1)[0]!;
        free -= c.cost;
        if (c.once > 0) {
          free += c.once;
          burst += c.once;
          continue;
        }
        if (c.creature) board += c.power;
        if (c.waits) waking += c.makes;
        else {
          free += c.makes;
          fromOthers += c.makes;
        }
      }
      mana[turn]! += fromLands + fromOthers + burst;
      // Then the biggest creatures that fit, the commander among them.
      for (;;) {
        let pick = -1;
        hand.forEach((c, i) => {
          if (c.creature && c.makes === 0 && c.cost <= free && (pick < 0 || c.cost > hand[pick]!.cost)) pick = i;
        });
        if (pick < 0) break;
        const c = hand.splice(pick, 1)[0]!;
        free -= c.cost;
        board += c.power;
      }
      power[turn]! += board;
      fromOthers += waking;
      fromLands += later;
    }
  }
  const average = (totals: number[]): number[] => totals.map((t) => t / DEALS);
  return { tapped, slowed: average(slowed), landMana: average(landMana), mana: average(mana), power: average(power) };
}
