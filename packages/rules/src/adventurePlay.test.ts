import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const badger = written('Badger // Frolic', 'Creature — Badger // Instant — Adventure', '{2}{G} // {G}', 'Trample\n\n---\n\nYou gain 3 life. (Then exile this card. You may cast the creature later from exile.)', { pt: '3/3', layout: 'adventure' });

describe('adventurer cards (CR 715)', () => {
  it('cast as the spell, goes to exile, and the creature is cast from there', () => {
    const t = playTable({ hands: [[badger], []], battlefield: [[], []] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Badger // Frolic'), face: 'back' });
    t.settle();
    expect([t.sc.state.players[0]!.life, t.sc.state.zones.exile.length]).toEqual([43, 1]);
    t.d.act(0, { t: 'cast', obj: t.sc.state.zones.exile[0]!, face: 'front' });
    t.settle();
    expect(t.sc.state.zones.battlefield.length).toBe(1);
  });
});
