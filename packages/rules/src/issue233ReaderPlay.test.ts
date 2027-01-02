// Small faults of the card-text reader (issue 233), each played through the engine: what the words say happens, and the wordings beside them stay as they were.
import { describe, expect, it } from 'vitest';
import { aimAt, both, countersOf, fight, pick, playedWhole, readCard, say, type Chooser } from './testing/play.js';
import { beast, charm, gained, instant, now, ox, sorcery, tableOf, wood } from './testing/wordingTable.js';
import type { CardSpec } from './testing/scenario.js';
import { basic, creature } from './testing/scenario.js';

const typed = (type: string): Chooser => (p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type } : undefined);

describe('"this way" says whose it was (CR 608.2c)', () => {
  const decks = (text: string) => tableOf([[], []], { hands: [[sorcery('Test Count', text)], []], libraries: [[ox('A1'), ox('A2'), ox('A3'), ...wood('Wood A')], [ox('B1'), ox('B2'), ...wood('Wood B')]] });
  const life = (text: string, seat = 0): number => { const t = decks(text); return gained(t, seat, () => t.cast(0, 'Test Count', aimAt([1]))); };
  it('"put into your graveyard", "into a graveyard"', () => {
    expect(life('Each player mills three cards. You gain 1 life for each creature card put into your graveyard this way.')).toBe(3);
    expect(life('Each player mills three cards. You gain life equal to the number of creature cards put into your graveyard this way.')).toBe(3);
    expect(life('Each player mills three cards. You gain 1 life for each creature card put into a graveyard this way.')).toBe(5);
    expect(life('Mill three cards. You gain 1 life for each creature card put into your graveyard this way.')).toBe(3);
    expect(life('Target opponent mills three cards. You gain 1 life for each creature card put into their graveyard this way.')).toBe(2);
    expect(life('Each opponent mills three cards. You gain 1 life for each creature card put into their graveyard this way.')).toBe(2);
  });
  it('"you drew", "drawn"', () => {
    expect(life('Each player draws two cards. You gain 1 life for each card you drew this way.')).toBe(2);
    expect(life('Each player draws two cards. You gain life equal to the number of cards you drew this way.')).toBe(2);
    expect(life('Each player draws two cards. You gain 1 life for each card drawn this way.')).toBe(4);
    expect(life('Draw two cards. You gain 1 life for each card you drew this way.')).toBe(2);
  });
});
