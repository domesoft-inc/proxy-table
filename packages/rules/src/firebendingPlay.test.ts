import { describe, expect, it } from 'vitest';
import { playTable, readings, written } from './testing/play.js';

const bender = written('Ember Runner', 'Creature — Human', '{R}', 'Haste\nFirebending 2', { pt: '2/2' });
const many = written('Ember Chief', 'Creature — Human', '{R}', 'Firebending X, where X is the number of creatures you control.', { pt: '2/2' });

describe('firebending', () => {
  it('is read', () => {
    expect(readings(bender)).toEqual(['understood', 'understood']);
    expect(readings(many)).toEqual(['understood']);
  });

  it('adds red mana that lasts until the combat ends', () => {
    const t = playTable({ battlefield: [[bender], []] });
    const pool = () => t.sc.state.players[0]?.pool ?? [];
    t.d.run((st) => st.pending?.prompts.some((p) => p.body.k === 'attackers') === true, 100);
    const ask = t.sc.state.pending?.prompts.find((p) => p.body.k === 'attackers');
    t.d.act(0, { t: 'answer', prompt: ask?.id ?? '', answer: { k: 'attackers', attacks: [{ id: t.sc.id('Ember Runner'), target: { player: 1 } }] } });
    t.settle();
    expect(pool().filter((u) => u.keep === 'combat')).toHaveLength(2);
    t.d.run((s) => s.turn.step === 'main2', 100);
    expect(pool()).toHaveLength(0);
  });
});
