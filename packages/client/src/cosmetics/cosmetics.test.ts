import { describe, expect, it } from 'vitest';
import { fakeCanvas } from '../testing/fakeCanvas.js';
import { ATTACKS, AURAS as SET_AURAS, BORDERS, ENTRANCES } from '../set/index.js';
import { AIM } from './aim/index.js';
import { AURAS } from './auras/index.js';
import { FRAMES } from './frames/index.js';
import { GROUND } from './ground/index.js';
import { AIM_STRIKE_MAX_MS, GROUND_MAX_MS, type AimCosmetic, type AuraCosmetic, type Cosmetic, type FrameCosmetic, type GroundCosmetic } from './types.js';

const SIZES = [60, 140, 300];
const card = (width: number) => ({ x: 200, y: 200, width, height: width * 1.4 });
// Every cosmetic the app ships is drawn, more than a thousand of them, so the steps are coarse: a
// bad number shows at any step size.
const DT = 50;

function entranceDraws(item: GroundCosmetic): void {
  for (const w of SIZES) {
    const under = fakeCanvas();
    const over = fakeCanvas();
    const effect = item.create(card(w));
    let t = 0;
    while (effect.draw(under.ctx, over.ctx, t, DT) && t <= GROUND_MAX_MS) t += DT;
    expect(t).toBeLessThanOrEqual(GROUND_MAX_MS);
    expect(under.calls() + over.calls()).toBeGreaterThan(0);
    expect([...under.bad, ...over.bad].slice(0, 3)).toEqual([]);
  }
}

function attackDraws(item: AimCosmetic): void {
  for (const end of [{ x: 600, y: 80 }, { x: 100, y: 500 }]) {
    const c = fakeCanvas();
    const effect = item.create(() => ({ x: 100, y: 500 }), () => end);
    let t = 0;
    for (; t < 1000; t += DT) expect(effect.draw(c.ctx, t, DT)).toBe(true);
    effect.release();
    const released = t;
    while (effect.draw(c.ctx, t, DT) && t - released <= AIM_STRIKE_MAX_MS) t += DT;
    expect(t - released).toBeLessThanOrEqual(AIM_STRIKE_MAX_MS);
    expect(c.calls()).toBeGreaterThan(0);
    expect(c.bad.slice(0, 3)).toEqual([]);
  }
}

function borderDraws(item: FrameCosmetic | AuraCosmetic): void {
  for (const w of SIZES) {
    const under = fakeCanvas();
    const over = fakeCanvas();
    const effect = item.create(card(w));
    for (let t = 0; t < 20000; t += 700) effect.draw(under.ctx, over.ctx, t, 100);
    expect(under.calls() + over.calls()).toBeGreaterThan(0);
    expect([...under.bad, ...over.bad].slice(0, 3)).toEqual([]);
  }
}

// What players can own and wear: set/index.ts, which is all that worn.ts draws from.
describe('the set the app ships', () => {
  it('has seventy of each kind for each of four themes, each with its own id', () => {
    for (const [prefix, list] of [['ground-', ENTRANCES], ['aim-', ATTACKS], ['frame-', BORDERS], ['aura-', SET_AURAS]] as const) {
      expect(list).toHaveLength(280);
      expect(list.every((c: Cosmetic) => c.id.startsWith(prefix) && c.name !== '' && c.blurb !== '')).toBe(true);
    }
    const all = [...ENTRANCES, ...ATTACKS, ...BORDERS, ...SET_AURAS];
    expect(new Set(all.map((c) => c.id)).size).toBe(1120);
  });

  it.each(ENTRANCES)('$id draws, stays finite and ends by itself', entranceDraws);
  it.each(ATTACKS)('$id holds while aiming, strikes and ends, even with both ends together', attackDraws);
  it.each([...BORDERS, ...SET_AURAS])('$id keeps drawing at every card size', borderDraws);
});

// The older pieces are seen only on the gallery and playground pages, which are not part of the
// built app: one in twenty-five is drawn, enough to notice that the pages have broken.
const some = <T>(list: readonly T[]): T[] => list.filter((_, i) => i % 25 === 0);

describe('the gallery pieces', () => {
  it('are all there, each with its own id and name', () => {
    for (const [prefix, list, size] of [['ground-', GROUND, 225], ['aim-', AIM, 325], ['frame-', FRAMES, 350], ['aura-', AURAS, 175]] as const) {
      expect(list).toHaveLength(size);
      expect(list.every((c: Cosmetic) => c.id.startsWith(prefix) && c.name !== '' && c.blurb !== '')).toBe(true);
    }
    const all = [...GROUND, ...AIM, ...FRAMES, ...AURAS];
    expect(new Set(all.map((c) => c.id)).size).toBe(1075);
    expect(new Set(all.map((c) => c.name)).size).toBe(1075);
  });

  it.each(some(GROUND))('$id draws, stays finite and ends by itself', entranceDraws);
  it.each(some(AIM))('$id holds while aiming, strikes and ends, even with both ends together', attackDraws);
  it.each(some([...FRAMES, ...AURAS]))('$id keeps drawing at every card size', borderDraws);
});
