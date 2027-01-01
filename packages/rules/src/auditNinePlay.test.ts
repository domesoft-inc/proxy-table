// Faults found by a ninth round of playing and reading what the reader calls automatic. One play for each, with
// invented cards, on a table that throws as soon as anything is left to the players.
import { expect, it } from 'vitest';
import { advance } from './testing/advance.js';
import { aimAt, both, option, playedWhole, readCard, written } from './testing/play.js';
import type { PlayTable } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { basic } from './testing/scenario.js';

const woods = (): CardSpec[] => Array.from({ length: 12 }, (_x, i) => basic('Forest', 'Spare Wood ' + i));
const libraries = (): CardSpec[][] => [woods(), woods()];
const bear = (name: string, pt = '2/2', kind = 'Bear'): CardSpec => readCard(name, 'Creature — ' + kind, '{G}', '', pt);
const walker = (name: string, text: string): CardSpec => written(name, 'Legendary Planeswalker — Test', '{3}', text, { loyalty: '5' });
const settledWalkers = (t: PlayTable, ...names: string[]): void => { for (const n of names) t.sc.find(n).counters.loyalty = 5; };
const there = (t: PlayTable): string[] => t.names(t.sc.state.zones.battlefield);

it('"<do this to> target ... at the beginning of the next ...": the target is the ability\'s own, chosen now (CR 601.2c, 603.7c)', () => {
  const t = playedWhole({
    libraries: libraries(),
    battlefield: [[walker('Test Veil', '+1: Up to two other target planeswalkers you control phase out at the beginning of the next end step.'), walker('Test First', '+1: You gain 1 life.'), walker('Test Second', '+1: You gain 1 life.')], []],
  });
  settledWalkers(t, 'Test Veil', 'Test First', 'Test Second');
  t.activate(0, 'Test Veil', 0, aimAt(['Test First', 'Test Second']));
  expect(there(t)).toStrictEqual(['Test Veil', 'Test First', 'Test Second']);
  advance(t, (s) => s.turn.active === 1 && s.turn.step === 'upkeep');
  expect(there(t)).toStrictEqual(['Test Veil']);
});

it('"target player draws a card at the beginning of the next turn\'s upkeep": that player, chosen as the spell is cast', () => {
  const t = playedWhole({ libraries: libraries(), hands: [[readCard('Test Token Gift', 'Instant', '{U}', 'Choose one —\n• Target player draws a card at the beginning of the next turn\'s upkeep.\n• You gain 1 life.')], []] });
  t.cast(0, 'Test Token Gift', both(option(0), aimAt([1])));
  advance(t, (s) => s.turn.active === 1 && s.turn.step === 'draw');
  expect([t.hand(0).length, t.hand(1).length]).toStrictEqual([0, 2]);
});
