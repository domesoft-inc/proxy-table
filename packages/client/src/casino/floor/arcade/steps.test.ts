import { describe, expect, it } from 'vitest';
import { createMemoryStore } from '../../../data/kvStore.js';
import { ENOUGH, FULL, chartsFor, readOsu, readStepmania, scoreOf, tidy, worthOf, type Note } from './charts.js';
import { songsIn, songShelf, type Piece } from './songShelf.js';
import { keyName, roundOf, settingsOf, type Steps } from './steps.js';

const osu = (mode: number, objects: string[], keys = 4): string => `osu file format v14\r\n\r\n[General]\r\nAudioFilename: Some Song.mp3\r\nMode: ${mode}\r\n\r\n[Metadata]\r\nTitle:Made Up\r\nArtist:Nobody\r\nVersion:Another\r\n\r\n[Difficulty]\r\nCircleSize:${keys}\r\nSliderMultiplier:2\r\n\r\n[TimingPoints]\r\n0,500,4,2,0,60,1,0\r\n4000,-200,4,2,0,60,0,0\r\n\r\n[HitObjects]\r\n${objects.join('\r\n')}\r\n`;
const piece = (name: string, text = 'x'): Piece => ({ name, read: async () => new Blob([text]) });

describe('the songs of Step Riot', () => {
  it('reads the columns and the held notes of an osu!mania map', () => {
    const song = readOsu(osu(3, ['64,192,1000,1,0,0:0:0:0:', '192,192,1500,1,0', '320,192,2000,128,0,3000:0:0:0:0:', '448,192,2000,1,0']))!;
    expect(song).toMatchObject({ title: 'Made Up', artist: 'Nobody', audio: 'Some Song.mp3' });
    expect(song.charts[0]).toEqual({ name: 'Another', notes: [[1, 0, 0], [1.5, 1, 0], [2, 2, 3], [2, 3, 0]] });
    // Seven columns are laid over four arrows.
    const seven = readOsu(osu(3, [0, 1, 2, 3, 4, 5, 6].map((c) => `${Math.floor((c * 512) / 7) + 36},192,${1000 + c * 300},1,0`), 7))!;
    expect(seven.charts[0]!.notes.map((n) => n[1])).toEqual([0, 0, 1, 1, 2, 2, 3]);
  });

  it('makes steps of the circles, sliders and spinners of an ordinary map, and of a drum map', () => {
    const notes = readOsu(osu(0, ['10,50,1000,1,0', '500,50,1500,5,0', '300,50,2000,2,0,L|400:50,2,200', '300,50,4500,2,0,L|400:50,1,200', '256,192,8000,12,0,9000']))!.charts[0]!.notes;
    expect(notes.slice(0, 2)).toEqual([[1, 0, 0], [1.5, 3, 0]]);
    // 200 long twice over, at 200 a beat of half a second; then at half the speed.
    expect(notes[2]).toEqual([2, 2, 3]);
    expect(notes[3]).toEqual([4.5, 2, 5.5]);
    expect(notes[4]![2]).toBe(9);
    const drum = readOsu(osu(1, ['0,0,1000,1,0', '0,0,1300,1,8', '0,0,1600,1,0', '0,0,1900,1,2']))!.charts[0]!.notes.map((n) => n[1]);
    expect(drum.map((w) => w === 0 || w === 3)).toEqual([false, true, false, true]);
    expect(readOsu('hello')).toBeNull();
  });

  it('reads a StepMania song: its speeds, its stops, its offset, and only the charts for four arrows', () => {
    const sm = (notes: string): string => `#TITLE:Made Up;\n#ARTIST:Nobody;\n#MUSIC:song.ogg;\n#OFFSET:-0.5;\n#BPMS:0=120,4=60;\n#STOPS:6=1;\n//---- a remark ----\n${notes}`;
    const chart = '1000\n0100\n0010\n0001\n,\n2000\n0100\n3M00\n0011\n';
    const song = readStepmania(sm(`#NOTES:\n dance-single:\n :\n Hard:\n 9:\n 0,0:\n${chart};\n#NOTES:\n dance-double:\n :\n Hard:\n 9:\n 0,0:\n10000000\n;`))!;
    expect(song.charts).toHaveLength(1);
    expect(song.charts[0]).toEqual({ name: 'Hard 9', notes: [[0.5, 0, 0], [1, 1, 0], [1.5, 2, 0], [2, 3, 0], [2.5, 0, 4.5], [3.5, 1, 0], [6.5, 2, 0], [6.5, 3, 0]] });
    const ssc = readStepmania(sm(`#NOTEDATA:;\n#STEPSTYPE:dance-single;\n#DIFFICULTY:Easy;\n#METER:2;\n#NOTES:\n${chart};`))!;
    expect(ssc.charts[0]).toEqual({ name: 'Easy 2', notes: song.charts[0]!.notes });
  });

  it('puts maps and their music together, and takes music alone where there are no maps', async () => {
    const maps = [piece('a/one.osu', osu(3, ['64,192,1000,1,0'])), piece('a/two.osu', osu(3, Array.from({ length: 9 }, (_, i) => `64,192,${1000 + i * 500},1,0`))), piece('a/some song.mp3'), piece('a/hit.wav')];
    const found = await songsIn(maps);
    expect(found.songs).toHaveLength(1);
    expect(found.songs[0]!.music.name).toBe('a/some song.mp3');
    // The one with a single step is no chart.
    expect(found.songs[0]!.charts.map((c) => c.notes.length)).toEqual([9]);
    const lost = await songsIn([maps[1]!]);
    expect([lost.songs, lost.problems[0]]).toEqual([[], 'Made Up: its music, Some Song.mp3, was not among the files. Pick it along with the map.']);
    expect((await songsIn([piece('My tune.ogg'), piece('cover.png')])).songs.map((s) => s.title)).toEqual(['My tune']);
  });

  it('hears where music strikes, and always makes the same steps of it', () => {
    const rate = 22050;
    const samples = new Float32Array(rate * 20);
    for (let beat = 0; beat < 36; beat++) for (let i = 0; i < rate * 0.1; i++) samples[Math.round((1 + beat * 0.5) * rate) + i] = Math.sin((i / rate) * 2 * Math.PI * (beat % 2 ? 900 : 80)) * Math.exp(-i / 500);
    const charts = chartsFor(samples, rate);
    expect(charts.map((c) => c.name)).toEqual(['Easy', 'Medium', 'Hard']);
    for (const { notes } of charts) {
      expect(new Set(notes.map((n) => n[0])).size).toBe(36);
      notes.forEach((n) => expect(Math.abs(((n[0] - 1) * 2) % 1 - 0.5)).toBeGreaterThan(0.42));
    }
    expect(chartsFor(samples, rate)).toEqual(charts);
    expect(chartsFor(new Float32Array(rate * 5), rate)[2]!.notes).toEqual([]);
  });

  it('keeps a player\'s songs, and lets go of them', async () => {
    const shelf = songShelf(createMemoryStore());
    const buffer = { length: 10, sampleRate: 22050, numberOfChannels: 1, getChannelData: () => new Float32Array(10) };
    const audio = { decodeAudioData: async () => buffer } as unknown as BaseAudioContext;
    const map = new File([osu(3, Array.from({ length: 9 }, (_, i) => `64,192,${1000 + i * 500},1,0`))], 'x.osu');
    const came = await shelf.add([map, new File(['mp3'], 'Some Song.mp3')], audio);
    expect(came.said).toBe('Added Made Up.');
    const own = (await shelf.songs()).filter((s) => s.own);
    expect(own).toEqual([{ id: came.first, title: 'Made Up', artist: 'Nobody', charts: ['Another'], own: true }]);
    expect((await shelf.load(own[0]!.id, audio)).charts[0]!.notes).toHaveLength(9);
    await shelf.remove(own[0]!.id);
    expect((await shelf.songs()).some((s) => s.own)).toBe(false);
    await expect(shelf.load(own[0]!.id, audio)).rejects.toThrow('not here any more');
    expect((await shelf.add([new File(['zzzz'], 'bad.osz')], audio)).said).toContain('not a zip');
  });
});

