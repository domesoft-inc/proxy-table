import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const payback = written('Payback', 'Instant', '{W}', "Prevent all damage that would be dealt to you and planeswalkers you control this turn by sources you don't control. If damage from a creature source is prevented this way, Payback deals that much damage to that creature. If damage from a noncreature source is prevented this way, Payback deals that much damage to the source's controller.");
const zap = written('Zaplet', 'Instant', '{R}', 'Zaplet deals 3 damage to any target.');

describe('dealing prevented damage back (CR 615.5)', () => {
  it("sends a noncreature source's damage to its controller", () => {
    const t = playTable({ hands: [[payback], [zap]], battlefield: [[], []] });
    t.cast(0, 'Payback');
    t.d.act(0, { t: 'pass' });
    t.cast(1, 'Zaplet', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ player: 0 }]] } : undefined));


    expect(t.sc.state.players.map((p) => p.life)).toEqual([40, 37]);
  });

  it('sends a creature source its own damage', () => {
    const poke = written('Poke', 'Creature — Goblin', '{R}', '{R}: Poke deals 2 damage to any target.', { pt: '1/3' });
    const t = playTable({ hands: [[payback], []], battlefield: [[], [poke]] });
    t.cast(0, 'Payback');
    t.d.act(0, { t: 'pass' });
    t.activate(1, 'Poke', 0, (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ player: 0 }]] } : undefined));
    expect([t.sc.state.players[0]!.life, t.sc.find('Poke').damage]).toEqual([40, 2]);
  });
});
