// Hooks the sounds into the table, the server messages and the Settings window.
import type { Zone } from '@proxytable/shared';
import { onServerMessage } from '../net/serverBus.js';
import { registerSettingsSection } from '../ui/settingsDialog.js';
import { registerTableFeature } from '../ui/tableFeatures.js';
import './clicks.js';
import './musicFeature.js';
import { wakeMusic } from './context.js';
import { audio } from './engine.js';
import { coalesce, diffEvents } from './events.js';
import { renderAudioSettings } from './settingsSection.js';

const GESTURES = ['pointerdown', 'keydown'] as const;
/** One "you are attacked" sound in this long, however often the attacker presses the button. */
const ATTACK_CUE_GAP_MS = 3000;

/** Unlocks audio on the first click or key press, wherever in the app that is. */
function unlockOnGesture(): void {
  if (typeof document === 'undefined') return;
  const unlock = (): void => {
    // Stays until audio is really running: resuming takes a moment.
    const awake = [audio().unlock(), wakeMusic()];
    if (awake.includes(false)) return;
    for (const type of GESTURES) document.removeEventListener(type, unlock, true);
  };
  for (const type of GESTURES) document.addEventListener(type, unlock, true);
}

unlockOnGesture();

registerSettingsSection({ id: 'audio', title: 'Sound', group: 'display', order: 20, render: (body) => renderAudioSettings(body, audio()) });

/** How long a note of where the viewer sent a token stays good: the server answers within moments. */
const MOVE_NOTE_MS = 10_000;

registerTableFeature((_parts, ui) => {
  let lastAttack = -Infinity;
  // Where the viewer sent their own tokens: a token that is gone says nothing of where it went.
  const tokenMoves = new Map<string, { to: Zone; at: number }>();
  // Someone watching from a player's side is shown that seat as the table's own. Its turn and the
  // attacks on it are not theirs to be told of.
  const watching = (): boolean => ui.spectating === true || ui.pov !== undefined || ui.rules?.spectator === true;
  const off = onServerMessage((m) => {
    if (m.t !== 'cue' || m.cue !== 'attack' || m.to !== ui.view.seat || watching()) return;
    const now = performance.now();
    if (now - lastAttack < ATTACK_CUE_GAP_MS) return;
    lastAttack = now;
    audio().play(['attacked']);
  });
  return {
    sent(msg) {
      if (msg.t !== 'move' || msg.to === 'battlefield') return;
      const me = ui.view.players.find((p) => p.seat === ui.view.seat);
      if (me?.zones.battlefield.some((c) => c.iid === msg.iid && c.token)) tokenMoves.set(msg.iid, { to: msg.to, at: performance.now() });
    },
    update(view, previous) {
      const now = performance.now();
      const moves = new Map<string, Zone>();
      for (const [iid, note] of tokenMoves) {
        if (now - note.at > MOVE_NOTE_MS) tokenMoves.delete(iid);
        else moves.set(iid, note.to);
      }
      audio().play(coalesce(diffEvents(previous, view, { index: ui.index, overrides: ui.overrides, tokenMoves: moves, watching: watching() })));
      // A note is used up once its token has left the battlefield.
      const onBattlefield = new Set(view.players.flatMap((p) => p.zones.battlefield.map((c) => c.iid)));
      for (const iid of tokenMoves.keys()) if (!onBattlefield.has(iid)) tokenMoves.delete(iid);
    },
    destroy: off,
  };
});
