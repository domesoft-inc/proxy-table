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

  it('leaves the deck editor, the Store, the Inventory, the history and the scoreboard for when they are opened', () => {
    const later = ['ui/deckEditor/index.ts', 'store/store.ts', 'store/inventory.ts', 'store/chests/view.ts', 'progress/history.ts', 'progress/scoreboard.ts', 'progress/mvpCard.ts', 'ui/patchNotes.ts'];
    expect(names(atStart).filter((f) => later.includes(f) || f.startsWith('ui/deckEditor/'))).toEqual([]);
    // Each of them is still found from screens.ts, which fetches it.
    const screens = readFileSync(resolve(src, 'screens.ts'), 'utf8');
    for (const file of ['ui/deckEditor/index', 'store/store', 'store/inventory', 'progress/history', 'progress/scoreboard', 'progress/mvpCard', 'ui/patchNotes']) {
      expect(screens).toContain(`import('./${file}.js')`);
      expect(existsSync(resolve(src, `${file}.ts`))).toBe(true);
    }
  });

  it('has the item catalogue, with what the themes are called and nothing more of them', () => {
    expect(names(atStart)).toEqual(expect.arrayContaining(['store/apply.ts', 'store/wallet.ts', 'store/catalog.ts', 'set/uiThemeList.ts', 'store/sceneCss.ts']));
  });

  it('leaves the themes, their places and their scene for when a theme is worn or looked at', () => {
    // preview.ts and the chest opening show any item, a theme among them: they come when they are opened.
    const themes = ['store/content/themes.ts', 'store/content/themeSkin.ts', 'store/themeStage.ts', 'set/uiThemes.ts', 'store/preview.ts', 'store/chests/opening.ts'];
    expect(names(atStart).filter((f) => themes.includes(f) || f.startsWith('set/worlds/'))).toEqual([]);
    // Each is still found from apply.ts, which fetches them, and that brings the places with it.
    const apply = readFileSync(resolve(src, 'store/apply.ts'), 'utf8');
    for (const file of ['content/themes', 'content/themeSkin', 'themeStage']) {
      expect(apply).toContain(`import('./${file}.js')`);
      expect(existsSync(resolve(src, `store/${file}.ts`))).toBe(true);
    }
    expect(names(loadedWith(resolve(src, 'store/content/themes.ts')))).toEqual(expect.arrayContaining(['set/uiThemes.ts', 'set/worlds/places.ts', 'set/worlds/scene.ts']));
    expect(readFileSync(resolve(src, 'progress/ui.ts'), 'utf8')).toContain("import('../store/chests/opening.js')");
    // The store's own page shows every theme, so it has them with it.
    expect(names(loadedWith(resolve(src, 'store/store.ts')))).toContain('set/uiThemes.ts');
  });

  it('leaves the rules engine, the card-text compiler and the offline room for when they are needed', () => {
    const rules = names(atStart).filter((f) => f.startsWith('../../rules/src/'));
    // Only the small files the table's own controls use (ui/rules/basics.ts), and what those need.
    expect(rules).toEqual(expect.arrayContaining(['../../rules/src/state.ts', '../../rules/src/typeLine.ts']));
    expect(rules.filter((f) => f.startsWith('../../rules/src/text/') || f.startsWith('../../rules/src/effects') || /\/(index|engine|casting|triggers|combat|view)\.ts$/.test(f))).toEqual([]);
    expect(rules.length).toBeLessThan(12);
    expect(names(atStart).filter((f) => f.startsWith('../../server/') || f.startsWith('offline/') || f === 'ui/rules/tokenReader.ts')).toEqual([]);
    expect(names(loadedWith(resolve(src, 'offline/offlineRoom.ts')))).toEqual(expect.arrayContaining(['../../server/src/rooms.ts', '../../rules/src/engine.ts']));
    expect(names(loadedWith(resolve(src, 'ui/rules/tokenReader.ts')))).toContain('../../rules/src/text/compile.ts');
  });

  it('fetches the engine into the page for a token made by hand, and not for every rules game', () => {
    const reader = resolve(src, 'ui/rules/tokenText.ts');
    expect(atStart.has(reader)).toBe(true);
    // Whoever calls loadTokenReader fetches the engine there and then; withTokenReader is the way to it for a token.
    const callers = [...atStart].filter((f) => f.endsWith('.ts') && f !== reader && readFileSync(f, 'utf8').includes('loadTokenReader'));
    expect(names(callers)).toEqual([]);
  });

  it('has an offline room that runs in a page: none of its files imports Node or the socket library', () => {
    const files = [...loadedWith(resolve(src, 'offline/offlineRoom.ts'))].filter((f) => f.endsWith('.ts'));
    const outside = files.flatMap((f) => readText(readFileSync(f, 'utf8'), f).from.filter((spec) => spec.startsWith('node:') || spec === 'ws').map((spec) => relative(src, f) + ' imports ' + spec));
    expect(files.length).toBeGreaterThan(100);
    expect(outside).toEqual([]);
  });

  it('leaves the keyword explanations for when a card is first enlarged', () => {
    // hoverZoom.ts, with the panel, is part of the table and comes at the start; the dictionary does not.
    expect(names(atStart)).toContain('ui/keywordPanel.ts');
    expect(names(atStart).filter((f) => f.startsWith('keywordHelp/'))).toEqual([]);
    expect(readFileSync(resolve(src, 'ui/keywordPanel.ts'), 'utf8')).toContain("import('../keywordHelp/index.js')");
    expect(names(loadedWith(resolve(src, 'keywordHelp/index.ts')))).toContain('keywordHelp/dictionary.json');
    // The workshop fetches it with its list of keywords.
    const workshop = names(loadedWith(resolve(src, 'ui/workshop/workshop.ts')));
    expect(workshop.filter((f) => f.startsWith('keywordHelp/') || f === 'ui/workshop/keywordDialog.ts')).toEqual([]);
  });

  it('leaves the engine alone in the lobby until the computer player builds a deck', () => {
    const engine = (files: Iterable<string>): string[] => names(files).filter((f) => /^\.\.\/\.\.\/rules\/src\/(engine|effects|text\/compile)\.ts$/.test(f));
    // The waiting room with its computer player's panel is there at the start, without the engine.
    expect(names(atStart)).toEqual(expect.arrayContaining(['ui/botPanel.ts', 'ui/botDecks.ts']));
    expect(engine(atStart)).toEqual([]);
    // A precon or one of his own files needs no engine; only building a deck does, and that comes last.
    const decks = readFileSync(resolve(src, 'ui/botDecks.ts'), 'utf8');
    const fetched = [...decks.matchAll(/await import\('([^']+)'\)/g)].map((m) => m[1]);
    expect(fetched).toEqual(['../../../rules/src/bot/precons.js', '@proxytable/rules/bot/decks']);
    expect(engine(loadedWith(resolve(packages, 'rules/src/bot/precons.ts')))).toEqual([]);
    expect(engine(loadedWith(resolve(packages, 'rules/src/bot/decks.ts')))).not.toEqual([]);
    expect(decks.indexOf('index.listDecks()')).toBeLessThan(decks.indexOf("import('@proxytable/rules/bot/decks')"));
  });

  it('leaves what makes the music and the sounds to the sound worker', () => {
    expect(names(atStart)).toEqual(expect.arrayContaining(['audio/songList.ts', 'store/sound/builder.ts']));
    expect(names(atStart).filter((f) => ['audio/music.ts', 'store/sound/render.ts', 'store/sound/recipes.ts'].includes(f) || f.startsWith('audio/songs/'))).toEqual([]);
    expect(names(loadedWith(resolve(src, 'store/sound/soundWorker.ts')))).toEqual(expect.arrayContaining(['audio/music.ts', 'store/sound/recipes.ts']));
  });

  it('never waits at the top of a file, so two chunks cannot wait for each other', () => {
    const all = new Set(atStart);
    // What a screen brings with it is loaded while the first chunk may still be asked for more.
    for (const later of ['ui/deckEditor/index.ts', 'store/store.ts', 'store/inventory.ts', 'progress/history.ts', 'progress/scoreboard.ts', 'progress/mvpCard.ts', 'store/content/themes.ts', 'store/content/themeSkin.ts', 'store/themeStage.ts', 'store/chests/opening.ts', 'store/sound/render.ts', 'offline/offlineRoom.ts', 'ui/rules/tokenReader.ts', 'keywordHelp/index.ts']) {
      for (const file of loadedWith(resolve(src, later))) all.add(file);
    }
    expect(names([...all].filter((file) => readFile(file).waitsAtTop))).toEqual([]);
  });
});
