// How long each player has had the game waiting on them, beside their name. The server keeps the
// times (server/src/rooms.ts) and says who is counting; between its messages they are counted here.
import { onLeftRoom, onServerMessage } from '../net/serverBus.js';
import './playerClock.css';
import { h } from './dom.js';
import { seatPlateOf } from './seatPlate.js';
import { registerTableFeature } from './tableFeatures.js';

interface Clocks {
  ms: number[];
  running: number[];
  /** When they came, by this computer's clock. */
  at: number;
}

let clocks: Clocks | null = null;
const listeners = new Set<() => void>();

onServerMessage((m) => {
  if (m.t === 'clocks') clocks = { ms: m.ms, running: m.running, at: Date.now() };
  // A new connection: the room sends its own again.
  else if (m.t === 'seat') clocks = null;
  else return;
  for (const fn of [...listeners]) fn();
});
onLeftRoom(() => (clocks = null));

export function clockText(ms: number): string {
  const total = Math.floor(ms / 1000);
  const two = (n: number): string => String(n).padStart(2, '0');
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total / 60) % 60;
  return hours > 0 ? `${hours}:${two(minutes)}:${two(total % 60)}` : `${minutes}:${two(total % 60)}`;
}

registerTableFeature((parts, ui) => {
  const spans = new Map<number, HTMLElement>();
  let seats: number[] = [];
  /** Ticks only while somebody's time is running. */
  let tick: ReturnType<typeof setInterval> | undefined;
  const paint = (): void => {
    const counting = (clocks?.running.length ?? 0) > 0;
    if (counting && tick === undefined) tick = setInterval(paint, 500);
    else if (!counting && tick !== undefined) {
      clearInterval(tick);
      tick = undefined;
    }
    for (const seat of seats) {
      let span = spans.get(seat);
      const plate = seatPlateOf(parts, seat, ui.view.seat);
      if (!clocks || !plate) {
        span?.remove();
        continue;
      }
      if (!span) spans.set(seat, (span = h('span.plate-clock', { title: 'Time taken so far' })));
      const running = clocks.running.includes(seat);
      const text = `⏱ ${clockText((clocks.ms[seat] ?? 0) + (running ? Date.now() - clocks.at : 0))}`;
      if (span.textContent !== text) span.textContent = text;
      span.classList.toggle('running', running);
      const beside = plate.querySelector<HTMLElement>('.plate-id, .me-name') ?? plate;
      if (span.parentNode !== beside) beside.append(span);
    }
  };
  listeners.add(paint);
  return {
    update(view) {
      seats = view.players.map((p) => p.seat);
      paint();
    },
    destroy() {
      clearInterval(tick);
      listeners.delete(paint);
    },
  };
});
