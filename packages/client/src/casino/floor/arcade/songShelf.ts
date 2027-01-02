// The songs of Step Riot: the app's own soundtrack, and whatever the player has added from their
// computer. Their songs stay in this browser's storage and are never sent anywhere.
import { MUSIC_RATE, SONGS, type SongId } from '../../../audio/songList.js';
import type { TrackId } from '../../../audio/music.js';
import { defaultStore, type KeyValueStore } from '../../../data/kvStore.js';
import { createBuilder } from '../../../store/sound/builder.js';
import { zipEntries } from '../../../workshop/zip.js';
import { chartsFor, readOsu, readStepmania, type Chart, type SongFile } from './charts.js';

export interface Song {
  id: string;
  title: string;
  artist: string;
  /** The names of its charts, easiest first. */
  charts: string[];
  own: boolean;
}
interface Kept { id: string; title: string; artist: string; charts: Chart[] }
/** A song ready to play. */
export interface Loaded { buffer: AudioBuffer; charts: Chart[] }

const SHELF = 'stepriot.songs';
const musicKey = (id: string): string => `stepriot.music.${id}`;
/** A song with fewer steps than this is none. */
const FEW = 8;
const SOUND = /\.(mp3|ogg|oga|opus|wav|m4a|aac|flac)$/i;
const BIG = 400_000_000;

const HOUSE: Record<SongId, string> = { march: 'March to the Table', storm: 'Storm Front', dunes: 'Dune Runner', tavern: 'Tavern Brawl', clockwork: 'Clockwork Heart', ball: 'Midnight Ball', deep: 'The Deep', neon: 'Neon Alley' };
/** The soundtrack is written at these three levels; the steps are worked out from it. */
const HOUSE_CHARTS = ['Easy', 'Medium', 'Hard'];

const base = (path: string): string => path.replace(/\\/g, '/').split('/').at(-1)!;
const folder = (path: string): string => path.replace(/\\/g, '/').split('/').slice(0, -1).join('/');
const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/** One file of what was handed over, by its name. */
export interface Piece { name: string; read(): Promise<Blob> }

/** The songs in a heap of files: maps with the music they name, and music without a map. */
export async function songsIn(pieces: readonly Piece[]): Promise<{ songs: (SongFile & { music: Piece })[]; problems: string[] }> {
  const songs: (SongFile & { music: Piece })[] = [];
  const problems: string[] = [];
  const used = new Set<Piece>();
  const sounds = pieces.filter((p) => SOUND.test(p.name));
  // StepMania's newer kind of file says all that the older beside it does.
  const newer = new Set(pieces.filter((p) => /\.ssc$/i.test(p.name)).map((p) => p.name.replace(/\.ssc$/i, '').toLowerCase()));
  for (const piece of pieces) {
    const kind = /\.(osu|sm|ssc)$/i.exec(piece.name)?.[1]?.toLowerCase();
    if (!kind || (kind === 'sm' && newer.has(piece.name.replace(/\.sm$/i, '').toLowerCase()))) continue;
    const text = await (await piece.read()).text();
    const song = kind === 'osu' ? readOsu(text) : readStepmania(text);
    if (!song) {
      problems.push(`${base(piece.name)} could not be read.`);
      continue;
    }
    const music = sounds.find((p) => same(base(p.name), base(song.audio)) && folder(p.name) === folder(piece.name)) ?? sounds.find((p) => same(base(p.name), base(song.audio)));
    if (!music) {
      problems.push(`${song.title}: its music, ${base(song.audio)}, was not among the files. Pick it along with the map.`);
      continue;
    }
    used.add(music);
    const charts = song.charts.filter((c) => c.notes.length >= FEW);
    // An osu! song has a file for each of its maps.
    const before = songs.find((s) => s.music === music);
    if (before) before.charts.push(...charts);
    else songs.push({ ...song, charts, music });
  }
  const mapped = songs.length > 0 || problems.length > 0;
  // Music beside maps is a hit sound or a preview, not a song.
  if (!mapped) for (const music of sounds) if (!used.has(music)) songs.push({ title: base(music.name).replace(SOUND, ''), artist: '', audio: base(music.name), charts: [], music });
  for (const song of songs) song.charts.sort((a, b) => a.notes.length - b.notes.length);
  return { songs, problems };
}

/** Both sides of a sound as one. */
export function mono(buffer: Pick<AudioBuffer, 'numberOfChannels' | 'getChannelData' | 'length'>): Float32Array {
  const out = new Float32Array(buffer.length);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const side = buffer.getChannelData(c);
    for (let i = 0; i < out.length; i++) out[i]! += side[i]! / buffer.numberOfChannels;
  }
  return out;
}

export interface Shelf {
  songs(): Promise<Song[]>;
  load(id: string, audio: BaseAudioContext): Promise<Loaded>;
  /** Adds what is in these files; what to tell the player, and the first song added. */
  add(files: readonly File[], audio: BaseAudioContext): Promise<{ said: string; first: string | null }>;
  remove(id: string): Promise<void>;
}

