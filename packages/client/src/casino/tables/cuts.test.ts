// A hand that takes its time gets every part out; one that hurries or cuts a bend does not.
import { AILMENTS } from '@proxytable/shared/tables';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { PART, STEPS, TALL, flies, gripOn, kickIn, pull, roomOf, squeeze, timeOf, wayOf, type Grip } from './cuts.js';

const DT = 1 / 60;
/** Somebody careful: they aim a little ahead, never quite where they mean to, and wait for a good moment. */
function operate(what: number, seed: number): { g: Grip; end: string } {
  const g = gripOn(what, 1);
  const way = wayOf(what);
  const each = way[0]!.distanceTo(way[1]!);
  const trick = AILMENTS[what]!.trick;
  let aim = 0;
  for (;;) {
    g.held = true;
    const fly = flies(what, g.time + 0.15).some((f) => [0, 8, 16].some((k) => f.distanceTo(way[Math.min(STEPS, g.step + k)]!) < 0.17));
    const wait = squeeze(what, g.time + 0.2) < 0.95 || fly || (trick === 'kick' && (kickIn(g.time) < 0.4));
    if (!wait) aim = Math.min(g.step + 5, aim + (0.36 / each) * DT);
    const p = way[Math.min(STEPS, Math.round(aim))]!;
    g.to.set(p.x + Math.sin(g.time * 2.3 + seed) * 0.012, p.y + Math.cos(g.time * 1.9 + seed * 2) * 0.012);
    const came = pull(g, DT);
    if (came === 'touch') aim = g.step;
    if (came === 'out' || came === 'late' || g.touched > 1) return { g, end: came! };
  }
}

describe('the cuts of Operation', () => {
  for (const [what, { name }] of AILMENTS.entries()) it(`lets the ${name} out for a careful hand, with time to spare`, () => {
    const all = [1, 2, 3, 4, 5, 6].map((seed) => operate(what, seed));
    const out = all.filter((a) => a.end === 'out');
    expect(out.length, all.map((a) => `${a.end} at ${a.g.step}, ${a.g.time.toFixed(1)} s of ${timeOf(what)}`).join('; ')).toBeGreaterThanOrEqual(4);
  });
  it('lie on the plate, and no bend runs into another', () => {
    for (const what of AILMENTS.keys()) {
      const way = wayOf(what);
      const wide = PART + roomOf(what);
      for (const p of way) expect(Math.abs(p.y) + wide, AILMENTS[what]!.name).toBeLessThan(TALL + 0.03);
      const each = way[0]!.distanceTo(way[1]!);
      for (const [i, a] of way.entries()) for (let k = i + Math.ceil(0.8 / each); k < way.length; k++) expect(a.distanceTo(way[k]!), `${AILMENTS[what]!.name} ${i} ${k}`).toBeGreaterThan(wide * 1.9);
    }
  });
  it('catch who goes straight for the way out', () => {
    for (const what of AILMENTS.keys()) {
      const g = gripOn(what, 1);
      g.held = true;
      g.to.copy(wayOf(what).at(-1)!);
      let came: string | null = null;
      for (let i = 0; i < 600 && !came; i++) came = pull(g, DT);
      expect(came, AILMENTS[what]!.name).toBe('touch');
      expect(g.held).toBe(false);
    }
  });
  it('run out of time for who does nothing', () => {
    const g = gripOn(1, 1);
    let came: string | null = null;
    while (!came) came = pull(g, DT);
    expect(came).toBe('late');
    expect(g.at).toEqual(expect.any(THREE.Vector2));
  });
});
