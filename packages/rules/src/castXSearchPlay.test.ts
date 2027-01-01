import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const caller = written('Caller', 'Creature — Elf', '{X}{G}', 'When this creature enters, if you cast it, you may search your library for a creature card with mana value X or less, put it onto the battlefield, then shuffle.', { pt: '3/3' });
const small = written('Small', 'Creature — Bear', '{1}{G}', '', { pt: '2/2' });
const big = written('Big', 'Creature — Ox', '{4}{G}', '', { pt: '5/5' });

describe('an X paid for the spell bounds what its arrival finds (CR 107.3m)', () => {
  it('offers only what fits', () => {
    const t = playTable({ hands: [[caller], []], libraries: [[big, small], []] });
    const offered: number[] = [];
    t.cast(0, 'Caller', (p) => (p.body.k === 'x' ? { k: 'x', x: 2 } : p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : p.body.k === 'chooseObjects' ? (offered.push(p.body.from.length), { k: 'chooseObjects', objs: p.body.from.slice(0, 1) }) : undefined));
    expect(offered).toEqual([1]);
    expect(t.sc.find('Small').zone).toBe('battlefield');
  });
});
