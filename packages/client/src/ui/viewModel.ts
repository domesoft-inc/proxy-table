// Small pure helpers that shape a PlayerView for display.
import { PHASES, type Card, type CardRef, type CardView, type Phase, type PlayerSummary, type PlayerView, type Zone } from '@proxytable/shared';
import type { CardIndex, IndexCard } from '../data/cardIndex.js';
import { normalizeCollectorNumber } from '../data/collectorNumber.js';
import { tokenArt } from '../data/tokenArt.js';
import type { Slot } from './uiTypes.js';

export type CardLookup = Pick<CardIndex, 'findCard'>;

/** Cards whose main type is Land. Lands are played, never cast, and sit in their own battlefield row. */
export function isLandCard(card: Pick<Card, 'mainType' | 'typeLine'>): boolean {
  if (card.mainType.trim() !== '') return card.mainType.trim().toLowerCase() === 'land';
  return /\bland\b/i.test(card.typeLine) && !/\b(creature|artifact|enchantment|planeswalker)\b/i.test(card.typeLine);
}

/** A card's index entry, or undefined when hidden (face-down for the viewer) or missing from this index. */
export function lookup(index: CardLookup, card: CardView): IndexCard | undefined {
  return card.ref === null ? undefined : index.findCard(card.ref);
}

/** Splits a battlefield into the lands row and the row for everything else, keeping order. */
export function groupBattlefield(cards: readonly CardView[], index: CardLookup): { lands: CardView[]; others: CardView[] } {
  const lands: CardView[] = [];
  const others: CardView[] = [];
  for (const card of cards) {
    const data = card.faceDown ? undefined : lookup(index, card);
    (data !== undefined && isLandCard(data) ? lands : others).push(card);
  }
  return { lands, others };
}

/** The battlefield lanes, front (towards the middle of the table) to back (nearest the player). */
export type Lane = 'creatures' | 'others' | 'lands';
export const LANES: readonly Lane[] = ['creatures', 'others', 'lands'];

/** What is known about battlefield cards beyond the card database (in a rules game, from the engine). */
export interface BattlefieldFacts {
  /** The lane, when something knows the card's types better than the database does. */
  lane?(card: CardView): Lane | undefined;
  /** The iid of the permanent this one is attached to, or null. */
  host?(card: CardView): string | null;
  /** State that has to match before two cards may share a pile (combat, damage, what can be clicked). */
  signature?(card: CardView): string;
}

/** One thing drawn in a lane: a card, a pile of identical cards, or a card with what is attached to it. */
export interface BattlefieldUnit {
  /** The same from render to render while the unit looks the same. */
  key: string;
  /** One card, or the members of a pile (the first is the one drawn). */
  cards: CardView[];
  /** Cards attached to the (single) card, tucked under it. */
  attachments: CardView[];
  /** The members of a pile the player fanned out, drawn side by side. */
  fanned: boolean;
}

/** Creatures in front, lands at the back, everything else between. A hidden card counts as a creature. */
export function laneOf(card: CardView, index: CardLookup): Lane {
  if (card.ref === null || card.faceDown) return 'creatures';
  const data = lookup(index, card);
  if (!data) return 'others';
  if (isLandCard(data)) return 'lands';
  return /\bcreature\b/i.test(`${data.mainType} ${data.typeLine}`) ? 'creatures' : 'others';
}

/**
 * The key two cards must share to be drawn as one pile, or null for a card that always stands
 * alone: hidden or face-down cards, commanders, and anything with a counter on it. A card the
 * player stacked `byHand` may have counters; its pile is then of cards with the very same ones.
 */
export function pileKey(card: CardView, signature = '', byHand = false, index?: CardLookup): string | null {
  if (card.ref === null || card.faceDown || card.commander) return null;
  const counters = Object.entries(card.counters).filter(([, n]) => n !== 0).sort(([a], [b]) => a.localeCompare(b));
  if (counters.length > 0 && !byHand) return null;
  // A token's art does not keep it apart, but two tokens that only share a name stay apart: the key is
  // what the printing says the token is. With no card data for it, the printing itself.
  const found = card.token && index ? lookup(index, card) : undefined;
  // Looked up by name only, the data is of some other printing and says nothing about this one.
  const ref = card.ref;
  const data = found && (ref.set === '' || !found.printings || found.printings.some((p) => p.set === ref.set && p.num === ref.num)) ? found : undefined;
  const what = data ? [card.ref.name, data.typeLine, data.pt, data.text, [...(data.colors ?? [])].sort().join('')].join('\x01') : refKey(card.ref);
  return [what, card.owner, card.tapped ? 'tapped' : 'untapped', card.token ? 'token' : 'card', card.transformed ? 'flipped' : '', signature, ...counters.map(([k, n]) => k + '=' + n)].join('\x02');
}

