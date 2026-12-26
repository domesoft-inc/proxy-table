// Played: "permanent card" never takes an instant or a sorcery (CR 110.4a), and "Non-Human
// creatures" are the creatures that are not Humans.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { legalActions } from './engine.js';
import { aimAt, playTable, written } from './testing/play.js';

const bolt = () => written('Test Bolt', 'Instant', '{R}', 'You gain 1 life.');
const bear = () => written('Test Bear', 'Creature — Bear', '{1}{G}', '', { pt: '2/2' });

describe('"return target permanent card from your graveyard"', () => {
  const regrowth = () => written('Test Regrowth', 'Sorcery', '{1}', 'Return target permanent card from your graveyard to the battlefield.');

  it('an instant in the graveyard is no target: with nothing else there the spell cannot be cast', () => {
    const t = playTable({ hands: [[regrowth()], []], graveyards: [[bolt()], []] });
    expect(legalActions(t.sc.state, t.sc.lib, 0).some((h) => h.action.t === 'cast' && h.action.obj === t.sc.id('Test Regrowth'))).toBe(false);
  });

  it('a creature card is returned, and the instant beside it is not offered', () => {
    const t = playTable({ hands: [[regrowth()], []], graveyards: [[bolt(), bear()], []] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Regrowth'), face: 'front' });
    const p = t.sc.state.pending?.prompts.find((x) => x.body.k === 'targets');
    expect(p).toBeDefined();
    expect(t.d.refuse(0, { t: 'answer', prompt: p!.id, answer: { k: 'targets', chosen: [[{ obj: t.sc.id('Test Bolt') }]] } })).toBeTruthy();
    t.d.act(0, { t: 'answer', prompt: p!.id, answer: { k: 'targets', chosen: [[{ obj: t.sc.id('Test Bear') }]] } });
    t.settle();
    expect([t.sc.find('Test Bear').zone, t.sc.find('Test Bolt').zone]).toStrictEqual(['battlefield', 'graveyard']);
  });
});

describe('"Non-Human creatures you control get +1/+1"', () => {
  it('raises the Bear and not the Human', () => {
    const banner = written('Test Banner', 'Enchantment', '{1}', 'Non-Human creatures you control get +1/+1.');
    const t = playTable({ battlefield: [[banner, bear(), written('Test Squire', 'Creature — Human', '{1}', '', { pt: '1/1' })], []] });
    const power = (name: string): number | null => chars(t.sc.state, t.sc.lib, t.sc.id(name)).power;
    expect([power('Test Bear'), power('Test Squire')]).toStrictEqual([3, 1]);
  });
});
void aimAt;
