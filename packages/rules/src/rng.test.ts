import { describe, expect, it } from 'vitest';
import { newCardKey, newId, newObjId, nextInt, nextU32, seedFrom, shuffle, type HasRng } from './rng.js';

const gen = (...seed: number[]): HasRng => ({ rng: seedFrom(seed) });
const take = (g: HasRng, n: number): number[] => Array.from({ length: n }, () => nextU32(g));

describe('seedFrom', () => {
  it('gives the same state for the same numbers', () => {
    expect(seedFrom([1, 2, 3])).toStrictEqual(seedFrom([1, 2, 3]));
  });

  it.each<[string, number[], number[]]>([
    ['neighbouring seeds', [1], [2]],
    ['order matters', [1, 2], [2, 1]],
    ['length matters', [0], [0, 0]],
    ['nothing and zero', [], [0]],
    ['fractions count', [0.25], [0.5]],
    ['large numbers count beyond 32 bits', [2 ** 40], [2 ** 41]],
    ['negative numbers', [-1], [1]],
  ])('gives different streams for %s', (_label, a, b) => {
    expect(take(gen(...a), 4)).not.toStrictEqual(take(gen(...b), 4));
  });

  it.each<[string, number[]]>([
    ['nothing', []],
    ['zero', [0]],
    ['NaN', [Number.NaN]],
    ['infinity', [Number.POSITIVE_INFINITY]],
  ])('never gives the all-zero state, nor anything but unsigned 32-bit words: %s', (_label, seed) => {
    const words = Object.values(seedFrom(seed));
    expect(words).toHaveLength(4);
    expect(words.some((w) => w !== 0)).toBe(true);
    for (const w of words) expect(Number.isInteger(w) && w >= 0 && w < 2 ** 32).toBe(true);
  });
});

describe('the generator', () => {
  it('is xoshiro128**: matches the reference output for state 1, 2, 3, 4', () => {
    // First values of the reference C implementation from the state {1, 2, 3, 4}.
    const g: HasRng = { rng: { s0: 1, s1: 2, s2: 3, s3: 4 } };
    expect(take(g, 4)).toStrictEqual([11520, 0, 5927040, 70819200]);
  });

  it('replays exactly from a copied state', () => {
    const a = gen(7);
    take(a, 10);
    const b: HasRng = { rng: { ...a.rng } };
    expect(take(a, 50)).toStrictEqual(take(b, 50));
  });

  it('keeps its state as plain unsigned 32-bit numbers', () => {
    const g = gen(99);
    for (let i = 0; i < 200; i++) {
      nextU32(g);
      for (const w of Object.values(g.rng)) expect(Number.isInteger(w) && w >= 0 && w < 2 ** 32).toBe(true);
    }
    expect(JSON.parse(JSON.stringify(g.rng))).toStrictEqual(g.rng);
  });
});

describe('nextInt', () => {
  it('chooses among more than 2^32, all over the range', () => {
    const g = gen(5);
    const n = Number.MAX_SAFE_INTEGER;
    const xs = Array.from({ length: 400 }, () => nextInt(g, n));
    expect(xs.every((x) => Number.isSafeInteger(x) && x >= 0 && x < n)).toBe(true);
    expect([xs.some((x) => x < n / 10), xs.some((x) => x > n * 0.9), xs.some((x) => x % 2 === 1)]).toEqual([true, true, true]);
  });

  it.each([1, 2, 3, 7, 10, 36 ** 5, 2 ** 32])('stays in 0..n-1 for n = %d', (n) => {
    const g = gen(n);
    for (let i = 0; i < 300; i++) {
      const x = nextInt(g, n);
      expect(Number.isInteger(x) && x >= 0 && x < n).toBe(true);
    }
  });

  it('reaches every value and is roughly even', () => {
    const g = gen(5);
    const counts = new Array<number>(6).fill(0);
    for (let i = 0; i < 6000; i++) {
      const x = nextInt(g, 6);
      counts[x] = (counts[x] ?? 0) + 1;
    }
    const total = counts.reduce((a, b) => a + b, 0);
    for (const c of counts) expect(c / total).toBeGreaterThan(0.1);
  });

  it.each([0, -1, 1.5, Number.NaN, 2 ** 53 + 2])('refuses n = %d', (n) => {
    expect(() => nextInt(gen(1), n)).toThrow(/whole number/);
  });
});

describe('shuffle', () => {
  it.each([0, 1, 2, 5, 60, 99])('gives a permutation of %d items, in place', (n) => {
    const items = Array.from({ length: n }, (_, i) => i);
    const out = shuffle(gen(n), items);
    expect(out).toBe(items);
    expect([...out].sort((a, b) => a - b)).toStrictEqual(Array.from({ length: n }, (_, i) => i));
  });

  it('is the same for the same seed and differs between seeds', () => {
    const deck = (): number[] => Array.from({ length: 99 }, (_, i) => i);
    expect(shuffle(gen(3), deck())).toStrictEqual(shuffle(gen(3), deck()));
    expect(shuffle(gen(3), deck())).not.toStrictEqual(shuffle(gen(4), deck()));
  });

  it('actually moves things', () => {
    const out = shuffle(gen(11), Array.from({ length: 99 }, (_, i) => i));
    expect(out.filter((x, i) => x === i).length).toBeLessThan(20);
  });

  it('can put any item first', () => {
    const firsts = new Set<number>();
    const g = gen(8);
    for (let i = 0; i < 200; i++) firsts.add(shuffle(g, [0, 1, 2, 3])[0] as number);
    expect([...firsts].sort()).toStrictEqual([0, 1, 2, 3]);
  });
});

describe('ids', () => {
  const table = (): HasRng & { objects: Record<string, unknown>; cards: Record<string, unknown> } => ({ ...gen(21), objects: {}, cards: {} });

  it('are a prefix and ten base-36 digits', () => {
    const g = table();
    expect(newObjId(g)).toMatch(/^o[0-9a-z]{10}$/);
    expect(newCardKey(g)).toMatch(/^k[0-9a-z]{10}$/);
    expect(newId(g, 'p')).toMatch(/^p[0-9a-z]{10}$/);
  });

  it('are unique over many draws', () => {
    const g = table();
    const ids = Array.from({ length: 5000 }, () => {
      const id = newObjId(g);
      g.objects[id] = true;
      return id;
    });
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('are not sequential: their order says nothing about when they were made', () => {
    const g = table();
    const ids = Array.from({ length: 200 }, () => newObjId(g));
    const rising = ids.filter((id, i) => i > 0 && id > (ids[i - 1] as string)).length;
    // A counter would rise 199 times out of 199; random ids rise about half the time.
    expect(rising).toBeGreaterThan(60);
    expect(rising).toBeLessThan(140);
    // No shared prefix beyond the letter either.
    expect(new Set(ids.map((id) => id.slice(1, 3))).size).toBeGreaterThan(100);
  });

  it('are the same for the same seed', () => {
    expect(newObjId(table())).toBe(newObjId(table()));
  });

  it('skip an id that is taken', () => {
    const first = newObjId(table());
    const g = table();
    g.objects[first] = true;
    expect(newObjId(g)).not.toBe(first);
  });

  it('give up when every id is taken, instead of looping for ever', () => {
    expect(() => newId(gen(1), 'x', () => true)).toThrow(/repeating/);
  });
});
