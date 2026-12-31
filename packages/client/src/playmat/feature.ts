// Draws every player's mat behind their own battlefield on the table.
import type { PlayerView } from '@proxytable/shared';
import type { TableFeature, TableParts } from '../ui/tableFeatures.js';
import { MOTION_PREF } from '../ui/motion.js';
import { onPref } from '../prefs.js';
import { onStill } from './moving.js';
import { paintMat } from './paint.js';
import type { PlaymatStore } from './store.js';
import type { PlaymatSync } from './sync.js';

/**
 * `watching`: the viewer watches a rules game, where a player's seat is drawn below as if it were the
 * viewer's own. The mat there is then that player's, never the watcher's.
 */
export function createPlaymatFeature(parts: TableParts, store: PlaymatStore, sync: PlaymatSync, watching: () => boolean = () => false): TableFeature {
  let view: PlayerView | null = null;

  function paint(): void {
    if (!view) return;
    for (const { seat } of view.players) {
      const below = seat === view.seat;
      // A spectator of a free table has no seat at all (view.seat is -1).
      const mine = below && !watching();
      const area = below ? parts.own : parts.opponentArea(seat);
      const battlefield = area?.querySelector<HTMLElement>('.bf');
      if (!battlefield) continue;
      const mat = mine ? store.mat : store.hideOthers ? null : sync.remote(seat);
      paintMat(battlefield, mat, store.dim);
      // The same mat, small, beside the player's name on their seat plate.
      const chip = area?.querySelector<HTMLElement>('.plate-mat');
      if (chip) {
        chip.hidden = mat === null;
        paintMat(chip, mat, 0);
      }
    }
  }

  const offStore = store.onChange(paint);
  const offSync = sync.onChange(paint);
  const offMotion = onPref(MOTION_PREF, paint);
  const offStill = onStill(paint);
  return {
    update(next) {
      view = next;
      paint();
    },
    destroy() {
      offStore();
      offSync();
      offMotion();
      offStill();
    },
  };
}
