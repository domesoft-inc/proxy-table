// Runs the tests of the packages this branch touches, and of the packages that use those. Changes
// not committed yet count too. When it is not sure what a change can break, it runs every test.
//   node scripts/affected.mjs
// The `branch tests` workflow runs it on a push to a branch. It never stands in for the whole suite,
// which the `tests` workflow runs on pull requests and on main.
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * For every package, the packages whose tests a change in it can break: itself and all that use it,
 * directly or not. affected.test.mjs compares this with the imports in the code.
 */
export const AFFECTS = {
  shared: ['shared', 'rules', 'server', 'client'],
  rules: ['rules', 'server', 'client'],
  server: ['server', 'client'],
  client: ['client'],
  // It has no tests of its own; the client's read its settings.
  desktop: ['client'],
};

const isDoc = (file) => file.startsWith('docs/') || /^[^/]+\.md$/.test(file);

/** The packages to test for these changed files (paths from the root), or 'all' for the whole suite. */
export function affectedPackages(files) {
  const found = new Set();
  for (const file of files) {
    if (isDoc(file)) continue;
    const name = /^packages\/([^/]+)\//.exec(file)?.[1];
    // Workflows, root settings, scripts, tools and a package not listed above: anything may change.
    if (name === undefined || !Object.hasOwn(AFFECTS, name)) return 'all';
    for (const p of AFFECTS[name]) found.add(p);
  }
  return [...found].sort();
}

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/** What git prints, or null when it fails. */
function git(...args) {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return r.status === 0 ? r.stdout : null;
}

/** The files that differ from where this branch left main, or null when that cannot be told. */
function changedFiles() {
  const base = git('merge-base', 'origin/main', 'HEAD')?.trim();
  if (!base) return null;
  // Without renames, a file that moved counts under its old path and its new one.
  const changed = git('diff', '--name-only', '--no-renames', '-z', base);
  const added = git('ls-files', '--others', '--exclude-standard', '-z');
  if (changed === null || added === null) return null;
  return (changed + added).split('\0').filter((f) => f !== '');
}

function main() {
  const files = changedFiles();
  const packages = files === null ? 'all' : affectedPackages(files);
  if (packages.length === 0) {
    console.log('affected: no change that a test covers');
    return 0;
  }
  console.log('affected: ' + (packages === 'all' ? 'every test' : packages.join(', ')));
  const filters = packages === 'all' ? [] : packages.map((p) => `packages/${p}/`);
  return spawnSync(process.execPath, [join(root, 'node_modules/vitest/vitest.mjs'), 'run', ...filters], { cwd: root, stdio: 'inherit' }).status ?? 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main();
