import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const chimes = written('Chimes', 'Artifact', '{3}', '{T}: A player of your choice adds {C}.');

describe('mana for a chosen player', () => {
  it('goes into their pool', () => {
    const t = playTable({ hands: [[], []], battlefield: [[chimes], []], pools: ['', ''] });
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Chimes'), ability: 0, choice: null });
    t.settle((p) => (p.body.k === 'choosePlayer' ? { k: 'choosePlayer', seat: 1 } : undefined));
    expect(t.sc.state.players.map((p) => p.pool.length)).toEqual([0, 1]);
  });
});
