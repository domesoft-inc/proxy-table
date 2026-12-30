import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const count = written('Tally', 'Enchantment', '{W}', 'At the beginning of your upkeep, if you control three or more artifacts with the same name as one another, you win the game.');
const orb = () => written('Orb', 'Artifact', '{1}', '');
const rod = () => written('Rod', 'Artifact', '{1}', '');
const fill = (tag: string) => Array.from({ length: 6 }, (_x, i) => written(tag + i, 'Sorcery', '{9}', ''));

function toUpkeep(mine: ReturnType<typeof orb>[]) {
  const t = playTable({ hands: [[], []], battlefield: [[count, ...mine], []], libraries: [fill('A'), fill('B')] });
  t.d.run((s) => s.turn.active === 1 && s.turn.step === 'main1', 900);
  t.d.run((s) => s.verdict !== undefined || (s.turn.active === 0 && s.turn.step === 'main1'), 900);
  // Winning is put to the table first: a verdict is what says the condition held.
  return t.sc.state.verdict !== undefined;
}

describe('artifacts that share a name with one another', () => {
  it('counts only the largest group of one name', () => {
    expect(toUpkeep([orb(), orb(), rod(), rod()])).toBe(false);
    expect(toUpkeep([orb(), orb(), orb()])).toBe(true);
  });
});
