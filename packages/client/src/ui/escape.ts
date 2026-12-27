// What Escape closes at the table when several things are open: only the one opened last. Each panel
// that floats without taking the keyboard to itself registers here instead of listening on its own.
import { isConfirmOpen } from './confirm.js';
import { isMenuOpen } from './menus.js';
import { isSettingsOpen } from './settingsDialog.js';

export interface EscapeLayer {
  /** Says whether it is open now. Saying so again changes nothing: it keeps its place in the order. */
  set(open: boolean): void;
}

/** The open ones, the last opened at the end. */
const stack: { close(): void }[] = [];

const onKey = (e: KeyboardEvent): void => {
  if (e.key !== 'Escape' || e.defaultPrevented) return;
  // A menu, the Settings window or a question lies over everything here and closes itself.
  if (coverOpen()) return;
  const top = stack.at(-1);
  if (!top) return;
  e.preventDefault();
  top.close();
};

/**
 * Whether a menu, the Settings window or a question is open. Each lies over everything here and
 * closes itself on Escape, so nothing that Escape closes through this order may open over one.
 */
export const coverOpen = (): boolean => isMenuOpen() || isSettingsOpen() || isConfirmOpen();

/** Whether anything that Escape closes through this order is open: the press is then for the one opened last. */
export const escapeLayerOpen = (): boolean => stack.length > 0;

/** Something Escape can close. `close` must end in `set(false)`, at once or when the server has answered. */
export function escapeLayer(close: () => void): EscapeLayer {
  const layer = { close };
  return {
    set(open) {
      const at = stack.indexOf(layer);
      if (open === at >= 0) return;
      if (open) stack.push(layer);
      else stack.splice(at, 1);
      // Before the menu's and the windows' own handlers, so it still sees what was open at the press.
      if (stack.length > 0) document.addEventListener('keydown', onKey, true);
      else document.removeEventListener('keydown', onKey, true);
    },
  };
}
