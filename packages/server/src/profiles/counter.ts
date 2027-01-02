// Counts what one seat does in a rules game, from the events and views that seat is sent.
import { MANA, noFeats, noStats, pickMvp, type CardFeats, type Mana, type MatchStats, type Mvp } from '@proxytable/shared';
import type { GameEvent, SeatView } from '@proxytable/rules';

/** What is known of one object in the game: an object is one stay of a card in one zone. */
interface Thing {
  /** The physical card, the same through every zone; the object's own id for a token. */
  card: string;
  owner: number;
  controller: number;
}

/** One of this seat's own cards, with what is still open about it. */
interface Tracked extends CardFeats {
  /** The turn it came onto the battlefield; null while it is not there. */
  since: number | null;
  /** Damage taken that it has not yet lived through. */
  taken: number;
}

/** Everything counted so far: plain data, so that an undo can put it back. */
export interface Count {
  stats: MatchStats;
  /** Damage by a thing nobody had seen; whose it was is settled at the end: source, amount, combat, the most one of a stack of tokens dealt of it, and how many hits it was. */
  hits: [string, number, boolean, number, number][];
  things: Record<string, Thing>;
  cards: Record<string, Tracked>;
  /** This seat's abilities that have not yet been seen on the stack, where their card is named. */
  abilities: string[];
  /** The turn going on: whose it is and when it began. */
  turn: { number: number; active: number; at: number } | null;
  started: boolean;
  /** Seats that are out of the game, first out first: it settles who came where. */
  out: number[];
}

export const newCount = (): Count => ({ stats: noStats(), hits: [], things: {}, cards: {}, abilities: [], turn: null, started: false, out: [] });

const TYPES = ['creature', 'instant', 'sorcery', 'artifact', 'enchantment', 'planeswalker'] as const;

/** The record of one of this seat's cards, made when first met. Null for anybody else's. */
function tracked(count: Count, seat: number, thing: Thing | undefined, name: string, token: boolean, land: boolean): Tracked | null {
  if (!thing || thing.owner !== seat) return null;
  let found = Object.hasOwn(count.cards, thing.card) ? count.cards[thing.card]! : undefined;
  if (!found) {
    if (!name) return null;
    found = { ...noFeats(name, token, land), since: null, taken: 0 };
    count.cards[thing.card] = found;
  }
  return found;
}

const trackedAt = (count: Count, seat: number, id: string): Tracked | null => {
  const thing = count.things[id];
  return thing && thing.owner === seat ? (count.cards[thing.card] ?? null) : null;
};

/** It leaves the battlefield, or the game ends with it still there. */
function leaves(card: Tracked, turn: number, died: boolean): void {
  if (card.since !== null) card.turns = Math.max(card.turns, turn - card.since);
  card.since = null;
  if (!died) card.soaked += card.taken;
  card.taken = 0;
}

/** most, hits: what one token dealt and how many dealt some, where the source stands for many of them: each hits for itself. */
function damaged(stats: MatchStats, n: number, combat: boolean, most: number, hits: number): void {
  stats.hits += hits;
  stats.damage += n;
  if (combat) stats.combatDamage += n;
  stats.biggestHit = Math.max(stats.biggestHit, most);
}

/** Closes the turn that was going on. */
function endTurn(count: Count, seat: number, now: number): void {
  const { turn, stats } = count;
  if (turn && turn.active === seat && now > turn.at) stats.longestTurn = Math.max(stats.longestTurn, Math.round((now - turn.at) / 1000));
}

