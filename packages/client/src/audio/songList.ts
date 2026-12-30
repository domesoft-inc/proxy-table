// The in-game songs by name and which of them a room plays, apart from the songs themselves: the page
// needs only this, and the sound worker has the rest (audio/music.ts).

/** Samples a second in the background tracks: the same number as in songs/synth.ts, which imports nothing. */
export const MUSIC_RATE = 44100;

/** The in-game songs. A game plays one of them: the room says which (songFor). */
export const SONGS = ['march', 'storm', 'dunes', 'tavern', 'clockwork', 'ball', 'deep', 'neon'] as const;
export type SongId = (typeof SONGS)[number];

/** The song of the game in this room: everyone there, watchers too, works it out from the code alone. */
export function songFor(room: string): SongId {
  // FNV-1a, so that codes a letter apart land far apart.
  let hash = 0x811c9dc5;
  for (let i = 0; i < room.length; i++) hash = Math.imul(hash ^ room.charCodeAt(i), 0x01000193) >>> 0;
  return SONGS[hash % SONGS.length]!;
}
