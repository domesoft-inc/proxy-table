// Tells the music how the game at the table is going.
import { onServerMessage } from '../net/serverBus.js';
import { registerTableFeature, type TableFeature } from '../ui/tableFeatures.js';
import type { Ui } from '../ui/uiTypes.js';
import { MoodTracker, noHeat, standingOf, stirOf, type Mood } from './mood.js';
import { mixMusic } from './musicPlayer.js';

/** How often the mood is looked at again, so that it cools off while nothing happens. */
const COOL_MS = 1000;

export function createMusicFeature(ui: Ui, send: (mood: Mood) => void): TableFeature {
  // The heat is followed for every seat (null: nobody in particular), so that someone watching
  // hears what the watched player hears as soon as they change sides.
  const trackers = new Map<number | null, MoodTracker>([[null, new MoodTracker()]]);
  /** Whose music is heard: the viewer's own, or that of the player being watched. */
  const followed = (): number | null => ((ui.spectating === true || ui.rules?.spectator === true) && ui.pov === undefined ? null : ui.view.seat);
  /** Only while it is heated: nothing else changes on its own. */
  let timer: ReturnType<typeof setTimeout> | undefined;
  const mix = (): void => {
    const seat = trackers.has(followed()) ? followed() : null;
    const player = ui.view.players.find((p) => p.seat === seat);
    const standing = standingOf(player, seat === null ? undefined : ui.rules?.view?.players[seat]);
    const now = performance.now();
    let heated = false;
    for (const [of, tracker] of trackers) {
      const level = tracker.level(now, of === seat ? standing : { heart: false, heaven: false });
      heated ||= tracker.heated;
      if (of === seat) send({ level, ...standing });
    }
    clearTimeout(timer);
    if (heated) timer = setTimeout(mix, COOL_MS);
  };
  const off = onServerMessage((m) => {
    if (m.t !== 'cue' || m.cue !== 'attack') return;
    for (const [seat, tracker] of trackers) tracker.note({ ...noHeat(), ...(m.to === seat ? { attacksOnMe: 1 } : { otherAttacks: 1 }) }, performance.now());
    mix();
  });
  return {
    update(view, previous) {
      for (const p of view.players) if (!trackers.has(p.seat)) trackers.set(p.seat, new MoodTracker());
      // A watcher's view changes seat with their side; what happened at the table does not.
      const before = previous && { ...previous, seat: view.seat };
      for (const [seat, tracker] of trackers) tracker.note(stirOf(before, view, seat), performance.now());
      mix();
    },
    destroy() {
      clearTimeout(timer);
      off();
    },
  };
}

registerTableFeature((_parts, ui) => createMusicFeature(ui, mixMusic));
