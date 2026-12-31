import { describe, expect, it } from 'vitest';
import { written, playTable, fight } from './testing/play.js';

const jackal = written('Jackal', 'Creature — Jackal', '{B}', 'Whenever this creature deals combat damage to a player, exile target card from that player\'s graveyard.', { pt: '2/2' });
const theirs = written('Bone', 'Sorcery', '{B}', '');
const mine = written('Husk', 'Sorcery', '{B}', '');

describe('a card in the graveyard of the player who was hit', () => {
  it('is what may be exiled', () => {
    const t = playTable({ hands: [[], []], battlefield: [[jackal], []], graveyards: [[mine], [theirs]] });
    fight(t, [['Jackal', 1]]);
    expect([t.sc.find('Bone').zone, t.sc.find('Husk').zone]).toEqual(['exile', 'graveyard']);
  });
});
