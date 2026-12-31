// F14 of a review: the computer player is a door of its own into the package ("@proxytable/rules/bot").
// Node's own loader is asked, for the order in which modules that import each other are run is its.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

it('the computer player is loaded without the engine being loaded before it', () => {
  const door = new URL('./index.ts', import.meta.url).href;
  const said = execFileSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', 'const m = await import(' + JSON.stringify(door) + '); console.log(typeof m.decide)'], { cwd: fileURLToPath(new URL('.', import.meta.url)), encoding: 'utf8' });
  expect(said.trim()).toBe('function');
}, 30_000);
