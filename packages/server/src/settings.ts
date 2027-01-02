// The room's settings: what a player may choose in the lobby, and the one default that depends on how
// many are seated. Pure, because game.ts also runs in the browser demo.
import { DEFAULT_SETTINGS, LIMITS, RULES_LIMITS, seatLimit, type GameSettings } from '@proxytable/shared';
import * as v from './validate.js';

/** What has been chosen. `skipFirstDraw` stays unset until someone picks it. */
export type ChosenSettings = Omit<GameSettings, 'skipFirstDraw'> & { skipFirstDraw?: boolean };

const validLife = (x: unknown): x is number => v.intIn(x, 1, 1000);
const validPlayers = (x: unknown): x is number => v.intIn(x, 2, LIMITS.maxPlayers);
const FLAGS = ['autoUntap', 'autoDraw', 'skipFirstDraw'] as const;
/** Rules rooms only: seconds, 0 for off. */
const TIMERS = ['absentSeconds', 'turnTimerSeconds'] as const;
/** `freeMulligans` of -1 means: back to the usual rule. */
const validFree = (x: unknown): x is number => v.intIn(x, -1, 7);
const validSeconds = (x: unknown): x is number => v.intIn(x, 0, RULES_LIMITS.maxTimerSeconds);
/** A disconnected player gets a minute to come back before the game answers for them. */
export const DEFAULT_ABSENT_SECONDS = 60;

/** The choices a game starts with; anything missing or out of range keeps the default. */
export function initialSettings(given: Partial<GameSettings> = {}): ChosenSettings {
  const s = { ...DEFAULT_SETTINGS, ...given };
  const chosen: ChosenSettings = {
    startingLife: validLife(s.startingLife) ? s.startingLife : DEFAULT_SETTINGS.startingLife,
    autoUntap: s.autoUntap === true,
    autoDraw: s.autoDraw === true,
  };
  if (given.skipFirstDraw !== undefined) chosen.skipFirstDraw = given.skipFirstDraw === true;
  if (validFree(given.freeMulligans) && given.freeMulligans >= 0) chosen.freeMulligans = given.freeMulligans;
  if (validPlayers(given.maxPlayers)) chosen.maxPlayers = given.maxPlayers;
  // Only a rules room has these, so a manual room's settings (and views) are exactly as they were.
  if (given.mode === 'rules') {
    chosen.mode = 'rules';
    chosen.absentSeconds = validSeconds(given.absentSeconds) ? given.absentSeconds : DEFAULT_ABSENT_SECONDS;
    chosen.turnTimerSeconds = validSeconds(given.turnTimerSeconds) ? given.turnTimerSeconds : 0;
  }
  return chosen;
}

/** The settings in force: unless someone turns it off, the first player skips the first draw. */
export function settingsFor(chosen: ChosenSettings): GameSettings {
  return { ...chosen, skipFirstDraw: chosen.skipFirstDraw ?? true };
}

/** How one value reads in the log. */
function describe(key: keyof GameSettings, value: number | boolean | string | undefined): string {
  if (key === 'startingLife') return `starting life ${value}`;
  if (key === 'maxPlayers') return `up to ${value} players`;
  if (key === 'freeMulligans') return value === undefined ? 'the usual mulligan rule' : `${value} free mulligan${value === 1 ? '' : 's'}`;
  if (key === 'absentSeconds') return value ? `answers for an away player after ${value} s` : 'no answers for away players';
  if (key === 'turnTimerSeconds') return value ? `turn timer ${value} s` : 'turn timer off';
  if (key === 'skipFirstDraw') return value ? 'first player skips the first draw' : 'first player draws on the first turn';
  return `automatic ${key === 'autoUntap' ? 'untap' : 'draw'} ${value ? 'on' : 'off'}`;
}

/**
 * Applies a `settings` message: the new choices, and a note for each value in force that changed.
 * Null, with nothing applied, when a field is bad or there is none.
 */
export function changeSettings(
  chosen: ChosenSettings,
  message: Record<string, unknown>,
): { chosen: ChosenSettings; notes: string[] } | null {
  const next: ChosenSettings = { ...chosen };
  let named = 0;
  if (message.startingLife !== undefined) {
    if (!validLife(message.startingLife)) return null;
    next.startingLife = message.startingLife;
    named += 1;
  }
  for (const key of FLAGS) {
    const value = message[key];
    if (value === undefined) continue;
    if (typeof value !== 'boolean') return null;
    next[key] = value;
    named += 1;
  }
  if (message.maxPlayers !== undefined) {
    if (!validPlayers(message.maxPlayers)) return null;
    next.maxPlayers = message.maxPlayers;
    named += 1;
  }
  if (message.freeMulligans !== undefined) {
    if (!validFree(message.freeMulligans)) return null;
    if (message.freeMulligans < 0) delete next.freeMulligans;
    else next.freeMulligans = message.freeMulligans;
    named += 1;
  }
  const timers = chosen.mode === 'rules' ? TIMERS : [];
  for (const key of timers) {
    const value = message[key];
    if (value === undefined) continue;
    if (!validSeconds(value)) return null;
    next[key] = value;
    named += 1;
  }
  if (named === 0) return null;

  const before = settingsFor(chosen);
  const after = settingsFor(next);
  const changed = (['startingLife', ...FLAGS, 'freeMulligans', ...timers] as const).filter((key) => before[key] !== after[key]);
  const notes = changed.map((key) => describe(key, after[key]));
  if (seatLimit(before) !== seatLimit(after)) notes.unshift(describe('maxPlayers', after.maxPlayers));
  return { chosen: next, notes };
}
