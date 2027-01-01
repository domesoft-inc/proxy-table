// Tells the music how the game at the table is going.
import { onServerMessage } from '../net/serverBus.js';
import { registerTableFeature, type TableFeature } from '../ui/tableFeatures.js';
import type { Ui } from '../ui/uiTypes.js';
import { isUndo, newLogLines } from './events.js';
import { MoodTracker, lossesOf, noHeat, phasesPlayed, stakesOf, standingOf, stirOf, type Mood } from './mood.js';
import { mixMusic } from './musicPlayer.js';

export function createMusicFeature(ui: Ui, send: (mood: Mood) => void): TableFeature {
  // The heat is followed for every seat (null: nobody in particular), so that someone watching
  // hears what the watched player hears as soon as they change sides.
  const trackers = new Map<number | null, MoodTracker>([[null, new MoodTracker()]]);
  /** The attackers of a rules game already counted: its server sends no attack cue. */
  let attacking = new Set<string>();
  /** Whose music is heard: the viewer's own, or that of the player being watched. */
  const followed = (): number | null => ((ui.spectating === true || ui.rules?.spectator === true) && ui.pov === undefined ? null : ui.view.seat);
  const mix = (): void => {
    const seat = trackers.has(followed()) ? followed() : null;
    const player = ui.view.players.find((p) => p.seat === seat);
    const standing = standingOf(player, seat === null ? undefined : ui.rules?.view?.players[seat]);
    const now = phasesPlayed(ui.view.turn);
    const floor = stakesOf(ui.view, ui.rules?.view ?? undefined);
    for (const [of, tracker] of trackers) {
      const level = tracker.level(now, of === seat ? standing : { heart: false, heaven: false }, floor);
      if (of === seat) send({ level, ...standing });
    }
  };
  /** to: the seat attacked; null: something else of a player's. */
  const attacked = (to: number | null): void => {
    for (const [seat, tracker] of trackers) tracker.note({ ...noHeat(), ...(to !== null && to === seat ? { attacksOnMe: 1 } : { otherAttacks: 1 }) }, phasesPlayed(ui.view.turn));
  };
  const off = onServerMessage((m) => {
    if (m.t !== 'cue' || m.cue !== 'attack') return;
    attacked(m.to);
    mix();
  });
  return {
    update(view, previous) {
      for (const p of view.players) if (!trackers.has(p.seat)) trackers.set(p.seat, new MoodTracker());
      const inRules = ui.rules?.view?.players;
      const seats = inRules ? inRules.filter((p) => p.status === 'playing').length : view.players.length;
      for (const tracker of trackers.values()) tracker.seats = seats;
      // A watcher's view changes seat with their side; what happened at the table does not.
      const before = previous && { ...previous, seat: view.seat };
      const losses = lossesOf(before, view);
      for (const [seat, tracker] of trackers) tracker.note(stirOf(losses, seat), phasesPlayed(view.turn));
      const attackers = ui.rules?.view?.combat?.attackers ?? [];
      // Attackers already there on the first view were not declared while anyone listened, and those an
      // undo brings back were counted when they were.
      if (previous && !isUndo(newLogLines(previous.log, view.log), view.players)) for (const a of attackers) if (a.target && !attacking.has(a.id)) attacked('player' in a.target ? a.target.player : null);
      attacking = new Set(attackers.map((a) => a.id));
      mix();
    },
    destroy() {
      off();
    },
  };
}

registerTableFeature((_parts, ui) => createMusicFeature(ui, mixMusic));
