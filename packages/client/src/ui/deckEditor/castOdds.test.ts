// The chance of having the lands and colors for a card in time.
import { describe, expect, it } from 'vitest';
import { indexCard } from '../../testing/tableKit.js';
import { buildCastOdds, manaValueOf } from './castOdds.js';
import { playOut } from './playSim.js';
import type { ReportRow } from './deckReport.js';

const row = (name: string, typeLine: string, cost: string, count: number, commander = false): ReportRow => ({ card: indexCard(name, typeLine, cost, '', {}), set: '', num: '', count, commander });
const plains = (n: number) => row('Plains', 'Basic Land — Plains', '', n);
const island = (n: number) => row('Island', 'Basic Land — Island', '', n);

/** Deals enough where all 99 cards are the same: no deal differs from another. */
const ALIKE = 20;

describe('buildCastOdds', () => {
  it('is certain on curve when every card is the right land', () => {
    const odds = buildCastOdds([plains(99), row('Captain', 'Legendary Creature', '{2}{W}', 1, true)]);
    expect(odds.commanders).toEqual([{ name: 'Captain', chances: [0, 0, 1, 1, 1, 1, 1, 1] }]);
  });

  it('is impossible without a source of the color', () => {
    const odds = buildCastOdds([island(99), row('Captain', 'Legendary Creature', '{W}', 1, true)]);
    expect(odds.commanders[0]!.chances).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
  });

  it('needs a land for each colored symbol, not one land for all', () => {
    // One Plains in the whole deck can never pay {W}{W}.
    const odds = buildCastOdds([plains(1), island(98), row('Captain', 'Legendary Creature', '{W}{W}', 1, true)]);
    expect(odds.commanders[0]!.chances[7]).toBe(0);
  });

  it('gets likelier with more turns, and gives the same numbers every time', () => {
    const rows = [plains(36), row('Filler', 'Creature', '{5}', 63), row('Captain', 'Legendary Creature', '{2}{W}', 1, true)];
    const [first, again] = [buildCastOdds(rows), buildCastOdds(rows)];
    expect(first).toEqual(again);
    const c = first.commanders[0]!.chances;
    expect(c[2]!).toBeGreaterThan(0.3);
    expect(c[2]!).toBeLessThan(0.8);
    expect(c[7]!).toBeGreaterThan(c[2]!);
  });

  it('lists the hardest cards to cast on curve first, and leaves out lands', () => {
    const odds = buildCastOdds([plains(30), island(8), row('Easy', 'Creature', '{W}', 30), row('Hard', 'Instant', '{U}{U}{U}', 31)]);
    expect(odds.hardest.map((h) => [h.name, h.turn, h.copies])).toEqual([['Hard', 3, 31], ['Easy', 1, 30]]);
    expect(odds.hardest[0]!.chance).toBeLessThan(odds.hardest[1]!.chance);
  });
});

describe('either-or symbols', () => {
  it('pays {2/W} with one Plains', () => {
    expect(buildCastOdds([plains(99), row('Captain', 'Legendary Creature', '{2/W}', 1, true)]).commanders[0]!.chances[0]).toBe(1);
  });
});

describe('lands of two mana', () => {
  it('pays two colored symbols from one of them', () => {
    const twin = { card: indexCard('Twin', 'Land', '', '{T}: Add {W}{W}.', {}), set: '', num: '', count: 99 };
    expect(buildCastOdds([twin, row('Captain', 'Legendary Creature', '{W}', 1, true)]).commanders[0]!.chances[0]).toBe(1);
    expect(buildCastOdds([twin, row('Pair', 'Legendary Creature', '{W}{W}', 1, true)]).commanders[0]!.chances[0]).toBe(1);
  });
});

describe('a land that taps in one of several ways', () => {
  const filter = { card: indexCard('Filter', 'Land', '', '{T}: Add {R}{W}, {W}{U} or {U}{R}.', {}), set: '', num: '', count: 1 };
  const odds = (cost: string) => buildCastOdds([filter, island(98), row('Captain', 'Legendary Creature', cost, 1, true)]).commanders[0]!.chances[7]!;

  it('never makes mana that no one way gives', () => {
    expect(odds('{R}{R}')).toBe(0);
    expect(odds('{R}{W}')).toBeGreaterThan(0);
  });

  it('settles a cost of many either-or symbols quickly', () => {
    expect(buildCastOdds([island(99), row('Captain', 'Legendary Creature', '{2/W}'.repeat(16), 1, true)], undefined, ALIKE).commanders[0]!.chances[7]).toBe(0);
  });
});

describe('an enormous cost', () => {
  it('is paid by enough mana', () => {
    const eight = { card: indexCard('Eight', 'Land', '', '{T}: Add {W}{W}{W}{W}{W}{W}{W}{W}.', {}), set: '', num: '', count: 99 };
    expect(buildCastOdds([eight, row('Captain', 'Legendary Creature', '{W}'.repeat(31), 1, true)], undefined, ALIKE).commanders[0]!.chances[3]).toBe(1);
  });
});

describe('lands that enter tapped', () => {
  it('make nothing the turn they are played', () => {
    const gate = { card: indexCard('Gate', 'Land', '', 'Gate enters tapped.\n{T}: Add {W}.', {}), set: '', num: '', count: 99 };
    const c = buildCastOdds([gate, row('Captain', 'Legendary Creature', '{W}', 1, true)]).commanders[0]!.chances;
    expect(c[0]).toBe(0);
    expect(c[1]).toBe(1);
  });
});

