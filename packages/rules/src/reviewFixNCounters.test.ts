// "The number of counters on ~", of whatever kind (CR 122.1): where a permanent says it of others that enter, and of what spells cost.
import { describe, expect, it } from 'vitest';
import { charsOnBoard } from './rules.js';
import { countersOf, playedWhole, readCard } from './testing/play.js';
import { creature, placed } from './testing/scenario.js';

const ox = creature('Test Ox', '{4}', 2, 2);
const grant = (kind: string) => readCard('Test Grant', 'Enchantment', '{1}', `Each other creature you control enters with an additional X +1/+1 counters on it, where X is the number of ${kind}counters on ~.`);
const thrift = (kind: string) => readCard('Test Thrift', 'Enchantment', '{1}', `Creature spells you cast cost {1} less to cast for each ${kind}counter on ~.`);

describe('counters of every kind together, and of one kind', () => {
  it.each([['', 3], ['charge ', 1], ['shield ', 2], ['lore ', 0]])('on what enters: "%scounters"', (kind, n) => {
    const t = playedWhole({ battlefield: [[placed(grant(kind), { counters: { charge: 1, shield: 2 } })], []], hands: [[ox], []] });
    t.cast(0, 'Test Ox');
    expect(countersOf(t, 'Test Ox')).toBe(n);
  });
  it.each([['', 1], ['charge ', 3], ['shield ', 2], ['lore ', 4]])('off what a spell costs: "%scounter"', (kind, left) => {
    const t = playedWhole({ battlefield: [[placed(thrift(kind), { counters: { charge: 1, shield: 2 } })], []], hands: [[ox], []] });
    const pool = () => t.sc.state.players[0]?.pool.length ?? 0;
    const before = pool();
    t.cast(0, 'Test Ox');
    expect(before - pool()).toBe(left);
  });
  it('how many kinds there are among the others, for each of them anew', () => {
    const pool = readCard('Test Pool', 'Enchantment', '{1}', 'Creatures you control get +X/+X, where X is the number of different kinds of counters among other creatures you control.');
    const elk = creature('Test Elk', '{1}', 2, 2);
    const t = playedWhole({ battlefield: [[pool, placed(ox, { counters: { charge: 2, shield: 1 } }), placed(elk, { counters: { charge: 1 } })], []] });
    expect(['Test Ox', 'Test Elk'].map((n) => charsOnBoard(t.sc.state, t.sc.lib, t.sc.id(n)).power)).toStrictEqual([3, 4]);
  });
});
