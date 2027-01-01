// The sounds while the player is in another window. Windows then lets the page work only now and then
// (its timers fire about once a second, and what arrived meanwhile is handled in one go), while the
// sound card's clock runs on. Nothing here waits: the clock is the test's.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryStore } from '../data/kvStore.js';
import { fakeAudio, fakeWorkers, type FakeAudio } from './fakeAudio.js';
import type { SlotId } from './slots.js';

const pass = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
let sound: FakeAudio;
let workers: ReturnType<typeof fakeWorkers>;

/** The worker has made everything asked of it. */
const answer = async (): Promise<void> => {
  for (const { id } of workers[0]!.sent.splice(0)) workers[0]!.onmessage!({ data: { id, made: [new Float32Array(32_000), new Float32Array(32_000)] } });
  await pass();
};

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  sound = fakeAudio();
  workers = fakeWorkers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('table sounds that arrive together', () => {
  const SLOTS: SlotId[] = ['draw', 'creature', 'phase', 'damage', 'exiled', 'shuffle'];
  async function load() {
    const { AudioManager } = await import('./engine.js');
    const { SoundLibrary } = await import('./library.js');
    const manager = new AudioManager(new SoundLibrary(() => createMemoryStore()));
    manager.unlock();
    await pass();
    return manager;
  }

  it('follow one another, and the ones that would come late are left out', async () => {
    const manager = await load();
    // Made beforehand, so that only the timing is looked at.
    for (const slot of SLOTS) manager.play([slot]);
    await pass();
    await answer();
    await pass(5000);

    for (let second = 0; second < 5; second++) {
      sound.played.length = 0;
      const now = Date.now();
      // Six changes of the table handled in one go.
      for (const slot of SLOTS) manager.play([slot]);
      await pass();
      const at = sound.played.map((p) => p.at);
      expect(at.length).toBeGreaterThan(1);
      expect(at.length).toBeLessThanOrEqual(4);
      for (let i = 1; i < at.length; i++) expect(at[i]! - at[i - 1]!).toBeGreaterThan(0.12);
      expect(at.at(-1)! - at[0]!).toBeLessThanOrEqual(0.4);
      await pass(1000);
      expect(Date.now()).toBe(now + 1000);
    }
  });

  it('are not heard long after what they were for', async () => {
    const manager = await load();
    manager.play(['draw']);
    await pass(5000);
    await answer();
    expect(sound.played).toHaveLength(0);
    manager.play(['draw']);
    await pass();
    expect(sound.played).toHaveLength(1);
  });
});

describe('the other sounds', () => {
  it('of one kind are not stacked at one moment', async () => {
    const { audioContext } = await import('./context.js');
    const { fxSound } = await import('../ui/fx/sfx.js');
    audioContext();
    await pass();
    for (let i = 0; i < 5; i++) fxSound('anvil', 1);
    expect(sound.played).toHaveLength(1);
    // A wide combat in view keeps every blow.
    await pass(120);
    fxSound('anvil', 1);
    expect(sound.played).toHaveLength(2);
  });

  it('of the Store keep their distance without a timer, and many at once are capped', async () => {
    const { audioContext } = await import('./context.js');
    const { playSound } = await import('../store/audio.js');
    audioContext();
    await pass();
    playSound('sound-airhorn');
    playSound('sound-airhorn', 0.42);
    await pass();
    await answer();
    expect(sound.played).toHaveLength(2);
    expect(sound.played[1]!.at - sound.played[0]!.at).toBeCloseTo(0.42);

    await pass(10_000);
    sound.played.length = 0;
    for (let i = 0; i < 20; i++) playSound('sound-airhorn');
    await pass();
    expect(sound.played).toHaveLength(1);
  });

  it('of a movement on screen are silent while nobody can see it', async () => {
    const page = { hidden: true };
    vi.stubGlobal('document', page);
    const { audioContext } = await import('./context.js');
    const kit = await import('../ui/fx/kit.js');
    audioContext();
    await pass();
    kit.sound('ping');
    expect(sound.played).toHaveLength(0);
    page.hidden = false;
    kit.sound('ping');
    expect(sound.played).toHaveLength(1);
  });
});

describe('the context of the music', () => {
  it('is its own and holds more sound ready than that of the effects', async () => {
    const { audioContext, musicContext, MUSIC_LATENCY_S } = await import('./context.js');
    expect(musicContext()).not.toBe(audioContext());
    expect(musicContext()).toBe(musicContext());
    expect(sound.options).toEqual([{ latencyHint: MUSIC_LATENCY_S }, undefined]);
    // The shortest is about 0.01.
    expect(MUSIC_LATENCY_S).toBeGreaterThanOrEqual(0.1);
  });

  it('is woken by a gesture', async () => {
    sound = fakeAudio({ locked: true });
    const { musicContext, wakeMusic } = await import('./context.js');
    expect(wakeMusic()).toBe(true);
    const context = musicContext()!;
    expect(wakeMusic()).toBe(false);
    sound.unlock();
    expect(context.state).toBe('running');
    expect(wakeMusic()).toBe(true);
  });
});