describe('a spell held, with more copies in the deck', () => {
  it('leaves the lands as likely as they are', () => {
    const odds = buildCastOdds([plains(1), row('Spell', 'Instant', '{W}', 4), row('Filler', 'Creature', '{9}', 4)]);
    expect(odds.hardest.find((h) => h.name === 'Spell')!.chance).toBeCloseTo(6 / 8, 1);
    expect(odds.hardest.find((h) => h.name === 'Spell')!.chance).toBeLessThan(0.765);
  });
});

describe('a tapped land drawn on the turn it is wanted', () => {
  const gate = (text: string, count: number) => ({ card: indexCard('Gate', 'Land', '', text, {}), set: '', num: '', count });

  it('does not help that turn', () => {
    const c = buildCastOdds([island(98), gate('Gate enters tapped.\n{T}: Add {W}.', 1), row('Captain', 'Legendary Creature', '{W}', 1, true)]).commanders[0]!.chances;
    const untapped = buildCastOdds([island(98), gate('{T}: Add {W}.', 1), row('Captain', 'Legendary Creature', '{W}', 1, true)]).commanders[0]!.chances;
    // On turn 2 only the 7 opening cards count for the Gate, not the card just drawn.
    expect(c[1]).toBeLessThan(untapped[1]!);
    expect(c[1]).toBe(untapped[0]);
  });

  it('leaves tapped lands alone short of the mana they cannot all make', () => {
    const eight = gate('Gate enters tapped.\n{T}: Add {W}{W}{W}{W}{W}{W}{W}{W}.', 99);
    expect(buildCastOdds([eight, row('Captain', 'Legendary Creature', '{W}'.repeat(31), 1, true)], undefined, ALIKE).commanders[0]!.chances[3]).toBe(0);
  });
});

describe('two tapped lands of different colors in the opening hand', () => {
  it('leave the choice of which to play first to what is being cast', () => {
    const gate = (name: string, mana: string, count: number) => ({ card: indexCard(name, 'Land', '', name + ' enters tapped.\n{T}: Add {' + mana + '}.', {}), set: '', num: '', count });
    const c = buildCastOdds([gate('White Gate', 'W', 50), gate('Blue Gate', 'U', 49), row('Captain', 'Legendary Creature', '{W}', 1, true)]).commanders[0]!.chances;
    expect(c[0]).toBe(0);
    expect(c[1]).toBeGreaterThan(0.98);
  });
});

describe('an enormous cost in two colors', () => {
  it('takes each land one way or the other', () => {
    const eight = (c: string) => ('{' + c + '}').repeat(8);
    const either = { card: indexCard('Either', 'Land', '', '{T}: Add ' + eight('W') + ' or ' + eight('U') + '.', {}), set: '', num: '', count: 99 };
    const c = buildCastOdds([either, row('Captain', 'Legendary Creature', '{W}'.repeat(17) + '{U}'.repeat(14), 1, true)], undefined, ALIKE).commanders[0]!.chances;
    expect(c[3]).toBe(0);
    expect(c[4]).toBe(1);
  });
});

describe('a card the card database does not have', () => {
  it('is still drawn from, as a card nothing is known about', () => {
    const plains = { card: indexCard('Plains', 'Basic Land — Plains', '', '({T}: Add {W}.)', {}), set: '', num: '', count: 10 };
    const missing = { card: undefined, name: 'Zz Not Synced', set: '', num: '', count: 89 };
    const captain = row('Captain', 'Legendary Creature', '{W}', 1, true);
    const known = buildCastOdds([plains, captain]).commanders[0]!.chances[0]!;
    const among = buildCastOdds([plains, missing, captain]).commanders[0]!.chances[0]!;
    expect(known).toBe(1);
    expect(among).toBeLessThan(0.75);
    expect(() => playOut([plains, missing])).not.toThrow();
  });
});

describe('a snow cost', () => {
  it('is paid only by snow lands', () => {
    const captain = row('Captain', 'Legendary Creature', '{S}', 1, true);
    const lands = (type: string) => ({ card: indexCard('Field', type, '', '({T}: Add {W}.)', {}), set: '', num: '', count: 99 });
    expect(buildCastOdds([lands('Basic Land — Plains'), captain]).commanders[0]!.chances[0]).toBe(0);
    expect(buildCastOdds([lands('Basic Snow Land — Plains'), captain]).commanders[0]!.chances[0]).toBe(1);
  });
});

describe('a cost the card file gives no mana value for', () => {
  it('counts the symbols that life can pay', () => {
    expect(manaValueOf({ cmc: 0, manaCost: '{1}{W/P}' })).toBe(2);
    expect(manaValueOf({ cmc: 0, manaCost: '{2/P}{G}' })).toBe(3);
  });
});

describe('a tapped land drawn after the opening hand, with the spell held', () => {
  it('cannot be used the turn it is drawn', () => {
    const gate = { card: indexCard('White Gate', 'Land', '', 'White Gate enters tapped.\n{T}: Add {W}.', {}), set: '', num: '', count: 1 };
    const island = { card: indexCard('Island', 'Basic Land — Island', '', '({T}: Add {U}.)', {}), set: '', num: '', count: 8 };
    const chance = buildCastOdds([gate, island, row('Scout', 'Creature', '{1}{W}', 1)]).hardest[0]!.chance;
    expect(chance).toBeGreaterThan(0.66);
    expect(chance).toBeLessThan(0.70);
  });
});
