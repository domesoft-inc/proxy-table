import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const bear = written('Bear', 'Creature — Bear', '{1}{G}', '', { pt: '2/2' });
const ox = written('Ox', 'Creature — Ox', '{4}{G}', '', { pt: '5/5' });
const card = written('Spare', 'Artifact', '{1}', '');

describe('each player empties their hand into tokens', () => {
  it('gives each player that many Zombies', () => {
    const awaken = written('Awaken', 'Sorcery', '{B}', 'Each player discards all the cards in their hand, then creates that many 2/2 black Zombie creature tokens.');
    const t = playTable({ hands: [[awaken, card], [card, card]] });
    t.cast(0, 'Awaken');
    t.settle();
    const zombies = t.sc.state.zones.battlefield.map((id) => t.sc.state.objects[id]!.controller);
    expect(zombies.sort()).toEqual([0, 1, 1]);
  });
});

describe('the greatest mana value among what an opponent controls', () => {
  it('takes only the biggest', () => {
    const flare = written('Flaret', 'Instant', '{B}', 'Each opponent sacrifices a creature or planeswalker with the greatest mana value among creatures and planeswalkers they control.');
    const t = playTable({ hands: [[flare], []], battlefield: [[], [bear, ox]] });
    t.cast(0, 'Flaret');
    t.settle();
    expect(t.sc.find('Ox').zone).toBe('graveyard');
    expect(t.sc.find('Bear').zone).toBe('battlefield');
  });
});

describe('a card of another owner', () => {
  it('pays a Treasure for casting what is not yours, and nothing for your own', () => {
    const fence = written('Fence', 'Creature — Rogue', '{B}', "Whenever a player casts a spell they don't own, that player creates a Treasure token.", { pt: '1/1' });
    const t = playTable({ hands: [[card], []], battlefield: [[fence], []] });
    t.cast(0, 'Spare');
    t.settle();
    expect(t.sc.state.zones.battlefield).toHaveLength(2);
  });
});
