// "Each spell that would cost less than three mana to cast costs three mana to cast", of a cost in which life or another
// amount of mana may be paid for a symbol: that is chosen before the total cost is worked out (CR 601.2b, 601.2f, 107.4e-f).
import { expect, it } from 'vitest';
import { convokeWays } from './convoke.js';
import { exactlyPays } from './payment.js';
import { viewFor } from './view.js';
import { pick, playTable, readCard, type PlayTable } from './testing/play.js';
import { creature, type CardSpec } from './testing/scenario.js';

const weir = readCard('Test Weir', 'Artifact', '{3}', 'Each spell that would cost less than three mana to cast costs three mana to cast.');
const song = (cost: string, text = 'You gain 1 life.') => readCard('Test Song', 'Instant', cost, text);
/** What casting it took: [mana, life], or null when it is not offered. */
function price(card: ReturnType<typeof song>, pool: string, board: CardSpec[] = [weir], choose: Parameters<PlayTable['cast']>[2] = () => undefined): [number, number] | null {
  const t = playTable({ pools: [pool, ''], hands: [[card]], battlefield: [board] });
  if (!viewFor(t.sc.state, t.sc.lib, 0).myActions.some((a) => a.action.t === 'cast')) return null;
  const before = t.sc.state.players[0]!.pool.length;
  const life = t.life(0);
  t.cast(0, 'Test Song', choose);
  return [before - t.sc.state.players[0]!.pool.length, life + 1 - t.life(0)];
}

it('what is paid with life leaves the whole three mana to pay', () => {
  expect(price(song('{1}{B/P}{B/P}'), 'RRR')).toStrictEqual([3, 4]);
  expect(price(song('{1}{B/P}{B/P}'), 'RR')).toBeNull();
  expect(price(song('{1}{B/P}{B/P}'), 'R')).toBeNull();
  expect(price(song('{1}{B/P}{B/P}'), 'BBR')).toStrictEqual([3, 0]);
  expect(price(song('{1}{B/P}{B/P}'), 'BRR')).toStrictEqual([3, 2]);
  expect(price(song('{B/P}'), 'RRR')).toStrictEqual([3, 2]);
  // Without the minimum, and where the cost is high enough without the life.
  expect(price(song('{1}{B/P}{B/P}'), 'R', [])).toStrictEqual([1, 4]);
  expect(price(song('{3}{B/P}'), 'RRR')).toStrictEqual([3, 2]);
});

it('so does life paid for a color by a rule that allows it', () => {
  const pact = readCard('Test Pact', 'Enchantment', '{3}', 'For each {B} in a cost, you may pay 2 life rather than pay that mana.');
  expect(price(song('{1}{B}{B}'), 'R', [weir, pact])).toBeNull();
  expect(price(song('{1}{B}{B}'), 'RRR', [weir, pact])).toStrictEqual([3, 4]);
});

it('a symbol paid with two mana counts for two', () => {
  expect(price(song('{2/W}{2/W}'), 'WWR')).toStrictEqual([3, 0]);
  expect(price(song('{2/W}{2/W}'), 'WW')).toBeNull();
  expect(price(song('{2/W}{2/W}'), 'RRRR')).toStrictEqual([4, 0]);
  expect(price(song('{2/W}{2/W}'), 'WRR')).toStrictEqual([3, 0]);
});

it('a creature that convokes it pays for one of the three (CR 702.51a)', () => {
  const elf = creature('Test Elf', '{R}', 1, 1);
  const call = song('{1}{B/P}{B/P}', 'Convoke\nYou gain 1 life.');
  expect(price(call, 'RR', [weir, elf], pick('Test Elf'))).toStrictEqual([2, 4]);
  expect(price(call, 'R', [weir, elf])).toBeNull();
  // Each way to share it out keeps what is left of the least.
  const ways = convokeWays([{ kind: 'generic', n: 1, least: 3 }, { kind: 'phyrexian', c: 'B' }, { kind: 'phyrexian', c: 'B' }], [{ id: 'a', colors: [] }]);
  expect(ways.map((w) => w.mana[0])).toStrictEqual([{ kind: 'generic', n: 0, least: 2 }]);
});

it('what helps to pay pays for what the minimum adds too (CR 601.2f, 702.51a, 702.66a, 702.126a)', () => {
  const elves = ['A', 'B', 'C'].map((n) => creature('Test Elf ' + n, '{R}', 1, 1));
  const cups = ['A', 'B'].map((n) => readCard('Test Cup ' + n, 'Artifact', '{1}', ''));
  const call = (word: string) => song('{1}{B/P}{B/P}', word + '\nYou gain 1 life.');
  expect(price(call('Convoke'), '', [weir, ...elves])).toStrictEqual([0, 4]);
  expect(price(call('Convoke'), '', [weir, ...elves.slice(1)])).toBeNull();
  expect(price(call('Convoke'), 'R', [weir, ...elves.slice(1)])).toStrictEqual([1, 4]);
  // (The artifact that sets the minimum helps as well.)
  expect(price(call('Improvise'), '', [weir, ...cups])).toStrictEqual([0, 4]);
  expect(price(call('Improvise'), '', [weir, cups[0]!])).toBeNull();
  // With black mana there, no more than one is asked for, and no life.
  expect(price(call('Convoke'), 'BB', [weir, ...elves])).toStrictEqual([2, 0]);
  // White creatures pay a {2/W} each with one mana, and another pays what is missing.
  const monks = ['A', 'B'].map((n) => creature('Test Monk ' + n, '{W}', 1, 1));
  expect(price(song('{2/W}{2/W}', 'Convoke\nYou gain 1 life.'), '', [weir, ...monks, elves[0]!])).toStrictEqual([0, 0]);
});

it('of two ways to pay with the same mana, the one that takes life too is the player\'s to choose (CR 107.4f)', () => {
  const three = (life: number) => exactlyPays([{ kind: 'generic', n: 0, least: 3 }, { kind: 'phyrexian', options: [2] }], 0, [{ type: 'R', snow: false }, { type: 'R', snow: false }, { type: 'R', snow: false }], life);
  expect([three(0), three(2), three(4)]).toStrictEqual([true, true, false]);
  expect(price(song('{2/P}'), 'RRR')).toStrictEqual([3, 0]);
});

it('a cost of plain symbols is as it was', () => {
  expect(price(song('{B}'), 'BRR')).toStrictEqual([3, 0]);
  expect(price(song('{B}'), 'BR')).toBeNull();
});
