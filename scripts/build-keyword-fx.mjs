// Writes release/keyword-animations.html: the keyword example gallery as one file that opens by double click.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const client = path.join(root, 'packages', 'client');

const result = await build({
  configFile: false,
  root: client,
  logLevel: 'warn',
  build: { write: false, target: 'es2022', modulePreload: false, rollupOptions: { input: path.join(client, 'fx.html') } },
});
const output = (Array.isArray(result) ? result[0] : result).output;
const js = output.filter((f) => f.type === 'chunk').map((f) => f.code).join('\n');
const css = output.filter((f) => f.fileName.endsWith('.css')).map((f) => String(f.source)).join('\n');

const target = path.join(root, 'release', 'keyword-animations.html');
mkdirSync(path.dirname(target), { recursive: true });
writeFileSync(
  target,
  `<!doctype html>\n<html lang="en">\n<meta charset="UTF-8">\n<meta name="viewport" content="width=device-width, initial-scale=1.0">\n<title>Keyword animations · Proxy Table</title>\n<style>${css}</style>\n<main id="app"></main>\n<script type="module">${js.replaceAll('</script', '<\\/script')}</script>\n</html>\n`,
);
console.log(`keyword animations: ${target}`);
