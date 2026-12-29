import { aimAt, both, playTable, say, written, type Chooser } from './testing/play.js';
import { chars } from './characteristics.js';
import { describe, expect, it } from 'vitest';

// Fixes that came out of a review of the engine: one section for each.

const beast = (name: string, pt = '1/1', text = '') => written(name, 'Creature — Beast', '{1}', text, { pt });

// CR 702.174: whether the gift was promised is asked by the spell and by the permanent it becomes.
describe('if the gift was promised', () => {
  const play = (text: string, yes: boolean) => {
    const card = written('Test Giver', 'Creature — Beast', '{1}', 'Gift a card\n' + text, { pt: '2/2' });
    expect(card.extra.map((a) => a.conf)).toStrictEqual(['understood', 'understood']);
    const t = playTable({ hands: [[card], []], libraries: [[], [beast('Top')]] });
    const before = t.life(0);
    t.cast(0, 'Test Giver', say(yes));
    return { t, gained: t.life(0) - before, given: t.hand(1).length };
  };
  it('an enters trigger of the permanent with an intervening "if" sees the promise', () => {
    const text = 'When Test Giver enters, if the gift was promised, you gain 3 life.';
    expect([play(text, true).gained, play(text, true).given]).toStrictEqual([3, 1]);
    expect([play(text, false).gained, play(text, false).given]).toStrictEqual([0, 0]);
  });
  it('an instruction of the permanent\'s ability sees it', () => {
    const text = 'When Test Giver enters, you gain 3 life if the gift was promised.';
    expect([play(text, true).gained, play(text, false).gained]).toStrictEqual([3, 0]);
  });
  it('a static ability of the permanent sees it', () => {
    const text = 'Test Giver gets +2/+2 as long as the gift was promised.';
    const power = (yes: boolean) => { const { t } = play(text, yes); return chars(t.sc.state, t.sc.lib, t.sc.id('Test Giver')).power; };
    expect([power(true), power(false)]).toStrictEqual([4, 2]);
  });
  it('a declined gift is not a promised one for a trigger of the spell', () => {
    const text = 'When you cast this spell, if the gift was promised, you gain 3 life.';
    expect([play(text, true).gained, play(text, false).gained]).toStrictEqual([3, 0]);
  });
});
