import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const shrine = written('Shrine', 'Land', '', '{T}: Choose a color. Add an amount of mana of that color equal to your devotion to that color.');
const big = written('Ox', 'Creature — Ox', '{G}{G}{G}{G}', '', { pt: '5/5' });
const monk = (tag: string) => written(tag, 'Creature — Monk', '{G}{G}', '', { pt: '2/2' });

describe('mana of a chosen colour by devotion (CR 700.5)', () => {
  it('adds that much of that colour', () => {
    const t = playTable({ hands: [[big], []], battlefield: [[shrine, monk('A'), monk('B')], []], pools: ['', ''] });
    t.cast(0, 'Ox');
    expect(t.sc.find('Ox').zone).toBe('battlefield');
  });
});
