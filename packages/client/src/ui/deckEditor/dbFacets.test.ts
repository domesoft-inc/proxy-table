import { describe, expect, it } from 'vitest';
import { indexCard } from '../../testing/tableKit.js';
import { CardDb } from './cardDb.js';
import { jobsOf, noFacets, refine } from './dbFacets.js';

const cards = [
  indexCard('Zz Bear', 'Creature — Bear', '{1}{G}', '', { cmc: 2 }),
  indexCard('Zz Giant', 'Creature — Giant', '{8}', '', { cmc: 8 }),
  indexCard('Zz Zap', 'Instant', '{R}', 'Destroy target creature.', { cmc: 1 }),
  indexCard('Zz Study', 'Sorcery', '{1}{U}', 'Draw two cards.', { cmc: 2 }),
  indexCard('Zz Field', 'Land', '', '{T}: Add {G}.'),
];
const index = { byName: new Map(cards.map((c) => [c.name, c])), bySetNum: new Map() };
const all = new CardDb(index).cards;
const names = (list: { name: string }[]): string[] => list.map((c) => c.name);

describe('the quick filters of the card database', () => {
  it('counts spells by mana value, with everything from 7 up together, and cards by type', () => {
    const made = refine(all, noFacets());
    expect(made.results).toBe(all);
    expect(made.manaValues).toEqual([0, 1, 2, 0, 0, 0, 0, 1]);
    expect(made.types.get('Creature')).toBe(2);
    expect(made.types.get('Land')).toBe(1);
  });

  it('keeps any of the chosen values of one kind, and all kinds together', () => {
    const facets = noFacets();
    facets.manaValues.add(2);
    facets.manaValues.add(7);
    expect(names(refine(all, facets).results)).toEqual(['Zz Bear', 'Zz Giant', 'Zz Study']);
    facets.types.add('Creature');
    expect(names(refine(all, facets).results)).toEqual(['Zz Bear', 'Zz Giant']);
  });

  it('counts a kind without its own choice, so the other choices stay visible', () => {
    const facets = noFacets();
    facets.manaValues.add(2);
    const made = refine(all, facets);
    expect(made.manaValues).toEqual([0, 1, 2, 0, 0, 0, 0, 1]);
    expect(made.types.get('Creature')).toBe(1);
    expect(made.types.get('Instant')).toBeUndefined();
  });

  it('finds cards by the job their text does', () => {
    const facets = noFacets();
    facets.jobs.add('Removal');
    facets.jobs.add('Card draw');
    expect(names(refine(all, facets).results)).toEqual(['Zz Study', 'Zz Zap']);
    expect(jobsOf(all.find((c) => c.name === 'Zz Zap')!)).toContain('Removal');
  });
});
