// "Attacks a player who has more life than you", "creatures attacking that player" (CR 506.2, 508.1b), and a
// trigger for the rest of the turn set up by a payment, whose "each other opponent" is of its own event (CR 603.7b).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { fight, playTable, readCard, readings, say, written, type PlayTable } from './testing/play.js';
import { creature, placed } from './testing/scenario.js';

const king = () => readCard('Test King', 'Creature — Merfolk', '{2}{U}', 'Whenever Test King attacks a player who has more life than you, other creatures you control attacking that player get +2/+0 until end of turn.', '3/3');
const torch = () => readCard('Test Torch', 'Creature — Hero', '{2}{R}', 'Whenever Test Torch attacks, you may pay {R}. If you do, until end of turn, whenever he deals combat damage to an opponent, he deals that much damage to each other opponent.', '3/3');
const elk = () => creature('Test Elk', '{1}', 3, 4); const ox = () => creature('Test Ox', '{1}', 5, 5);
const mountain = () => placed(readCard('Mountain', 'Basic Land — Mountain', '', ''), {});
const power = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name)).power;

describe('a player who has more life than you', () => {
  const start = (life: number[]) => playTable({ players: 3, life, battlefield: [[placed(king(), {}), placed(elk(), {}), placed(ox(), {})], [], []] });
  it('only creatures attacking that same player get the bonus, not the source and not the others', () => {
    const t = start([20, 30, 30]);
    fight(t, [['Test King', 1], ['Test Elk', 1], ['Test Ox', 2]]);
    expect([t.life(1), t.life(2)]).toStrictEqual([30 - 3 - 5, 30 - 5]);
    expect(power(t, 'Test Ox')).toBe(5);
  });
  it('equal life is not more: no trigger', () => {
    const t = start([20, 20, 30]);
    fight(t, [['Test King', 1], ['Test Elk', 1]]);
    expect(t.life(1)).toBe(20 - 6);
  });
});

describe('a trigger for the turn that was paid for', () => {
  const start = () => playTable({ players: 4, life: [40, 40, 40, 40], battlefield: [[placed(torch(), {}), mountain()], [], [], []] });
  it('paid: each opponent but the one hit takes as much', () => {
    const t = start();
    fight(t, [['Test Torch', 2]], [], say(true));
    expect([0, 1, 2, 3].map((s) => t.life(s as 0))).toStrictEqual([40, 37, 37, 37]);
  });
  it('not paid: only the combat damage', () => {
    const t = start();
    fight(t, [['Test Torch', 2]], [], say(false));
    expect([0, 1, 2, 3].map((s) => t.life(s as 0))).toStrictEqual([40, 40, 37, 40]);
  });
});

describe('near misses stay with the players', () => {
  it.each([
    'When Test Odd enters, other creatures you control attacking that player get +2/+0 until end of turn.',
    'Whenever one or more creatures you control attack one or more of your opponents, creatures attacking that player get +2/+0 until end of turn.',
    'Whenever Test Odd attacks a player who has less life than you, draw a card.',
    'Whenever Test Odd attacks, until end of turn, each other opponent loses 1 life.',
  ])('%s', (text) => {
    expect(readings(written('Test Odd', 'Creature — Bird', '{3}{U}', text, { pt: '2/2' }))).toStrictEqual(['none']);
  });
});
