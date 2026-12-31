import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';
import { chars } from './characteristics.js';
import { attackCost, ruleBoard } from './rules.js';

const warden = written('Warden', 'Creature — Human', '{2}{W}', "Each creature with one or more counters on it can't attack you or planeswalkers you control unless its controller pays {X}, where X is the number of counters on that creature.", { pt: '2/2' });
const bear = written('Bear', 'Creature — Bear', '{1}{G}', '', { pt: '2/2' });

describe('a tax of {1} for each counter on the attacker (CR 508.1g)', () => {
  it('charges nothing without counters and the number of them otherwise', () => {
    const t = playTable({ hands: [[], []], battlefield: [[warden], [bear]] });
    const cost = () => attackCost(t.sc.state, ruleBoard(t.sc.state, t.sc.lib), chars(t.sc.state, t.sc.lib, t.sc.id('Bear'))!, { player: 0 });
    expect(cost()).toBeNull();
    t.sc.find('Bear').counters['+1/+1'] = 2;
    expect(cost()?.mana).toEqual([{ kind: 'generic', n: 2 }]);
  });
});
