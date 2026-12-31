import { describe, expect, it } from 'vitest';
import { createMemoryStore } from '../data/kvStore.js';
import { renderDefault } from './defaults.js';
import { AudioManager } from './engine.js';
import { MAX_FILE_BYTES, SoundLibrary } from './library.js';
import { pickIndex, Throttle } from './policy.js';
import { SLOTS } from './slots.js';

describe('pickIndex', () => {
  it('never repeats the last file when there is a choice, and can reach all others', () => {
    for (const count of [2, 3, 5]) {
      for (let last = 0; last < count; last++) {
        const seen = new Set(Array.from({ length: count * 4 }, (_, i) => pickIndex(count, last, () => i / (count * 4))));
        expect(seen.has(last)).toBe(false);
        expect(seen.size).toBe(count - 1);
      }
    }
    expect(pickIndex(1, 0)).toBe(0);
    expect(pickIndex(3, undefined, () => 0.999)).toBe(2);
  });
});

describe('Throttle', () => {
  it('holds a slot for its cooldown', () => {
    const t = new Throttle(250, 4);
    expect(t.take('a', 0, 100)).toBe(true);
    expect(t.take('a', 249, 100)).toBe(false);
    expect(t.take('b', 249, 100)).toBe(true);
    expect(t.take('a', 250, 100)).toBe(true);
  });

  it('caps the sounds playing at once', () => {
    const t = new Throttle(0, 2);
    expect(t.take('a', 0, 500)).toBe(true);
    expect(t.take('b', 0, 500)).toBe(true);
    expect(t.take('c', 100, 500)).toBe(false);
    expect(t.take('c', 500, 500)).toBe(true);
  });

  it('lets a sound start between two that are booked, and counts those booked ahead', () => {
    const t = new Throttle(40, 3);
    expect(t.take('a', 0, 1000)).toBe(true);
    expect(t.take('a', 420, 1000)).toBe(true);
    expect(t.take('a', 390, 1000)).toBe(false);
    expect(t.take('a', 100, 1000)).toBe(true);
    // The three of them sound at 420.
    expect(t.take('b', 200, 1000)).toBe(false);
    // One booked far ahead does not make it forget what sounds now.
    const u = new Throttle(0, 1);
    expect(u.take('a', 0, 500)).toBe(true);
    expect(u.take('b', 950, 500)).toBe(true);
    expect(u.take('c', 100, 500)).toBe(false);
  });

  it('counts the sounds that play at the same moment, not all that play during the new one', () => {
    const t = new Throttle(40, 6);
    for (const at of [0, 50, 100]) expect(t.take('shock', at, 785)).toBe(true);
    for (const at of [150, 570]) expect(t.take('horn', at, 700)).toBe(true);
    expect(t.take('jingle', 1100, 900)).toBe(true);
    // Six are booked during it, but the shocks are over before the jingle starts.
    expect(t.take('smug', 200, 1011)).toBe(true);
    // Six now sound at 570: one that lasts until then is refused, one that is over by then is not.
    expect(t.take('late', 250, 321)).toBe(false);
    expect(t.take('late', 250, 320)).toBe(true);
  });
});

describe('sounds', () => {
  it('has an audible, clean, short built-in sound of its own for every slot', () => {
    const seen = new Set<string>();
    for (const { id } of SLOTS) {
      const { left, right, rate } = renderDefault(id);
      expect(left.length, id).toBeGreaterThan(rate * 0.1);
      expect(left.length, id).toBeLessThanOrEqual(rate * 6);
      let peak = 0;
      let energy = 0;
      for (let i = 0; i < left.length; i++) {
        const v = Math.max(Math.abs(left[i]!), Math.abs(right[i]!));
        if (!Number.isFinite(v)) throw new Error(`${id}: bad sample at ${i}`);
        peak = Math.max(peak, v);
        energy += left[i]! ** 2;
      }
      expect(peak, id).toBeGreaterThan(0.3);
      expect(peak, id).toBeLessThanOrEqual(1);
      seen.add(`${left.length}:${energy}`);
    }
    expect(seen.size).toBe(SLOTS.length);
  }, 30_000);

  it('does nothing, without throwing, where there is no Web Audio', () => {
    const manager = new AudioManager(new SoundLibrary(() => createMemoryStore()));
    expect(manager.unlock()).toBe(false);
    expect(() => manager.play(['draw', 'creature'])).not.toThrow();
    expect(() => manager.test('draw')).not.toThrow();
  });

  it('keeps usable files per slot and refuses the others', async () => {
    const store = createMemoryStore();
    const library = new SoundLibrary(() => store);
    const file = (name: string, size = 10) => ({ name, size, arrayBuffer: async () => new ArrayBuffer(size) });
    const problems = await library.add('draw', [file('a.mp3'), file('b.txt'), file('c.ogg', MAX_FILE_BYTES + 1), file('d.WAV')]);
    expect(problems).toHaveLength(2);
    expect((await new SoundLibrary(() => store).files('draw')).map((f) => f.name)).toEqual(['a.mp3', 'd.WAV']);
    await library.reset('draw');
    expect(await new SoundLibrary(() => store).files('draw')).toEqual([]);
  });
});
