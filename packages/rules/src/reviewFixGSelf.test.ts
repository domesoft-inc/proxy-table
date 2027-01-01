// "It came under your control this turn", "it hasn't dealt damage yet": of ~ only where "it" is ~ (text/grammar/conditionFacts.ts, eventConditions.ts).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { fight, playedWhole, readCard, readings, written } from './testing/play.js';
import { basic, creature, placed } from './testing/scenario.js';

const deck = Array.from({ length: 12 }, () => basic('Forest'));
const elf = (text: string) => written('Test Elf', 'Creature — Elf', '{G}', text, { pt: '1/1' });

describe('"it" is not always the card that says it', () => {
  it.each([
    'Whenever a creature attacks, if it came under your control this turn, draw a card.',
    "Whenever a creature attacks, if it hasn't dealt damage yet, draw a card.",
    "Equipped creature has haste as long as it hasn't dealt damage yet.",
  ])('left by hand: %s', (text) => expect(readings(elf(text))).not.toContain('understood'));
  it.each([
    'Tap target creature. If it came under your control this turn, draw a card.',
    "Tap target creature. If it hasn't dealt damage yet, draw a card.",
  ])('left by hand: %s', (text) => expect(readings(written('Test Rite', 'Instant', '{U}', text))).not.toContain('understood'));
});

describe('where it is', () => {
  it('a trigger about ~ itself', () => {
    const drew = (sick: boolean): number => {
      const t = playedWhole({ battlefield: [[placed(readCard('Test Elf', 'Creature — Elf', '{G}', 'Haste\nWhenever ~ attacks, if it came under your control this turn, draw a card.', '1/1'), { sick })], []], libraries: [deck, deck] });
      fight(t, [['Test Elf', 1]]);
      return t.hand(0).length;
    };
    expect([drew(true), drew(false)]).toStrictEqual([1, 0]);
  });
  it('a static ability of ~, until it dealt damage', () => {
    const t = playedWhole({ battlefield: [[placed(readCard('Test Elf', 'Creature — Elf', '{G}', "~ has hexproof as long as it hasn't dealt damage yet.", '1/1'), {})], [creature('Test Ox', '{1}', 2, 2)]], libraries: [deck, deck] });
    const shell = () => chars(t.sc.state, t.sc.lib, t.sc.id('Test Elf')).keywords.includes('hexproof');
    const before = shell();
    fight(t, [['Test Elf', 1]]);
    expect([before, shell()]).toStrictEqual([true, false]);
  });
});