export function songShelf(store: KeyValueStore = defaultStore()): Shelf {
  const build = createBuilder({ onPage: false });
  /** The last song played, so that playing it again does not wait. */
  let last: { id: string; loaded: Loaded } | null = null;
  const kept = async (): Promise<Kept[]> => {
    const saved = await store.get<Kept[]>(SHELF);
    return Array.isArray(saved) ? saved : [];
  };
  /** Twice through the song, the second time with everything in. */
  async function house(song: SongId, audio: BaseAudioContext): Promise<Loaded> {
    const names = ['calm', 'tense', 'battle', 'onslaught'] as const;
    const layers = [];
    for (const name of names) layers.push(await build({ kind: 'music', track: (song === 'march' ? name : `${name}@${song}`) as TrackId }));
    if (layers.some((l) => !l)) throw new Error('The soundtrack could not be made here. Try one of your own songs.');
    const long = layers[0]![0].length;
    const buffer = audio.createBuffer(2, long * 2, MUSIC_RATE);
    const loud = [0.9, 0.7, 0.75, 0.65];
    for (const side of [0, 1] as const) {
      const out = buffer.getChannelData(side);
      layers.forEach((layer, k) => {
        const from = layer![side];
        for (let pass = k < 3 ? 0 : 1; pass < 2; pass++) for (let i = 0; i < Math.min(long, from.length); i++) out[pass * long + i]! += from[i]! * loud[k]!;
      });
    }
    return { buffer, charts: chartsFor(mono(buffer), MUSIC_RATE) };
  }
  return {
    async songs() {
      const own = (await kept()).map((s): Song => ({ id: s.id, title: s.title, artist: s.artist, charts: s.charts.map((c) => c.name), own: true }));
      return [...SONGS.map((id): Song => ({ id: `house:${id}`, title: HOUSE[id], artist: '', charts: HOUSE_CHARTS, own: false })), ...own];
    },
    async load(id, audio) {
      if (last?.id === id) return last.loaded;
      last = null;
      let loaded: Loaded;
      const song = SONGS.find((s) => `house:${s}` === id);
      if (song) loaded = await house(song, audio);
      else {
        const it = (await kept()).find((s) => s.id === id);
        const music = it && (await store.get<Blob>(musicKey(id)));
        if (!it || !music) throw new Error('That song is not here any more.');
        loaded = { buffer: await audio.decodeAudioData(await music.arrayBuffer()), charts: it.charts };
      }
      last = { id, loaded };
      return loaded;
    },
    async add(files, audio) {
      const problems: string[] = [];
      const added: Kept[] = [];
      const heaps: Piece[][] = [files.filter((f) => !/\.(osz|zip|smzip)$/i.test(f.name)).map((f) => ({ name: f.webkitRelativePath || f.name, read: async () => f }))];
      for (const file of files) {
        if (!/\.(osz|zip|smzip)$/i.test(file.name)) continue;
        if (file.size > BIG) {
          problems.push(`${file.name} is too large.`);
          continue;
        }
        try {
          heaps.push(await zipEntries(file));
        } catch (error) {
          problems.push(`${file.name}: ${error instanceof Error ? error.message : 'could not be read.'}`);
        }
      }
      for (const heap of heaps) {
        if (!heap.length) continue;
        const found = await songsIn(heap);
        problems.push(...found.problems);
        for (const song of found.songs) {
          try {
            const music = await song.music.read();
            const buffer = await audio.decodeAudioData(await music.arrayBuffer());
            const charts = song.charts.length ? song.charts : chartsFor(mono(buffer), buffer.sampleRate).filter((c) => c.notes.length >= FEW);
            if (!charts.length) {
              problems.push(`${song.title}: there is no beat in it to step to.`);
              continue;
            }
            const id = `own:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
            await store.set(musicKey(id), music);
            added.push({ id, title: song.title.slice(0, 80), artist: song.artist.slice(0, 80), charts });
          } catch {
            problems.push(`${song.title}: its music could not be read or saved.`);
          }
        }
      }
      if (added.length) await store.update<Kept[]>(SHELF, (was) => [...(Array.isArray(was) ? was : []), ...added]);
      const said = [added.length ? `Added ${added.map((s) => s.title).slice(0, 3).join(', ')}${added.length > 3 ? ` and ${added.length - 3} more` : ''}.` : '', ...problems.slice(0, 3)].filter(Boolean).join(' ');
      return { said: said || 'There is no song in that.', first: added[0]?.id ?? null };
    },
    async remove(id) {
      if (last?.id === id) last = null;
      await store.update<Kept[]>(SHELF, (was) => (Array.isArray(was) ? was : []).filter((s) => s.id !== id));
      await store.del(musicKey(id));
    },
  };
}
