import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const small = written('Small', 'Artifact', '{1}', '');
const big = written('Big', 'Artifact', '{5}', '');

describe('a mana value bounded by the loyalty paid (CR 606.4)', () => {
  it('offers only artifacts that fit', () => {
    const smith = written('Smith', 'Legendary Planeswalker — Tezzeret', '{3}', '[−X]: Search your library for an artifact card with mana value X or less, put it onto the battlefield, then shuffle.', { loyalty: '4' });
    const t = playTable({ hands: [[], []], battlefield: [[smith], []], libraries: [[big, small], []] });
    t.sc.find('Smith').counters.loyalty = 4;
    const offered: number[] = [];
    t.activate(0, 'Smith', 0, (p) => (p.body.k === 'x' ? { k: 'x', x: 2 } : p.body.k === 'chooseObjects' ? (offered.push(p.body.from.length), { k: 'chooseObjects', objs: p.body.from.slice(0, 1) }) : undefined));
    t.settle((p) => (p.body.k === 'chooseObjects' ? (offered.push(p.body.from.length), { k: 'chooseObjects', objs: p.body.from.slice(0, 1) }) : undefined));
    expect(offered).toEqual([1]);
    expect(t.sc.find('Small').zone).toBe('battlefield');
  });
});
