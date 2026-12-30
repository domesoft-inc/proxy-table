// Readings that played as if right and were not, found by comparing what real cards print with what the
// engine did; each with invented cards. An X defined a sentence earlier, "that spell" after a draw, "it"
// with nothing to be, a shield that a creature arriving later stands under too, and others.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { advance } from './testing/advance.js';
import { aimAt, both, countersOf, fight, pick, playTable, readCard, say, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, placed, type CardSpec } from './testing/scenario.js';

const being = (name: string, type: string, pt: string, text = ''): CardSpec => readCard(name, 'Creature — ' + type, '{1}', text, pt);
const ox = (name = 'Test Ox', p = 2, t = 2): CardSpec => creature(name, '{1}', p, t);
const lands = (n: number): CardSpec[][] => Array.from({ length: n }, () => Array.from({ length: 8 }, () => basic('Plains')));
const keywords = (t: PlayTable, name: string): readonly string[] => chars(t.sc.state, t.sc.lib, t.sc.id(name)).keywords;
const board = (t: PlayTable): string[] => t.names(t.sc.state.zones.battlefield);
const upkeepOf = (t: PlayTable, seat: number, choose?: Chooser): void => { advance(t, (s) => s.turn.step === 'upkeep' && s.turn.active === seat && s.zones.stack.length === 0 && !s.pending, choose); };

describe('an X a sentence defines is the X of the whole text (CR 107.3c, 107.3i)', () => {
  const after = (words: string): PlayTable => {
    const t = playTable({ libraries: lands(2), battlefield: [[ox('Big Ox', 3, 3), ox('Small Ox', 1, 1)], []], hands: [[readCard('Test Boon', 'Sorcery', '{1}', words)], []] });
    t.cast(0, 'Test Boon');
    return t;
  };
  it('"twice X" and "X" in a later sentence', () => {
    const t = after('Draw X cards, where X is the greatest power among creatures you control. If you control a creature, you gain twice X life.');
    expect([t.hand(0).length, t.life(0)]).toStrictEqual([3, 46]);
    expect(after('Draw X cards, where X is the greatest power among creatures you control. You gain X life.').life(0)).toBe(43);
  });
  it('two definitions are each of their own sentence', () => {
    const t = after('Draw X cards, where X is the greatest power among creatures you control. You gain X life, where X is the number of creatures you control.');
    expect([t.hand(0).length, t.life(0)]).toStrictEqual([3, 42]);
  });
  it('an X of the cost that nothing defines is the one announced', () => {
    const t = playTable({ libraries: lands(2), hands: [[readCard('Test Ration', 'Sorcery', '{X}', 'Draw X cards. You gain twice X life.')], []] });
    t.cast(0, 'Test Ration', (p) => (p.body.k === 'x' ? { k: 'x', x: 2 } : undefined));
    expect([t.hand(0).length, t.life(0)]).toStrictEqual([2, 44]);
  });
});
