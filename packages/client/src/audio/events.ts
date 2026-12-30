// Which sounds a change between two views calls for. Pure: no DOM, no audio. Only what the viewer
// can already see (public zones, counts, the log, their own hand) is read.
import { parseManaSource, undoLine, type CardView, type PlayerSummary, type PlayerView, type Zone } from '@proxytable/shared';
import type { CardIndex } from '../data/cardIndex.js';
import { commanderIdentity } from '../ui/castable.js';
import type { Overrides } from '../ui/overrides.js';
import { isLandCard, lookup, type CardLookup } from '../ui/viewModel.js';
import { SLOTS, type SlotId } from './slots.js';

export interface DiffContext {
  index: CardLookup | CardIndex;
  /** Where the viewer sent each of their own tokens (by iid) that has since left the battlefield. */
  tokenMoves?: ReadonlyMap<string, Zone>;
  overrides?: Pick<Overrides, 'get'>;
  /** The viewer only watches: the seat the table is drawn from is somebody else's, so no turn is theirs. */
  watching?: boolean;
}

type TypeSlot = 'creature' | 'instant' | 'sorcery' | 'artifact' | 'enchantment' | 'planeswalker' | 'land' | 'battle' | 'card';
/** An artifact creature sounds like a creature, an artifact land like a land. */
const TYPE_ORDER = ['creature', 'planeswalker', 'land', 'instant', 'sorcery', 'artifact', 'enchantment', 'battle'] as const;

export function typeSlot(card: CardView, index: CardLookup): TypeSlot {
  const data = card.faceDown ? undefined : lookup(index, card);
  if (!data) return 'card';
  const main = data.mainType.trim().toLowerCase();
  const found = TYPE_ORDER.find((t) => t === main);
  if (found) return found;
  const front = (data.typeLine.split('//')[0] ?? '').toLowerCase().split(/[—-]/)[0]!;
  return TYPE_ORDER.find((t) => new RegExp(`\\b${t}\\b`).test(front)) ?? (front.trim() ? 'battle' : 'card');
}

const MANA_ORDER = ['W', 'U', 'B', 'R', 'G', 'C'] as const;

/**
 * The one cue for tapping this permanent, or null if it is no mana source. One mana type: that
 * type. Two: the first in WUBRG order. Three or more (rainbow lands): the neutral cue. A land we
 * cannot read is neutral too.
 */
export function manaSlot(view: PlayerView, owner: number, card: CardView, ctx: DiffContext): SlotId | null {
  if (card.faceDown || card.ref === null) return null;
  const data = lookup(ctx.index, card);
  const profile =
    ctx.overrides?.get(data?.name ?? card.ref.name) ??
    (data ? parseManaSource(data, commanderIdentity({ ...view, seat: owner }, ctx.index as CardIndex)) : undefined);
  if (profile?.kind === 'known') {
    const made = new Set<string>(profile.choices.flat());
    const types = MANA_ORDER.filter((m) => made.has(m));
    if (types.length === 0) return null;
    return types.length > 2 ? 'tapC' : `tap${types[0]!}`;
  }
  return profile?.kind === 'unknown' && data && isLandCard(data) ? 'tapC' : null;
}

/** The log lines `next` has that `prev` did not; the log is a sliding window. */
export function newLogLines(prev: readonly string[], next: readonly string[]): string[] {
  for (let dropped = 0; dropped < prev.length; dropped++) {
    const kept = prev.length - dropped;
    if (kept <= next.length && prev.slice(dropped).every((line, i) => line === next[i])) return next.slice(kept);
  }
  return [...next];
}

/** Whether these new lines say that a player took an action back: cards and totals put back are not things happening. */
export const isUndo = (lines: readonly string[], players: readonly Pick<PlayerSummary, 'name'>[]): boolean => players.some((p) => lines.includes(undoLine(p.name)));

const PUBLIC = ['battlefield', 'graveyard', 'exile', 'command'] as const;
type Where = (typeof PUBLIC)[number] | 'hand' | 'looking';
type Places = Map<string, { where: Where; card: CardView }>;

function locate(view: PlayerView): Places {
  const map: Places = new Map();
  for (const card of view.hand) map.set(card.iid, { where: 'hand', card });
  for (const card of view.looking) map.set(card.iid, { where: 'looking', card });
  for (const p of view.players) for (const where of PUBLIC) for (const card of p.zones[where]) map.set(card.iid, { where, card });
  return map;
}

