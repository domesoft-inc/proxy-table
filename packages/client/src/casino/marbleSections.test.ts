// Which contraptions a course is made of. They are chosen before its gaps are closed, and closing the
// gaps of two hundred courses is most of the work of laying them, so here they stay open.
import { expect, it, vi } from 'vitest';
import { SQUEEZE, TUMBLERS } from './marbleHundred.js';
import { makeRace } from './marbleSim.js';

vi.mock('./marbleGaps.js', () => ({ closeGaps: () => {} }));

const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

it('a real course has the tumblers once and the big squeeze once, whatever its length', () => {
  for (const count of [5, 150, 1000, 3000]) for (const seconds of [15, 60]) for (let seed = 1; seed <= 25; seed++) {
    const kinds = makeRace(count, seconds, seeded(seed * 991)).sections.map((s) => s.kind);
    for (const kind of [SQUEEZE, TUMBLERS]) expect(kinds.filter((k) => k === kind), `${count} marbles, ${seconds} s, seed ${seed}`).toHaveLength(1);
  }
});
