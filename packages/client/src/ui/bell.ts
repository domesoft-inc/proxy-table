// A bell on every other player's plate: ring it to get their attention. Everyone sees the plate
// flash; the chime is for the two it concerns, and for those who only watch. The server limits how often it can be rung.
import type { PlayerView, ServerMsg } from '@proxytable/shared';
import { audio } from '../audio/engine.js';
import { onServerMessage } from '../net/serverBus.js';
import './bell.css';
import { h } from './dom.js';
import { registerTableFeature } from './tableFeatures.js';

const FLASH_MS = 1600;

export const bellFor = (seat: number, mySeat: number, watching: boolean): boolean => !watching && seat !== mySeat;

/** What a message from the server means for the bell, or null when it is not about it. */
export function ringFor(m: ServerMsg, mySeat: number, watching: boolean): { seat: number; chime: boolean } | null {
  if (m.t !== 'cue' || m.cue !== 'ding') return null;
  return { seat: m.to, chime: watching || (m.to === mySeat || m.from === mySeat) };
}

/** Who rang whom, in words for the reader in `mySeat`. */
export function ringWords(from: string, to: { seat: number; name: string }, mySeat: number, times: number, why?: 'slow' | 'insult'): string {
  const reason = why === 'slow' ? ' for taking too long' : why === 'insult' ? ' over that insult' : '';
  return '🔔 ' + from + ' rang ' + (to.seat === mySeat ? 'your' : to.name + '’s') + ' bell' + reason + (times > 1 ? ' ×' + times : '');
}

registerTableFeature(({ root, opponentArea }, ui) => {
  const bells = new Map<number, HTMLElement>();
  const watching = (): boolean => ui.rules?.spectator === true || ui.pov !== undefined || (ui.view.seat as number | null) === null;
  const plate = (seat: number): HTMLElement | null | undefined =>
    opponentArea(seat)?.querySelector<HTMLElement>('.seat-plate') ?? root.querySelector<HTMLElement>(`.seat-area[data-seat="${seat}"] .seat-plate`);
  /** One line that says who rang, counting a burst rather than stacking it. */
  const said = h('div.bell-said', { role: 'status', hidden: true });
  let last = '';
  let times = 0;
  let fade: ReturnType<typeof setTimeout> | undefined;
  const tell = (from: number, to: number, why?: 'slow' | 'insult'): void => {
    const ringer = ui.view.players.find((p) => p.seat === from);
    const rung = ui.view.players.find((p) => p.seat === to);
    if (!ringer || !rung) return;
    const key = from + ':' + to;
    times = key === last && !said.hidden ? times + 1 : 1;
    last = key;
    said.textContent = ringWords(ringer.name, rung, watching() ? -1 : ui.view.seat, times, why);
    said.classList.toggle('mine', to === ui.view.seat && !watching());
    said.hidden = false;
    if (said.parentNode !== root) root.append(said);
    // Just above the plate at the bottom: your own, or that of the player watched from. Over the
    // whole table there is none and it stays in the corner.
    const at = watching() && ui.pov === undefined ? undefined : plate(ui.view.seat)?.getBoundingClientRect?.();
    // Line up with whichever side of the window the plate is on, so that none of it is cut off.
    const onLeft = at !== undefined && at !== null && at.left + at.width / 2 < window.innerWidth / 2;
    said.style.left = at && onLeft ? Math.max(8, at.left) + 'px' : '';
    said.style.right = at ? (onLeft ? 'auto' : Math.max(8, window.innerWidth - at.right) + 'px') : '';
    said.style.bottom = at ? window.innerHeight - at.top + 8 + 'px' : '';
    clearTimeout(fade);
    fade = setTimeout(() => (said.hidden = true), why ? 6000 : 4000);
  };
  const off = onServerMessage((m) => {
    const ring = ringFor(m, ui.view.seat, watching());
    if (!ring) return;
    const target = plate(ring.seat);
    if (target) {
      target.classList.remove('dinged');
      // Read so that the animation starts again when one ring follows another.
      void target.offsetWidth;
      target.classList.add('dinged');
      setTimeout(() => target.classList.remove('dinged'), FLASH_MS);
    }
    if (ring.chime) audio().play(['ding']);
    if (m.t === 'cue' && m.cue === 'ding') tell(m.from, m.to, m.why);
  });
  return {
    update(view: PlayerView) {
      for (const p of view.players) {
        const at = plate(p.seat);
        let bell = bells.get(p.seat);
        if (!at || !bellFor(p.seat, view.seat, watching())) {
          bell?.remove();
          continue;
        }
        if (!bell) {
          const seat = p.seat;
          bell = h('button.btn.ghost.small.bell', { type: 'button', onclick: () => void ui.send({ t: 'ding', seat }) }, '🔔');
          bells.set(seat, bell);
        }
        bell.title = `Ring ${p.name}'s bell`;
        bell.setAttribute('aria-label', bell.title);
        if (bell.parentNode !== at) at.append(bell);
      }
    },
    destroy() {
      off();
      clearTimeout(fade);
      said.remove();
      for (const bell of bells.values()) bell.remove();
    },
  };
});
