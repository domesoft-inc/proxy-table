import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const gate = written('Gate', 'Enchantment', '{U}{U}', 'Whenever an opponent casts a spell, you may reveal the top card of your library. If you do, counter that spell if it has the same mana value as the revealed card.');
const two = written('Ox', 'Creature — Ox', '{1}{U}', '', { pt: '2/2' });
const top = written('Twin', 'Sorcery', '{1}{G}', '');

describe('a spell met by the card on top (CR 701.20a)', () => {
  it('is countered when the mana values match', () => {
    const t = playTable({ hands: [[two], []], battlefield: [[], [gate]], libraries: [[], [top]] });
    t.cast(0, 'Ox', (prompt) => (prompt.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
    expect(t.sc.find('Ox').zone).toBe('graveyard');
  });
});
