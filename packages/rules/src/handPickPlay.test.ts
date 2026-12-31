// "Target player reveals their hand. You choose a ... card from it. That player discards that card."
// (CR 701.9, 701.20), from invented card text to the table.
import { describe, expect, it } from 'vitest';
import type { Chooser } from './testing/play.js';
import { playTable, readings, written } from './testing/play.js';
import { basic } from './testing/scenario.js';

const pry = () => written('Pry Open', 'Sorcery', '{B}', 'Target opponent reveals their hand. You choose a nonland card from it with mana value 3 or less. That player discards that card.');
const cheap = () => written('Small Fry', 'Creature — Bear', '{G}', '', { pt: '1/1' });
const dear = () => written('Huge Ox', 'Creature — Ox', '{5}{G}', '', { pt: '6/6' });
const pick: Chooser = (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, p.body.max) } : undefined);

describe('choosing from a revealed hand', () => {
  it('reads in full', () => expect(readings(pry())).toStrictEqual(['understood']));
  it('discards the chosen card, only one that fits', () => {
    const t = playTable({ hands: [[pry()], [dear(), cheap(), basic('Forest', 'Spare Land')]] });
    t.cast(0, 'Pry Open', pick);
    expect(t.names(t.hand(1))).not.toContain('Small Fry');
    expect(t.names(t.sc.state.zones.graveyard[1] ?? [])).toStrictEqual(['Small Fry']);
    expect(t.names(t.hand(1))).toStrictEqual(expect.arrayContaining(['Huge Ox', 'Spare Land']));
  });
  it('with nothing that fits, nothing is discarded', () => {
    const t = playTable({ hands: [[pry()], [dear()]] });
    t.cast(0, 'Pry Open', pick);
    expect(t.hand(1)).toHaveLength(1);
  });
});