/**
 * For every card a player could stack by hand, the iids of those it would stack with, itself among
 * them: the same card with the same counters, tapped alike, with nothing attached either way. One
 * pass over the battlefield, however many cards are asked about.
 */
export function stackableCopies(cards: readonly CardView[], facts: BattlefieldFacts = {}, index?: CardLookup): Map<string, string[]> {
  const hosts = new Set(cards.map((c) => facts.host?.(c)).filter(Boolean));
  const byKey = new Map<string, string[]>();
  const byIid = new Map<string, string[]>();
  for (const c of cards) {
    const key = hosts.has(c.iid) || facts.host?.(c) ? null : pileKey(c, facts.signature?.(c) ?? '', true, index);
    if (key === null) continue;
    let group = byKey.get(key);
    if (!group) byKey.set(key, (group = []));
    group.push(c.iid);
    byIid.set(c.iid, group);
  }
  return byIid;
}

/** The iids of the cards a player could stack with this one by hand, itself among them. */
export function identicalCopies(card: CardView, cards: readonly CardView[], facts: BattlefieldFacts = {}, index?: CardLookup): string[] {
  return stackableCopies(cards, facts, index).get(card.iid) ?? [];
}

/**
 * Arranges one player's battlefield into lanes. Identical cards with no counters and nothing
 * attached share a pile, placed where its first member was; an attached card goes under its host.
 * A pile with a card in `fanned` (by iid) is kept together but drawn card by card. Not `grouped`:
 * every card stands alone. Cards in `stacked` were put together by the player, counters or not.
 */
export function arrangeBattlefield(
  cards: readonly CardView[],
  index: CardLookup,
  facts: BattlefieldFacts = {},
  fanned: ReadonlySet<string> = new Set(),
  grouped = true,
  stacked: ReadonlySet<string> = new Set(),
): Record<Lane, BattlefieldUnit[]> {
  const here = new Map(cards.map((c) => [c.iid, c]));
  /** The card at the bottom of an attachment chain; itself when it is attached to nothing here. */
  const rootOf = (card: CardView): CardView => {
    const seen = new Set<string>([card.iid]);
    let at = card;
    for (;;) {
      const hostId = facts.host?.(at) ?? null;
      const host = hostId === null ? undefined : here.get(hostId);
      if (!host) return at;
      // A loop has no bottom: the card stands alone rather than vanish.
      if (seen.has(host.iid)) return card;
      seen.add(host.iid);
      at = host;
    }
  };
  const attached = new Map<string, CardView[]>();
  const roots: CardView[] = [];
  for (const card of cards) {
    const root = rootOf(card);
    if (root === card) roots.push(card);
    else attached.set(root.iid, [...(attached.get(root.iid) ?? []), card]);
  }
  const lanes: Record<Lane, BattlefieldUnit[]> = { creatures: [], others: [], lands: [] };
  const piles = new Map<string, BattlefieldUnit>();
  for (const card of roots) {
    const lane = facts.lane?.(card) ?? laneOf(card, index);
    const attachments = attached.get(card.iid) ?? [];
    const byHand = stacked.has(card.iid);
    const key = attachments.length > 0 || (!grouped && !byHand) ? null : pileKey(card, facts.signature?.(card) ?? '', byHand, index);
    const pile = key === null ? undefined : piles.get(key);
    if (pile) {
      pile.cards.push(card);
      pile.fanned ||= fanned.has(card.iid);
      continue;
    }
    const unit: BattlefieldUnit = { key: key ?? `card:${card.iid}`, cards: [card], attachments, fanned: key !== null && fanned.has(card.iid) };
    if (key !== null) piles.set(key, unit);
    lanes[lane].push(unit);
  }
  return lanes;
}

/** How wide a unit is drawn, in card widths: a tapped card lies on its side, attachments peek out. */
export function unitSpan(unit: BattlefieldUnit): number {
  // A tapped card's slot is its long edge plus a little air on each side (styles.css, .card.tapped).
  const one = (card: CardView): number => (card.tapped ? 1.46 : 1);
  if (unit.fanned && unit.cards.length > 1) return unit.cards.reduce((sum, c) => sum + one(c), 0) + 0.4;
  return one(unit.cards[0]!) + unit.attachments.length * 0.24 + (unit.cards.length > 1 ? 0.08 : 0);
}

/** The most opponents the table draws: a table of six. */
export const MAX_OPPONENTS = 5;

/** Where one opponent's area goes in the grid above the viewer (1-based row and column, columns spanned). */
export interface SeatSpot {
  row: number;
  column: number;
  span: number;
}

export interface SeatArrangement {
  rows: number;
  columns: number;
  /** One spot per opponent, in turn order starting after the viewer. */
  spots: SeatSpot[];
}

