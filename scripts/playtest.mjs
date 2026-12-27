// `node scripts/playtest.mjs`: starts the game server and the dev client on this computer only and
// prints the two addresses to try changes at. Ctrl+C stops both.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const env = { ...process.env, HOST: '127.0.0.1' };
const run = (args, cwd) => spawn(process.execPath, args, { cwd, env, stdio: 'inherit' });

const started = [
  run([root + 'node_modules/tsx/dist/cli.mjs', 'packages/server/src/main.ts'], root),
  run([root + 'node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5199', '--strictPort'], root + 'packages/client'),
];
for (const child of started) child.on('exit', () => process.exit(1));
process.on('exit', () => started.forEach((child) => child.kill()));
process.on('SIGINT', () => process.exit(0));

setTimeout(() => {
  console.log('\nPlaytest table (cards, pop-up, reflow, log):  http://127.0.0.1:5199/?demo=playtest');
  console.log('Lobby and watching (use two windows):         http://127.0.0.1:5199/?fixtures\n');
}, 3000);
