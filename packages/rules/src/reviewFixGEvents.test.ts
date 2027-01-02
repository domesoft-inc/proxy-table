// What an event tells of: sacrificed or destroyed wherever it went, and how often a permanent was kicked (text/grammar/eventsScarce.ts, eventConditions.ts).
import { describe, expect, it } from 'vitest';
import { aimAt, playedWhole, readCard } from './testing/play.js';
import { basic, creature, placed } from './testing/scenario.js';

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

describe('"that was cast this turn"', () => {
  it('a spell on the stack was, a copy of one was not (CR 601.2i, 707.10)', () => {
    const gain = readCard('Test Gain', 'Instant', '{W}', 'You gain 1 life.');
    const stop = readCard('Test Stop', 'Instant', '{U}', 'Counter target spell that was cast this turn.');
    const twin = readCard('Test Twin', 'Instant', '{U}', 'Copy target instant spell.');
    const t = playedWhole({ hands: [[gain, twin, stop], []], libraries: [deck, deck], life: [20, 20] });
    t.put(0, 'Test Gain');
    t.put(0, 'Test Twin', aimAt(['Test Gain']));
    t.d.pass(0);
    t.d.pass(1);
    t.put(0, 'Test Stop');
    const legal = t.sc.state.objects[t.sc.state.zones.stack.at(-1)!]!.stack!.targets;
    expect(legal).toStrictEqual([[{ obj: t.sc.state.zones.stack[0] }]]);
    t.settle();
    // The copy still gives its life.
    expect(t.life(0)).toBe(21);
  });
  it('a permanent that came from a spell this turn, not one that was there', () => {
    const t = playedWhole({ battlefield: [[placed(creature('Test Old', '{G}', 1, 1), {})], []], hands: [[creature('Test New', '{G}', 1, 1), readCard('Test End', 'Sorcery', '{B}', 'Destroy all creatures that were cast this turn.')], []], libraries: [deck, deck] });
    t.cast(0, 'Test New');
    t.cast(0, 'Test End');
    expect([t.sc.find('Test Old').zone, t.sc.find('Test New').zone]).toStrictEqual(['battlefield', 'graveyard']);
  });
});
