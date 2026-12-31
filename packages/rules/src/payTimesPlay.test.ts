// "You may pay {1}{W} any number of times" and "up to three times. When you pay this cost one or more times, ... that many ...",
// also "choose up to that many —", and "you may pay {1}. When you do, choose one —" (CR 118.12, 603.12, 700.2).
import { describe, expect, it } from 'vitest';
import type { Chooser, PlayTable } from './testing/play.js';
import { both, countNamed, countersOf, playTable, readCard, readings, written } from './testing/play.js';
import { basic } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';

const words = (text: string): string[] => {
  const s = written('Test Card', 'Creature — Bear', '{1}', text, { pt: '2/2' });
  return s.extra.map((a, i) => (readings(s)[i] === 'understood' ? explainAbility(a) : 'by hand'));
};
const COUNTERS = 'When this creature enters, you may pay {1}{W} any number of times. When you pay this cost one or more times, put that many +1/+1 counters on this creature.';
const MODES = 'When this creature enters, you may pay {G} up to three times. When you pay this cost one or more times, choose up to that many —\n• Destroy target artifact.\n• You gain 4 life.\n• Draw a card.';

describe('read, and near misses left by hand', () => {
  it.each([
    [COUNTERS, 'When ~ enters, you may pay {1}{W} any number of times. When you pay this cost one or more times, put that many +1/+1 counters on ~.'],
    [MODES, 'When ~ enters, you may pay {G} up to three times. When you pay this cost one or more times, choose up to that many —\n• Destroy target artifact.\n• You gain 4 life.\n• Draw a card.'],
    ['Whenever this creature attacks, you may pay {1}. When you do, choose one —\n• Draw a card.\n• You gain 2 life.', 'Whenever ~ attacks, you may pay {1}. When you do, choose one —\n• Draw a card.\n• You gain 2 life.'],
    // Once: no number of times to speak of. Somebody else's payment, and a choice of "that many" with nothing counted.
    ['When this creature enters, you may pay {1}. When you pay this cost one or more times, draw a card.', 'by hand'],
    ['When this creature enters, each opponent may pay {1} any number of times. When you pay this cost one or more times, draw a card.', 'by hand'],
    ['When this creature enters, you may pay {1}. When you do, choose up to that many —\n• Draw a card.\n• You gain 2 life.', 'by hand'],
  ])('%s', (text, says) => expect(words(text)).toStrictEqual([says]));
});

describe('at the table', () => {
  const pays = (times: number | null): Chooser => (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: times !== null } : p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n: times ?? 0 } : undefined);
  const table = (text: string): PlayTable => playTable({ players: 2, hands: [[readCard('Test Payer', 'Creature — Bear', '{0}', text, '2/2')], []], battlefield: [[], [readCard('Test Relic', 'Artifact', '{1}', '')]], libraries: [[basic('Forest'), basic('Forest')], []] });
  const limits = (t: PlayTable): number[] => t.asked.flatMap((p) => (p.body.k === 'chooseNumber' ? [p.body.min, p.body.max] : []));

  it('as many times as the mana lasts, once for each', () => {
    const t = table(COUNTERS);
    t.cast(0, 'Test Payer', pays(2));
    // Fifteen mana, three of it white.
    expect(limits(t)).toStrictEqual([1, 3]);
    expect([countersOf(t, 'Test Payer'), t.sc.state.players[0]?.pool.length]).toStrictEqual([2, 11]);
  });
  it('declined, nothing triggers', () => {
    const t = table(COUNTERS);
    t.cast(0, 'Test Payer', pays(null));
    expect([countersOf(t, 'Test Payer'), t.sc.state.players[0]?.pool.length]).toStrictEqual([0, 15]);
  });
  it('up to that many modes, and no more', () => {
    const t = table(MODES);
    const seen: number[] = [];
    const [life, hand] = [t.life(0), t.hand(0).length - 1];
    t.cast(0, 'Test Payer', both(pays(2), (p, x) => {
      if (p.body.k === 'modes') { seen.push(p.body.min, p.body.max); return { k: 'modes', modes: [0, 1] }; }
      return p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: x.sc.id('Test Relic') }]] } : undefined;
    }));
    expect([seen, countNamed(t, 'Test Relic'), t.life(0) - life, t.hand(0).length - hand]).toStrictEqual([[0, 2], 0, 4, 0]);
    expect(limits(t)).toStrictEqual([1, 3]);
  });
});
