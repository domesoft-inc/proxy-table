import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

describe('compleated (CR 702.150)', () => {
  const walker = written('Walker', 'Legendary Planeswalker — Ajani', '{1}{G/P}', 'Compleated', { loyalty: '4' });
  const loyalty = (pool: string): number => {
    const t = playTable({ hands: [[walker], []], pools: [pool, ''] });
    t.cast(0, 'Walker');
    return t.sc.find('Walker').counters.loyalty ?? 0;
  };

  it('enters with two fewer loyalty counters only when life was paid', () => {
    expect(loyalty('GG')).toBe(4);
    expect(loyalty('W')).toBe(2);
  });
});
