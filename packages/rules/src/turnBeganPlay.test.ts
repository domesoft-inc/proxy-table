// What is asked of how a turn began, and of what happened since a turn or an upkeep before it (CR 500.1, 502, 510.2, 726.1).
import { expect, it } from 'vitest';
import { advance, mainOf } from './testing/advance.js';
import { countersOf, fight, playedWhole, readings, written } from './testing/play.js';
import { basic } from './testing/scenario.js';
import { beast, charm, gained, ox, tableOf } from './testing/wordingTable.js';

const sorcery = (name: string, text: string) => written(name, 'Sorcery', '{0}', text);
const instant = (name: string, text: string) => written(name, 'Instant', '{0}', text);
type Table = ReturnType<typeof tableOf>;
const turnTo = (t: Table, seat: 0 | 1) => advance(t, mainOf(seat, t.sc.state.turn.number));

it('no cards in hand, or some, as the turn began', () => {
  const crown = 'At the beginning of your upkeep, you gain 1 life if you had no cards in hand at the beginning of this turn. If you had a card in hand, Test Crown deals 1 damage to you.';
  const t = tableOf([[charm('Test Crown', crown)], []]);
  turnTo(t, 1);
  // (The one drawn this turn came after.)
  expect(gained(t, 0, () => turnTo(t, 0))).toBe(1);
  turnTo(t, 1);
  expect(gained(t, 0, () => turnTo(t, 0))).toBe(-1);
});

it('a permanent that started the turn untapped, though everything untaps in it', () => {
  const t = tableOf([[beast('Test Dreamer', 'At the beginning of your upkeep, if Test Dreamer started the turn untapped, put a dream counter on it.'), beast('Test Sleeper', 'At the beginning of your upkeep, if Test Sleeper started the turn untapped, put a dream counter on it.')], []]);
  turnTo(t, 1);
  t.sc.find('Test Sleeper').status.tapped = true;
  turnTo(t, 0);
  expect([countersOf(t, 'Test Dreamer', 'dream'), countersOf(t, 'Test Sleeper', 'dream')]).toEqual([1, 0]);
});

it('the lands that player had untapped as their turn began', () => {
  const t = tableOf([[charm('Test Surge', "At the beginning of each player's upkeep, Test Surge deals X damage to that player, where X is the number of untapped lands they controlled at the beginning of this turn.")], [basic('Island', 'Lake A'), basic('Island', 'Lake B'), basic('Island', 'Lake C')]]);
  t.sc.find('Lake A').status.tapped = true;
  expect(gained(t, 1, () => turnTo(t, 1))).toBe(-2);
});

it('the monarch as the turn began, not one who became it since', () => {
  // (The opponent takes it in the turn you first had it: at its beginning there was none.)
  const t = tableOf([[charm('Test Rose', 'Whenever an opponent becomes the monarch, if you were the monarch as the turn began, that player loses 2 life and you gain 2 life.')], []],
    { hands: [[sorcery('Test Coronet', 'You become the monarch. Target opponent becomes the monarch.')], []] });
  turnTo(t, 1); turnTo(t, 0);
  expect(gained(t, 0, () => t.cast(0, 'Test Coronet'))).toBe(0);
  const u = tableOf([[charm('Test Rose', 'Whenever an opponent becomes the monarch, if you were the monarch as the turn began, that player loses 2 life and you gain 2 life.')], []],
    { hands: [[sorcery('Test Coronet', 'You become the monarch.')], [instant('Test Coup', 'You become the monarch.')]] });
  u.cast(0, 'Test Coronet');
  turnTo(u, 1);
  const before = [u.life(0), u.life(1)];
  u.cast(1, 'Test Coup');
  expect([u.life(0) - before[0]!, u.life(1) - before[1]!]).toEqual([2, -2]);
});

it('blocked since your last upkeep: grows, else shrinks; and combat damage dealt to you since your last turn', () => {
  const grow = 'At the beginning of your upkeep, put a +1/+1 counter on Test Spirit if it has blocked or been blocked since your last upkeep. Otherwise, remove a +1/+1 counter from it.';
  const t = tableOf([[beast('Test Spirit', grow, '0/9'), charm('Test Court', "At the beginning of your upkeep, if you haven't been dealt combat damage since your last turn, you gain 1 life.")], [ox('Test Ox'), ox('Test Bull')]]);
  turnTo(t, 1);
  fight(t, [['Test Ox', 0], ['Test Bull', 0]], [['Test Spirit', 'Test Ox']]);
  expect(gained(t, 0, () => turnTo(t, 0))).toBe(0);
  expect(countersOf(t, 'Test Spirit')).toBe(1);
  turnTo(t, 1);
  expect(gained(t, 0, () => turnTo(t, 0))).toBe(1);
  expect(countersOf(t, 'Test Spirit')).toBe(0);
});

it('attacked or blocked since your last upkeep, of the creature an Aura is on', () => {
  const shape = 'Enchant creature\nAt the beginning of your upkeep, put a +1/+1 counter on enchanted creature if it attacked or blocked since your last upkeep. Otherwise, remove a +1/+1 counter from it.';
  expect(readings(charm('Test Shape', shape))).not.toContain('unread');
});

it('combat damage to a creature this turn', () => {
  const axe = (n: string) => beast(n, 'At the beginning of your end step, if ' + n + " didn't deal combat damage to a creature this turn, sacrifice " + n + '.', '2/5');
  const t = tableOf([[axe('Test Wolf'), axe('Test Hound')], [ox('Test Wall', 0, 5)]]);
  fight(t, [['Test Wolf', 1], ['Test Hound', 1]], [['Test Wall', 'Test Wolf']]);
  turnTo(t, 1);
  expect([t.sc.find('Test Wolf').zone, t.sc.find('Test Hound').zone]).toEqual(['battlefield', 'graveyard']);
});

it("damage dealt to another of that player's opponents", () => {
  const t = playedWhole({ players: 3, battlefield: [[charm('Test War', 'At the beginning of each player\'s end step, Test War deals 2 damage to that player unless one of their opponents was dealt damage this turn.')], [], []], hands: [[sorcery('Test Jab', 'Test Jab deals 1 damage to you.')], [sorcery('Test Poke', 'Test Poke deals 1 damage to each opponent.')], []], libraries: [0, 1, 2].map((n) => Array.from({ length: 9 }, (_x, i) => basic('Forest', 'W' + n + i))) });
  t.cast(0, 'Test Jab');
  // (Their own damage is no opponent's.)
  expect(gained(t, 0, () => advance(t, mainOf(1, t.sc.state.turn.number)))).toBe(-2);
  expect(gained(t, 1, () => { t.cast(1, 'Test Poke'); advance(t, mainOf(2, t.sc.state.turn.number)); })).toBe(0);
});

it("that player's life total as the turn began", () => {
  const t = tableOf([[charm('Test Baron', "Whenever an opponent loses life, you gain life equal to that player's life total as the turn began.")], []], { hands: [[sorcery('Test Jab', 'Test Jab deals 3 damage to each opponent.'), sorcery('Test Jab Too', 'Test Jab Too deals 3 damage to each opponent.')], []] });
  turnTo(t, 1); turnTo(t, 0);
  const full = t.life(1);
  expect(gained(t, 0, () => t.cast(0, 'Test Jab'))).toBe(full);
  expect(gained(t, 0, () => t.cast(0, 'Test Jab Too'))).toBe(full);
});
