import { describe, expect, it } from 'vitest';
import { requestFor } from '../audio.js';
import { EMOTES } from '../content/emotes.js';
import { SOUNDS } from '../content/sounds.js';
import { RATE } from './dsp.js';
import { RECIPES } from './recipes.js';
import { render } from './render.js';

describe('the soundboard', () => {
  it('has a design for every sound and no design without a sound', () => {
    expect(SOUNDS.filter((s) => !RECIPES[s.name]).map((s) => s.name)).toEqual([]);
    const names = new Set(SOUNDS.map((s) => s.name));
    expect(Object.keys(RECIPES).filter((n) => !names.has(n))).toEqual([]);
  });

  it.each([...SOUNDS.map((s) => s.id), ...new Set(EMOTES.map((e) => e.sound))])('%s is audible, clean and short', (id) => {
    const [left, right] = render(requestFor(id))!;
    expect(left.length).toBeGreaterThan(RATE * 0.1);
    expect(left.length).toBeLessThanOrEqual(RATE * 6);
    let peak = 0;
    let energy = 0;
    for (let i = 0; i < left.length; i++) {
      const v = Math.max(Math.abs(left[i]!), Math.abs(right[i]!));
      if (!Number.isFinite(v)) throw new Error(`${id}: bad sample at ${i}`);
      peak = Math.max(peak, v);
      energy += left[i]! ** 2;
    }
    expect(peak).toBeGreaterThan(0.5);
    expect(peak).toBeLessThanOrEqual(1);
    expect(Math.sqrt(energy / left.length)).toBeGreaterThan(0.02);
  });
});
