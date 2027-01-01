// "If C, instead Y" and "Y instead if C": the condition last, or the word instead first; the instruction before is replaced
// just the same (CR 608.2c), and what is asked for is only what applies (CR 601.2c).
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects/automatic.js';
import { aimAt, playTable, readCard, written } from './testing/play.js';
import { basic, placed } from './testing/scenario.js';

type Read = { extra: Parameters<typeof isAutomatic>[0][] };
const reads = (type: string, text: string): boolean => (written('Test Words', type, '{1}', text) as Read).extra.every(isAutomatic);
const deck = () => Array.from({ length: 6 }, () => basic('Forest'));
const bear = (name: string, cost = '{1}{G}') => readCard(name, 'Creature — Bear', cost, '', '2/2');
const lands = (n: number) => Array.from({ length: n }, () => placed(basic('Forest'), {}));

describe('the condition last, and instead first', () => {
  for (const text of [
    'You gain 2 life. You gain 5 life instead if you control four or more lands.',
    'You gain 2 life. If you control four or more lands, instead you gain 5 life.',
    'You gain 2 life. If you control four or more lands, you gain 5 life instead.',
  ]) {
    it(text, () => {
      for (const [n, life] of [[3, 42], [4, 45]] as const) {
        const t = playTable({ hands: [[readCard('Test Tonic', 'Sorcery', '{0}', text)], []], battlefield: [lands(n), []], libraries: [deck(), deck()] });
        t.cast(0, 'Test Tonic');
        expect(t.life(0)).toBe(life);
      }
    });
  }
});

describe('"destroy target creature if ...; destroy that creature if ... instead if ..."', () => {
  const text = 'Destroy target creature if it has mana value 2 or less. If you control four or more lands, destroy that creature if it has mana value 4 or less instead.';
  it('the larger limit only with the condition', () => {
    for (const [n, zone] of [[3, 'battlefield'], [4, 'graveyard']] as const) {
      const t = playTable({ hands: [[readCard('Test Shove', 'Instant', '{0}', text)], []], battlefield: [lands(n), [placed(bear('Test Ox', '{2}{G}{G}'), {})]], libraries: [deck(), deck()] });
      t.cast(0, 'Test Shove', aimAt(['Test Ox']));
      expect(t.sc.find('Test Ox').zone).toBe(zone);
    }
  });
});

describe('near misses stay by hand', () => {
  it('a condition nobody reads, or nothing before to replace', () => {
    expect(reads('Sorcery', 'You gain 2 life. You gain 5 life instead if the moon is full.')).toBe(false);
    expect(reads('Sorcery', 'If you control four or more lands, instead you gain 5 life.')).toBe(false);
    expect(reads('Sorcery', 'You gain 5 life instead if you control four or more lands.')).toBe(false);
  });
});
