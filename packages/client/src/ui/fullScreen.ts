// Full screen: the app's own window, or in a browser the page. F11 does it in the app; a browser has
// that key itself.
import { isDesktopApp } from '../net/serverAddress.js';

const appWindow = async () => (await import('@tauri-apps/api/window')).getCurrentWindow();

export const isFullScreen = async (): Promise<boolean> => (isDesktopApp() ? (await appWindow()).isFullscreen() : !!document.fullscreenElement);

export async function toggleFullScreen(): Promise<void> {
  if (!isDesktopApp()) return document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
  const own = await appWindow();
  await own.setFullscreen(!(await own.isFullscreen()));
}

export function listenForF11(): void {
  // On the window, ahead of screens that keep the keys to themselves.
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'F11') return;
    e.preventDefault();
    e.stopPropagation();
    if (!e.repeat) void toggleFullScreen().catch((error) => console.error('Full screen did not work.', error));
  }, { capture: true });
}
