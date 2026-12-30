// The numbers behind the analytics tab.
import { describe, expect, it } from 'vitest';
import { indexCard } from '../../testing/tableKit.js';
import { buildOdds, buildReport, goalsOf, identityOf, keywordGroups, keywordTypes, keywordsOf, manaShares, reportRows, rolesOf, sizeOf, type ReportRow } from './deckReport.js';
import { cardNamed } from './testKit.js';

const row = (name: string, count: number, extra: Partial<ReportRow> = {}): ReportRow => ({ card: cardNamed(name), set: '', num: '', count, ...extra });
const card = (typeLine: string, text: string, cost = '{2}') => indexCard('Test', typeLine, cost, text, {});

describe('what every view counts', () => {
  const entry = (name: string, count: number, zone: 'main' | 'side' | 'commander' = 'main') => ({ name, set: '', num: '', count, zone });
  const cardOf = (e: { name: string }) => cardNamed(e.name);

  it('takes the played rows and the commanders’ identity from one place', () => {
    const entries = [entry('Plains', 3), entry('Stormcrown Titan', 1, 'side'), entry('Captain Ilsa Vane', 1, 'commander')];
    const rows = reportRows(entries, cardOf);
    expect(rows.map((r) => [r.card?.name, r.count, r.commander])).toEqual([['Plains', 3, false], ['Captain Ilsa Vane', 1, true]]);
    expect(identityOf(rows)).toEqual(['W', 'U']);
    expect(identityOf(reportRows([entry('Plains', 3)], cardOf))).toBeUndefined();
    expect(reportRows(entries, cardOf, 'withSideboard').length).toBe(3);
    // Tokens are not cards of the deck, and the maybeboard is not in it yet.
    expect(reportRows([entry('Plains', 1), { ...entry('Spirit', 1), zone: 'tokens' as const }, { ...entry('Dawn Recruit', 1), zone: 'maybe' as const }], cardOf, 'withSideboard').length).toBe(1);
  });

  it('shares the symbols and the sources out over the colors the deck is in, once for every view', () => {
    // Two white symbols; three Plains and a rock of any color make white. The rock brings no other color in.
    const shares = manaShares(buildReport([row('Plains', 3), row('Dawn Recruit', 2), row('Amber Idol', 1)]));
    expect(shares).toEqual([{ letter: 'W', asked: 1, made: 1 }]);
  });
});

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

describe('cards the card database does not have', () => {
  const missing = (name: string, count: number): ReportRow => ({ card: undefined, name, set: '', num: '', count });

  it('count as cards of the deck, and are named as unknown', () => {
    const r = buildReport([row('Plains', 10), row('Dawn Recruit', 2), missing('Zz Not Synced', 28)]);
    expect([r.cards, r.unique, r.lands, r.nonlands, sizeOf(r.unknown)]).toEqual([40, 3, 10, 2, 28]);
    // The averages are over the cards that are known.
    expect(r.avgManaValueNonland).toBe(1);
    expect(r.avgManaValue).toBeCloseTo(2 / 12, 9);
  });

  it('are in the library the odds are worked out over', () => {
    // 8 lands in 40 cards: two to four lands in seven is 0.42908.
    const odds = buildOdds([row('Plains', 8), missing('Zz Not Synced', 32)]);
    expect(odds.librarySize).toBe(40);
    expect(odds.keepable).toBeCloseTo(0.42908, 5);
  });

  it('are kept by the rows every view counts', () => {
    const entries = [{ name: 'Plains', set: '', num: '', count: 10, zone: 'main' as const }, { name: 'Zz Not Synced', set: '', num: '', count: 30, zone: 'main' as const }];
    const rows = reportRows(entries, (e) => (e.name === 'Plains' ? cardNamed('Plains') : undefined));
    expect(buildReport(rows).cards).toBe(40);
  });
});

describe('the colors a two-part card asks for', () => {
  it('counts both halves of a split card, which are both cast from the hand', () => {
    const r = buildReport([row('Twin Paths // Broken Vow', 2)]);
    expect(r.pips).toEqual({ W: 2, U: 0, B: 0, R: 0, G: 2, C: 0 });
    expect([sizeOf(r.pipCards.G), sizeOf(r.pipCards.W)]).toEqual([2, 2]);
  });

  it('counts only the front of a card that turns over', () => {
    const turning = indexCard('Zz Turns Over', 'Creature — Scout // Creature — Beast', '{1}{G} // {W}', '', { layout: 'transform' });
    expect(buildReport([{ card: turning, set: '', num: '', count: 1 }]).pips).toEqual({ W: 0, U: 0, B: 0, R: 0, G: 1, C: 0 });
  });
});

describe('keywords', () => {
  it('are not read from a sentence that only starts with the word', () => {
    expect(keywordsOf({ text: 'Flying creatures you control get +1/+1.\nEquip abilities you activate cost {1} less.\nFlash cards in your hand cost less.\nWard costs are doubled.' })).toEqual([]);
  });

  it('are read alone, in a list, with a cost, a number or a reminder', () => {
    expect(keywordsOf({ text: 'Flying, vigilance\nWard {2}\nEquip {1}\nCycling {2} ({2}, Discard this card: Draw a card.)\nFlash (You may cast this any time.)\nScry 2.' })).toEqual(['Flying', 'Vigilance', 'Flash', 'Ward', 'Scry', 'Equip', 'Cycling']);
    expect(keywordsOf({ text: 'Equip Knight {1}' })).toEqual(['Equip']);
    expect(keywordsOf({ text: 'Equip Shaman, Warlock, or Wizard {1} ({1}: Attach to target creature you control of those types.)' })).toEqual(['Equip']);
    expect(keywordsOf({ text: 'Ward—Pay 2 life.\nHexproof from black\nKicker {1}{G}\nReach.' })).toEqual(['Reach', 'Hexproof', 'Ward', 'Kicker']);
  });
});