function countersRose(before: Record<string, number>, after: Record<string, number>): boolean {
  return Object.entries(after).some(([kind, n]) => kind !== 'tax' && n > (Object.hasOwn(before, kind) ? before[kind]! : 0));
}

/** Every event in the change, repeats included (see `coalesce`). */
export function diffEvents(prev: PlayerView | null, next: PlayerView, ctx: DiffContext): SlotId[] {
  if (!prev || !next.started || prev.seat !== next.seat) return [];
  const myTurn = ctx.watching !== true && next.turn?.activeSeat === next.seat;
  // The game starting deals everyone a hand; only your first turn is worth announcing.
  if (!prev.started) return myTurn ? ['yourTurn'] : [];

  const lines = newLogLines(prev.log, next.log);
  if (isUndo(lines, next.players)) return [];

  const events: SlotId[] = [];
  if (prev.turn && next.turn && next.turn.number > prev.turn.number) events.push(myTurn ? 'yourTurn' : 'turnEnd');
  else if (prev.turn && next.turn && next.turn.number === prev.turn.number && next.turn.phase !== prev.turn.phase) events.push('phase');
  for (const line of lines) {
    if (next.players.some((p) => line === `${p.name} shuffles their library` || line.startsWith(`${p.name} mulligans (`))) events.push('shuffle');
  }

  const was = locate(prev);
  const is = locate(next);
  for (const p of next.players) {
    const before = prev.players.find((x) => x.seat === p.seat);
    if (before) playerEvents(events, next, before, p, was, is, ctx);
  }
  return events;
}

function playerEvents(events: SlotId[], view: PlayerView, before: PlayerSummary, p: PlayerSummary, was: Places, is: Places, ctx: DiffContext): void {
  if (p.seat === view.seat) {
    if (p.life < before.life) events.push('damage');
    if (p.life > before.life) events.push('lifeGain');
  }
  if (p.handCount > before.handCount && p.libraryCount < before.libraryCount) events.push('draw');
  if (countersRose(before.counters, p.counters)) events.push('counter');

  // Turning a card face down gives it a new id: pair it with the one that vanished.
  const gone = before.zones.battlefield.filter((c) => !is.has(c.iid));
  const handSame = p.handCount === before.handCount && p.libraryCount === before.libraryCount;
  let flipped = 0;
  for (const card of p.zones.battlefield) {
    const old = was.get(card.iid);
    if (old?.where === 'battlefield') {
      if (card.tapped && !old.card.tapped) {
        events.push(manaSlot(view, p.seat, card, ctx) ?? 'cardTap');
      }
      if (countersRose(old.card.counters, card.counters)) events.push('counter');
      continue;
    }
    if (!old && card.faceDown && handSame && gone.length > flipped) {
      flipped++;
      continue;
    }
    events.push(card.token ? 'counter' : typeSlot(card, ctx.index));
  }

  // A token that leaves the battlefield ceases to exist, so it shows up nowhere. The log does not say
  // where it went, but the viewer knows where they sent their own: exile is not destruction, and
  // sending a token to a hand or library is no sound at all. Anyone else's token counts as destroyed.
  for (const card of gone.slice(flipped)) {
    if (!card.token) continue;
    const to = ctx.tokenMoves?.get(card.iid);
    if (to === 'exile') events.push('exiled');
    else if (to === undefined || to === 'graveyard') events.push('destroyed');
  }

  for (const card of p.zones.graveyard) {
    const old = was.get(card.iid);
    if (old?.where === 'graveyard') continue;
    if (old?.where === 'battlefield') events.push('destroyed');
    else if (old?.where === 'hand' || (!old && p.handCount < before.handCount)) {
      // Spells have no stack here: going from hand to graveyard is casting one.
      const type = typeSlot(card, ctx.index);
      if (type === 'instant' || type === 'sorcery') events.push(type);
    }
  }
  for (const card of p.zones.exile) if (was.get(card.iid)?.where !== 'exile') events.push('exiled');
}

const BIG_BATCH = 8;

/**
 * What to actually play for one change: each slot once, a single mana cue (mass taps), at most
 * three sounds, and two when the change is large (board wipe, reconnect).
 */
export function coalesce(events: readonly SlotId[]): SlotId[] {
  const firstMana = events.find((e) => e.startsWith('tap'));
  const wanted = new Set(events.filter((e) => !e.startsWith('tap') || e === firstMana));
  return SLOTS.map((s) => s.id)
    .filter((id) => wanted.has(id))
    .slice(0, events.length > BIG_BATCH ? 2 : 3);
}
