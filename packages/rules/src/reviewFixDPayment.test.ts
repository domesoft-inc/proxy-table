// Mana that pays for nothing generic, beside other mana and where mana of any type may pay (payment.ts; CR 107.4b, 609.4b).
import { describe, expect, it } from 'vitest';
import { legalActions } from './engine.js';
import { assignUnits, exactlyPays, planPayment, requirementsOf } from './payment.js';
import type { Unit } from './payment.js';
import { playedWhole, readCard } from './testing/play.js';
import type { PlayTable } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';

const ONLY = { k: 'notGeneric' } as const;
const may = (t: PlayTable, name: string): boolean => legalActions(t.sc.state, t.sc.lib, 0).some(({ action: a }) => a.t === 'cast' && a.obj === t.sc.id(name));

describe('mana that pays for nothing generic', () => {
  const plain: Unit = { type: 'W', snow: false };
  const white: Unit = { type: 'W', snow: true, restriction: ONLY };
  const blue: Unit = { type: 'U', snow: true, restriction: ONLY };
  const cost = [{ kind: 'generic', n: 1 }, { kind: 'color', c: 'W' }, { kind: 'snow' }] as const;
  it('leaves the mana that can to the generic part, in any order', () => {
    for (const units of [[plain, white, blue], [blue, white, plain], [white, plain, blue]]) {
      expect(assignUnits(requirementsOf(cost, 0)[0]!, units)).toStrictEqual([0, 1, 2]);
      expect(exactlyPays(cost, 0, units, 0)).toBe(true);
    }
    expect(exactlyPays(cost, 0, [white, white, blue], 0)).toBe(false);
  });
  it('is planned so from the pool', () => {
    const t = playedWhole({ pools: ['', ''] });
    t.sc.state.players[0]!.pool = [plain, white, blue].map((u) => ({ source: null, restriction: null, ...u }));
    expect(planPayment(t.sc.state, t.sc.lib, 0, { mana: [...cost], parts: [] }, { x: null, forObj: null })?.fromPool.length).toBe(3);
  });
});

describe('where mana of any type may pay', () => {
  const well = readCard('Test Well', 'Artifact', '{1}', "{T}: Add {W}. This mana can't be spent to pay generic mana costs.");
  const lens = readCard('Test Lens', 'Enchantment', '{1}', 'You may spend mana as though it were mana of any color.');
  const gift = (cost: string, text = 'You gain 1 life.') => readCard('Test Gift', 'Sorcery', cost, text);
  const table = (cost: string, wells: number, more: CardSpec[] = [lens]) =>
    playedWhole({ pools: ['', ''], hands: [[gift(cost)], []], battlefield: [[...Array.from({ length: wells }, (_, i) => ({ ...well, card: { ...well.card, name: 'Test Well ' + i } })), ...more], []] });
  it.each<[string, number, boolean]>([['{W}', 1, true], ['{U}', 1, true], ['{2/W}', 1, true], ['{W}{B}', 2, true], ['{1}', 1, false], ['{1}{W}', 2, false]])('%s with %i of it: %s', (cost, n, ok) => {
    const t = table(cost, n);
    expect(may(t, 'Test Gift')).toBe(ok);
    if (!ok) return;
    t.cast(0, 'Test Gift');
    expect(t.life(0)).toBe(41);
  });
  it('a color is still asked for where nothing allows that', () => {
    expect([may(table('{W}', 1, []), 'Test Gift'), may(table('{U}', 1, []), 'Test Gift')]).toStrictEqual([true, false]);
  });
});

it('generic mana alone takes the first units that may pay it, and looks at each only once (CR 106.6)', () => {
  let looked = 0;
  const unit = (barred: boolean): Unit => ({ type: 'G', snow: false, get restriction() { looked += 1; return barred ? { k: 'notGeneric' as const } : null; } });
  const units = [unit(true), ...Array.from({ length: 300 }, () => unit(false))];
  const [req] = requirementsOf([{ kind: 'generic', n: 300 }], 0);
  expect(assignUnits(req!, units)).toStrictEqual(Array.from({ length: 300 }, (_x, i) => i + 1));
  expect(looked).toBeLessThan(2000);
  expect(assignUnits(requirementsOf([{ kind: 'generic', n: 301 }], 0)[0]!, units)).toBeNull();
});
