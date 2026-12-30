// The numbers behind the analytics tab.
import { describe, expect, it } from 'vitest';
import { indexCard } from '../../testing/tableKit.js';
import { buildOdds, buildReport, goalsOf, keywordGroups, keywordTypes, keywordsOf, rolesOf, sizeOf, type ReportRow } from './deckReport.js';
import { cardNamed } from './testKit.js';

const row = (name: string, count: number, extra: Partial<ReportRow> = {}): ReportRow => ({ card: cardNamed(name), set: '', num: '', count, ...extra });
const card = (typeLine: string, text: string, cost = '{2}') => indexCard('Test', typeLine, cost, text, {});

describe('the deck report', () => {
  const rows = [row('Plains', 3), row('Dawn Recruit', 2), row('Tidecaller Adept', 1), row('Captain Ilsa Vane', 1, { commander: true })];

  it('counts the make-up of the deck, with the curve for nonland cards', () => {
    const r = buildReport(rows);
    expect([r.cards, r.unique, r.lands, r.nonlands]).toEqual([7, 4, 3, 4]);
    expect(r.curve.map((c) => c.total)).toEqual([0, 2, 0, 2, 0, 0, 0, 0]);
    expect(r.medianManaValue).toBe(2);
    expect(r.avgManaValueNonland).toBe(2);
    expect(sizeOf(r.types.get('Land'))).toBe(3);
    expect(sizeOf(r.types.get('Creature'))).toBe(4);
    expect(sizeOf(r.creatureTypes.get('Human'))).toBeGreaterThan(0);
    expect(sizeOf(r.landSources.W)).toBe(3);
    expect(r.pips.W).toBeGreaterThan(0);
  });

  it('works out the odds over the cards that can be drawn', () => {
    const odds = buildOdds([row('Plains', 40), row('Dawn Recruit', 59), row('Captain Ilsa Vane', 1, { commander: true })]);
    expect(odds.librarySize).toBe(99);
    expect(odds.openingLands.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
    expect(odds.landDrops[0]!).toBeGreaterThan(odds.landDrops[5]!);
    const white = odds.colorByTurn.find((c) => c.letter === 'W')!;
    expect(white.chances[7]!).toBeGreaterThan(white.chances[0]!);
  });

  it('reads roles and keywords from the rules text', () => {
    expect(rolesOf(card('Instant', 'Destroy target creature.'))).toEqual(['Removal']);
    expect(rolesOf(card('Sorcery', 'Destroy all creatures.'))).toEqual(['Board wipes']);
    expect(rolesOf(card('Instant', 'Counter target spell. Draw a card.'))).toEqual(['Card draw', 'Counterspells']);
    expect(rolesOf(card('Sorcery', 'Search your library for a basic land card, put it onto the battlefield.'))).toEqual(['Ramp']);
    expect(keywordsOf({ text: 'Flying, vigilance\nOther creatures with trample get +1/+1.' })).toEqual(['Flying', 'Vigilance']);
  });

  it('compares the deck with the rules of thumb, scaled to its size', () => {
    const goals = goalsOf(buildReport([row('Plains', 100)]));
    expect(goals[0]).toMatchObject({ label: 'Lands', low: 35, high: 39, state: 'high' });
    expect(goals[1]).toMatchObject({ label: 'Ramp', state: 'low' });
  });
});

describe('keywords by card type', () => {
  const of = (name: string, typeLine: string, text: string, count: number): ReportRow => ({ card: indexCard(name, typeLine, '{2}', text, {}), set: '', num: '', count });
  const rows = [of('Kite', 'Artifact Creature — Bird', 'Flying', 2), of('Gust', 'Instant', 'Flash', 1), of('Owl', 'Creature — Bird', 'Flying', 1)];

  it('lists the types in the deck, a card under each of its own', () => {
    expect(keywordTypes(rows)).toEqual(['Creature', 'Instant', 'Artifact']);
  });

  it('counts only the cards of the chosen type', () => {
    expect([...keywordGroups(rows, 'Artifact')].map(([k, g]) => [k, sizeOf(g)])).toEqual([['Flying', 2]]);
    expect([...keywordGroups(rows, 'Creature')].map(([k, g]) => [k, sizeOf(g)])).toEqual([['Flying', 3]]);
    expect(keywordGroups(rows, null)).toEqual(buildReport(rows).keywords);
  });
});

describe('the types of a two-faced card', () => {
  it('are the front face alone', () => {
    const card = indexCard('Nest', 'Artifact // Creature — Bird', '{1}', '', {});
    expect(keywordTypes([{ card, set: '', num: '', count: 1 }])).toEqual(['Artifact']);
  });
});
