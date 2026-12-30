// Enlist (CR 702.154): an optional cost of attacking (CR 508.1g): as attackers are declared, tap a
// creature that stays home. The trigger linked to it adds that creature's power (text/grammar/enlist.ts).
import { allChars } from './characteristics.js';
import { emit } from './events.js';
import { ignoresSummoningSickness } from './keywords.js';
import type { CardLibrary } from './library.js';
import { ruleBoard, staticRulesOn } from './rules.js';
import type { GameState, ObjId } from './state.js';
import { findObject, getObject, hasType, isSummoningSick } from './state.js';

/** The binding name of the creature tapped for it, in what triggers on enlisting. */
export const ENLISTED = 'enlisted';
/** The prompt's title; the computer player knows the question by it (bot/mind.ts). */
export const ENLIST_TITLE = 'choosing a creature to tap for enlist';

/** What each attacker enlists; null: asked, and nothing. Held with the declaration until it is made. */
export type Enlisted = Record<ObjId, ObjId | null>;

/**
 * The next attacker with enlist that was not asked about yet, and what it may tap: untapped creatures of the
 * same player that do not attack, are not tapped for another one, and have haste or were there since the
 * turn began (CR 702.154a-c); null when there is none.
 */
export function nextEnlist(state: GameState, lib: CardLibrary, attackers: readonly ObjId[], done: Enlisted): { by: ObjId; from: ObjId[] } | null {
  const all = allChars(state, lib, 'battlefield');
  const rb = ruleBoard(state, lib, all);
  for (const by of attackers) {
    const d = all.find((x) => x.id === by);
    if (d === undefined || by in done || staticRulesOn(state, rb, 'mayEnlist', d).length === 0) continue;
    const from = all.filter((x) => {
      const o = findObject(state, x.id);
      return o?.zone === 'battlefield' && x.controller === d.controller && hasType(x, 'creature') && !o.status.tapped
        && !attackers.includes(x.id) && !Object.values(done).includes(x.id) && (!isSummoningSick(state, o) || ignoresSummoningSickness(x.keywords));
    }).map((x) => x.id);
    if (from.length > 0) return { by, from };
  }
  return null;
}

/** Taps what was enlisted, and remembers for this combat who enlisted. */
export function enlist(state: GameState, enlisted: Enlisted): void {
  const combat = state.turn.combat;
  if (!combat) return;
  for (const [by, id] of Object.entries(enlisted)) {
    if (id === null || !combat.attackers.some((a) => a.id === by)) continue;
    const obj = findObject(state, id);
    if (obj?.zone !== 'battlefield' || obj.status.tapped) continue;
    getObject(state, id).status.tapped = true;
    emit(state, 'public', { k: 'tap', obj: id });
    combat.enlisted = [...(combat.enlisted ?? []), by];
    emit(state, 'public', { k: 'acted', obj: by, act: 'enlists', tapped: id });
  }
}
