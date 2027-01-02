// A table that only ever takes the default (keep, pass, no attackers) must reach turn 20
// without a stall and without anybody having to do anything twice.
import { describe, expect, it } from 'vitest';
import { playDefaults } from './testing/games.js';
import { newTable, stockDecks } from './testing/table.js';

describe('the all-pass policy', () => {
  it.each([2, 3, 4, 8])('%i players who only take the default reach turn 20', (players) => {
    for (const seed of [301, 302, 303]) {
      const table = newTable(stockDecks(players), seed);
      const n = playDefaults(table, (s) => s.turn.number >= 20, 3000, 'seed ' + seed + ': ');
      expect(table.state, 'seed ' + seed).toMatchObject({ stage: 'playing', turn: { number: 20 } });
      // Nobody is stopped where they have nothing to do: a turn costs a handful of passes.
      expect(n / 20, 'seed ' + seed + ': actions per turn').toBeLessThan(4 * players + 4);
    }
  });
});
