import { describe, expect, it } from 'vitest';
import { written } from './testing/play.js';

const read = (typeLine: string, text: string) => JSON.stringify(written('Probet', typeLine, '{2}', text).extra);

describe('rewrites read only the line they were written for', () => {
  it('keeps "each other player" as written when it is not the first thing said', () => {
    expect(read('Sorcery', 'Target player draws a card. Each other player discards a card.')).not.toContain('"who":"eachOpponent"');
  });
  it('does not test the Aura for attacking', () => {
    expect(read('Enchantment — Aura', "Enchant creature\nEnchanted creature has hexproof unless it's attacking.")).not.toContain('inCombat');
  });
  it('does not take an opponent\'s sacrifice for the one paid (CR 608.2h)', () => {
    expect(read('Sorcery', "Each opponent sacrifices a creature of their choice. You gain life equal to the sacrificed creature's toughness.")).toContain('manual');
  });
  it('does not make a bargained spell a kicked one (CR 702.166)', () => {
    expect(read('Sorcery', 'Bargain\nDraw a card. If this spell was bargained, you gain 2 life.')).not.toContain('kicked');
  });
});
