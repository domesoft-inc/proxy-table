import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const ward = written('Ward', 'Enchantment', '{W}', "Damage doesn't cause you to lose life.");
const zap = written('Zaplet', 'Instant', '{R}', 'Zaplet deals 3 damage to each player.');
const drain = written('Drain', 'Instant', '{B}', 'Each player loses 2 life.');

describe('damage that costs no life (CR 120.3a)', () => {
  it('stops damage but not life loss', () => {
    const t = playTable({ hands: [[zap, drain], []], battlefield: [[ward], []] });
    t.cast(0, 'Zaplet');
    expect([t.life(0), t.life(1)]).toEqual([40, 37]);
    t.cast(0, 'Drain');
    expect([t.life(0), t.life(1)]).toEqual([38, 35]);
  });
});
