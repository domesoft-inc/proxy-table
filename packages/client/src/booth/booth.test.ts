// The booth in the app: how words become sounds, that only the right files are kept, and that lines are
// performed in order, with or without a voice. Nothing here fetches anything.
import { describe, expect, it } from 'vitest';
import type { BoothLine } from '@proxytable/shared';
import { createMemoryStore } from '../data/kvStore.js';
import { perform, voiced, type Stage } from '../ui/booth.js';
import { VOICE_FILES, voiceFile } from './files.js';
import { numbersOf, pieces, styleFor, trimmed } from './model.js';
import { numberWords, spelled, Speller } from './phonemes.js';

const speller = new Speller([
  { table: 'tˈAbᵊl', oak: 'ˈQk', heart: 'hˈɑːt', read: { DEFAULT: 'ɹˈiːd', VBD: 'ɹˈɛd' }, apple: 'ˈapᵊl', hate: 'hˈAt', Ann: 'ˈan', kiss: 'kˈɪs', four: 'fˈɔː' },
  { table: 'wrong', wolf: 'wˈʊlf', land: 'lˈand' },
]);

describe('words to sounds', () => {
  it('asks the first book first, then the next', () => {
    expect(speller.word('table')).toBe('tˈAbᵊl');
    expect(speller.word('Wolf')).toBe('wˈʊlf');
    expect(speller.word('ann')).toBe('ˈan');
    expect(speller.word('read')).toBe('ɹˈiːd');
  });
  it('knows the endings, and two words written as one', () => {
    expect(speller.word('tables')).toBe('tˈAbᵊlz');
    expect(speller.word("Ann's")).toBe('ˈanz');
    expect(speller.word('kisses')).toBe('kˈɪsɪz');
    expect(speller.word('hated')).toBe('hˈAtɪd');
    expect(speller.word('Oakheart')).toBe('ˈQkhˌɑːt');
  });
  it('makes something of any name at all', () => {
    for (const name of ['Zorblax', 'Quxthe', 'Ægir', 'X', 'Brrr']) expect(spelled(name)).toMatch(/\S/);
    expect(['Grox', 'Tyler', 'Caelan', 'Drake', 'Maro', 'Mark', 'Yargle', 'Grace'].map(spelled)).toEqual(['ɡɹˈɒks', 'tˈIlə', 'kˈAlan', 'dɹˈAk', 'mˈɑːɹɒ', 'mˈɑːk', 'jˈɑːɡᵊl', 'ɡɹˈas']);
  });
  it('says numbers, stops, and "the" before a vowel', () => {
    expect([0, 13, 40, 99, 100, 318].map(numberWords)).toEqual(['zero', 'thirteen', 'forty', 'ninety nine', 'one hundred', 'three hundred and eighteen']);
    expect(speller.say('The apple. The table, 4!')).toBe('ði ˈapᵊl. ðə tˈAbᵊl, fˈɔː!');
  });
  it('gives the model only what it knows', () => {
    expect(numbersOf('a☃b')).toHaveLength(2);
    expect(numbersOf('a'.repeat(900)).length).toBeLessThan(510);
  });
});

describe('sound', () => {
  it('mixes a speaker from voices by their shares', () => {
    const one = new Float32Array(512).fill(1), two = new Float32Array(512).fill(3);
    expect([...styleFor([[one, 0.5], [two, 0.5]], 9)].every((x) => x === 2)).toBe(true);
  });
  it('takes the silence off both ends', () => {
    const pcm = new Float32Array(20_000);
    pcm.fill(0.5, 8_000, 9_000);
    expect(trimmed(pcm)).toHaveLength(500 + 1_000 + 1_799);
    expect(trimmed(new Float32Array(100))).toHaveLength(0);
  });
  it('cuts his lines into sentences, and leaves hers whole', () => {
    expect(pieces('jarvis', 'One. Two! Three?')).toEqual(['One.', 'Two!', 'Three?']);
    expect(pieces('veronica', 'Well. No.')).toEqual(['Well. No.']);
  });
});

describe('the voice files', () => {
  const file = { url: 'https://example.test/v', bytes: 3, sha256: '039058c6f2c0cb492c533b0a4d14ef77cc0f78abccced5287d84a1a2011cfb81' };
  const reply = (bytes: number[]) => () => Promise.resolve(new Response(new Uint8Array(bytes)));
  it('are fetched once and then kept', async () => {
    const store = createMemoryStore();
    let asked = 0;
    const get = () => (asked++, reply([1, 2, 3])());
    await voiceFile(file, store, get);
    expect(new Uint8Array(await voiceFile(file, store, get))).toEqual(new Uint8Array([1, 2, 3]));
    expect(asked).toBe(1);
  });
  it('are refused when they are not the ones expected', async () => {
    for (const bytes of [[1, 2, 4], [1, 2]]) {
      const failed = await voiceFile(file, createMemoryStore(), reply(bytes)).then(() => false, () => true);
      expect(failed).toBe(true);
    }
  });
  it('are pinned to one version each', () => {
    for (const f of Object.values(VOICE_FILES)) expect(f.url).toMatch(/\/[0-9a-f]{40}\//);
  });
});

describe('a performance', () => {
  const lines: BoothLine[] = [{ who: 'jarvis', text: 'One. Two.' }, { who: 'veronica', text: 'Well. No.' }];
  const stage = () => {
    const log: string[] = [];
    const s: Stage = {
      play: (pcm) => (log.push('play ' + pcm.length), Promise.resolve()),
      show: (line) => void log.push(line ? 'show ' + line.who : 'end'),
      wait: (ms) => (ms === 1_000 || ms === 3_000 ? new Promise(() => {}) : Promise.resolve()),
    };
    return { s, log };
  };
  it('shows and says each line in turn', async () => {
    const { s, log } = stage();
    await perform(lines, voiced(lines, (_who, text) => Promise.resolve(new Float32Array(text.length))), 0, s, () => true);
    expect(log).toEqual(['show jarvis', 'play 4', 'play 4', 'show veronica', 'play 9', 'end']);
  });
  it('goes on with the words alone when there is no voice, or it fails', async () => {
    for (const say of [null, () => Promise.resolve(null), () => Promise.reject(new Error('no'))]) {
      const { s, log } = stage();
      await perform(lines, voiced(lines, say), 0, s, () => true);
      expect(log).toEqual(['show jarvis', 'show veronica', 'end']);
    }
  });
  it('does not hold the words back for a voice that is late', async () => {
    const { s, log } = stage();
    s.wait = () => Promise.resolve();
    await perform(lines, voiced(lines, () => new Promise(() => {})), 0, s, () => true);
    expect(log).toEqual(['show jarvis', 'show veronica', 'end']);
  });
  it('goes on without a later piece that does not come', async () => {
    const { s, log } = stage();
    s.wait = () => Promise.resolve();
    await perform(lines, [[Promise.resolve(new Float32Array(4)), new Promise(() => {})], [Promise.resolve(new Float32Array(9))]], 0, s, () => true);
    expect(log).toEqual(['show jarvis', 'play 4', 'show veronica', 'play 9', 'end']);
  });
  it('stops in the middle when the booth is closed', async () => {
    const { s, log } = stage();
    let open = true;
    s.play = () => (log.push('play'), (open = false), Promise.resolve());
    await perform(lines, voiced(lines, () => Promise.resolve(new Float32Array(5))), 0, s, () => open);
    expect(log).toEqual(['show jarvis', 'play', 'end']);
  });
});
