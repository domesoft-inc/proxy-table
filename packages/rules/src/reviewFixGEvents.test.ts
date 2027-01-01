// What an event tells of: sacrificed or destroyed wherever it went, and how often a permanent was kicked (text/grammar/eventsScarce.ts, eventConditions.ts).
import { describe, expect, it } from 'vitest';
import { aimAt, playedWhole, readCard } from './testing/play.js';
import { basic } from './testing/scenario.js';

const deck = Array.from({ length: 12 }, () => basic('Forest'));
const rock = (n: string) => readCard(n, 'Artifact', '{1}', '');

describe('"is sacrificed or destroyed"', () => {
  const jaw = readCard('Test Jaw', 'Enchantment', '{1}', 'Whenever an artifact is sacrificed or destroyed, you gain 1 life.');
  const rest = readCard('Test Rest', 'Enchantment', '{1}', 'If a card or token would be put into a graveyard from anywhere, exile it instead.');
  const spells = [
    readCard('Test Smash', 'Instant', '{R}', 'Destroy target artifact.'), readCard('Test Yield', 'Instant', '{R}', 'You sacrifice an artifact.'),
    readCard('Test Away', 'Instant', '{R}', 'Exile target artifact.'), readCard('Test Back', 'Instant', '{U}', "Return target artifact to its owner's hand."),
  ];
  it.each([[[jaw]], [[jaw, rest]]])('also what goes to exile instead (CR 614.6)', (rules) => {
    const gained = spells.map((s) => {
      const t = playedWhole({ battlefield: [[...rules, rock('Test Rock')], []], hands: [[s], []], libraries: [deck, deck], life: [20, 20] });
      t.cast(0, s.card.name, aimAt(['Test Rock']));
      return t.life(0) - 20;
    });
    expect(gained).toStrictEqual([1, 1, 0, 0]);
  });
});

describe('"if it was kicked twice"', () => {
  const drew = (kicker: string, n: number, answer: 'undone' | 'stays' = 'stays'): number => {
    const elf = readCard('Test Elf', 'Creature — Elf', '{G}', kicker + '\nWhen ~ enters, if it was kicked twice, draw a card.', '1/1');
    const bolt = readCard('Test Bolt', 'Instant', '{R}', 'Destroy target creature.');
    const t = playedWhole({ hands: [[elf], [bolt]], libraries: [deck, deck] });
    t.put(0, 'Test Elf', (p) => {
      if (p.body.k === 'chooseNumber') return { k: 'chooseNumber', n };
      if (p.body.k === 'modes') return { k: 'modes', modes: p.body.texts.map((_x, i) => i).slice(0, n) };
      if (p.body.k === 'yesNo') return { k: 'yesNo', yes: n > 0 };
      return undefined;
    });
    t.d.pass(0);
    t.d.pass(1);
    if (answer === 'undone') {
      // The ability is on the stack: the creature is gone before it resolves (CR 608.2h).
      t.d.pass(0);
      t.cast(1, 'Test Bolt', aimAt(['Test Elf']));
    } else t.settle();
    return t.hand(0).length;
  };
  it('two kicker costs, each paid (CR 702.33c, 702.33f)', () => {
    expect([0, 1, 2].map((n) => drew('Kicker {B} and/or {R}', n))).toStrictEqual([0, 0, 1]);
  });
  it('multikicker', () => {
    expect([0, 1, 2, 3].map((n) => drew('Multikicker {1}', n))).toStrictEqual([0, 0, 1, 1]);
  });
  it('a plain kicker never was', () => {
    expect(drew('Kicker {1}', 1)).toBe(0);
  });
  it('as it last was', () => {
    expect([drew('Multikicker {1}', 2, 'undone'), drew('Kicker {B} and/or {R}', 2, 'undone'), drew('Kicker {B} and/or {R}', 1, 'undone')]).toStrictEqual([1, 1, 0]);
  });
});
