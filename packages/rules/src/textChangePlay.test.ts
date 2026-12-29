import { describe, expect, it } from 'vitest';
import { playTable, readings, written } from './testing/play.js';
import type { Chooser } from './testing/play.js';

const sweep = written('Push Back', 'Sorcery', '{U}', "Return target creature you don't control to its owner's hand.\nOverload {3}{U}");
const cub = written('Plain Cub', 'Creature — Bear', '{G}', '', { pt: '1/1' });
const ox = written('Plain Ox', 'Creature — Ox', '{G}', '', { pt: '3/3' });

const payWay = (tag: string): Chooser => (prompt) => {
  if (prompt.body.k !== 'modes') return undefined;
  const at = prompt.body.texts.findIndex((t) => t.toLowerCase().includes(tag));
  return at < 0 ? undefined : { k: 'modes', modes: [at] };
};

describe('overload', () => {
  it('is read, both ways', () => {
    expect(readings(sweep)).toEqual(['understood', 'understood', 'understood']);
  });

  it('changes "target" to "each" only when cast for the overload cost', () => {
    for (const [tag, gone] of [['mana cost', 1], ['overload', 2]] as const) {
      const t = playTable({ hands: [[sweep], []], battlefield: [[], [cub, ox]] });
      t.cast(0, 'Push Back', payWay(tag));
      t.settle(payWay(tag));
      expect(t.hand(1).length).toBe(gone);
    }
  });
});
