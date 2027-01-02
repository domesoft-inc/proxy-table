// "You may pay {1} and 3 life. If you do, ...": both, or nothing is paid (CR 118.12, 119.4).
import { describe, expect, it } from 'vitest';
import { playTable, readCard, readings, say, written } from './testing/play.js';
import { basic } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';

const words = (text: string): string[] => {
  const s = written('Test Card', 'Creature — Bear', '{1}', text, { pt: '2/2' });
  return s.extra.map((a, i) => (readings(s)[i] === 'understood' ? explainAbility(a) : 'by hand'));
};
const DRAW = 'When this creature enters, you may pay {1} and 3 life. If you do, draw a card.';

describe('read, and near misses left by hand', () => {
  it.each([
    [DRAW, 'When ~ enters, you may pay {1} and 3 life. If you do, draw a card.'],
    ['When this creature enters, you may pay {W}{B} and 2 life. When you do, target opponent loses 1 life.', 'When ~ enters, you may pay {W}{B} and 2 life. When you do, target opponent loses 1 life.'],
    ['When this creature enters, you may pay {1} and that much life. If you do, draw a card.', 'by hand'],
    ['When this creature enters, you may pay {1} and 3 cards. If you do, draw a card.', 'by hand'],
  ])('%s', (text, says) => expect(words(text)).toStrictEqual([says]));
});

describe('at the table', () => {
  it.each([[true, 40, -3, 1, 1], [false, 40, 0, 0, 0], [true, 2, 0, 0, 0]])('says %s with %i life', (yes, life, lost, mana, drawn) => {
    const t = playTable({ players: 2, hands: [[readCard('Test Payer', 'Creature — Bear', '{0}', DRAW, '2/2')], []], libraries: [[basic('Forest')], []] });
    const you = t.sc.state.players[0]!;
    you.life = life;
    const pool = you.pool.length;
    t.cast(0, 'Test Payer', say(yes));
    expect([t.life(0) - life, pool - t.sc.state.players[0]!.pool.length, t.hand(0).length]).toStrictEqual([lost, mana, drawn]);
  });
});
