// A permanent that enters as part of another's entering sees nothing of what either does as it enters (CR 603.6d, 614.12).
import { describe, expect, it } from 'vitest';
import type { Chooser } from './testing/play.js';
import { both, countersOf, pick, playedWhole, readCard, say } from './testing/play.js';

const grows = '\nWhenever you gain life, put a +1/+1 counter on ~.';
const inner = (deed: string) => readCard('Test Cub', 'Creature — Cat', '{W}', 'As ~ enters, ' + deed + grows, '1/1');
const outer = (deed: string) => readCard('Test Den', 'Creature — Cat', '{W}', 'As ~ enters, ' + deed + grows, '1/1');
const brings = 'you may put a creature card from your hand onto the battlefield.';
const answers: Chooser = both(say(true), pick('Test Cub'));
const counters = (cub: ReturnType<typeof inner>, den?: ReturnType<typeof outer>): number[] => {
  const t = playedWhole({ hands: [[cub, ...(den ? [den] : [])], []] });
  t.cast(0, den ? 'Test Den' : 'Test Cub', answers);
  return ['Test Cub', ...(den ? ['Test Den'] : [])].map((n) => countersOf(t, n));
};

describe('"as ~ enters" within "as ~ enters"', () => {
  it('neither sees the life gained as the inner one enters', () => {
    expect(counters(inner('you gain 1 life.'))).toStrictEqual([0]);
    expect(counters(inner('you gain 1 life.'), outer(brings))).toStrictEqual([0, 0]);
  });
  it('nor where the inner one asks something first', () => {
    expect(counters(inner('you may pay {1}. If you do, you gain 1 life.'), outer(brings))).toStrictEqual([0, 0]);
  });
  it('the inner one is there for what the outer one does after it', () => {
    expect(counters(inner('you gain 1 life.'), outer(brings.slice(0, -1) + '. You gain 1 life.'))).toStrictEqual([1, 0]);
  });
});
