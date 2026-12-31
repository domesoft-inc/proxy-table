import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeAudio, fakeWorkers } from '../audio/fakeAudio.js';

// Fresh modules for each test: the sounds already made and the audio context live in them.
async function load() {
  const { Mix } = await import('./sound/dsp.js');
  const { setVolume } = await import('../audio/volumes.js');
  const { render } = await import('./sound/render.js');
  const audio = await import('./audio.js');
  return { ...audio, take: (id: string) => render(audio.requestFor(id)), setVolume, built: vi.spyOn(Mix.prototype, 'render') };
}
/** A take in a few numbers: thousands of samples make an unreadable failure. */
const print = (channels: readonly Float32Array[] | null) => channels?.map((c) => [c.length, c.reduce((a, v, i) => a + v * (i % 97), 0)]);
/** Lets everything due within `ms` happen. */
const pass = (ms = 50) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('playing a soundboard sound', () => {
  it('computes nothing on the page: a worker makes it, and it plays when it is ready', async () => {
    const { played } = fakeAudio();
    const workers = fakeWorkers();
    const { playSound, built } = await load();
    playSound('sound-coin');
    await pass();
    expect(built).not.toHaveBeenCalled();
    expect(workers).toHaveLength(1);
    expect(workers[0]!.sent).toHaveLength(1);
    expect(played).toHaveLength(0);

    const made = [new Float32Array([0.1, 0.2]), new Float32Array([0.3, 0.4])];
    workers[0]!.onmessage!({ data: { id: workers[0]!.sent[0]!.id, made } });
    await pass();
    expect(played.map((p) => p.buffer.channels)).toEqual([made]);

    // Heard before: played again without asking the worker.
    playSound('sound-coin');
    await pass();
    expect(played).toHaveLength(2);
    expect(workers[0]!.sent).toHaveLength(1);
  });

  it('without a worker, still computes nothing at the moment it is asked for', async () => {
    const { played } = fakeAudio();
    vi.stubGlobal('Worker', undefined);
    const { playSound, take, built } = await load();
    playSound('voice-smug');
    expect(built).not.toHaveBeenCalled();
    await pass();
    expect(built).toHaveBeenCalledTimes(1);
    expect(played.map((p) => print(p.buffer.channels))).toEqual([print(take('voice-smug'))]);
  });

  it('makes nothing while muted, and stays silent if muted while it was being made', async () => {
    const { played } = fakeAudio();
    const workers = fakeWorkers();
    const { playSound, setVolume, built } = await load();
    setVolume('cards', { muted: true });
    playSound('sound-coin');
    await pass();
    expect(workers).toHaveLength(0);
    expect(built).not.toHaveBeenCalled();

    setVolume('cards', { muted: false });
    playSound('sound-coin');
    await pass();
    setVolume('cards', { muted: true });
    workers[0]!.onmessage!({ data: { id: workers[0]!.sent[0]!.id, made: [new Float32Array(2), new Float32Array(2)] } });
    await pass();
    expect(played).toHaveLength(0);
    setVolume('cards', { muted: false });
  });

  it('keeps the gap between two asks for a sound that was still being made', async () => {
    const { played } = fakeAudio();
    const workers = fakeWorkers();
    const { playSound } = await load();
    playSound('sound-airhorn');
    await pass(420);
    playSound('sound-airhorn');
    await pass();
    expect(workers[0]!.sent).toHaveLength(1);
    workers[0]!.onmessage!({ data: { id: workers[0]!.sent[0]!.id, made: [new Float32Array(2), new Float32Array(2)] } });
    await pass();
    expect(played).toHaveLength(2);
    expect(played[1]!.at - played[0]!.at).toBeCloseTo(0.42);
  });
});

describe('sounds booked ahead', () => {
  /** A context already running, and both sounds heard before. */
  async function heard() {
    const { played } = fakeAudio();
    vi.stubGlobal('Worker', undefined);
    const loaded = await load();
    loaded.playSound('sound-airhorn');
    await pass(10_000);
    played.length = 0;
    return { ...loaded, played };
  }

  it('follow the volume until they are heard, so a mute reaches them', async () => {
    const { played, playSound, setVolume } = await heard();
    playSound('sound-airhorn', 0.42);
    await pass();
    expect(played).toHaveLength(1);
    expect(played[0]!.volume).toBeGreaterThan(0);
    setVolume('cards', { muted: true });
    expect(played[0]!.volume).toBe(0);
    setVolume('cards', { muted: false });
    expect(played[0]!.volume).toBeGreaterThan(0);
    setVolume('master', { muted: true });
    expect(played[0]!.volume).toBe(0);
    setVolume('master', { muted: false });
  });

  it('do not keep out one that comes before them', async () => {
    const { played, playSound } = await heard();
    playSound('sound-airhorn');
    playSound('sound-airhorn', 0.42);
    await pass(100);
    playSound('sound-airhorn');
    await pass();
    expect(played).toHaveLength(3);
  });
});

describe('sounds that arrive before the first click', () => {
  it('wait together when they were asked for as one, and keep their distance', async () => {
    const { played, unlock } = fakeAudio({ locked: true });
    vi.stubGlobal('Worker', undefined);
    const { playSound } = await load();
    playSound('voice-smug');
    playSound('sound-airhorn');
    playSound('sound-airhorn', 0.42);
    playSound('sound-level-up', 0.95);
    await pass(100);
    unlock();
    await pass();
    expect(played).toHaveLength(3);
    const [first, second, third] = played.map((p) => p.at).sort((a, b) => a - b) as [number, number, number];
    expect(second - first).toBeCloseTo(0.42);
    expect(third - first).toBeCloseTo(0.95);
  });

  it('are dropped, not saved up for the click', async () => {
    const { played, unlock } = fakeAudio({ locked: true });
    vi.stubGlobal('Worker', undefined);
    const { playSound, built } = await load();
    for (const id of ['voice-smug', 'voice-shock', 'voice-rage']) {
      playSound(id);
      await pass(2000);
    }
    unlock();
    await pass();
    expect(played).toHaveLength(0);
    expect(built).not.toHaveBeenCalled();

    playSound('voice-smug');
    await pass();
    expect(played).toHaveLength(1);
  });

  it('come down to the newest one when the click follows at once', async () => {
    const { played, unlock } = fakeAudio({ locked: true });
    vi.stubGlobal('Worker', undefined);
    const { playSound, take } = await load();
    playSound('voice-smug');
    playSound('voice-shock');
    await pass(100);
    unlock();
    await pass();
    expect(played.map((p) => print(p.buffer.channels))).toEqual([print(take('voice-shock'))]);
  });
});
