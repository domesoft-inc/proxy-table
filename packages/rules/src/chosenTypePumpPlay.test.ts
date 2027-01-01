import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';
import { chars } from './characteristics.js';

const rally = written('Rallylet', 'Sorcery', '{W}', 'Choose a creature type. Creatures you control of that type get +1/+1 until end of turn.');
const ox = written('Ox', 'Creature — Ox', '{1}', '', { pt: '2/2' });
const elk = written('Elk', 'Creature — Elk', '{1}', '', { pt: '2/2' });

describe('creatures of a chosen type are pumped', () => {
  it('leaves other types alone', () => {
    const t = playTable({ hands: [[rally], []], battlefield: [[ox, elk], []] });
    t.cast(0, 'Rallylet', (prompt) => {
      const body = prompt.body;
      return body.k === 'chooseType' ? { k: 'chooseType', type: 'Ox' } : undefined;
    });
    const power = (n: string) => chars(t.sc.state, t.sc.lib, t.sc.id(n)).power;
    expect([power('Ox'), power('Elk')]).toEqual([3, 2]);
  });
});
