import { describe, expect, it } from 'vitest';
import { readings, written, playTable } from './testing/play.js';

const bank = written('Teller', 'Creature — Ogre', '{3}{R}', 'Whenever another creature you control enters, create a Treasure token if this is the first or second time this ability has resolved this turn. Otherwise, you may pay {X}. When you do, this creature deals X damage to any target.', { pt: '4/3' });
const ox = (tag: string) => written(tag, 'Creature — Ox', '{G}', '', { pt: '1/1' });

describe('the first or second time it resolves', () => {
  it('makes a Treasure twice and not the third time', () => {
    const t = playTable({ hands: [[ox('A'), ox('B'), ox('C')], []], battlefield: [[bank], []] });
    for (const n of ['A', 'B', 'C']) t.cast(0, n);
    expect(t.sc.all('Treasure')).toHaveLength(2);
  });
});

describe('"If it\'s the second time, ... If it\'s the third time" (CR 608.2h)', () => {
  const LINE = "Whenever another creature you control enters, you gain 1 life if this is the first time this ability has resolved this turn. If it's the second time, draw a card. If it's the third time, add {R}{R}.";
  it('does one thing each time, and none the fourth', () => {
    const t = playTable({ hands: [[...['A', 'B', 'C'].map(ox), written('D', 'Creature — Ox', '{W}', '', { pt: '1/1' })], []], battlefield: [[written('Teller', 'Creature — Ogre', '{3}{R}', LINE, { pt: '4/3' })], []], libraries: [[ox('E'), ox('F')], []] });
    const seen = ['A', 'B', 'C', 'D'].map((n) => { const red = () => t.sc.state.players[0]!.pool.filter((u) => u.type === 'R').length; const was = [t.life(0), t.hand(0).length, red()]; t.cast(0, n); return [t.life(0) - was[0]!, t.hand(0).length - was[1]! + 1, red() - was[2]!]; });
    expect(seen).toEqual([[1, 0, 0], [0, 1, 0], [0, 0, 2], [0, 0, 0]]);
  });
  it('"it\'s the second time" alone names no count', () => {
    expect(readings(written('Teller', 'Creature — Ogre', '{3}{R}', "Whenever another creature you control enters, you gain 1 life. If it's the second time, draw a card.", { pt: '4/3' }))).not.toContain('understood');
  });
});
