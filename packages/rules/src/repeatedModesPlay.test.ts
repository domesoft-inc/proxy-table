// "Choose four. You may choose the same mode more than once" (CR 700.2d) and a named token whose abilities are said in a
// sentence of their own ("It has flying and "..."", CR 111.3).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { aimAt, playedWhole, readCard, readings } from './testing/play.js';

const modes = (n: string): string => `Choose ${n}. You may choose the same mode more than once.\n• Put a +1/+1 counter on target creature.\n• You gain 4 life.\n• Target player draws a card.`;

describe('the same mode more than once', () => {
  it.each(['two', 'three', 'four', 'five'])('choose %s is read', (n) => {
    expect(new Set(readings(readCard('Test Rite', 'Sorcery', '{0}', modes(n))))).toEqual(new Set(['understood']));
  });
  it('four choices, one of them three times, each with a target of its own', () => {
    const elk = readCard('Test Elk', 'Creature — Elk', '{1}', '', '2/2');
    const ox = readCard('Test Ox', 'Creature — Ox', '{1}', '', '2/2');
    const t = playedWhole({ hands: [[readCard('Test Rite', 'Sorcery', '{0}', modes('four'))], []], battlefield: [[elk, ox], []] });
    let limits: number[] = [];
    t.cast(0, 'Test Rite', (p, table) => {
      if (p.body.k === 'modes') { limits = [p.body.min, p.body.max, p.body.texts.length]; return { k: 'modes', modes: [0, 1, 2, 4] }; }
      return p.body.k === 'targets' ? aimAt(['Test Elk'], ['Test Elk'], ['Test Ox'])(p, table) : undefined;
    });
    expect(limits).toEqual([4, 4, 12]);
    expect([t.sc.find('Test Elk').counters['+1/+1'], t.sc.find('Test Ox').counters['+1/+1'], t.life(0)]).toEqual([2, 1, 44]);
  });
});

describe('a named token and "It has ..."', () => {
  it('has the keywords and its own ability', () => {
    const maker = readCard('Test Maker', 'Sorcery', '{0}', 'Create a 4/4 Dragon creature token named Test Relict that\'s all colors. It has flying, lifelink, and "When this token enters, it deals 3 damage to any target."');
    expect(readings(maker)).toEqual(['understood']);
    const t = playedWhole({ hands: [[maker], []] });
    t.cast(0, 'Test Maker', aimAt([1]));
    expect(t.life(1)).toBe(37);
    expect(t.life(0)).toBe(43);
    const d = chars(t.sc.state, t.sc.lib, t.sc.id('Test Relict'));
    expect([d.keywords.includes('flying'), d.colors.length]).toEqual([true, 5]);
  });
});
