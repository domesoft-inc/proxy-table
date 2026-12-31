import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryStore } from '../data/kvStore.js';
import { fakeAudio, fakeWorkers } from './fakeAudio.js';

async function load() {
  const { Mix } = await import('../store/sound/dsp.js');
  const { AudioManager } = await import('./engine.js');
  const { SoundLibrary } = await import('./library.js');
  const { setVolume } = await import('./volumes.js');
  const manager = new AudioManager(new SoundLibrary(() => createMemoryStore()));
  return { manager, setVolume, built: vi.spyOn(Mix.prototype, 'render') };
}
// The sound recipes are fetched on demand, and a fetch is not on the fake clock: wait for it too.
const pass = async (ms = 50) => {
  await vi.advanceTimersByTimeAsync(ms);
  await vi.dynamicImportSettled();
  await vi.advanceTimersByTimeAsync(0);
};

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('the built-in sounds', () => {
  it('are not made by the first click, only when one is needed', async () => {
    const { played } = fakeAudio();
    vi.stubGlobal('Worker', undefined);
    const { manager, built } = await load();
    manager.unlock();
    await pass();
    expect(manager.unlock()).toBe(true);
    await pass(5000);
    expect(built).not.toHaveBeenCalled();

    manager.play(['draw']);
    await pass();
    expect(built).toHaveBeenCalledTimes(1);
    expect(played).toHaveLength(1);
    // Heard before: not made again.
    await pass(1000);
    manager.play(['draw']);
    await pass();
    expect(built).toHaveBeenCalledTimes(1);
    expect(played).toHaveLength(2);
  });

  it('are never made while muted', async () => {
    const { played } = fakeAudio();
    const workers = fakeWorkers();
    const { manager, setVolume, built } = await load();
    setVolume('master', { muted: true });
    manager.unlock();
    await pass();
    manager.unlock();
    manager.play(['draw', 'creature', 'yourTurn']);
    manager.test('draw');
    await pass(5000);
    expect(built).not.toHaveBeenCalled();
    expect(workers).toHaveLength(0);
    expect(played).toHaveLength(0);
    setVolume('master', { muted: false });
  });

  it('are made by a worker, not on the page', async () => {
    const { played } = fakeAudio();
    const workers = fakeWorkers();
    const { manager, built } = await load();
    manager.unlock();
    await pass();
    manager.play(['draw']);
    await pass();
    expect(built).not.toHaveBeenCalled();
    expect(workers[0]!.sent.map((m) => m.request)).toEqual([{ kind: 'slot', slot: 'draw' }]);
    workers[0]!.onmessage!({ data: { id: workers[0]!.sent[0]!.id, made: [new Float32Array(9), new Float32Array(9)] } });
    await pass();
    expect(played.map((p) => p.buffer.length)).toEqual([9]);
  });
});