/**
 * The opponents' places for a table of 2 to 6 players. Up to three opponents sit across the top.
 * Four or five take two rows, and turn order still runs clockwise: the next player is at the
 * viewer's left in the near row, the far row runs left to right, the last player is at the right.
 */
export function arrangeSeats(opponents: number): SeatArrangement {
  const spot = (row: number, column: number, span = 1): SeatSpot => ({ row, column, span });
  if (opponents <= 3) return { rows: 1, columns: Math.max(1, opponents), spots: Array.from({ length: Math.max(0, opponents) }, (_, i) => spot(1, i + 1)) };
  if (opponents === 4) return { rows: 2, columns: 2, spots: [spot(2, 1), spot(1, 1), spot(1, 2), spot(2, 2)] };
  if (opponents === 5) return { rows: 2, columns: 6, spots: [spot(2, 1, 3), spot(1, 1, 2), spot(1, 3, 2), spot(1, 5, 2), spot(2, 4, 3)] };
  // More than six players: three to a row, in order.
  return { rows: Math.ceil(opponents / 3), columns: 3, spots: Array.from({ length: opponents }, (_, i) => spot(Math.floor(i / 3) + 1, (i % 3) + 1)) };
}

/**
 * Out of the game by a free table's numbers: no life (CR 704.5a), ten poison (CR 704.5c) or 21 combat
 * damage from one commander (CR 903.10a). Only used to lay the board out; nothing is refused.
 */
export function looksDefeated(p: Pick<PlayerSummary, 'life' | 'counters'>): boolean {
  if (p.life <= 0 || (p.counters.poison ?? 0) >= 10) return true;
  return Object.entries(p.counters).some(([kind, n]) => kind.startsWith('cmdr:') && n >= 21);
}

/** The phase after this one in the same turn; null after End (pass the turn instead). */
export function nextPhase(phase: Phase): Phase | null {
  const i = PHASES.indexOf(phase);
  return i >= 0 && i < PHASES.length - 1 ? (PHASES[i + 1] ?? null) : null;
}

/** Phase names as shown on the turn bar. */
export const PHASE_LABEL: Readonly<Record<Phase, string>> = {
  Untap: 'Untap',
  Upkeep: 'Upkeep',
  Draw: 'Draw',
  Main1: 'Main 1',
  Combat: 'Combat',
  Main2: 'Main 2',
  End: 'End',
};

export function viewerOf(view: PlayerView): PlayerSummary | undefined {
  return view.players.find((p) => p.seat === view.seat);
}

/** Every other player, in seat order starting after the viewer (turn order around the table). */
export function opponentsOf(view: PlayerView): PlayerSummary[] {
  const others = view.players.filter((p) => p.seat !== view.seat).sort((a, b) => a.seat - b.seat);
  const after = others.filter((p) => p.seat > view.seat);
  const before = others.filter((p) => p.seat < view.seat);
  return [...after, ...before];
}

export function playerName(view: PlayerView, seat: number): string {
  return view.players.find((p) => p.seat === seat)?.name ?? `Seat ${seat + 1}`;
}

/** For each card name, the one card whose transform link points to it; null when several do. */
const pointersByIndex = new WeakMap<ReadonlyMap<string, Card>, Map<string, string | null>>();

function pointedFrom(name: string, byName: ReadonlyMap<string, Card>): string | null {
  let pointers = pointersByIndex.get(byName);
  if (!pointers) {
    pointers = new Map();
    for (const card of byName.values()) {
      for (const link of card.related) {
        if (link.attach === 'transform') pointers.set(link.name, pointers.has(link.name) && pointers.get(link.name) !== card.name ? null : card.name);
      }
    }
    pointersByIndex.set(byName, pointers);
  }
  return pointers.get(name) ?? null;
}

/**
 * The name of the other face of a transform or meld card: from its own `related` transform link,
 * or, where the data only links one way, from the card that points to it.
 */
export function flipTarget(card: Card, byName?: ReadonlyMap<string, Card>): string | null {
  const link = card.related.find((r) => r.attach === 'transform');
  if (link) return link.name;
  return byName ? pointedFrom(card.name, byName) : null;
}

/**
 * The ref used to show a card's other face. It keeps the front's printing when the other face has
 * it, so real transform cards get the back of the same printing; otherwise the name alone.
 */
export function flipRef(front: CardRef, other: Card | undefined, name: string): CardRef {
  const wanted = `${front.set.toLowerCase()}|${normalizeCollectorNumber(front.num)}`;
  const same = other?.printings.some((p) => `${p.set.toLowerCase()}|${normalizeCollectorNumber(p.num)}` === wanted);
  return same ? { name, set: front.set, num: front.num } : { name, set: '', num: '' };
}

/**
 * What `transform` should carry for one of the viewer's battlefield cards: the other face, or
 * null to go back. Undefined when the card has no other face.
 */
