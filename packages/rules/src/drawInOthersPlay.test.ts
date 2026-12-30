import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const well = written('Well', 'Enchantment', '{U}', "You draw a card during each opponent's draw step.");
const fill = (tag: string) => Array.from({ length: 6 }, (_x, i) => written(tag + i, 'Artifact', '{9}', ''));

describe('drawing in the draw steps of others (CR 504.1)', () => {
  it('gives its controller a card as an opponent draws theirs', () => {
    const t = playTable({ hands: [[], []], battlefield: [[well], []], libraries: [fill('A'), fill('B')] });
    t.d.run((s) => s.turn.active === 1 && s.turn.step === 'main1', 900);
    expect([t.hand(0).length, t.hand(1).length]).toEqual([1, 1]);
  });
});
