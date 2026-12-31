// Writes release/proxy-table-demo.html (not committed): the test page as one file that opens by
// double click, to send to people who are testing. `npm run demo`.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const client = path.join(root, 'packages', 'client');
const { version } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));

// Sounds are made, and the offline game is played, by workers, which a lone file cannot fetch: they
// go inside the file too.
const WORKERS = [
  ['store/sound/builder.ts', 'soundWorker'],
  ['offline/workerRoom.ts', 'offlineWorker'],
];
const inlineWorkers = {
  name: 'inline-workers',
  enforce: 'pre',
  transform(code, id) {
    const found = WORKERS.find(([file]) => id.replaceAll('\\', '/').endsWith('/' + file));
    if (!found) return null;
    const [file, worker] = found;
    const started = `new Worker(new URL('./${worker}.ts', import.meta.url), { type: 'module' })`;
    if (!code.includes(started)) throw new Error(file + ' no longer starts its worker as build-demo expects.');
    return `import Inlined from './${worker}.ts?worker&inline';\n${code.replace(started, 'new Inlined()')}`;
  },
};

const result = await build({
  plugins: [inlineWorkers],
  configFile: false,
  root: client,
  logLevel: 'warn',
  mode: 'development',
  // The test page and its test profile are for development builds only.
  define: { __APP_VERSION__: JSON.stringify(version), 'import.meta.env.DEV': 'true' },
  build: {
    write: false,
    target: 'es2022',
    modulePreload: false,
    cssCodeSplit: false,
    // Every picture goes inside the file.
    assetsInlineLimit: () => true,
    rollupOptions: { input: path.join(client, 'src', 'demo', 'fileDemo.ts'), output: { codeSplitting: false } },
  },
});
const output = (Array.isArray(result) ? result[0] : result).output;
const js = output.filter((f) => f.type === 'chunk').map((f) => f.code).join('\n');
const css = output.filter((f) => f.fileName.endsWith('.css')).map((f) => String(f.source)).join('\n');

const target = path.join(root, 'release', 'proxy-table-demo.html');
mkdirSync(path.dirname(target), { recursive: true });
writeFileSync(
  target,
  `<!doctype html>\n<html lang="en">\n<meta charset="UTF-8">\n<meta name="viewport" content="width=device-width, initial-scale=1.0">\n<title>Proxy Table demo</title>\n<style>${css}</style>\n<div id="app"></div>\n<script type="module">${js.replaceAll('</script', '<\\/script')}</script>\n</html>\n`,
);
console.log(`demo: ${target}`);
