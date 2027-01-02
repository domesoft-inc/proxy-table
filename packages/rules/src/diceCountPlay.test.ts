// Several dice at once, what they show together, and abilities that trigger on a die (CR 706),
// played from invented card text.
import { describe as suite, expect, it } from 'vitest';
import type { GameEvent } from './events.js';
import { countNamed, playTable, readings, say, written } from './testing/play.js';
import { basic, type CardSpec } from './testing/scenario.js';

const deck = (tag: string, n = 8): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', tag + ' Wood ' + (i + 1)));
const rolls = (events: readonly GameEvent[]): number[] => events.flatMap((e) => (e.e.k === 'roll' ? [e.e.result] : []));
const SEEDS = Array.from({ length: 16 }, (_x, i) => i + 1);

const cups = written('Test Cup Game', 'Artifact', '{3}', '{1}, {T}: Roll X six-sided dice, where X is the number of Clues you control. Create a tapped Treasure token for each even result. If you rolled 6 exactly two times, you win the game.');
const watcher = written('Test Pit Boss', 'Creature \u{2014} Human', '{2}{R}', 'Whenever you roll a 4 or higher, create a 3/3 colorless Robot artifact creature token. If you rolled 6 or higher, instead create that token and a Treasure token.', { pt: '2/2' });
const roller = written('Test Lucky Guest', 'Creature \u{2014} Human', '{2}', '{0}: Roll a six-sided die.', { pt: '1/1' });
const banker = written('Test Banker', 'Creature \u{2014} Human', '{2}', '{2}: Roll a six-sided die plus an additional six-sided die for each mana from Treasures spent to activate this ability.', { pt: '1/1' });
const clue = (n: number): CardSpec => written('Test Clue ' + n, 'Artifact \u{2014} Clue', '{1}', '');

suite('several dice at once', () => {
  it('are read, and what they show together is counted', () => {
    expect([cups, watcher, banker].flatMap(readings)).toStrictEqual(['understood', 'understood', 'understood']);
    let won = 0;
    for (const seed of SEEDS) {
      const t = playTable({ seed, battlefield: [[cups, clue(1), clue(2), clue(3), clue(4)], []], libraries: [deck('A'), deck('B')] });
      const shown = rolls(t.activate(0, 'Test Cup Game', 0, say(true)));
      expect(shown).toHaveLength(4);
      const sixes = shown.filter((x) => x === 6).length;
      expect((t.sc.state.stage as string) === 'over').toBe(sixes === 2);
      if (sixes === 2) { won++; continue; }
      expect(countNamed(t, 'Treasure')).toBe(shown.filter((x) => x % 2 === 0).length);
    }
    expect(won).toBeGreaterThan(0);
  });

  it('each die triggers on its own; the higher result takes the place of the lower one', () => {
    const seen = new Set<number>();
    for (const seed of SEEDS) {
      const t = playTable({ seed, battlefield: [[watcher, roller], []], libraries: [deck('A'), deck('B')] });
      const [n] = rolls(t.activate(0, 'Test Lucky Guest', 0)) as [number];
      expect(countNamed(t, 'Robot')).toBe(n >= 4 ? 1 : 0);
      expect(countNamed(t, 'Treasure')).toBe(n === 6 ? 1 : 0);
      seen.add(n);
    }
    expect(seen.has(6) && [...seen].some((n) => n < 4)).toBe(true);
  });

  it('a die for each mana from a Treasure that was spent', () => {
    const t = playTable({ battlefield: [[banker], []], libraries: [deck('A'), deck('B')] });
    expect(rolls(t.activate(0, 'Test Banker', 0))).toHaveLength(1);
    const hoard = (name: string): CardSpec => written(name, 'Artifact \u{2014} Treasure', '{0}', '{T}, Sacrifice this artifact: Add one mana of any color.');
    const u = playTable({ pools: ['', ''], battlefield: [[banker, hoard('Test Coin A'), hoard('Test Coin B')], []], libraries: [deck('A'), deck('B')] });
    expect(rolls(u.activate(0, 'Test Banker', 0))).toHaveLength(3);
  });

  it('is not read where nothing was rolled, or for words it does not know', () => {
    expect(readings(written('Test Odd One', 'Sorcery', '{1}', 'Create a Treasure token for each even result.'))).not.toContain('understood');
    expect(readings(written('Test Odd Two', 'Sorcery', '{1}', 'Roll a six-sided die. If you rolled 6 exactly two times, you win the game.'))).not.toContain('understood');
    expect(readings(written('Test Odd Three', 'Enchantment', '{1}', 'Whenever you roll your last die each turn, draw a card.'))).not.toContain('understood');
  });
});

suite('"roll that many dice plus one and ignore the lowest roll" (CR 706.6)', () => {
  const guide = (name: string): CardSpec => written(name, 'Creature \u{2014} Faerie', '{1}{U}', 'If you would roll one or more dice, instead roll that many dice plus one and ignore the lowest roll.', { pt: '1/3' });
  const counting = written('Test Counter', 'Enchantment', '{1}', 'Whenever you roll one or more dice, you gain 1 life.');
  const [rival, ...mine] = ['Test Rival', 'Test Guide 0', 'Test Guide 1'].map(guide) as [CardSpec, ...CardSpec[]];
  const average = (guides: number): number => {
    let sum = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const t = playTable({ seed, battlefield: [[roller, counting, ...mine.slice(0, guides)], [rival]] });
      const shown = rolls(t.activate(0, 'Test Lucky Guest', 0));
      // One roll is all that happened, however many dice fell.
      expect([shown.length, t.life(0)]).toStrictEqual([1, 41]);
      sum += shown[0] as number;
    }
    return sum / 60;
  };
  it('the best of two, of three with two such abilities; another player\'s does nothing', () => {
    expect(readings(guide('Test Guide'))).toStrictEqual(['understood']);
    const [none, one, two] = [average(0), average(1), average(2)] as [number, number, number];
    // 3.5, 4.47 and 4.96 in the long run.
    expect([none < 3.95, one > 4.05, two > one]).toStrictEqual([true, true, true]);
  });
  it('several dice: as many results as asked for', () => {
    const t = playTable({ battlefield: [[cups, clue(1), clue(2), clue(3), guide('Test Guide')], []], libraries: [deck('A'), deck('B')] });
    expect(rolls(t.activate(0, 'Test Cup Game', 0, say(true)))).toHaveLength(3);
  });
});
