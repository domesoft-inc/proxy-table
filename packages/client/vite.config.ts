import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
// @ts-expect-error: a plain script with no types; it runs only on the dev server.
import { xpTestingData } from '../../scripts/card-data.mjs';

// The client always talks to `/ws` on the host that served it. The game server takes it there
// directly; the dev server (`npm run client`) forwards it to `npm run server` (port 8787, or
// GAME_PORT). Not PORT: tools that start dev servers set that to the dev server's own port.
const gameServer = `http://127.0.0.1:${process.env.GAME_PORT || 8787}`;

// Relative base so the built client works from the game server's root and from any static host path.
// The version of the whole app, for what writes it down (src/appVersion.ts).
const { version } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));

export default defineConfig({
  plugins: [xpTestingData()],
  define: { __APP_VERSION__: JSON.stringify(version) },
  base: './',
  build: { target: 'es2022' },
  worker: { format: 'es' },
  server: { proxy: { '/ws': { target: gameServer, ws: true } } },
});
