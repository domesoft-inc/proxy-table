// What is coming at a player in combat, for the question which creatures block.
import type { ObjectView, SeatView } from '@proxytable/rules';
import { bigNumber } from '../bigNumber.js';

/** A creature's power and toughness as the game counts them ("5/5"); empty for anything without. */
export function ptNow(obj: ObjectView | undefined): string {
  const pt = obj?.rules?.types.includes('creature') ? obj.rules.pt : null;
  return pt ? bigNumber(pt[0]) + '/' + bigNumber(pt[1]) : '';
}

/** Whether this creature attacks the player, a planeswalker of theirs or a battle they protect (CR 508.1b). */
export function comesAt(view: SeatView, obj: ObjectView | undefined, seat: number): boolean {
  const at = obj?.rules?.attacking;
  if (!at) return false;
  if ('player' in at) return at.player === seat;
  const attacked = view.battlefield.find((o) => o.id === at.obj);
  return attacked !== undefined && (attacked.protector ?? attacked.controller) === seat;
}

/**
 * The combat damage the player themselves takes from the attackers nothing blocks (CR 510.1b), by
 * what these assign now: their power, unless the engine says otherwise. null when nobody attacks the
 * player. Double strike deals it twice (CR 702.4b). A creature that blocks a stack of tokens blocks one of them.
 */
export function unblockedDamage(view: SeatView, seat: number, blocked: ReadonlySet<string>): number | null {
  let total: number | null = null;
  for (const o of view.battlefield) {
    const at = o.rules?.attacking;
    if (!at || !('player' in at) || at.player !== seat) continue;
    const free = (o.many ?? 1) - (blocked.has(o.id) ? 1 : 0);
    const twice = o.rules?.keywords.includes('doubleStrike') ? 2 : 1;
    total = (total ?? 0) + Math.max(0, o.rules?.assigns ?? o.rules?.pt?.[0] ?? 0) * twice * free;
  }
  return total;
}
