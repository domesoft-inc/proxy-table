// Which version of the app this player last read the news of, so that the patch notes show themselves
// once after an update.
import { APP_VERSION, compareVersions } from '@proxytable/shared';
import { getPref, setPref } from '../prefs.js';

const PREF = 'seen-version';

/** The news up to this version has been shown. */
export const noteSeen = (current: string = APP_VERSION): void => setPref(PREF, current);

/**
 * Whether the app is newer than when it last ran. `from` is null after a version that did not keep
 * this yet (up to 0.1.23). `playedBefore` tells that from a new copy, which has nothing to catch up on.
 */
export function updated(playedBefore: boolean, current: string = APP_VERSION): { from: string | null } | null {
  const seen = getPref(PREF, '');
  if (seen !== '') return compareVersions(current, seen) > 0 ? { from: seen } : null;
  if (playedBefore) return { from: null };
  noteSeen(current);
  return null;
}
