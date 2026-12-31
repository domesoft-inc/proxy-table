// What the compendium says of a keyword, against the rules (findings of a review of the keyword list).
import { expect, it } from 'vitest';
import { KEYWORDS } from './keywords.js';

it('compleated takes two loyalty counters for each Phyrexian symbol paid with life, not two in all (CR 702.150a, G62)', () => {
  expect(KEYWORDS.find((k) => k.name === 'Compleated')?.text).toMatch(/two fewer loyalty counters for each/);
});
