import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const trade = written('Trade', 'Sorcery', '{B}', 'As an additional cost to cast this spell, sacrifice a creature.\nYou gain life equal to the sacrificed creature\'s mana value.');
const ox = written('Ox', 'Creature — Ox', '{3}{G}', '', { pt: '2/2' });

describe('the creature given up to cast a spell', () => {
  it('is what the spell counts', () => {
    const t = playTable({ hands: [[trade], []], battlefield: [[ox], []] });
    t.cast(0, 'Trade');
    expect(t.life(0)).toBe(44);
  });
});