/** `byHand`: these come from a correction with the fix tool, which is not play. */
export function countEvents(count: Count, seat: number, events: readonly GameEvent[], byHand = false, now = 0): void {
  const { stats, things } = count;
  const mine = (s: number): boolean => s === seat;
  for (const { e } of events) {
    if (byHand && e.k !== 'step' && e.k !== 'zone') continue;
    switch (e.k) {
      case 'lost':
      case 'left':
        if (!count.out.includes(e.seat)) count.out.push(e.seat);
        break;
      case 'step':
        count.started = true;
        stats.turns = Math.max(stats.turns, e.turn);
        if (count.turn?.number !== e.turn) {
          endTurn(count, seat, now);
          count.turn = { number: e.turn, active: e.active, at: now };
          if (mine(e.active)) stats.ownTurns += 1;
          // Damage is gone at the end of a turn: whatever is still there lived through it.
          for (const card of Object.values(count.cards)) {
            card.soaked += card.taken;
            card.taken = 0;
          }
        }
        break;
      case 'draw':
        // The opening hand is dealt before the first step, and is nobody's doing.
        if (count.started && mine(e.seat)) stats.draws += e.n;
        break;
      case 'damage': {
        // A stack of tokens is dealt it each.
        const many = e.many ?? 1;
        const n = e.n * many;
        if ('player' in e.to) {
          if (mine(e.to.player)) {
            stats.damageTaken += e.n;
            break;
          }
        } else {
          const hit = things[e.to.obj];
          if (hit && mine(hit.controller)) stats.soaked += n;
          const card = trackedAt(count, seat, e.to.obj);
          if (card) card.taken += n;
        }
        const source = things[e.src];
        const most = e.shares ? e.shares.reduce((a, [each]) => Math.max(a, each), 0) : e.n;
        const hits = many * (e.shares ? e.shares.reduce((a, [each, tokens]) => a + (each > 0 ? tokens : 0), 0) : 1);
        // Whose it was is who controlled it when it dealt it; a source not seen yet is settled at the end.
        if (!source) count.hits.push([e.src, n, e.combat, most, hits]);
        else {
          if (mine(source.controller)) damaged(stats, n, e.combat, most, hits);
          const card = trackedAt(count, seat, e.src);
          if (card) card.dealt += n;
        }
        break;
      }
      case 'life':
        if (!mine(e.seat)) break;
        if (e.delta > 0) stats.lifeGained += e.delta;
        else stats.lifeLost -= e.delta;
        break;
      case 'counters':
        if (e.by === seat && e.delta > 0) stats.counters += e.delta * (e.many ?? 1);
        break;
      case 'attack':
        if (things[e.obj]?.controller === seat) stats.attacks += e.many ?? 1;
        break;
      case 'block':
        if (things[e.obj]?.controller === seat) stats.blocks += e.many ?? 1;
        break;
      case 'activate':
        if (mine(e.controller)) {
          stats.activations += 1;
          count.abilities.push(e.obj);
        }
        break;
      case 'created':
        if (e.zone === 'battlefield' && mine(e.controller)) stats.tokens += e.many ?? 1;
        break;
      case 'mana':
        if (mine(e.seat)) for (const m of e.added) if ((MANA as readonly string[]).includes(m)) stats.mana[m as Mana] += 1;
        break;
      case 'zone': {
        const { lki } = e;
        const real = e.card !== null;
        const thing: Thing = things[e.old] ?? { card: e.card ?? e.old, owner: lki.owner ?? e.seat, controller: lki.controller };
        // Kept under the old id: damage it dealt as it was last may still be on the way. An id
        // this seat may not know comes as ''.
        if (e.old) things[e.old] = thing;
        if (e.new !== null) things[e.new] = { card: e.card ?? e.new, owner: thing.owner, controller: e.to === 'stack' ? (mine(e.seat) ? seat : lki.controller) : lki.controller };
        const card = tracked(count, seat, e.new !== null ? things[e.new] : thing, lki.name, !real, lki.types?.includes('land') ?? false);
        const died = e.from === 'battlefield' && (e.cause === 'destroy' || e.cause === 'sba');
        if (card && e.from === 'battlefield') leaves(card, stats.turns, died);
        if (card && e.to === 'battlefield' && count.started) card.since = stats.turns;
        // Cards swept away by leaving, mulligans and hand corrections are not play.
        if (byHand || !count.started || e.cause === 'left' || e.cause === 'mulligan' || e.cause === 'fix') break;
        const creature = lki.types?.includes('creature') ?? false;
        // A stack of tokens is as many as it stands for.
        const many = lki.many ?? 1;
        if (!mine(e.seat)) {
          if (creature && e.from === 'battlefield' && e.to === 'graveyard') stats.foesDestroyed += many;
          if (creature && e.from === 'battlefield' && e.to === 'exile') stats.foesExiled += many;
          break;
        }
        if (creature && e.from === 'battlefield' && e.to === 'graveyard') stats.creaturesLost += many;
        if (real && e.to === 'exile') stats.exiled += 1;
        if (real && e.to === 'graveyard') stats.graveyard += 1;
        const back = real && e.from === 'graveyard' && (e.to === 'hand' || e.to === 'battlefield' || e.to === 'stack');
        if (back) stats.recurred += 1;
        if (back && card) card.returns += 1;
        if (e.to === 'stack' && real) {
          stats.spells += 1;
          if (card) card.casts += 1;
          for (const type of TYPES) if (lki.types.includes(type)) stats[type] += 1;
        }
        const land = e.to === 'battlefield' && e.from === 'hand' && lki.types.includes('land');
        if (land) stats.lands += 1;
        if (lki.name && (land || (e.to === 'stack' && real))) stats.played[lki.name] = (stats.played[lki.name] ?? 0) + 1;
        break;
      }
      default:
        break;
    }
  }
}

