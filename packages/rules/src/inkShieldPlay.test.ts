import { describe, expect, it } from 'vitest';
import { written, playTable, fight } from './testing/play.js';

const shield = written('Ink Ward', 'Instant', '{W}', 'Prevent all combat damage that would be dealt to you this turn. For each 1 damage prevented this way, create a 2/1 white and black Inkling creature token with flying.');
const ox = written('Ox', 'Creature — Ox', '{1}{G}', 'Haste', { pt: '3/3' });
describe('what a shield over a player stopped is counted (CR 615.13)', () => {
  it("makes a token for each 1 damage prevented", () => {
    const t = playTable({ hands: [[], [shield]], battlefield: [[ox], []] });
    t.d.act(0, { t: 'pass' });
    t.cast(1, 'Ink Ward');
    fight(t, [['Ox', 1]]);
    expect(t.life(1)).toBe(40);
    expect(t.sc.state.zones.battlefield.filter((id) => id !== t.sc.id('Ox'))).toHaveLength(3);
  });
});
