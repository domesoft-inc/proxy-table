// The numbers behind the analytics tab.
import { describe, expect, it } from 'vitest';
import type { IndexCard } from '../../data/cardIndex.js';
import { indexCard } from '../../testing/tableKit.js';
import { buildOdds, buildReport, goalsOf, identityOf, keywordGroups, keywordTypes, keywordsOf, manaShares, reportRows, rolesOf, sizeOf, type ReportRow } from './deckReport.js';
import { cardNamed } from './testKit.js';

const row = (card: string | IndexCard, count: number, extra: Partial<ReportRow> = {}): ReportRow => ({ card: typeof card === 'string' ? cardNamed(card) : card, set: '', num: '', count, ...extra });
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
    expect(sizeOf(r.creatureTypes.get('Human'))).toBe(3);
    expect(sizeOf(r.landSources.W)).toBe(3);
    // {W} twice, {1}{U}{U}, and the commander's {1}{W}{U}.
    expect([r.pips.W, r.pips.U]).toEqual([3, 3]);
  });

  it('works out the odds over the cards that can be drawn', () => {
    const odds = buildOdds([row('Plains', 40), row('Dawn Recruit', 59), row('Captain Ilsa Vane', 1, { commander: true })]);
    expect(odds.librarySize).toBe(99);
    expect(odds.openingLands.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
    expect(odds.landDrops[0]!).toBeGreaterThan(odds.landDrops[5]!);
    const white = odds.colorByTurn.find((c) => c.letter === 'W')!;
    expect(white.chances[7]!).toBeGreaterThan(white.chances[0]!);
  });

  it('gives the odds worked out by hand for a library of ten cards', () => {
    // Three lands, six Recruits and one removal spell: 120 hands of seven, C(10, 7).
    const removal: ReportRow = { card: card('Instant', 'Destroy target creature.'), set: '', num: '', count: 1 };
    const odds = buildOdds([row('Plains', 3), row('Dawn Recruit', 6), removal, row('Captain Ilsa Vane', 1, { commander: true })]);
    const near = (chances: number[], expected: number[]) => {
      expect(chances.length).toBe(expected.length);
      chances.forEach((chance, i) => expect(chance, 'at ' + i).toBeCloseTo(expected[i]!, 9));
    };
    expect(odds.librarySize).toBe(10);
    // C(3, k) × C(7, 7 - k) hands hold k lands.
    near(odds.openingLands, [1 / 120, 21 / 120, 63 / 120, 35 / 120, 0, 0, 0, 0]);
    near([odds.keepable], [98 / 120]);
    // Turn 1: any land. Turn 2, eight cards seen: two lands or more. Turn 3, nine seen: all three. There is no fourth.
    near(odds.landDrops, [119 / 120, 42 / 45, 7 / 10, 0, 0, 0, 0, 0]);
    // White comes from the lands; the blue the commander asks for from nothing.
    expect(odds.colorByTurn.map((c) => c.letter)).toEqual(['W', 'U']);
    near(odds.colorByTurn[0]!.chances, [119 / 120, 1, 1, 1, 1, 1, 1, 1]);
    near(odds.colorByTurn[1]!.chances, [0, 0, 0, 0, 0, 0, 0, 0]);
    expect(odds.roleByTurn.map((r) => [r.role, r.copies])).toEqual([['Removal', 1]]);
    near(odds.roleByTurn[0]!.chances, [7 / 10, 8 / 10, 9 / 10, 1, 1, 1, 1, 1]);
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

describe('one card, counted right', () => {
  it('finds a printing whatever the case and leading zeros', () => {
    const two = indexCard('Zz Twice', 'Instant', '', '', { printings: [{ set: 'A', num: '1', rarity: 'common' }, { set: 'B', num: '2', rarity: 'rare' }] });
    expect([...buildReport([row(two, 1, { set: 'b', num: '0002' })]).rarities.keys()]).toEqual(['rare']);
    expect([...buildReport([row(two, 1, { set: 'B' })]).rarities.keys()]).toEqual(['rare']);
  });

  it('lists a spell held in two rows once', () => {
    const card = cardNamed('Stormcrown Titan');
    expect(buildReport([row(card, 1), row(card, 2)]).costliest).toEqual([{ name: card.name, cmc: 7, count: 3 }]);
  });

  it('counts a land creature among the creatures', () => {
    const arbor = indexCard('Zz Arbor', 'Land Creature — Forest Dryad', '', '', { pt: '1/1' });
    expect(buildReport([row(arbor, 1)]).creatures.count).toBe(1);
  });

  it('leaves a variable power and toughness out of the averages', () => {
    const goyf = indexCard('Zz Goyf', 'Creature — Lhurgoyf', '', '', { pt: '1+*/1+*' });
    expect(buildReport([row(goyf, 1)]).creatures).toMatchObject({ totalPower: 0, grid: new Map() });
  });

  it('finds the median of a very large deck', () => {
    const [one, seven] = [cardNamed('Dawn Recruit'), cardNamed('Stormcrown Titan')];
    expect(buildReport([row(one, 2), row(seven, 2)]).medianManaValue).toBe(4);
    expect(buildReport([row(one, 1_000_000_000), row(seven, 1)]).medianManaValue).toBe(1);
  });
});
