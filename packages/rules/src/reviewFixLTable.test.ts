// What a roll's result says to do is settled by that result: another roll below the table or in a row of it is not looked up in the same table (CR 706.3a, 608.2c).
import { describe, expect, it } from 'vitest';
import { playedWhole, readCard } from './testing/play.js';
import { explainAbility } from './text/explain.js';

const card = (low: string) => readCard('Test Fate', 'Sorcery', '{0}', 'Roll a d20 and subtract the number of cards in your hand. If the result is 0 or less, ' + low + '\n1—19 | Draw a card.\n20 | You gain 2 life.');
const filler = readCard('Test Cup', 'Artifact', '{9}', '');
/** With that many other cards in hand: how many rolls there were, how many cards more, and how much life. */
const rolled = (low: string, others: number, seed: number): number[] => {
  const t = playedWhole({ seed, hands: [[card(low), ...Array(others).fill(filler)], []], libraries: [Array(5).fill(filler), []] });
  const life = t.life(0);
  const events = t.cast(0, 'Test Fate');
  return [events.filter(({ e }) => e.k === 'roll').length, t.hand(0).length - others, t.life(0) - life];
};

describe('a result below the table', () => {
  it.each([1, 2, 3, 4])('that rolls again does nothing of a row (seed %i)', (seed) => {
    expect(rolled('roll a d20.', 20, seed)).toStrictEqual([2, 0, 0]);
    expect(rolled('you gain 7 life.', 20, seed)).toStrictEqual([1, 0, 7]);
  });
  it('and a row is carried out as it was where there is one', () => { expect(rolled('roll a d20.', 0, 1)).toStrictEqual([1, 1, 0]); });
  it('is explained', () => { expect(explainAbility(card('roll a d20.').extra[0]!)).toContain('0 or less'); });
});
