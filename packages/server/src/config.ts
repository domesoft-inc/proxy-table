// The server's settings from environment variables. Pure apart from path.resolve.
import path from 'node:path';
import type { ServerOptions } from './server.js';

export const DEFAULT_PORT = 8787;

/** The server limits a host may change; anything left out keeps the default in ServerOptions. */
export type LimitOptions = Pick<ServerOptions, 'maxRooms' | 'roomTtlMs' | 'soloRoomTtlMs' | 'maxSocketsPerAddress' | 'maxRoomCreatesPerMinute' | 'maxPlaymatBytesPerRoom'>;

export interface Config {
  port: number;
  /** STATIC_DIR, made absolute: serve the web client from here instead of the built-in one. */
  staticDir?: string;
  /** HOST: the one network address to listen on. Unset: all of them. */
  host?: string;
  limits: LimitOptions;
}

export type ConfigResult = { ok: true; config: Config } | { ok: false; errors: string[] };

/** Each has its row in the host settings of docs/PLAYING.md. */
export const LIMIT_VARIABLES: readonly (readonly [string, keyof LimitOptions])[] = [
  ['MAX_ROOMS', 'maxRooms'],
  ['ROOM_TTL_MS', 'roomTtlMs'],
  ['MAX_SOCKETS_PER_ADDRESS', 'maxSocketsPerAddress'],
  ['MAX_ROOM_CREATES_PER_MINUTE', 'maxRoomCreatesPerMinute'],
  ['SOLO_ROOM_TTL_MS', 'soloRoomTtlMs'],
  ['MAX_PLAYMAT_BYTES_PER_ROOM', 'maxPlaymatBytesPerRoom'],
];

const MAX_TIMER_MS = 2 ** 31 - 1;

/** Digits only: no sign, fraction, exponent or hex, and not too large to hold exactly. */
function wholeNumber(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const value = Number(raw);
  return Number.isSafeInteger(value) ? value : null;
}

/** An unset or blank variable means "use the default". Every bad value is reported, not just the first. */
export function readConfig(env: Record<string, string | undefined>): ConfigResult {
  const errors: string[] = [];
  const read = (name: string): string => (env[name] ?? '').trim();
  const number = (name: string, min: number, max: number, rule: string): number | undefined => {
    const raw = read(name);
    if (raw === '') return undefined;
    const value = wholeNumber(raw);
    if (value !== null && value >= min && value <= max) return value;
    errors.push(`${name} must be a whole number${rule} (got "${raw}").`);
    return undefined;
  };

  const config: Config = { port: number('PORT', 0, 65535, ' from 0 to 65535') ?? DEFAULT_PORT, limits: {} };
  const staticDir = read('STATIC_DIR');
  if (staticDir !== '') config.staticDir = path.resolve(staticDir);
  if (read('HOST') !== '') config.host = read('HOST');
  for (const [name, key] of LIMIT_VARIABLES) {
    const value = number(name, 1, Number.MAX_SAFE_INTEGER, ', 1 or more');
    if (value === undefined) continue;
    // A timer can wait no longer than this: a longer one would be cut short without a word.
    if (name.endsWith('_TTL_MS') && value > MAX_TIMER_MS) errors.push(`${name} must be at most ${MAX_TIMER_MS} (got "${read(name)}").`);
    else config.limits[key] = value;
  }

  return errors.length > 0 ? { ok: false, errors } : { ok: true, config };
}