describe('a round of Step Riot', () => {
  const still = [false, false, false, false];
  const on = (way: number): boolean[] => still.map((_, i) => i === way);
  const many: Note[] = Array.from({ length: ENOUGH }, (_, i) => [1 + i * 0.3, i % 4, 0]);
  function play(notes: Note[], off: number): Steps {
    const round = roundOf(notes, 'Made Up', 1);
    const s = round.fresh();
    notes.forEach(([at, way]) => round.step(s, at + off, on(way), still));
    round.step(s, notes.at(-1)![0] + 5, still, still);
    return s;
  }

  it('is worth the same for any whole song, less for late steps, and little for a song of few', () => {
    expect(play(many, 0)).toMatchObject({ score: FULL, over: true, most: ENOUGH, tally: [ENOUGH, 0, 0, 0] });
    expect(play(many, 0.07).score).toBe(FULL * 0.7);
    expect(play(many, 0.12).score).toBe(FULL * 0.35);
    expect(play(many.slice(0, 15), 0).score).toBe(FULL / 10);
    expect(scoreOf(0, 0)).toBe(0);
  });

  it('counts a step not taken, and nothing for pressing away', () => {
    const round = roundOf([[1, 2, 0]], '', 1);
    const s = round.fresh();
    expect(round.step(s, 1, on(0), still)).toEqual(['empty']);
    expect(round.step(s, 1.3, still, still)).toEqual(['miss']);
    expect(s).toMatchObject({ score: 0, tally: [0, 0, 0, 1] });
  });

  it('asks for a long arrow to be held to its end, all but a moment', () => {
    const long: Note[] = [[1, 1, 2]];
    expect(worthOf(long)).toBe(2);
    const run = (letGo: number): Steps => {
      const round = roundOf(long, '', 1);
      const s = round.fresh();
      round.step(s, 1, on(1), on(1));
      for (let t = 1.05; t < 2.2; t += 0.05) round.step(s, t, still, t < letGo ? on(1) : still);
      return s;
    };
    expect(run(3).tally).toEqual([2, 0, 0, 0]);
    expect(run(1.95).tally).toEqual([2, 0, 0, 0]);
    expect(run(1.5)).toMatchObject({ tally: [1, 0, 0, 1], good: 1 });
  });

  it('sends those who watch only the steps in sight', () => {
    const round = roundOf(Array.from({ length: 3000 }, (_, i) => [i * 0.05, i % 4, 0]), '', 0.5);
    const s = round.fresh();
    round.step(s, 40, still, still);
    expect(s.notes.length).toBeLessThanOrEqual(90);
    expect(s.notes.at(-1)![0]).toBeGreaterThan(40);
  });

  it('drops doubles, and steps on an arrow still held', () => {
    expect(tidy([[1, 0, 2], [1.5, 0, 0], [1, 0, 0], [1.5, 1, 1.55], [NaN, 1, 0], [3, 7, 0]])).toEqual([[1, 0, 2], [1.5, 1, 0]]);
  });

  it('takes any four keys but the ones the window needs', () => {
    expect(settingsOf({ keys: ['KeyZ', 'KeyX', 'Period', 'Slash'], speed: 9, late: 'x' })).toMatchObject({ keys: ['KeyZ', 'KeyX', 'Period', 'Slash'], speed: 3, late: 0 });
    for (const keys of [['KeyA', 'KeyA', 'KeyB', 'KeyC'], ['Escape', 'KeyA', 'KeyB', 'KeyC'], ['KeyA'], 'x']) expect(settingsOf({ keys }).keys).toEqual(['KeyD', 'KeyF', 'KeyJ', 'KeyK']);
    expect(['KeyQ', 'Digit4', 'Semicolon', 'ShiftLeft', 'Space', 'Numpad4'].map(keyName)).toEqual(['Q', '4', ';', 'Left Shift', 'Space', 'Num 4']);
  });
});