export function transformChoice(card: CardView, index: Pick<CardIndex, 'findCard' | 'byName'>): { ref: CardRef | null } | undefined {
  if (card.ref === null) return undefined;
  if (card.transformed) return { ref: null };
  const data = lookup(index, card);
  const other = data ? flipTarget(data, index.byName) : null;
  if (other === null) return undefined;
  const face = index.findCard({ name: other, set: card.ref.set, num: card.ref.num });
  return { ref: flipRef(card.ref, face, face?.name ?? other) };
}

/** Where double-clicking a card sends it, or null. A pile's top card only opens the pile. */
export function doubleClickTarget(slot: Slot, zone: Zone, mine: boolean): Zone | null {
  if (!mine || slot === 'pile' || zone === 'battlefield') return null;
  return zone === 'library' ? 'hand' : 'battlefield';
}

/** Whether the cards looked at are a new look (one was not there before), not the last one shrinking. */
export function isNewLook(before: readonly string[], now: readonly string[]): boolean {
  const seen = new Set(before);
  return now.some((iid) => !seen.has(iid));
}

/**
 * The cards whose name or type line holds every word typed (any case, any order). Hidden cards
 * match only an empty filter.
 */
export function filterCards<T extends CardView>(cards: readonly T[], index: CardLookup, typed: string): T[] {
  const words = typed.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...cards];
  return cards.filter((card) => {
    if (card.ref === null) return false;
    const data = lookup(index, card);
    const text = `${data?.name ?? card.ref.name} ${data?.typeLine ?? ''}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

/** The filter text to apply to the look panel. Only a search shows the box, so only a search filters. */
export function lookQuery(searching: boolean, typed: string): string {
  return searching ? typed.trim().toLowerCase() : '';
}

/**
 * Whether a log line is something a player typed. The server writes chat as "Name: text" and uses
 * the same shape for life ("Name: life 40 -> 39") and counter ("Name: poison +1") notes.
 */
export function isChatLine(line: string, names: readonly string[]): boolean {
  const name = names.find((n) => line.startsWith(`${n}: `));
  if (name === undefined) return false;
  const rest = line.slice(name.length + 2);
  return !/^life -?\d+ -> -?\d+$/.test(rest) && !/^[A-Za-z0-9+-][A-Za-z0-9:+/_ .-]{0,31} [+-]\d+( on .+)?$/.test(rest);
}

/** Related cards worth offering as tokens: every `related` link that is not a transform face. */
export function relatedTokenNames(card: Card): string[] {
  return card.related.filter((r) => r.attach !== 'transform').map((r) => r.name);
}

/** The CardRef sent to create a token: the printing this player chose (or one at random, if that is the choice), else its first, or the bare name. */
export function tokenRefFor(card: Card): CardRef {
  const own = tokenArt(card.name);
  const printing = own?.any
    ? card.printings[Math.floor(Math.random() * card.printings.length)]
    : (card.printings.find((p) => own !== undefined && p.set === own.set && p.num === own.num) ?? card.printings[0]);
  return { name: card.name, set: printing?.set ?? '', num: printing?.num ?? '' };
}

/** Player counters other than commander damage, as [kind, value] with nonzero values. */
export function playerCounters(p: PlayerSummary): [string, number][] {
  return Object.entries(p.counters).filter(([k, n]) => !k.startsWith('cmdr:') && n !== 0);
}

/** Commander damage this player took, as [fromSeat, amount]. */
export function commanderDamage(p: PlayerSummary): [number, number][] {
  const out: [number, number][] = [];
  for (const [k, n] of Object.entries(p.counters)) {
    const m = /^cmdr:(\d+)$/.exec(k);
    if (m && n !== 0) out.push([Number(m[1]), n]);
  }
  return out.sort((a, b) => a[0] - b[0]);
}

/** The first letter of a name, for the round badge on a seat plate. */
export function initialOf(name: string): string {
  return (Array.from(name.trim())[0] ?? '?').toUpperCase();
}

/** A stable cache key for a CardRef. */
export function refKey(ref: CardRef): string {
  return `${ref.name}\u0001${ref.set}\u0001${ref.num}`;
}

/** A card shown by name alone, in the printing it has on the table: that seat's copy first, else anyone's. */
export function refOnTable(view: PlayerView, name: string, seat?: number): CardRef {
  const mine = (p: PlayerSummary): number => (p.seat === seat ? 0 : 1);
  for (const player of [...view.players].sort((a, b) => mine(a) - mine(b))) {
    for (const zone of Object.values(player.zones ?? {}) as CardView[][]) {
      const found = zone.find((c) => !c.faceDown && c.ref?.name === name && c.ref.set !== '');
      if (found?.ref) return found.ref;
    }
  }
  return { name, set: '', num: '' };
}
