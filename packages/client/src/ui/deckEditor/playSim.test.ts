// Lands that enter tapped, and the mana and power a deck puts on the table turn by turn.
import { describe, expect, it } from 'vitest';
import { indexCard } from '../../testing/tableKit.js';
import { playOut, tappedKind } from './playSim.js';
import type { ReportRow } from './deckReport.js';

const row = (name: string, typeLine: string, cmc: number, count: number, text = '', pt?: string): ReportRow => ({ card: indexCard(name, typeLine, cmc > 0 ? '{' + cmc + '}' : '', text, { cmc, ...(pt ? { pt } : {}) }), set: '', num: '', count });
const plains = (n: number) => row('Plains', 'Basic Land — Plains', 0, n);

describe('tappedKind', () => {
  it('tells a land that always enters tapped from one that only sometimes does', () => {
    expect(tappedKind({ text: 'Azure Gate enters tapped.\n{T}: Add {U}.' })).toBe('always');
    expect(tappedKind({ text: 'This land enters the battlefield tapped unless you control an Island.' })).toBe('sometimes');
    expect(tappedKind({ text: "As this enters, you may pay 2 life. If you don't, it enters tapped." })).toBe('sometimes');
    expect(tappedKind({ text: '{T}: Add {W}.' })).toBeNull();
  });
});

describe('playOut', () => {
  it('gives one mana a turn from lands alone', () => {
    const p = playOut([plains(99)]);
    expect(p.landMana).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(p.mana).toEqual(p.landMana);
    expect(p.slowed).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
  });

  it('loses a mana the turn a land enters tapped', () => {
    const p = playOut([row('Gate', 'Land', 0, 99, 'Gate enters tapped.\n{T}: Add {U}.')]);
    expect(p.slowed[0]).toBe(1);
    expect(p.landMana.slice(0, 3)).toEqual([0, 1, 2]);
    expect(p.tapped.always.get('Gate')).toBe(99);
  });

  it('adds mana from rocks it can cast, and power from creatures it can cast', () => {
    const p = playOut([plains(60), row('Stone', 'Artifact', 1, 20, '{T}: Add {C}.'), row('Bear', 'Creature — Bear', 2, 19, '', '2/2')]);
    expect(p.mana[3]!).toBeGreaterThan(p.landMana[3]!);
    expect(p.power[0]).toBe(0);
    expect(p.power[7]!).toBeGreaterThan(p.power[2]!);
  });

  it('does not count a mana creature the turn it arrives', () => {
    const p = playOut([plains(60), row('Sprite', 'Creature — Faerie', 1, 39, '{T}: Add {G}.', '1/1')]);
    expect(p.mana[0]).toBe(p.landMana[0]);
    expect(p.mana[2]!).toBeGreaterThan(p.landMana[2]!);
  });

  it('reads the cost when the card file gives no mana value', () => {
    const big = { card: indexCard('Giant', 'Creature — Giant', '{5}', '', { pt: '5/5' }), set: '', num: '', count: 63 };
    expect(playOut([plains(36), big]).power[0]).toBe(0);
  });

  it('gives the same numbers every time', () => {
    const rows = [plains(36), row('Bear', 'Creature — Bear', 2, 63, '', '2/2')];
    expect(playOut(rows)).toEqual(playOut(rows));
  });
});

describe('a rock that enters tapped', () => {
  it('makes no mana the turn it is cast', () => {
    const stones = (text: string) => playOut([plains(60), row('Stone', 'Artifact', 1, 39, text)]).mana[0]!;
    expect(stones('Stone enters tapped.\n{T}: Add {C}.')).toBeLessThan(stones('{T}: Add {C}.'));
  });
});

describe('a source that sacrifices itself', () => {
  const extra = (text: string, turn: number) => {
    const p = playOut([plains(60), row('Petal', 'Artifact', 0, 39, text)]);
    return p.mana[turn]! - p.landMana[turn]!;
  };

  it('adds its mana once, not every turn', () => {
    expect(extra('{T}, Sacrifice this artifact: Add {C}.', 0)).toBeGreaterThan(1);
    expect(extra('{T}, Sacrifice this artifact: Add {C}.', 7)).toBeLessThan(1);
  });

  it('keeps the ordinary tap ability of a card that has both', () => {
    expect(extra('{T}: Add {C}.\n{T}, Sacrifice this artifact: Add {C}. Draw a card.', 7)).toBe(extra('{T}: Add {C}.', 7));
  });
});
