import { describe, expect, it } from 'vitest';
import { formatCost, parseCost } from './cost.js';

describe('a mana cost', () => {
  it('reads both ways a set file writes it, and writes one way', () => {
    for (const raw of ['2WU', '{2}{W}{U}', ' {2} {W} {U} ']) expect(parseCost(raw)).toEqual({ generic: '2', symbols: ['W', 'U'] });
    expect(formatCost({ generic: '2', symbols: ['W', 'U'] })).toBe('2WU');
  });

  it('keeps X in front of the number and braces round two-part symbols', () => {
    const cost = parseCost('X2{B/R}{g/p}')!;
    expect(cost).toEqual({ generic: '2', symbols: ['X', 'B/R', 'G/P'] });
    expect(formatCost(cost)).toBe('X2{B/R}{G/P}');
  });

  it('handles nothing, zero and a long number', () => {
    expect(parseCost('')).toEqual({ generic: '', symbols: [] });
    expect(formatCost({ generic: '0', symbols: [] })).toBe('0');
    expect(formatCost({ generic: '15', symbols: ['C'] })).toBe('15C');
  });

  it('gives up on what is not a plain cost, so that it is not rewritten', () => {
    for (const raw of ['2W // 3U', '{2}{Q}', 'two', '1{W', '1W1']) expect(parseCost(raw), raw).toBeNull();
  });
});

describe('the rarer symbols', () => {
  it('are symbols too', () => {
    expect(parseCost('YZ{C/W}')).toEqual({ generic: '', symbols: ['Y', 'Z', 'C/W'] });
  });
});

describe('joke-set symbols', () => {
  it('are symbols, written in braces', () => {
    const cost = parseCost('2{HW}{½}{∞}')!;
    expect(cost).toEqual({ generic: '2', symbols: ['HW', '½', '∞'] });
    expect(formatCost(cost)).toBe('2{HW}{½}{∞}');
  });
});
