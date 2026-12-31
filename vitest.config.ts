import { globSync, readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

// The rules engine and the shared logic are pure (CLAUDE.md), so their test files share one loaded
// copy of the modules in each worker instead of loading the whole engine again for every file. A file
// there that replaces modules, spies, or fakes timers or globals changes what the next file would
// see, so it is found by its text and gets a module state of its own. So does every client and server
// file: the client's screens keep state in their modules and on a fake page, and the server's test
// kit closes its servers in a hook that is only set when the kit is loaded.
const CHANGES_MODULES = /\bvi\.(?!fn\b|mocked\b)\w/;
const pure = globSync('packages/{rules,shared}/src/**/*.test.ts', { cwd: import.meta.dirname }).map((file) => file.replaceAll('\\', '/'));
const alone = pure.filter((file) => CHANGES_MODULES.test(readFileSync(new URL(file, import.meta.url), 'utf8')));

export default defineConfig({
  test: {
    setupFiles: ['./vitest.setup.ts'],
    // The whole-game tests of packages/rules take a few seconds each; on a busy or slower machine
    // the 5 s default failed them though nothing was wrong.
    testTimeout: 30_000,
    hookTimeout: 60_000,
    projects: [
      { extends: true, test: { name: 'pure', include: ['packages/{rules,shared}/src/**/*.test.ts'], exclude: alone, isolate: false } },
      { extends: true, test: { name: 'isolated', include: ['packages/{client,server}/src/**/*.test.ts', 'scripts/*.test.mjs', ...alone] } },
    ],
  },
});
