// "Last turn": what happened during the turn before this one, whoever's it was (ConditionIR lastTurn).
import { describe, expect, it } from 'vitest';
import { advance, mainOf } from './testing/advance.js';
import { playTable, readCard, readings, written, type PlayTable } from './testing/play.js';
import { basic } from './testing/scenario.js';

const lib = Array.from({ length: 12 }, () => basic('Forest'));
const free = (name: string, text = 'You gain 1 life.'): ReturnType<typeof readCard> => readCard(name, 'Instant', '{0}', text);
const back = written('Test Howler', 'Creature — Wolf', '', 'At the beginning of each upkeep, if a player cast two or more spells last turn, transform this creature.', { pt: '3/3' });
const front = written('Test Villager', 'Creature — Human', '{G}', 'At the beginning of each upkeep, if no spells were cast last turn, transform this creature.', { pt: '1/1', back });
const upkeep = (t: PlayTable, seat: number): void => { advance(t, mainOf(seat, t.sc.state.turn.number)); };
const shown = (t: PlayTable): string => t.names(t.sc.state.zones.battlefield).join();

describe('what is read', () => {
  it.each(['At the beginning of each upkeep, if a player cast spells last turn, draw a card.', 'At the beginning of each upkeep, if you attacked last turn, draw a card.', 'At the beginning of each upkeep, if no spells were cast during your last turn, draw a card.'])('not: %s', (text) => {
    expect(readings(written('Test Card', 'Enchantment', '{1}', text))).not.toContain('understood');
  });
});

describe('the turn before (CR 500.1, 603.4)', () => {
  it('no spell, one spell, two spells by one player, and one spell by each of two', () => {
    const t = playTable({ libraries: [lib, lib], hands: [[free('Test A'), free('Test B'), free('Test C')], [free('Test D')]], battlefield: [[front], []] });
    t.cast(0, 'Test A');
    upkeep(t, 1);
    expect(shown(t)).toBe('Test Villager');
    upkeep(t, 0);
    expect(shown(t)).toBe('Test Howler');
    t.cast(0, 'Test B');
    t.d.pass(0);
    t.cast(1, 'Test D');
    upkeep(t, 1);
    expect(shown(t)).toBe('Test Howler');
    upkeep(t, 0);
    expect(shown(t)).toBe('Test Howler');
  });

  it('two spells of one player turn it back, and only for the turn right after', () => {
    const t = playTable({ libraries: [lib, lib], hands: [[free('Test A'), free('Test B')], []], battlefield: [[front], []] });
    upkeep(t, 1);
    upkeep(t, 0);
    const start = shown(t);
    t.cast(0, 'Test A');
    t.cast(0, 'Test B');
    upkeep(t, 1);
    expect([start, shown(t)]).toStrictEqual(['Test Howler', 'Test Villager']);
    upkeep(t, 0);
    expect(shown(t)).toBe('Test Howler');
  });

  it('life lost: you, an opponent, and only last turn', () => {
    const watch = readCard('Test Ledger', 'Enchantment', '{1}', 'At the beginning of each upkeep, if you lost life last turn, you gain 10 life.');
    const other = readCard('Test Record', 'Enchantment', '{1}', 'At the beginning of each upkeep, if an opponent lost 2 or more life last turn, you gain 100 life.');
    const t = playTable({ libraries: [lib, lib], hands: [[free('Test A', 'You lose 1 life.'), free('Test B', 'Each opponent loses 1 life.')], []], battlefield: [[watch, other], []] });
    t.cast(0, 'Test A');
    t.cast(0, 'Test B');
    upkeep(t, 1);
    expect(t.life(0)).toBe(49);
    upkeep(t, 0);
    expect(t.life(0)).toBe(49);
  });
});
