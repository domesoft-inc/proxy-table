// Review fixes: the payment planner and mana whose makers differ (payment.ts, mana.ts, CR 106.6, 605.1b), and what land tapped
// for mana produces instead (tapMade.ts, CR 106.12b, 616.1).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { landsCouldProduce } from './couldProduce.js';
import { legalActions } from './engine.js';
import { planPaymentWith } from './payment.js';
import type { ManaType } from './state.js';
import { tappedFor } from './tapMade.js';
import { costOf } from './testing/harness.js';
import { playedWhole, readCard } from './testing/play.js';
import type { PlayTable } from './testing/play.js';
import { basic, land } from './testing/scenario.js';
import type { Placement } from './testing/scenario.js';

const may = (t: PlayTable, name: string): boolean => legalActions(t.sc.state, t.sc.lib, 0).some(({ action: a }) => a.t === 'cast' && a.obj === t.sc.id(name));
const dawn = readCard('Test Dawn', 'Enchantment', '{1}', 'Whenever you tap a land for mana, add an additional {G}.');

describe('mana another permanent adds to a land has its own maker and no restriction', () => {
  const table = (text: string, cost: string, board: Placement[]) => playedWhole({ pools: ['', ''], hands: [[readCard('Test Gift', 'Sorcery', cost, text)], []], battlefield: [board, []] });
  it('it is not mana of a basic land, so that two lands are tapped where only such mana pays', () => {
    const text = 'Spend only mana produced by basic lands to cast this spell.\nYou gain 1 life.';
    expect(may(table(text, '{2}', [dawn, basic('Forest', 'Wood A')]), 'Test Gift')).toBe(false);
    const t = table(text, '{2}', [dawn, basic('Forest', 'Wood A'), basic('Forest', 'Wood B')]);
    expect(may(t, 'Test Gift')).toBe(true);
    t.cast(0, 'Test Gift');
    expect([t.life(0), t.sc.state.players[0]!.pool.length]).toStrictEqual([41, 2]);
  });
  it('it pays for generic mana where the mana of the land itself does not', () => {
    const odd = readCard('Test Odd Land', 'Land', '', "{T}: Add {W}. This mana can't be spent to pay generic mana costs.");
    expect(may(table('You gain 1 life.', '{1}', [odd]), 'Test Gift')).toBe(false);
    for (const cost of ['{1}', '{1}{W}']) {
      const t = table('You gain 1 life.', cost, [dawn, odd]);
      expect(may(t, 'Test Gift')).toBe(true);
      t.cast(0, 'Test Gift');
      expect(t.life(0)).toBe(41);
    }
    expect(may(table('You gain 1 life.', '{2}', [dawn, odd]), 'Test Gift')).toBe(false);
  });
});

it('asked for more colors, a plan gives no generic cost to mana that pays for none', () => {
  const t = playedWhole({ pools: ['', ''] });
  t.sc.state.players[0]!.pool = (['W', 'C', 'G'] as const).map((type) => ({ type, snow: false, source: null, restriction: type === 'G' ? { k: 'notGeneric' as const } : null }));
  expect(planPaymentWith(t.sc.state, t.sc.lib, 0, costOf('{2}'), { x: null, forObj: null }, { colors: true })?.fromPool).toStrictEqual([0, 1]);
});

describe('effects on what a land produces apply one after the other', () => {
  const sphere = readCard('Test Sphere', 'Artifact', '{2}', 'If a land is tapped for two or more mana, it produces {C} instead of any other type and amount.');
  const murk = readCard('Test Murk', 'Enchantment', '{2}{B}', 'If a land is tapped for mana, it produces {B} instead of any other type and amount.');
  const thrice = readCard('Test Thrice', 'Enchantment', '{2}', 'If you tap a land for mana, it produces three times as much of that mana instead.');
  const made = (rules: Placement[], of: ManaType[]): string[] => {
    const t = playedWhole({ battlefield: [[...rules, basic('Forest', 'Test Wood')], []] });
    return tappedFor(t.sc.state, t.sc.lib, chars(t.sc.state, t.sc.lib, t.sc.id('Test Wood')), of).map((w) => w.made.join('')).sort();
  };
  it('one that makes one of two leaves the other still to apply', () => {
    expect(made([sphere, murk], ['G', 'G'])).toStrictEqual(['B']);
    expect(made([murk, sphere], ['G', 'G'])).toStrictEqual(['B']);
    expect([made([sphere], ['G', 'G']), made([sphere], ['G'])]).toStrictEqual([['C'], ['G']]);
  });
  it('more of it may bring about what asks for two or more', () => {
    expect(made([sphere, thrice], ['G'])).toStrictEqual(['C']);
    expect(made([sphere, thrice], ['G', 'G'])).toStrictEqual(['CCC']);
  });
  it('two that change the type: the last one of the order chosen says which', () => {
    const red = readCard('Test Red', 'Enchantment', '{2}{R}', 'If a land is tapped for mana, it produces {R} instead of any other type.');
    const black = readCard('Test Black', 'Enchantment', '{2}{B}', 'If a land is tapped for mana, it produces {B} instead of any other type.');
    expect(made([red, black], ['G'])).toStrictEqual(['B', 'R']);
  });
  it('what lands could produce is asked of all a land makes at once (CR 106.7)', () => {
    const t = playedWhole({ battlefield: [[sphere, readCard('Test Twin', 'Land', '', '{T}: Add {G}{G}.'), land('Test Port', ['U'])], []] });
    expect([...landsCouldProduce(t.sc.state, t.sc.lib, 0, { lands: 'you', of: 'type' })].sort()).toStrictEqual(['C', 'U']);
  });
});
