// The crown. Who wears it is in the view (the free table's own, or the rules engine's through
// ui/rules/adapter.ts); taking it, stealing it and losing it each get their show on every screen.
// The show never takes a click, and the Motion setting stills it (monarch.css).
import type { PlayerView } from '@proxytable/shared';
import './monarch.css';
import { h } from './dom.js';
import { seatPlateOf } from './seatPlate.js';
import { registerTableFeature } from './tableFeatures.js';

export const SHOW_MS = 4200;
/** How long a clicked crown waits for the second click. */
export const SURE_MS = 3000;
const SPARKS = 36;

const CROWN = `<svg viewBox="0 0 120 90" aria-hidden="true">
<defs><linearGradient id="mon-gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff6b8"/><stop offset="0.45" stop-color="#ffc933"/><stop offset="1" stop-color="#a86400"/></linearGradient></defs>
<path fill="url(#mon-gold)" stroke="#5c3600" stroke-width="3" stroke-linejoin="round" d="M12 68 4 20 34 42 60 6 86 42 116 20 108 68Z"/>
<rect x="12" y="68" width="96" height="16" rx="4" fill="url(#mon-gold)" stroke="#5c3600" stroke-width="3"/>
<g fill="#fff6b8" stroke="#5c3600" stroke-width="2"><circle cx="4" cy="20" r="4"/><circle cx="60" cy="6" r="5"/><circle cx="116" cy="20" r="4"/></g>
<g stroke="#fff" stroke-width="1.5"><circle cx="34" cy="76" r="5" fill="#2bd6ff"/><circle cx="60" cy="76" r="6" fill="#ff2e63"/><circle cx="86" cy="76" r="5" fill="#2bd6ff"/><path d="M60 38 68 52 60 62 52 52Z" fill="#b14dff"/></g>
</svg>`;

export interface MonarchChange {
  /** Whose screen it is showing on: the new monarch's own, the one it was taken from, or anyone else's. */
  kind: 'mine' | 'robbed' | 'theirs';
  title: string;
  line: string;
}

/** What a change of monarch from `was` to `now` is called on the screen of `me` (-1: a watcher). */
export function monarchWords(was: number | null, now: number, me: number, name: (seat: number) => string): MonarchChange {
  if (now === me) return { kind: 'mine', title: 'You are the Monarch', line: was === null ? 'Long may you reign' : `You stole the crown from ${name(was)}!` };
  if (was !== null && was === me) return { kind: 'robbed', title: 'Your crown is stolen!', line: `${name(now)} is the Monarch now` };
  return { kind: 'theirs', title: `${name(now)} is the Monarch`, line: was === null ? 'All hail!' : `The crown was stolen from ${name(was)}` };
}

const crown = (className: string): HTMLElement => {
  const el = h(`div.${className}`);
  el.innerHTML = CROWN;
  return el;
};

const centre = (el: Element | null | undefined): { x: number; y: number } | null => {
  const r = el?.getBoundingClientRect?.();
  return r && r.width > 0 ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
};

