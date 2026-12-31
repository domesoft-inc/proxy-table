// What a review of the card reader, the effects and the computer player found: each case is an invented
// card whose words were read or carried out wrongly, played to the end.
import { describe, expect, it } from 'vitest';
import { aimAt, both, countersOf, fight, pick, playTable, read, readCard, say, written, type PlayTable } from './testing/play.js';
import { basic, creature, placed, type CardSpec } from './testing/scenario.js';

const ox = (name: string, p = 2, t = 2): CardSpec => creature('Test ' + name, '{1}', p, t);
const being = (name: string, type: string, pt: string, text = ''): CardSpec => readCard('Test ' + name, 'Creature — ' + type, '{1}', text, pt);
const spell = (name: string, text: string): CardSpec => readCard('Test ' + name, 'Instant', '{0}', text);
const thing = (name: string, type: string, text: string): CardSpec => readCard('Test ' + name, type, '{1}', text);
const lands = (n = 9): CardSpec[] => Array.from({ length: n }, () => basic('Plains'));

describe('F1: "enters with X counters, where X is the greatest mana value among two groups"', () => {
  const words = '~ enters with X +1/+1 counters on it, where X is the greatest mana value among other creatures you control and creature cards in your graveyard.';
  const enters = (board: string, grave: string): number => {
    const at = (cost: string): CardSpec => creature('Test Cost' + cost, cost, 1, 1);
    const t = playTable({ libraries: [lands(), lands()], hands: [[being('Heir', 'Elf', '1/1', words)], []], battlefield: [[at(board)], []], graveyards: [[at(grave)], []] });
    t.cast(0, 'Test Heir');
    return countersOf(t, 'Test Heir');
  };
  it('is the greater of the two, whichever group it is in (CR 614.12)', () => {
    expect([enters('{2}', '{5}'), enters('{5}', '{2}')]).toStrictEqual([5, 5]);
  });
});

describe('F2: "at the beginning of that combat" is a trigger of the additional combat (CR 500.11, 603.7)', () => {
  const words = "There's an additional combat phase after this phase. At the beginning of that combat, untap all creatures you control.";
  const table = (skip: boolean): PlayTable => {
    const t = playTable({ libraries: [lands(), lands()], hands: [[spell('War', words), spell('Peace', 'You skip your next combat phase this turn.')], []], battlefield: [[placed(ox('Ox'), { tapped: true })], []] });
    if (skip) t.cast(0, 'Test Peace');
    t.cast(0, 'Test War');
    return t;
  };
  it('a skipped combat untaps nothing', () => {
    const t = table(true);
    fight(t, []);
    expect(t.sc.find('Test Ox').status.tapped).toBe(true);
  });
  it('the untapping goes on the stack as that combat begins', () => {
    const t = table(false);
    for (let i = 0; i < 9 && t.sc.state.turn.step === 'main1'; i++) t.d.pass(t.sc.state.turn.priority as number);
    expect([t.sc.state.turn.step, t.sc.state.zones.stack.length, t.sc.find('Test Ox').status.tapped]).toStrictEqual(['beginCombat', 1, true]);
    t.settle();
    expect(t.sc.find('Test Ox').status.tapped).toBe(false);
    expect(t.sc.state.turn.step).toBe('beginCombat');
  });
});

describe('F28: "if you rolled 3 exactly two times" after dice that have no 3', () => {
  it('speaks of the dice rolled last (CR 706.2)', () => {
    const words = (more: string): CardSpec => spell('Dice', 'Roll two three-sided dice.' + more + ' If you rolled 3 exactly two times, you gain 5 life.');
    const gained = (seed: number, more: string): number => {
      const t = playTable({ seed, libraries: [lands(), lands()], hands: [[words(more)], []] });
      t.cast(0, 'Test Dice');
      return t.life(0) - 40;
    };
    const seeds = Array.from({ length: 30 }, (_x, i) => i + 1).filter((seed) => gained(seed, '') === 5);
    expect(seeds.length).toBeGreaterThan(0);
    expect(seeds.map((seed) => gained(seed, ' Roll two two-sided dice.'))).toStrictEqual(seeds.map(() => 0));
  });
});

