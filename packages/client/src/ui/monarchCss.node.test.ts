// A CSS animation with a third time in it is dropped by the browser without a word.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('the monarch animations', () => {
  it('give every animation at most a duration and a delay', () => {
    const css = readFileSync(new URL('./monarch.css', import.meta.url), 'utf8');
    for (const [, value] of css.matchAll(/animation:([^;]+);/g)) {
      for (const one of value!.replace(/calc\([^()]*(\([^()]*\))?[^()]*\)/g, '1s').replace(/cubic-bezier\([^)]*\)/g, '').split(',')) {
        expect(one.trim().split(/\s+/).filter((w) => /^([+-]?\d*\.?\d+m?s|var\()/.test(w)).length, one).toBeLessThanOrEqual(2);
      }
    }
  });
});
