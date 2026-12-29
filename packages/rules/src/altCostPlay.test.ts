import { describe, expect, it } from 'vitest';
import { playTable, written } from './testing/play.js';

const blood = written('Blood Price', 'Instant', '{4}{B}', "If you control a Swamp, you may pay 4 life rather than pay this spell's mana cost.\nDestroy target creature.");
const bog = written('Plain Bog', 'Land — Swamp', '', '');
const pup = written('Pup', 'Creature — Dog', '{G}', '', { pt: '1/1' });

describe('a cost other than mana', () => {
  it('may be life while the condition holds', () => {
    const t = playTable({ hands: [[blood], []], battlefield: [[bog], [pup]] });
    t.cast(0, 'Blood Price', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : p.body.k === 'modes' ? { k: 'modes', modes: [1] } : undefined));
    expect(t.life(0)).toBe(16);
  });
});
