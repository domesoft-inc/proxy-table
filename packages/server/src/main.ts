// Command line entry: `npm run server`. Settings come from the environment (see config.ts): PORT,
// HOST, STATIC_DIR, MAX_ROOMS, ROOM_TTL_MS, MAX_SOCKETS_PER_ADDRESS, MAX_ROOM_CREATES_PER_MINUTE,
// SOLO_ROOM_TTL_MS, MAX_PLAYMAT_BYTES_PER_ROOM.
// Without STATIC_DIR the built client in packages/client/dist is served, when it exists.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startFromEnv } from './cli.js';
import { installCrashGuard } from './crashGuard.js';
import { stopOnSignals } from './stopOnSignals.js';

const clientDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'client', 'dist');

const guard = installCrashGuard({ events: process, log: (text, error) => console.error(text, error), failStart: () => process.exit(1) });

const server = await startFromEnv({
  env: process.env,
  client: existsSync(path.join(clientDist, 'index.html')) ? { staticDir: clientDist } : undefined,
  out: (line) => console.log(line),
  err: (line) => console.error(line),
});
if (!server) process.exit(1);
guard.started();
stopOnSignals(server);
