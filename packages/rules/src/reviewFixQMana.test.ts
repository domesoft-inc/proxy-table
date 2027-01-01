// Review fixes: life that can't be paid, and which rules about tapping for mana are in force.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { planPayment } from './payment.js';
import { tappedFor } from './tapMade.js';
import { playedWhole, playTable, readCard } from './testing/play.js';
import type { PlayTable } from './testing/play.js';
import { basic } from './testing/scenario.js';

const law = (name: string, text: string) => readCard(name, 'Enchantment', '{1}', text);

describe('life paid for a symbol (CR 107.4f, 119.8)', () => {
  const imp = law('Test Imp', 'For each {B} in a cost, you may pay 2 life rather than pay that mana.');
  const still = law('Test Still', "Your life total can't change.");
  const can = (locked: boolean, symbol: 'plain' | 'phyrexian', free = false) => {
    const t = playTable({ pools: ['', ''], battlefield: [[...(symbol === 'plain' ? [imp] : []), ...(locked ? [still] : [])], []] });
    const cost = { mana: symbol === 'plain' ? [{ kind: 'color' as const, c: 'B' as const }] : [{ kind: 'phyrexian' as const, options: ['B' as const] }], parts: [], ...(free ? { free: true as const } : {}) };
    return planPayment(t.sc.state, t.sc.lib, 0, cost, { x: null, forObj: null }) !== null;
  };
  it.each(['plain', 'phyrexian'] as const)('is no way to pay while the life total can not change: %s', (symbol) => {
    expect([can(false, symbol), can(true, symbol), can(true, symbol, true)]).toStrictEqual([true, false, false]);
  });
});

describe('"it produces twice as much of that mana instead" (CR 106.12b)', () => {
  const TWICE = 'If you tap a land for mana, it produces twice as much of that mana instead.';
  const made = (t: PlayTable) => tappedFor(t.sc.state, t.sc.lib, chars(t.sc.state, t.sc.lib, t.sc.id('Forest')), ['G']).map((w) => w.made.join(''));
  const tap = (t: PlayTable) => { const before = t.sc.state.players[0]!.pool.length; t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Forest'), ability: 0, choice: null }); t.settle(); return t.sc.state.players[0]!.pool.length - before; };
  it('works from an emblem (CR 114.4)', () => {
    const t = playedWhole({ battlefield: [[basic('Forest')], [basic('Island')]], hands: [[readCard('Test Oath', 'Sorcery', '{1}', 'You get an emblem with "' + TWICE + '"')], []] });
    expect(made(t)).toStrictEqual(['G']);
    t.cast(0, 'Test Oath');
    expect(made(t)).toStrictEqual(['GG']);
    expect(tap(t)).toBe(2);
  });
  it('what another ability adds, too', () => {
    const t = playedWhole({ battlefield: [[basic('Forest')], []], hands: [[readCard('Test Oath', 'Sorcery', '{1}', 'You get an emblem with "Whenever you tap a land for mana, add an additional {G}."')], []] });
    t.cast(0, 'Test Oath');
    expect(tap(t)).toBe(2);
  });
  it('only while its condition holds (CR 611.3a, 702.178a)', () => {
    const at = (speed: number) => {
      const t = playedWhole({ battlefield: [[basic('Forest'), law('Test Engine', 'Start your engines!\nMax speed — ' + TWICE)], []] });
      t.sc.state.players[0]!.speed = speed;
      return [made(t), tap(t)];
    };
    expect([at(1), at(4)]).toStrictEqual([[['G'], 1], [['GG'], 2]]);
  });
});
