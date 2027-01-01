// Permanents an instruction named, watched for a turn or until its controller's next turn by a delayed
// trigger with any event a creature can be the subject of (CR 603.7b-c), read from invented card text
// and played.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { Seat } from './state.js';
import { aimAt, both, fight, playTable, readCard, readings, say, written, type PlayTable } from './testing/play.js';
import { basic, creature, type CardSpec } from './testing/scenario.js';

const lands = (n: number): CardSpec[] => Array.from({ length: n }, () => basic('Plains'));
const libs = (): CardSpec[][] => [lands(9), lands(9), lands(9)];

describe('any of those creatures', () => {
  const dynasty = readCard('Test Dynasty', 'Artifact', '{1}', '{0}: For each opponent, tap up to one target creature that player controls. Goad those creatures. Until your next turn, whenever any of those creatures deals combat damage to a player, draw a card.');
  it('draws for each that connects before your next turn, and for no other creature', () => {
    const t = playTable({ players: 3, libraries: libs(), hands: [[], [], []], battlefield: [[dynasty], [creature('Test Elf', '{1}', 1, 1), creature('Test Ox', '{1}', 3, 3)], [creature('Test Orc', '{1}', 2, 2)]] });
    // Tapped already: it is still one of those creatures.
    t.sc.find('Test Elf').status.tapped = true;
    t.activate(0, 'Test Dynasty', 0, aimAt(['Test Elf', 'Test Orc']));
    expect([t.sc.find('Test Elf').status.tapped, t.sc.find('Test Orc').status.tapped, t.sc.find('Test Ox').status.tapped]).toStrictEqual([true, true, false]);
    const turn = (seat: Seat, attacks: [string, Seat][]): number => {
      t.d.run((s) => s.turn.active === seat && s.turn.step === 'main1');
      const had = t.hand(0).length;
      fight(t, attacks);
      return t.hand(0).length - had;
    };
    expect(turn(1, [['Test Elf', 2], ['Test Ox', 2]])).toBe(1);
    expect(turn(2, [['Test Orc', 1]])).toBe(1);
    t.d.run((s) => s.turn.active === 0 && s.turn.step === 'main1');
    expect(t.sc.state.delayed.length).toBe(0);
    expect(turn(1, [['Test Elf', 2]])).toBe(0);
  });
});

describe('whenever that creature attacks the monarch', () => {
  const captain = readCard('Test Captain', 'Creature — Human', '{1}', '{0}: Put a +1/+1 counter on target creature. Whenever that creature attacks the monarch this turn, it gains double strike until end of turn.', '1/1');
  it('is only that creature, and only against the monarch', () => {
    const run = (monarch: Seat, who: string): boolean => {
      const t = playTable({ players: 3, libraries: libs(), battlefield: [[captain, creature('Test Elf', '{1}', 1, 1), creature('Test Ox', '{1}', 3, 3)], [], []] });
      t.sc.state.monarch = monarch;
      t.activate(0, 'Test Captain', 0, aimAt(['Test Elf']));
      fight(t, [[who, 1]]);
      return chars(t.sc.state, t.sc.lib, t.sc.id(who)).keywords.includes('doubleStrike');
    };
    expect([run(1, 'Test Elf'), run(2, 'Test Elf'), run(1, 'Test Ox')]).toStrictEqual([true, false, false]);
  });
});

describe('the chosen creatures', () => {
  const duel = readCard('Test Duelist', 'Creature — Vulcan', '{1}', '{0}: Choose another target creature you control and target creature an opponent controls. You may have the chosen creatures fight each other. Whenever a creature that fought this way dies this turn, you draw a card.', '1/1');
  const table = (): PlayTable => playTable({ libraries: libs().slice(0, 2), hands: [[], []], battlefield: [[duel, creature('Test Elf', '{1}', 2, 2)], [creature('Test Orc', '{1}', 2, 2), creature('Test Ox', '{1}', 3, 3)]] });
  it('fight if you like, and each that dies draws a card', () => {
    const t = table();
    t.activate(0, 'Test Duelist', 0, both(aimAt(['Test Elf'], ['Test Orc']), say(true)));
    expect([t.sc.find('Test Elf').zone, t.sc.find('Test Orc').zone, t.hand(0).length]).toStrictEqual(['graveyard', 'graveyard', 2]);
    const one = table();
    one.activate(0, 'Test Duelist', 0, both(aimAt(['Test Elf'], ['Test Ox']), say(true)));
    expect([one.sc.find('Test Ox').damage, one.hand(0).length]).toStrictEqual([2, 1]);
  });
  it('are not watched when they did not fight', () => {
    const t = table();
    t.activate(0, 'Test Duelist', 0, both(aimAt(['Test Elf'], ['Test Orc']), say(false)));
    expect([t.sc.find('Test Orc').damage, t.sc.state.delayed.length]).toStrictEqual([0, 0]);
  });
});

describe('the words', () => {
  it('are read whole or not at all', () => {
    const read = (text: string): string[] => readings(written('Test Words', 'Artifact', '{1}', text));
    expect(read('{T}: Tap target creature. Until end of turn, whenever that creature deals damage, draw a card.')).toStrictEqual(['understood']);
    // Nothing that fought, and no time said.
    for (const near of ['{T}: Tap target creature. Whenever a creature that fought this way dies this turn, draw a card.', '{T}: Tap target creature. Whenever that creature attacks the monarch, draw a card.']) expect(read(near).join(), near).not.toBe('understood');
  });
});
