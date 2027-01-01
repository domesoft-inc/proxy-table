// Permissions about what may pay for what (anyMana.ts; CR 609.4, 107.4f): several at once, Phyrexian symbols, mana that pays nothing
// generic, and which symbols took the life.
import { describe, expect, it } from 'vitest';
import { legalActions } from './engine.js';
import { exactlyPays } from './payment.js';
import type { PlayTable } from './testing/play.js';
import { playedWhole, read, readCard, written } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { basic } from './testing/scenario.js';

const wood = Array.from({ length: 6 }, (_x, i) => basic('Forest', 'W' + i));
const law = (name: string, text: string) => readCard(name, 'Enchantment', '{1}', text);
const whiteBlue = law('Test Lens A', 'You may spend white mana as though it were blue mana.');
const blueRed = law('Test Lens B', 'You may spend blue mana as though it were red mana.');
const spell = (cost: string) => readCard('Test Card', 'Sorcery', cost, 'You gain 1 life.');
const table = (card: CardSpec, pool: string, mine: CardSpec[]): PlayTable => playedWhole({ pools: [pool, ''], hands: [[card], []], battlefield: [mine, []], libraries: [wood, wood] });
const may = (t: PlayTable): boolean => legalActions(t.sc.state, t.sc.lib, 0).some((h) => h.action.t === 'cast');

describe('mana spent as though it had another color', () => {
  it('by two permissions, one on the other, in either order (CR 609.4a)', () => {
    for (const mine of [[whiteBlue, blueRed], [blueRed, whiteBlue]]) {
      expect(['W', 'U', 'R', 'G'].map((p) => may(table(spell('{R}'), p, mine)))).toStrictEqual([true, true, true, false]);
    }
    expect(may(table(spell('{R}'), 'W', [blueRed]))).toBe(false);
  });
  it('for a Phyrexian symbol too, which keeps its life (CR 107.4f)', () => {
    const after = (pool: string) => { const t = table(spell('{R/P}'), pool, [blueRed]); t.cast(0, 'Test Card'); return [t.life(0), t.sc.state.players[0]!.pool.length]; };
    expect([after('U'), after('R'), after('W')]).toStrictEqual([[41, 0], [41, 0], [39, 1]]);
  });
});

describe("mana that can't be spent to pay generic mana costs", () => {
  const well = readCard('Test Well', 'Artifact', '{1}', "{T}: Add {W}. This mana can't be spent to pay generic mana costs.");
  const any = law('Test Prism', 'You may spend mana as though it were mana of any color.');
  const cast = (cost: string, mine: CardSpec[], pool = '') => {
    const t = table(spell(cost), pool, mine);
    if (!may(t)) return false;
    t.cast(0, 'Test Card');
    return t.life(0) === 41 && t.sc.state.players[0]!.pool.length === 0;
  };
  it('still pays for a colored symbol when mana may be spent as any color, and for no generic one', () => {
    expect([cast('{W}', [well]), cast('{W}', [well, any]), cast('{U}', [well, any]), cast('{1}', [well, any])]).toStrictEqual([true, true, true, false]);
    expect([cast('{1}{U}', [well, any], 'G'), cast('{2}{U}', [well, well, any], 'G')]).toStrictEqual([true, false]);
  });
  it('the same where its units are named', () => {
    const w = { type: 'W' as const, snow: false, restriction: { k: 'notGeneric' as const } };
    const g = { type: 'G' as const, snow: false };
    expect([exactlyPays([{ kind: 'generic', n: 2, typed: 1 }], 0, [w, g], 0), exactlyPays([{ kind: 'generic', n: 2, typed: 1 }], 0, [w, w], 0)]).toStrictEqual([true, false]);
  });
});

describe('compleated, where a rule lets {B} be paid with life (CR 702.150a)', () => {
  const imp = law('Test Imp', 'For each {B} in a cost, you may pay 2 life rather than pay that mana.');
  const loyalty = (cost: string, pool: string, mine = [imp]): number[] => {
    const walker = read(written('Test Walker', 'Legendary Planeswalker — Ajani', cost, 'Compleated', { loyalty: '5' }));
    const t = table(walker, pool, mine);
    t.cast(0, 'Test Walker');
    return [t.life(0), t.sc.find('Test Walker').counters.loyalty ?? 0];
  };
  it('counts the Phyrexian symbols that took life, not the others', () => {
    expect(loyalty('{B}{U/P}', 'B')).toStrictEqual([38, 3]);
    expect(loyalty('{B}{U/P}', 'U')).toStrictEqual([38, 5]);
    expect(loyalty('{B}{U/P}', '')).toStrictEqual([36, 3]);
    expect(loyalty('{B}{U/P}', 'BU')).toStrictEqual([40, 5]);
    expect(loyalty('{B/P}', '')).toStrictEqual([38, 3]);
  });
});
