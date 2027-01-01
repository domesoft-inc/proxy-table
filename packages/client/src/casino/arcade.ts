// Opens an arcade machine or a table by itself, from the Games list. The 3D library is fetched only then.
import './casino.css';
import { button, make } from '../progress/ui.js';

export const openArcade = (kind: string) => (root: HTMLElement, onClose: () => void): void => {
  const wait = make('div', 'pg-page cs-scene cs-arcade-room');
  const said = make('p', 'cs-said', 'Setting it up…');
  wait.append(button('st-btn', '← Back', () => {
    wait.remove();
    onClose();
  }), said);
  root.append(wait);
  const failed = (): void => void (said.textContent = 'This computer cannot show this game: it needs 3D graphics.');
  import('./floor/arcade/alone.js').then(({ openAlone }) => {
    if (!wait.isConnected) return;
    try {
      openAlone(root, onClose, kind);
      wait.remove();
    } catch {
      failed();
    }
  }, failed);
};