/** Notes what is on the table and the stack, and whose it is. */
export function countView(count: Count, view: SeatView, seat?: number): void {
  for (const o of view.battlefield) {
    const thing: Thing = { card: o.card ?? o.id, owner: o.owner ?? o.controller, controller: o.controller };
    count.things[o.id] = thing;
    if (seat === undefined) continue;
    const card = tracked(count, seat, thing, o.def?.name ?? '', o.kind === 'token', o.rules?.types?.includes('land') ?? false);
    // A token comes to be without moving: its stay starts when it is first seen.
    if (card && card.since === null && count.started) card.since = count.stats.turns;
  }
  for (const s of view.stack) {
    const known = count.things[s.id];
    if (known) known.controller = s.controller;
    else count.things[s.id] = { card: s.id, owner: s.controller, controller: s.controller };
    const at = count.abilities.indexOf(s.id);
    if (at < 0 || !s.source) continue;
    count.abilities.splice(at, 1);
    const card = Object.values(count.cards).find((c) => c.name === s.source!.name);
    if (card) card.activations += 1;
  }
}

/** 1 for a winner. Otherwise one behind everybody who lasted longer. */
export function placeOf(count: Count, seat: number, players: number, over: { winners: readonly number[]; draw: boolean }): number {
  if (over.winners.includes(seat)) return 1;
  const out = count.out.indexOf(seat);
  if (out >= 0) return Math.max(2, players - out);
  // Still standing at the end without winning: a draw shares the places left.
  return over.draw ? (1 + players - count.out.length) / 2 : Math.max(2, over.winners.length + 1);
}

/** The seat's game, once it is over. Changes nothing: a result may be taken back and counted again. */
export function finalStats(count: Count, seat: number, turn: number, now = 0): MatchStats {
  const end = structuredClone(count);
  end.stats.turns = Math.max(end.stats.turns, turn);
  endTurn(end, seat, now);
  for (const [src, n, combat, most, hits] of end.hits) if (end.things[src]?.controller === seat) damaged(end.stats, n, combat, most, hits);
  // No further than can be counted exactly.
  for (const [key, n] of Object.entries(end.stats)) if (typeof n === 'number') Object.assign(end.stats, { [key]: Math.min(n, Number.MAX_SAFE_INTEGER) });
  return end.stats;
}

/** The standout card among the seat's own. */
export function mvpOf(count: Count, seat: number, turn: number): Mvp | null {
  const end = structuredClone(count);
  for (const [src, n] of end.hits) {
    const card = trackedAt(end, seat, src);
    if (card) card.dealt += n;
  }
  const last = Math.max(end.stats.turns, turn);
  for (const card of Object.values(end.cards)) leaves(card, last, false);
  return pickMvp(Object.values(end.cards));
}
