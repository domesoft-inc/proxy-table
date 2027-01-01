// Reductions in the order that takes off the most (CR 601.2f), which Phyrexian symbols life was paid for (CR 702.150a), and two cards discarded at random for one cost (CR 701.9b).
import { describe, expect, it } from 'vitest';
import { payCost } from './costs.js';
import { legalActions } from './engine.js';
import type { CostIR } from './ir.js';
import { countersOf, playTable, readCard, written } from './testing/play.js';
import { creature } from './testing/scenario.js';

describe('a reduction that stops at one mana, and one that takes colored mana off', () => {
  const pup = readCard('Test Pup', 'Creature — Dog', '{G}', 'Power-up — {2}{G}: Put two +1/+1 counters on ~. (Activate each power-up ability only once. Reduce the cost by its mana cost if it entered this turn.)', '1/1');
  const ring = readCard('Test Ring', 'Enchantment', '{2}', "Activated abilities of creatures you control cost {2} less to activate. This effect can't reduce the mana in that cost to less than one mana.");
  it('the first comes off first, so that nothing is left: offered and paid', () => {
    const t = playTable({ pools: ['G', ''], hands: [[pup], []], battlefield: [[ring], []] });
    t.cast(0, 'Test Pup');
    expect(t.sc.state.players[0]!.pool).toHaveLength(0);
    expect(legalActions(t.sc.state, t.sc.lib, 0).some((h) => h.action.t === 'activate' && h.action.obj === t.sc.id('Test Pup'))).toBe(true);
    t.activate(0, 'Test Pup', 0);
    expect(countersOf(t, 'Test Pup')).toBe(2);
  });
  it('alone it leaves one', () => {
    const t = playTable({ pools: ['GG', ''], battlefield: [[pup, ring], []] });
    t.activate(0, 'Test Pup', 0);
    expect(t.sc.state.players[0]!.pool).toHaveLength(1);
  });
});

describe('compleated beside "for each {B} in a cost, you may pay 2 life"', () => {
  const imp = readCard('Test Imp', 'Enchantment', '{4}', 'For each {B} in a cost, you may pay 2 life rather than pay that mana.');
  it.each([
    // cost, pool, life and loyalty after: two less for each Phyrexian symbol that life was paid for and nothing else explains.
    ['{B}{B/P}', '', 36, 4], ['{B}{B/P}', 'B', 38, 6], ['{B}{G/P}', 'B', 38, 4], ['{B}{G/P}', 'G', 38, 6], ['{B/P}{B/P}', '', 36, 2], ['{B}{B}{B/P}', 'B', 36, 6], ['{1}{B}', 'W', 38, 6],
  ])('%s with %s', (cost, pool, life, loyalty) => {
    const walker = written('Test Walker', 'Legendary Planeswalker — Test', cost, 'Compleated', { loyalty: '6' });
    const t = playTable({ hands: [[walker], []], battlefield: [[imp], []], pools: [pool, ''] });
    t.cast(0, 'Test Walker');
    expect([t.life(0), t.sc.find('Test Walker').counters.loyalty]).toStrictEqual([life, loyalty]);
  });
});

it('two parts that each discard at random never take the same card', () => {
  const part = { k: 'discard', what: { t: 'choose', filter: { zone: 'hand' } }, n: 1, random: true } as const;
  const cost = { parts: [part, part] } as unknown as CostIR;
  for (let i = 0; i < 12; i++) {
    const t = playTable({ seed: i + 1, hands: [[creature('Test A', '{1}', 1, 1), creature('Test B', '{1}', 1, 1)], []] });
    const r = payCost(t.sc.state, t.sc.lib, 0, cost, null, { x: null, plan: null, chosen: [] } as unknown as Parameters<typeof payCost>[5], null);
    if (!r.ok) throw new Error(r.reason);
    expect([new Set(r.paid.discarded).size, t.hand(0).length]).toStrictEqual([2, 0]);
  }
});
