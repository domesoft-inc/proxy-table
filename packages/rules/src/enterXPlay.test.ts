import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const muster = written('Muster', 'Creature — Elf', '{X}{G}', 'When this creature enters, create X 1/1 white Soldier creature tokens.', { pt: '3/3' });

describe('the X of the spell a creature was (CR 107.3m)', () => {
  it('is the X its enters ability counts', () => {
    const t = playTable({ hands: [[muster], []] });
    t.cast(0, 'Muster', (p) => (p.body.k === 'x' ? { k: 'x', x: 2 } : undefined));
    expect(t.sc.state.zones.battlefield).toHaveLength(3);
  });
});
