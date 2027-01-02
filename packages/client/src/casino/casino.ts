// The casino, opened from the main menu: a floor to walk in first person, or the same games as a list.
// Each game takes the screen until Back.
import './casino.css';
import { getPref, setPref } from '../prefs.js';
import { make } from '../progress/ui.js';
import { openLobby } from './lobby.js';

const VIEW = 'casino.view';

/** Whether this machine can draw the floor, and has the keyboard and mouse to walk it. */
function canWalk(): boolean {
  try {
    if (matchMedia('(pointer: coarse)').matches) return false;
    const gl = document.createElement('canvas').getContext('webgl2');
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return !!gl;
  } catch {
    return false;
  }
}

export function openCasino(root: HTMLElement, onClose: () => void): void {
  if (!canWalk()) return openLobby(root, onClose);
  const list = (): void => {
    setPref(VIEW, 'list');
    openLobby(root, onClose, walk);
  };
  const walk = (): void => {
    setPref(VIEW, undefined);
    const wait = make('div', 'pg-page cs-scene');
    wait.append(make('p', 'cs-said', 'Opening the doors…'));
    root.append(wait);
    // Fetched only now: the 3D library is larger than the rest of the casino together.
    import('./floor/floor.js').then(
      ({ openFloor }) => {
        // The casino was closed while it loaded.
        if (!wait.isConnected) return;
        wait.remove();
        openFloor(root, onClose, list).catch((error: unknown) => {
          console.warn('The hall could not be opened.', error);
          root.querySelector('.cs-3d')?.remove();
          openLobby(root, onClose, walk);
        });
      },
      () => {
        if (!wait.isConnected) return;
        wait.remove();
        openLobby(root, onClose, walk);
      },
    );
  };
  if (getPref<string>(VIEW, '') === 'list') openLobby(root, onClose, walk);
  else walk();
}
