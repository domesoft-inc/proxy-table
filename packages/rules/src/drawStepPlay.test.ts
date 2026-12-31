import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const insight = written('Insightlet', 'Enchantment', '{U}', 'If you would draw a card except the first one you draw in each of your draw steps, draw two cards instead.');
const sip = written('Sip', 'Instant', '{U}', 'Draw a card.');
const cards = (tag: string) => Array.from({ length: 8 }, (_x, i) => written(tag + i, 'Artifact', '{1}', ''));

describe('every draw but the first of a draw step (CR 504.1)', () => {
  it('doubles a draw outside the draw step', () => {
    const t = playTable({ hands: [[sip], []], battlefield: [[insight], []], libraries: [cards('A'), cards('B')] });
    t.cast(0, 'Sip');
    expect(t.hand(0)).toHaveLength(2);
  });
  it('leaves the turn draw alone', () => {
    const t = playTable({ hands: [[], []], battlefield: [[], [insight]], libraries: [cards('A'), cards('B')] });
    t.d.run((s) => s.turn.active === 1 && s.turn.step === 'main1', 800);
    expect(t.hand(1)).toHaveLength(1);
  });
});
