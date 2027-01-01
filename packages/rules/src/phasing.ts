// Phasing (CR 702.26). A phased-out permanent is treated as though it does not exist: it is taken
// out of the battlefield's list and its zone reads 'phased', so that everything that looks at the
// battlefield passes it by without a word about phasing. It keeps its id, its counters, what it is
// attached to and everything else it remembers, and no zone change happens (CR 702.26d).
// state.phased keeps who controlled it, and what it phased out along with (CR 702.26g).
import { unattach } from './bestow.js';
import { allChars } from './characteristics.js';
import { removeFromCombat } from './combat.js';
import { emit } from './events.js';
import type { CardLibrary } from './library.js';
import type { GameState, ObjId, PhasedOut, Seat } from './state.js';
import { findObject, isPlaying } from './state.js';

/** The host an object is attached to, when that is an object. */
const hostOf = (state: GameState, id: ObjId): ObjId | null => {
  const to = findObject(state, id)?.attachedTo ?? null;
  return to !== null && 'obj' in to ? to.obj : null;
};

/**
 * These permanents phase out, and with each of them what is attached to it (CR 702.26g). What would
 * phase out both by itself and along with its host does so with its host (CR 702.26h).
 */
export function phaseOut(state: GameState, lib: CardLibrary, ids: readonly ObjId[]): ObjId[] {
  const out = new Set(ids.filter((id) => findObject(state, id)?.zone === 'battlefield'));
  if (out.size === 0) return [];
  for (let grew = true; grew;) {
    grew = false;
    for (const id of state.zones.battlefield) {
      const host = hostOf(state, id);
      if (!out.has(id) && host !== null && out.has(host)) { out.add(id); grew = true; }
    }
  }
  const seats = new Map(allChars(state, lib, 'battlefield').map((d) => [d.id, d.controller]));
  const gone = state.zones.battlefield.filter((id) => out.has(id));
  const entries = gone.map((id): PhasedOut => {
    const host = hostOf(state, id);
    return { id, seat: seats.get(id) ?? 0, ...(host !== null && out.has(host) ? { with: host } : {}) };
  });
  // CR 702.26b, 506.4: out of combat.
  for (const id of gone) removeFromCombat(state, id);
  state.zones.battlefield = state.zones.battlefield.filter((id) => !out.has(id));
  state.phased = [...(state.phased ?? []), ...entries];
  for (const id of gone) {
    const obj = findObject(state, id);
    if (!obj) continue;
    obj.zone = 'phased';
    obj.status.phasedOut = true;
    emit(state, 'public', { k: 'phase', obj: id, out: true });
  }
  return gone;
}

/** These phase in, with everything that phased out along with them (CR 702.26c, 702.26g). */
export function phaseIn(state: GameState, ids: readonly ObjId[]): void {
  const back = new Set(ids);
  const all = state.phased ?? [];
  for (let grew = true; grew;) {
    grew = false;
    for (const p of all) if (!back.has(p.id) && p.with !== undefined && back.has(p.with)) { back.add(p.id); grew = true; }
  }
  const coming = all.filter((p) => back.has(p.id));
  forgetPhased(state, [...back]);
  for (const { id } of coming) {
    const obj = findObject(state, id);
    if (!obj) continue;
    obj.zone = 'battlefield';
    obj.status.phasedOut = false;
    // Who held it without owning it may have left the game since (CR 800.4a).
    if (!isPlaying(state, obj.controller)) obj.controller = obj.owner;
    state.zones.battlefield.push(id);
  }
  for (const { id } of coming) {
    const obj = findObject(state, id);
    if (!obj) continue;
    // CR 702.26i: attached to what it was attached to, if that is still there.
    const host = hostOf(state, id);
    if (host !== null && findObject(state, host)?.zone !== 'battlefield') unattach(obj);
    emit(state, 'public', { k: 'phase', obj: id, out: false });
  }
}

/** These, just phased out, stay so until something says otherwise and not until an untap step ("until ~ leaves the battlefield", CR 610.3). */
export function holdPhased(state: GameState, ids: readonly ObjId[]): void {
  for (const p of state.phased ?? []) if (ids.includes(p.id)) p.held = true;
}

/** These, just phased out, can't phase in until the end of this player's next turn. */
export function holdPhasedFor(state: GameState, ids: readonly ObjId[], seat: Seat): void {
  for (const p of state.phased ?? []) if (ids.includes(p.id)) p.after = { seat, since: state.turn.number };
}

/** Those that a permanent held phased out come back as it leaves (CR 610.3); tapped where it says so. */
export function phaseBack(state: GameState, held: readonly { id: ObjId; tapped?: true }[]): void {
  const back = held.filter((h) => state.phased?.some((p) => p.id === h.id));
  if (back.length === 0) return;
  phaseIn(state, back.map((h) => h.id));
  for (const { id, tapped } of back) {
    const obj = findObject(state, id);
    if (obj && tapped) obj.status.tapped = true;
  }
}

/** These are no longer among the phased-out permanents: they phase in, or leave the game (CR 702.26k). */
export function forgetPhased(state: GameState, ids: readonly ObjId[]): void {
  const left = (state.phased ?? []).filter((p) => !ids.includes(p.id))
    // What came along with one of them comes back by itself from now on.
    .map((p): PhasedOut => (p.with !== undefined && ids.includes(p.with) ? { id: p.id, seat: p.seat } : p));
  if (left.length > 0) state.phased = left; else delete state.phased;
}

/**
 * CR 502.1, as a player's untap step begins and before anything untaps: their permanents with
 * phasing phase out and, at the same time, what phased out under their control phases in. So does
 * what phased out under a player who has left the game and whose next turn would have come between
 * the last player's and this one's (CR 702.26n).
 */
export function phasingStep(state: GameState, lib: CardLibrary, active: Seat): void {
  const seats = new Set<Seat>([active]);
  for (let k = 1; k < state.seats; k++) {
    const before = (active - k + state.seats) % state.seats;
    if (isPlaying(state, before)) break;
    seats.add(before);
  }
  // "Until the end of your next turn, they can't phase in": not before a later turn of that player is over, however many untap steps it had.
  const over = (after: NonNullable<PhasedOut['after']>): boolean => {
    const p = state.players[after.seat];
    return ((after.seat === state.turn.active ? p?.prevTurn : p?.lastTurn) ?? 0) > after.since;
  };
  const waits = (p: PhasedOut): boolean => p.after !== undefined && isPlaying(state, p.after.seat) && !over(p.after);
  const coming = (state.phased ?? []).filter((p) => p.with === undefined && !p.held && !waits(p) && seats.has(p.seat)).map((p) => p.id);
  phaseOut(state, lib, allChars(state, lib, 'battlefield').filter((d) => d.controller === active && d.keywords.includes('phasing')).map((d) => d.id));
  phaseIn(state, coming);
}
