// "When ~ has twenty or more counters on it, you win the game" (CR 603.8, 104.2b): the table is asked
// once; after a no the trigger waits until its state has ended and come back.
import { describe, expect, it } from 'vitest';
import type { PlayTable } from './testing/play.js';
import { playTable, readCard, readings, say, written } from './testing/play.js';
import { placed } from './testing/scenario.js';

const bloom = readCard('Test Bloom', 'Enchantment', '{G}', 'When Test Bloom has three or more growth counters on it, you win the game.');
const asks = (t: PlayTable): number => t.asked.filter((p) => p.body.k === 'yesNo').length;
const change = (t: PlayTable, delta: number) => t.d.act(0, { t: 'fix', op: { op: 'counters', on: { obj: t.sc.id('Test Bloom') }, kind: 'growth', delta } });

describe('a state trigger that wins the game', () => {
  it('yes: the game is won', () => {
    const t = playTable({ battlefield: [[placed(bloom, { counters: { growth: 2 } })], []] });
    t.settle();
    expect(asks(t)).toBe(0);
    change(t, 1);
    t.settle(say(true));
    expect([t.sc.state.stage, t.sc.state.result?.winners]).toStrictEqual(['over', [0]]);
  });

  it('no: it is not asked again while the state goes on, and once more when it has ended and come back', () => {
    const t = playTable({ battlefield: [[placed(bloom, { counters: { growth: 2 } })], []] });
    change(t, 1);
    t.settle(say(false));
    change(t, 1);
    t.settle(say(false));
    expect([asks(t), t.sc.state.stage]).toStrictEqual([1, 'playing']);
    change(t, -2);
    t.settle(say(false));
    change(t, 1);
    t.settle(say(false));
    expect(asks(t)).toBe(2);
  });

  it('while its controller cannot win nothing goes round and round', () => {
    const t = playTable({ battlefield: [[placed(bloom, { counters: { growth: 5 } }), readCard('Test Truce', 'Enchantment', '{W}', "You can't win the game.")], []] });
    t.settle();
    expect([asks(t), t.sc.state.stage]).toStrictEqual([0, 'playing']);
  });

  it('any other state trigger that leaves its source where it is stays by hand', () => {
    expect(readings(written('Test Oddity', 'Enchantment', '{1}', 'When Test Oddity has three or more growth counters on it, draw a card.'))).toStrictEqual(['none']);
  });
});
