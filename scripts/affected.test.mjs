import { globSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { AFFECTS, affectedPackages } from './affected.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

describe('affectedPackages', () => {
  it.each([
    ['a shared file', ['packages/shared/src/mana.ts'], ['client', 'rules', 'server', 'shared']],
    ['a shared fixture', ['packages/shared/fixtures/sample.cod'], ['client', 'rules', 'server', 'shared']],
    ['the rules engine', ['packages/rules/src/engine.ts'], ['client', 'rules', 'server']],
    ['the server', ['packages/server/src/game.ts'], ['client', 'server']],
    ['the client', ['packages/client/src/main.ts'], ['client']],
    ['the desktop shell', ['packages/desktop/src-tauri/tauri.conf.json'], ['client']],
    ['two packages', ['packages/client/src/main.ts', 'packages/server/src/game.ts'], ['client', 'server']],
    ['a package and a doc', ['docs/PLAYING.md', 'packages/client/src/main.ts'], ['client']],
    ['only docs', ['docs/PLAYING.md', 'README.md'], []],
    ['nothing', [], []],
  ])('%s', (_what, files, packages) => {
    expect(affectedPackages(files)).toEqual(packages);
  });

  it.each([
    '.github/workflows/test.yml', 'package.json', 'package-lock.json', 'tsconfig.base.json', 'vitest.config.ts', 'vitest.setup.ts',
    'scripts/affected.mjs', 'tools/new/thing.ts', 'packages/newcomer/src/index.ts', 'packages/constructor/x.ts', 'packages/stray.ts', 'some/readme.md',
  ])('%s runs everything, whatever else changed', (file) => {
    expect(affectedPackages([file])).toBe('all');
    expect(affectedPackages(['docs/PLAYING.md', 'packages/client/src/main.ts', file])).toBe('all');
  });
});

it('AFFECTS knows every use of one package by another', () => {
  // As '@proxytable/rules', '../../../server/src/game.js' or 'packages/desktop/src-tauri/tauri.conf.json'.
  const USES = /['"`](?:@proxytable\/(\w+)|(?:\.\.\/|packages\/)+(\w+)\/(?:src|fixtures|src-tauri)\/)/g;
  const uses = new Set();
  for (const path of globSync('packages/*/src/**/*.ts', { cwd: root })) {
    const file = path.replaceAll('\\', '/');
    for (const m of readFileSync(join(root, file), 'utf8').matchAll(USES)) uses.add(`${file.split('/')[1]} uses ${m[1] ?? m[2]}`);
  }
  // If the search itself broke it would find nothing, and nothing missing.
  expect([...uses]).toEqual(expect.arrayContaining(['client uses desktop', 'client uses server', 'rules uses shared', 'server uses rules']));
  const known = Object.entries(AFFECTS).flatMap(([used, users]) => users.map((user) => `${user} uses ${used}`));
  expect([...uses].filter((use) => !known.includes(use))).toEqual([]);
});
