// What the app loads before the home screen. The screens that open over it (screens.ts) are fetched
// when they are first opened, so nothing reached from main.ts by ordinary imports may import them;
// and no file loaded at the start may wait at its top level, which is what would let a chunk that is
// fetched later and the chunk that fetches it wait for each other for ever.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseAst } from 'vite';
import { describe, expect, it } from 'vitest';

const src = dirname(fileURLToPath(import.meta.url));
const packages = resolve(src, '../..');

function fileOf(from: string, spec: string): string | null {
  const scoped = /^@proxytable\/(\w+)$/.exec(spec);
  if (scoped) return resolve(packages, scoped[1]!, 'src/index.ts');
  if (!spec.startsWith('.')) return null;
  const path = resolve(dirname(from), spec.replace(/\?.*$/, ''));
  return [path.replace(/\.js$/, '.ts'), path].find((p) => existsSync(p)) ?? null;
}

interface Read {
  /** Files it imports in the ordinary way: they are loaded with it. */
  imports: string[];
  /** Whether it waits for something outside any function. */
  waitsAtTop: boolean;
}

/** A node of the parsed file; only its `type` and what hangs under it are looked at. */
interface Node {
  type: string;
  [key: string]: unknown;
}
const isNode = (value: unknown): value is Node => typeof value === 'object' && value !== null && typeof (value as Node).type === 'string';
const FUNCTIONS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression', 'StaticBlock']);

function readText(text: string, name: string): { from: string[]; waitsAtTop: boolean } {
  const program = parseAst(text, { lang: 'ts' }, name) as unknown as Node & { body: Node[] };
  const from: string[] = [];
  for (const statement of program.body) {
    const source = statement.source as { value?: unknown } | null | undefined;
    const kind = statement.type === 'ImportDeclaration' ? statement.importKind : statement.exportKind;
    // `import type` and `export type` leave nothing behind when the file is built.
    if (/^(Import|ExportNamed|ExportAll)Declaration$/.test(statement.type) && typeof source?.value === 'string' && kind !== 'type') from.push(source.value);
  }
  let waitsAtTop = false;
  const look = (node: Node): void => {
    if (FUNCTIONS.has(node.type)) return;
    if (node.type === 'AwaitExpression' || (node.type === 'ForOfStatement' && node.await === true)) waitsAtTop = true;
    for (const child of Object.values(node)) {
      if (Array.isArray(child)) child.filter(isNode).forEach(look);
      else if (isNode(child)) look(child);
    }
  };
  look(program);
  return { from, waitsAtTop };
}

const read = new Map<string, Read>();
function readFile(file: string): Read {
  const known = read.get(file);
  if (known) return known;
  const found: Read = { imports: [], waitsAtTop: false };
  read.set(file, found);
  if (!file.endsWith('.ts')) return found;
  const { from, waitsAtTop } = readText(readFileSync(file, 'utf8'), file);
  found.waitsAtTop = waitsAtTop;
  found.imports = from.map((spec) => fileOf(file, spec)).filter((target): target is string => target !== null);
  return found;
}

function loadedWith(start: string): Set<string> {
  const seen = new Set<string>();
  const todo = [start];
  for (let file = todo.pop(); file; file = todo.pop()) {
    if (seen.has(file)) continue;
    seen.add(file);
    todo.push(...readFile(file).imports);
  }
  return seen;
}

const atStart = loadedWith(resolve(src, 'main.ts'));
const names = (files: Iterable<string>): string[] => [...files].map((f) => relative(src, f).replaceAll('\\', '/')).sort();

describe('what is loaded when the app starts', () => {
  it('reads the files it is asked about', () => {
    expect(atStart.size).toBeGreaterThan(100);
    expect(names(atStart)).toContain('ui/lobby.ts');
    expect(names(atStart)).toContain('store/catalog.ts');
    // The check below can tell a file that waits at its top from one that waits inside a function,
    // and an import of types from an import of code.
    const probe = (text: string): boolean => readText(text, 'probe.ts').waitsAtTop;
    expect(readText("import type { A } from './a.js';\nimport { b } from './b.js';\nexport * from './c.js';", 'probe.ts').from).toEqual(['./b.js', './c.js']);
    expect(probe('const x = await load();')).toBe(true);
    expect(probe('if (ready) { for await (const x of xs) use(x); }')).toBe(true);
    expect(probe('async function f() { await load(); }\nconst g = async () => { await load(); };\nvoid f();')).toBe(false);
  });

  it('leaves the deck editor, the Store, the Inventory, the hub, the history and the scoreboard for when they are opened', () => {
    const later = ['ui/deckEditor/index.ts', 'store/store.ts', 'store/inventory.ts', 'store/chests/view.ts', 'progress/hub.ts', 'progress/history.ts', 'progress/scoreboard.ts', 'progress/mvpCard.ts'];
    expect(names(atStart).filter((f) => later.includes(f) || f.startsWith('ui/deckEditor/'))).toEqual([]);
    // Each of them is still found from screens.ts, which fetches it.
    const screens = readFileSync(resolve(src, 'screens.ts'), 'utf8');
    for (const file of ['ui/deckEditor/index', 'store/store', 'store/inventory', 'progress/hub', 'progress/history', 'progress/scoreboard', 'progress/mvpCard']) {
      expect(screens).toContain(`import('./${file}.js')`);
      expect(existsSync(resolve(src, `${file}.ts`))).toBe(true);
    }
  });

  it('has the item catalogue and the themes it is made from, which the first screen needs at once', () => {
    expect(names(atStart)).toEqual(expect.arrayContaining(['store/apply.ts', 'store/wallet.ts', 'store/catalog.ts', 'store/content/themes.ts', 'set/uiThemes.ts']));
  });

  it('never waits at the top of a file, so two chunks cannot wait for each other', () => {
    const all = new Set(atStart);
    // What a screen brings with it is loaded while the first chunk may still be asked for more.
    for (const later of ['ui/deckEditor/index.ts', 'store/store.ts', 'store/inventory.ts', 'progress/hub.ts', 'progress/history.ts', 'progress/scoreboard.ts', 'progress/mvpCard.ts']) {
      for (const file of loadedWith(resolve(src, later))) all.add(file);
    }
    expect(names([...all].filter((file) => readFile(file).waitsAtTop))).toEqual([]);
  });
});
