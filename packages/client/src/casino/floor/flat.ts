// Seats you at a machine whose game has a screen of its own (../machine.ts): the screen's buttons and
// words go along the bottom of the picture, and the machine shows the rest.
import { getPref, setPref } from '../../prefs.js';
import { button, make } from '../../progress/ui.js';
import type { Machine, OpenGame } from '../machine.js';
import type { Host, Played } from './play.js';

export function flat(host: Host, open: OpenGame, about: (machine: Machine) => Omit<Played, 'panel' | 'close'>): Played {
  const panel = make('div', 'cs-3d-flat');
  const machine: Machine = { show: host.show, spin: host.spin };
  const { table } = (host.here() ?? {}) as { table?: unknown };
  if (typeof table === 'string') machine.join = table;
  const leave = open(panel, () => {}, machine);
  const pays = panel.querySelector('.cs-pays');
  // Beside the slot machines it hangs open, until you put it away.
  const key = 'casino.pays';
  const slots = !!panel.querySelector('.cs-slots-room, .cs-ogre-room');
  if (slots) panel.classList.toggle('cs-3d-paying', getPref<boolean>(key, true));
  if (pays) panel.append(button('st-btn cs-3d-how', 'How it pays', () => {
    const on = panel.classList.toggle('cs-3d-paying');
    if (slots) setPref(key, on);
  }));
  return { panel, heard: (msg) => machine.heard?.(msg), ...about(machine), close: leave };
}
