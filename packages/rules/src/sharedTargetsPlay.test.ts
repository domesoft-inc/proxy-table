import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const tunnel = written('Tunnelt', 'Land', '', "{T}: Two target creatures you control that share a creature type can't be blocked this turn.");
const ox = written('Ox', 'Creature — Ox', '{G}', '', { pt: '2/2' });
const calf = written('Calf', 'Creature — Ox', '{G}', '', { pt: '1/1' });
const elk = written('Elk', 'Creature — Elk', '{G}', '', { pt: '2/2' });

describe('two targets that share a type (CR 601.2c)', () => {
  const ask = (a: string, b: string) => {
    const t = playTable({ hands: [[], []], battlefield: [[tunnel, elk, ox, calf], []] });
    let refused = false;
    try {
      t.activate(0, 'Tunnelt', 0, (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id(a) }, { obj: t.sc.id(b) }]] } : undefined));
    } catch (e) {
      if (!/share a creature type/.test(String(e))) throw e;
      refused = true;
    }
    return refused;
  };

  it('takes two of one type and refuses two of different types', () => {
    expect([ask('Ox', 'Calf'), ask('Ox', 'Elk')]).toEqual([false, true]);
  });
});
