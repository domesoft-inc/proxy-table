// A cost that removes counters "from among" permanents (CR 118.3, 602.2b): the payer spreads it.
import { describe, expect, it } from 'vitest';
import { legalActions } from './engine.js';
import type { Chooser } from './testing/play.js';
import { countersOf, playTable, readCard, readings, written } from './testing/play.js';
import { creature } from './testing/scenario.js';

const caller = () => readCard('Test Caller', 'Creature — Human', '{1}', '{2}, Remove two +1/+1 counters from among creatures you control: Draw a card.', '1/1');
const cards = ['a', 'b', 'c'].map((n) => creature('Spare ' + n, '{1}', 1, 1));
const share = (...amounts: number[]): Chooser => (p) => (p.body.k === 'divide' ? { k: 'divide', amounts } : undefined);

describe('"Remove two +1/+1 counters from among creatures you control"', () => {
  const table = (mine: number, other: number) => {
    const t = playTable({ battlefield: [[caller(), creature('Test Ant', '{1}{G}', 1, 1), creature('Test Bee', '{1}{G}', 1, 1)], [creature('Test Cow', '{1}{G}', 1, 1)]], libraries: [cards, []] });
    for (const [name, n] of [['Test Ant', mine], ['Test Bee', other], ['Test Cow', 5]] as const) if (n > 0) t.sc.find(name).counters['+1/+1'] = n;
    return t;
  };
  it('one from each, and nobody else\'s are offered', () => {
    const t = table(3, 1);
    t.activate(0, 'Test Caller', 0, share(1, 1));
    expect(t.asked.find((p) => p.body.k === 'divide')?.body).toMatchObject({ total: 2, min: 0, most: [3, 1] });
    expect([countersOf(t, 'Test Ant'), countersOf(t, 'Test Bee'), countersOf(t, 'Test Cow'), t.hand(0).length]).toStrictEqual([2, 0, 5, 1]);
  });
  it('the default takes what is there; more than one has is refused', () => {
    const t = table(1, 2);
    t.d.act(0, { t: 'activate', obj: t.sc.id('Test Caller'), ability: 0 });
    const prompt = t.sc.state.pending!.prompts[0]!;
    expect(t.d.refuse(0, { t: 'answer', prompt: prompt.id, answer: { k: 'divide', amounts: [2, 0] } })).toContain('that many');
    t.settle();
    expect([countersOf(t, 'Test Ant'), countersOf(t, 'Test Bee'), t.hand(0).length]).toStrictEqual([0, 1, 1]);
  });
  it('too few among your own: it is not offered, and refused when tried (CR 602.2b)', () => {
    expect(legalActions(table(1, 1).sc.state, table(1, 1).sc.lib, 0).some((h) => h.action.t === 'activate')).toBe(true);
    const t = table(1, 0);
    expect(legalActions(t.sc.state, t.sc.lib, 0).some((h) => h.action.t === 'activate')).toBe(false);
    expect(t.d.refuse(0, { t: 'activate', obj: t.sc.id('Test Caller'), ability: 0 })).toBe('You cannot pay this cost: Remove 2 +1/+1 counters from among creatures you control.');
    expect([countersOf(t, 'Test Ant'), t.hand(0).length]).toStrictEqual([1, 0]);
  });
  it('only from permanents the payer controls', () => {
    for (const s of ['{2}, Remove two +1/+1 counters from among creatures: Draw a card.', '{2}, Remove two +1/+1 counters from among creatures you don\'t control: Draw a card.']) {
      expect(readings(written('Test Odd', 'Creature — Cat', '{W}', s, { pt: '1/1' })), s).not.toContain('understood');
    }
  });
});
