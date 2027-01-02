// A CSS animation with a third time in it is dropped by the browser without a word.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('the monarch animations', () => {
  /** How many time values each animation of a stylesheet has. */
  const times = (css: string): number[] => [...css.matchAll(/animation:([^;]+);/g)].flatMap(([, value]) =>
    value!.replace(/calc\([^()]*(\([^()]*\))?[^()]*\)/g, '1s').replace(/cubic-bezier\([^)]*\)/g, '').split(',')
      .map((one) => one.trim().split(/\s+/).filter((w) => /^([+-]?\d*\.?\d+m?s|var\()/.test(w)).length));

  it('give every animation at most a duration and a delay', () => {
    const counts = times(readFileSync(new URL('./monarch.css', import.meta.url), 'utf8'));
    expect(counts.length).toBeGreaterThan(0);
    expect(Math.max(...counts)).toBeLessThanOrEqual(2);
  });

  it('are counted with a negative time too', () => {
    expect(times('.x { animation: mon-burst 1s 0.55s -0.2s ease-out both; }')).toEqual([3]);
  });
});
