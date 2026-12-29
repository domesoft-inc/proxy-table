import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const rock = written('Rock', 'Artifact', '{4}', '');
const pebble = written('Pebble', 'Artifact', '{1}', '');
const bear = written('Bear', 'Creature — Bear', '{G}', '', { pt: '2/2' });

describe('a few odd conditions and abilities', () => {
  it('draws only with the artifact of greatest mana value', () => {
    const sage = written('Sage', 'Creature — Vedalken', '{U}', 'At the beginning of your upkeep, if you control the artifact with the greatest mana value or tied for the greatest mana value, draw a card.', { pt: '1/4' });
    for (const [mine, theirs, drawn] of [[[rock], [pebble], 2], [[pebble], [rock], 1], [[], [], 1]] as const) {
      const t = playTable({ hands: [[], []], battlefield: [[sage, ...mine], [...theirs]], libraries: [[bear, bear, bear, bear], [bear, bear, bear]] });
      for (let i = 0; i < 100 && !(t.sc.state.turn.number > 3 && t.sc.state.turn.active === 0 && t.sc.state.turn.step === 'main1'); i++) { t.settle(); if (t.sc.state.turn.priority !== null) t.d.pass(t.sc.state.turn.priority); }
      expect(t.sc.state.zones.hand[0]).toHaveLength(drawn);
    }
  });

  it('puts itself from hand onto the battlefield', () => {
    const gate = written('Gate', 'Land — Gate', '', '{4}: Put this card from your hand onto the battlefield.');
    const t = playTable({ hands: [[gate], []] });
    t.activate(0, 'Gate', 0);
    t.settle();
    expect(t.sc.find('Gate').zone).toBe('battlefield');
  });
});