describe('F29: a card with an Adventure cast without paying its mana cost', () => {
  const scout = (): CardSpec => read(written('Test Scout // Test Trip', 'Creature — Elf // Sorcery — Adventure', '{1} // {5}', 'Vigilance\n---\nYou gain 7 life.', { pt: '1/1', layout: 'adventure' }));
  const cast = (words: string): string[] => {
    const t = playTable({ libraries: [lands(), lands()], hands: [[spell('Gift', words), scout()], []] });
    t.cast(0, 'Test Gift', both(say(true), pick('Test Scout')));
    return t.asked.flatMap((p) => (p.body.k === 'modes' ? p.body.texts : []));
  };
  it('offers both parts, however much the Adventure costs (CR 716.3)', () => {
    const limited = cast('You may cast a spell with mana value 9 or less from your hand without paying its mana cost.');
    expect(limited).toHaveLength(2);
    expect(cast('You may cast a spell from your hand without paying its mana cost.')).toStrictEqual(limited);
  });
});

describe('F30: "any number of creature cards with total power 4 or less"', () => {
  it('offers a large one that a creature of negative power makes room for (CR 608.2d)', () => {
    const words = 'Look at the top four cards of your library. Put any number of creature cards with total power 4 or less from among them onto the battlefield. Put the rest on the bottom of your library in a random order.';
    const table = (): PlayTable => playTable({ libraries: [[ox('Giant', 6, 6), being('Husk', 'Zombie', '-2/3'), ox('Titan', 7, 7), basic('Plains'), ...lands()], lands()], hands: [[spell('Call', words)], []] });
    const t = table();
    t.cast(0, 'Test Call', pick('Test Giant', 'Test Husk'));
    expect(['Test Giant', 'Test Husk', 'Test Titan'].map((name) => t.sc.find(name).zone)).toStrictEqual(['battlefield', 'battlefield', 'library']);
    // Seven and minus two are more than four: no choice of cards has room for it.
    expect(t.asked.flatMap((p) => (p.body.k === 'chooseObjects' ? [t.names(p.body.from).length] : []))).toStrictEqual([2]);
    const over = table();
    expect(() => over.cast(0, 'Test Call', pick('Test Giant'))).toThrow();
  });
});

describe('F31: "until you exile another card with ~"', () => {
  it('goes on when the library had no card to exile', () => {
    const t = playTable({ libraries: [[spell('Last', 'You gain 3 life.')], lands()], battlefield: [[thing('Orb', 'Artifact', '{0}: Exile the top card of your library. You may play that card until you exile another card with ~.')], []] });
    t.activate(0, 'Test Orb', 0);
    t.activate(0, 'Test Orb', 0);
    t.cast(0, 'Test Last');
    expect(t.life(0)).toBe(43);
  });
});

describe('F32: "creatures you control attack that player this turn if able"', () => {
  it('speaks of creatures that come later too (CR 611.2c)', () => {
    const t = playTable({ players: 3, libraries: [lands(), lands(), lands()], battlefield: [[ox('Ox')], [], []],
      hands: [[spell('Taunt', 'Target opponent loses 1 life. Creatures you control attack that player this turn if able.'), being('Runner', 'Goblin', '1/1', 'Haste')], [], []] });
    t.cast(0, 'Test Taunt', aimAt([1]));
    t.cast(0, 'Test Runner');
    fight(t, [['Test Ox', 1], ['Test Runner', 1]]);
    expect(t.asked.flatMap((p) => (p.body.k === 'attackers' ? [t.names(p.body.must)] : []))).toStrictEqual([['Test Ox', 'Test Runner']]);
  });
});
