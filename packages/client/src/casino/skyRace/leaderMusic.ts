// The leader's song. Every racer's song plays along, all but the leader's silent, so that a change of
// lead is heard at once. The songs are the in-game ones, made by a worker of this screen's own.
import { audioContext } from '../../audio/context.js';
import { duckMusic } from '../../audio/musicPlayer.js';
import { MUSIC_RATE, type SongId } from '../../audio/songList.js';
import { gainFor } from '../../audio/volumes.js';
import { createBuilder } from '../../store/sound/builder.js';
import type { TrackId } from '../../audio/music.js';

const FADE_S = 0.35;
const LEVEL = 0.8;

export interface LeaderMusic {
  lead(song: SongId): void;
  stop(): void;
}

export function leaderMusic(songs: readonly SongId[]): LeaderMusic {
  const silent: LeaderMusic = { lead: () => {}, stop: () => {} };
  const ctx = audioContext();
  if (!ctx || gainFor('music') <= 0) return silent;
  const build = createBuilder({ onPage: false });
  const voices = new Map<SongId, { gain: GainNode; source: AudioBufferSourceNode }>();
  let leading: SongId | null = null;
  let done = false;
  duckMusic(true);

  const mix = (): void => {
    // Until the leader's song is made, whatever was playing carries on.
    if (!leading || !voices.has(leading)) return;
    for (const [song, { gain }] of voices) {
      gain.gain.cancelScheduledValues(ctx.currentTime);
      gain.gain.setValueAtTime(gain.gain.value, ctx.currentTime);
      gain.gain.linearRampToValueAtTime(song === leading ? gainFor('music') * LEVEL : 0, ctx.currentTime + FADE_S);
    }
  };

  for (const song of songs) {
    const track: TrackId = song === 'march' ? 'calm' : `calm@${song}`;
    void build({ kind: 'music', track }).then((made) => {
      const loop = made as unknown as [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] | null;
      if (done || !loop) return;
      const buffer = ctx.createBuffer(2, loop[0].length, MUSIC_RATE);
      buffer.getChannelData(0).set(loop[0]);
      buffer.getChannelData(1).set(loop[1]);
      const gain = ctx.createGain();
      gain.gain.value = 0;
      gain.connect(ctx.destination);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.connect(gain);
      source.start();
      voices.set(song, { gain, source });
      mix();
    });
  }

  return {
    lead(song) {
      if (song === leading) return;
      leading = song;
      mix();
    },
    stop() {
      done = true;
      build.drop();
      for (const { gain, source } of voices.values()) {
        source.stop();
        gain.disconnect();
      }
      voices.clear();
      duckMusic(false);
    },
  };
}
