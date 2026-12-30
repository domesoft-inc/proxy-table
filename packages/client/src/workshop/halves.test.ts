import { describe, expect, it } from 'vitest';
import { joinHalves, splitHalves } from './halves.js';

const two = {
  name: 'Ember // Frost', manaCost: '1R // 1U', typeLine: 'Instant // Sorcery', text: 'Deal 2 damage.\n\n---\n\nTap target creature.\nDraw a card.',
};

describe('the two halves of a card', () => {
  it('splits each field and joins it back the same', () => {
    const halves = splitHalves(two);
    expect(halves).toEqual([
      { name: 'Ember', manaCost: '1R', typeLine: 'Instant', text: 'Deal 2 damage.' },
      { name: 'Frost', manaCost: '1U', typeLine: 'Sorcery', text: 'Tap target creature.\nDraw a card.' },
    ]);
    for (const key of ['name', 'manaCost', 'typeLine', 'text'] as const) expect(joinHalves(key, halves[0][key], halves[1][key])).toBe(two[key]);
  });

  it('leaves a card with one half as it is', () => {
    expect(splitHalves({ name: 'Ox ', manaCost: '2W', typeLine: 'Creature', text: 'Vigilance' })[0].name).toBe('Ox ');
    for (const key of ['name', 'manaCost', 'typeLine', 'text'] as const) expect(joinHalves(key, 'x', '')).toBe('x');
  });
});
