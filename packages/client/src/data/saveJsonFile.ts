// Hands the player a file of their own: a download in a browser, the system's "Save as" window in
// the desktop app. Works over plain http://.
import { isDesktopApp } from '../net/serverAddress.js';

/** False when they cancelled. words: the "Save as" window's title and what it calls the file. */
export async function saveJsonFile(text: string, name: string, words: { title: string; kind: string }): Promise<boolean> {
  if (isDesktopApp()) return (await import('../desktop/profileFile.js')).saveBackup(text, name, words);
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return true;
}