registerTableFeature((parts, ui) => {
  const buttons = new Map<number, HTMLButtonElement>();
  /** undefined until the first view: whoever wears it already gets no show. */
  let last: number | null | undefined;
  let showing: HTMLElement | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** The crown clicked once: its show plays for the whole table, so a stray click must not start it. */
  let armed: number | null = null;
  let armedTimer: ReturnType<typeof setTimeout> | undefined;
  const watching = (): boolean => ui.rules?.spectator === true || ui.pov !== undefined || (ui.view.seat as number | null) === null || ui.view.seat < 0;

  const clear = (): void => {
    clearTimeout(timer);
    showing?.remove();
    showing = null;
  };

  function label(seat: number, button: HTMLButtonElement): void {
    const name = ui.view.players.find((p) => p.seat === seat)?.name ?? 'this player';
    const what = ui.view.monarch === seat ? `take the crown off ${name}` : seat === ui.view.seat ? 'become the monarch' : `make ${name} the monarch`;
    button.title = armed === seat ? `Click again to ${what}` : what[0]!.toUpperCase() + what.slice(1);
    button.setAttribute('aria-label', button.title);
    button.classList.toggle('armed', armed === seat);
  }

  function arm(seat: number | null): void {
    clearTimeout(armedTimer);
    armed = seat;
    if (seat !== null) armedTimer = setTimeout(() => arm(null), SURE_MS);
    for (const [at, button] of buttons) label(at, button);
  }

  function press(seat: number): void {
    if (armed !== seat) return arm(seat);
    arm(null);
    ui.send({ t: 'monarch', seat: ui.view.monarch === seat ? null : seat });
  }

  function celebrate(view: PlayerView, was: number | null, now: number): void {
    clear();
    if (typeof document === 'undefined' || !document.body) return;
    const me = watching() ? -1 : view.seat;
    const words = monarchWords(was, now, me, (seat) => view.players.find((p) => p.seat === seat)?.name ?? 'Someone');
    const show = h('div.mon-show', { class: words.kind + (was === null ? '' : ' stolen'), role: 'status' });
    const stage = h('div.mon-stage', null, h('div.mon-rays'), h('div.mon-ring'), crown('mon-crown'), h('div.mon-banner', null, h('strong', null, words.title), h('span', null, words.line)));
    for (let i = 0; i < SPARKS; i += 1) {
      const spark = h('i.mon-spark');
      const angle = (i / SPARKS) * Math.PI * 2;
      const far = 160 + ((i * 53) % 190);
      spark.setAttribute('style', `--x: ${Math.round(Math.cos(angle) * far)}px; --y: ${Math.round(Math.sin(angle) * far)}px; --late: ${(i % 7) * 60}ms`);
      stage.append(spark);
    }
    show.append(stage);
    // On the new monarch's own screen it takes the whole window; elsewhere it plays over their board.
    if (words.kind !== 'mine') {
      const area = parts.opponentArea(now) ?? parts.root.querySelector<HTMLElement>(`.seat-area[data-seat="${now}"]`) ?? (now === view.seat ? parts.own : null);
      const at = centre(area);
      if (at) stage.setAttribute('style', `left: ${Math.round(at.x)}px; top: ${Math.round(at.y)}px`);
    }
    // A stolen crown flies from the old head to the new one.
    if (was !== null) {
      const from = centre(seatPlateOf(parts, was, view.seat));
      const to = centre(seatPlateOf(parts, now, view.seat));
      if (from && to) {
        const flight = crown('mon-flight');
        flight.setAttribute('style', `left: ${from.x}px; top: ${from.y}px; --dx: ${to.x - from.x}px; --dy: ${to.y - from.y}px`);
        show.append(flight);
      }
    }
    document.body.append(show);
    showing = show;
    timer = setTimeout(clear, SHOW_MS);
  }

  return {
    update(view) {
      if (!view.started) return;
      const monarch = view.monarch ?? null;
      // The crown moved meanwhile: a second click would now mean something else.
      if (armed !== null && last !== undefined && monarch !== last) arm(null);
      for (const p of view.players) {
        const plate = seatPlateOf(parts, p.seat, view.seat);
        const worn = monarch === p.seat;
        plate?.classList.toggle('is-monarch', worn);
        // A rules game hands the crown out itself (and by a fix): no button there.
        let button = buttons.get(p.seat);
        if (!plate || ui.rules || watching()) {
          button?.remove();
          continue;
        }
        if (!button) {
          const seat = p.seat;
          button = h('button.btn.ghost.small.mon-take', { type: 'button', onclick: () => press(seat) });
          button.innerHTML = `${CROWN}<span class="mon-sure">Sure?</span>`;
          buttons.set(seat, button);
        }
        label(p.seat, button);
        button.setAttribute('aria-pressed', String(worn));
        const beside = plate.querySelector<HTMLElement>('.plate-id, .me-name') ?? plate;
        if (button.parentNode !== beside) beside.append(button);
      }
      if (last !== undefined && monarch !== last) {
        if (monarch === null) clear();
        else celebrate(view, last, monarch);
      }
      last = monarch;
    },
    destroy() {
      clear();
      clearTimeout(armedTimer);
      for (const button of buttons.values()) button.remove();
    },
  };
});
