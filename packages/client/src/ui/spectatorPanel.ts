// The watcher's controls in the side panel: whose side to look from, and two switches. Built once
// and updated in place, so a click is never lost while the game moves on underneath.
import { h, setChildren } from './dom.js';

export interface SpectatorState {
  names: readonly string[];
  /** Which of them are out of the game: their buttons stay, greyed. */
  out?: readonly boolean[];
  /** The side watched from; null: the whole table. */
  chosen: number | null;
  /** The whole table can be chosen (a free table). */
  whole: boolean;
  allCursors: boolean;
  autoFollow: boolean;
  /** Draw the followed player's open windows. */
  windows: boolean;
  /** Their pointed card as large as one's own enlarged card. */
  bigPreview: boolean;
}

export interface SpectatorActions {
  choose(seat: number | null): void;
  allCursors(on: boolean): void;
  autoFollow(on: boolean): void;
  windows(on: boolean): void;
  bigPreview(on: boolean): void;
}

export function createSpectatorPanel(actions: SpectatorActions): { element: HTMLElement; update(state: SpectatorState): void } {
  const row = h('div.pov-row');
  const toggle = (label: string, change: (on: boolean) => void) => {
    const box = h('input', { type: 'checkbox' });
    box.addEventListener('change', () => change(box.checked));
    return { box, label: h('label.check', null, box, label) };
  };
  const all = toggle('Show all player cursors', (on) => actions.allCursors(on));
  const follow = toggle('Auto-follow active turn', (on) => actions.autoFollow(on));
  const windows = toggle('Show their menus and windows', (on) => actions.windows(on));
  const big = toggle('Large card preview', (on) => actions.bigPreview(on));
  const element = h('div.pov-bar', null, row, h('span.panel-title', null, 'Spectator controls'), all.label, follow.label, windows.label, big.label);

  let buttons = new Map<number | null, HTMLElement>();
  let built = '';
  return {
    element,
    update(state) {
      const key = JSON.stringify([state.names, state.whole]);
      if (key !== built) {
        built = key;
        const button = (seat: number | null, label: string): HTMLElement => h('button.btn.small.pov-choice', { type: 'button', onclick: () => actions.choose(seat) }, label);
        buttons = new Map([...(state.whole ? [[null, button(null, 'Whole table')] as const] : []), ...state.names.map((name, seat) => [seat, button(seat, name)] as const)]);
        setChildren(row, [h('span.muted', null, 'View'), ...buttons.values()]);
      }
      for (const [seat, button] of buttons) {
        button.setAttribute('aria-pressed', String(seat === state.chosen));
        if (seat === null) continue;
        const out = state.out?.[seat] === true;
        const label = state.names[seat] + (out ? ' (out)' : '');
        if (button.textContent !== label) button.textContent = label;
        button.classList.toggle('out', out);
        button.title = out ? 'Out of the game. You can still look from their side.' : '';
      }
      all.box.checked = state.allCursors;
      follow.box.checked = state.autoFollow;
      windows.box.checked = state.windows;
      big.box.checked = state.bigPreview;
    },
  };
}
