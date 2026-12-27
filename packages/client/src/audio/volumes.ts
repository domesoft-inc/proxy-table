// Volume and mute per group, kept in preferences.
import { getPref, setPref } from '../prefs.js';
import type { VolumeId } from './slots.js';

export const VOLUMES_KEY = 'audio.volumes';

export interface Volume {
  /** 0 to 100. */
  level: number;
  muted: boolean;
}

/** Where a slider stands until the player moves it: the music starts quieter than the sounds. */
const startAt = (id: VolumeId): number => (id === 'music' ? 40 : 70);

export function getVolume(id: VolumeId): Volume {
  const stored = getPref<Partial<Record<VolumeId, Partial<Volume>>>>(VOLUMES_KEY, {})[id];
  const level = stored?.level;
  return {
    level: typeof level === 'number' && Number.isFinite(level) ? Math.max(0, Math.min(100, level)) : startAt(id),
    muted: stored?.muted === true,
  };
}

export function setVolume(id: VolumeId, change: Partial<Volume>): void {
  setPref(VOLUMES_KEY, { ...getPref<Record<string, unknown>>(VOLUMES_KEY, {}), [id]: { ...getVolume(id), ...change } });
}

/** The gain, 0 to 1, for a sound of this group, or for the music. */
export function gainFor(group: Exclude<VolumeId, 'master'>): number {
  const master = getVolume('master');
  const own = getVolume(group);
  return master.muted || own.muted ? 0 : (master.level / 100) * (own.level / 100);
}
