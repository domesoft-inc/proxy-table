import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { LIMIT_VARIABLES, readConfig } from './config.js';
import { DEFAULT_MAX_PLAYMAT_BYTES_PER_ROOM } from './playmats.js';

type Env = Record<string, string | undefined>;
const errorsFor = (env: Env): string[] => {
  const result = readConfig(env);
  return result.ok ? [] : result.errors;
};

describe('readConfig', () => {
  it.each<[string, Env, unknown]>([
    ['nothing set: port 8787 and every limit at its default', {}, { port: 8787, limits: {} }],
    ['empty and blank values as not set', { PORT: '', STATIC_DIR: '  ', MAX_ROOMS: ' ', ROOM_TTL_MS: '', HOST: '  ' }, { port: 8787, limits: {} }],
    ['STATIC_DIR and HOST without their spaces', { STATIC_DIR: ' site ', HOST: ' 127.0.0.1 ' }, { port: 8787, staticDir: path.resolve('site'), host: '127.0.0.1', limits: {} }],
    ['a number without its spaces (cmd.exe keeps the one before "&&")', { PORT: '9000 ', MAX_ROOMS: ' 5' }, { port: 9000, limits: { maxRooms: 5 } }],
    ['port 0 (any free port)', { PORT: '0' }, { port: 0, limits: {} }],
    ['port 65535', { PORT: '65535' }, { port: 65535, limits: {} }],
    [
      'the port, the static directory and every limit',
      { PORT: '9000', STATIC_DIR: 'site', MAX_ROOMS: '20', ROOM_TTL_MS: '60000', MAX_SOCKETS_PER_ADDRESS: '40', MAX_ROOM_CREATES_PER_MINUTE: '30' },
      { port: 9000, staticDir: path.resolve('site'), limits: { maxRooms: 20, roomTtlMs: 60_000, maxSocketsPerAddress: 40, maxRoomCreatesPerMinute: 30 } },
    ],
  ])('reads %s', (_, env, config) => {
    expect(readConfig(env)).toEqual({ ok: true, config });
  });

  it.each(['ROOM_TTL_MS', 'SOLO_ROOM_TTL_MS'])('refuses a %s longer than a timer can wait, rather than cutting it short', (name) => {
    expect(errorsFor({ [name]: '2147483647' })).toEqual([]);
    expect(errorsFor({ [name]: '2147483648' })).toEqual([`${name} must be at most 2147483647 (got "2147483648").`]);
  });

  it('reads the two limits of a room waiting alone and of its playmats', () => {
    expect(readConfig({ SOLO_ROOM_TTL_MS: '60000', MAX_PLAYMAT_BYTES_PER_ROOM: '2000000' })).toEqual({ ok: true, config: { port: 8787, limits: { soloRoomTtlMs: 60_000, maxPlaymatBytesPerRoom: 2_000_000 } } });
  });

  it.each(['abc', '-1', '1.5', '65536', '0x50', '1e3', 'Infinity', 'NaN'])('refuses PORT=%s, naming it', (value) => {
    expect(errorsFor({ PORT: value })).toEqual([`PORT must be a whole number from 0 to 65535 (got "${value}").`]);
  });

  it.each(['MAX_ROOMS', 'ROOM_TTL_MS', 'MAX_SOCKETS_PER_ADDRESS', 'MAX_ROOM_CREATES_PER_MINUTE'])(
    'refuses a %s that is not a whole number of at least 1',
    (name) => {
      for (const value of ['lots', '0', '-5', '2.5', 'Infinity', '99999999999999999999']) {
        const errors = errorsFor({ [name]: value });
        expect(errors, `${name}=${value}`).toHaveLength(1);
        expect(errors[0]).toContain(`${name} must be a whole number, 1 or more (got "${value}")`);
      }
    },
  );

  it('has every limit in the table for hosts, with the real default for playmats', () => {
    const doc = readFileSync(new URL('../../../docs/PLAYING.md', import.meta.url), 'utf8');
    const row = (name: string): string | undefined => doc.split('\n').find((line) => line.startsWith(`| \`${name}\` |`));
    for (const [name] of LIMIT_VARIABLES) expect(row(name), name).toBeDefined();
    expect(row('MAX_PLAYMAT_BYTES_PER_ROOM')).toContain(`| ${DEFAULT_MAX_PLAYMAT_BYTES_PER_ROOM} (`);
  });

  it('reports every bad value at once', () => {
    expect(errorsFor({ PORT: 'x', MAX_ROOMS: 'y' })).toHaveLength(2);
  });
});
