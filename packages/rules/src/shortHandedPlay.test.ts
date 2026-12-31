import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const tally = written('Tally', 'Enchantment', '{B}', 'At the beginning of your draw step, draw an additional card for each opponent who has one or fewer cards in hand.');
const fill = (tag: string) => Array.from({ length: 8 }, (_x, i) => written(tag + i, 'Sorcery', '{9}', ''));

describe('a card for each opponent with almost no hand (CR 402.3)', () => {
  it('draws one more in your draw step', () => {
    const t = playTable({ hands: [[], []], battlefield: [[tally], []], libraries: [fill('A'), fill('B')] });
    t.d.run((s) => s.turn.active === 1 && s.turn.step === 'main1', 900);
    const before = t.sc.state.zones.hand[0]!.length;
    t.d.run((s) => s.turn.active === 0 && s.turn.step === 'main1', 900);
    expect(t.sc.state.zones.hand[0]!.length - before).toBe(2);
  });
});
