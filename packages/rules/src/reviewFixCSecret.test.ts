// A player who leaves the game while the others are choosing aloud, one after the other: no answer becomes another player's.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { PlayTable } from './testing/play.js';
import { countNamed, playedWhole, readCard } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';
import type { Seat } from './state.js';

const spell = readCard('Test Spell', 'Sorcery', '{B}', 'Each opponent chooses fame or fortune. For each player who chose fame, gain control of a creature that player controls until end of turn. Untap those creatures and they gain haste until end of turn. For each player who chose fortune, you draw a card and create a Treasure token.');
const deck = Array.from({ length: 12 }, () => basic('Forest'));
const choose = (t: PlayTable, seat: Seat, type: string): void => {
  const p = t.sc.state.pending?.prompts[0];
  expect([p?.seat, p?.body.k]).toEqual([seat, 'chooseType']);
  t.d.act(seat, { t: 'answer', prompt: p?.id as string, answer: { k: 'chooseType', type } });
};
const table = (): PlayTable => {
  const t = playedWhole({ players: 4, hands: [[spell], [], [], []], libraries: [deck, deck, deck, deck], battlefield: [[], [creature('Ox', '{G}', 2, 2)], [creature('Yak', '{G}', 2, 2)], [creature('Elk', '{G}', 2, 2)]] });
  t.put(0, 'Test Spell');
  while (!t.sc.state.pending) t.d.pass(t.sc.state.turn.priority as Seat);
  return t;
};
const whose = (t: PlayTable, n: string): Seat => chars(t.sc.state, t.sc.lib, t.sc.id(n)).controller;

describe('choices made aloud while a player leaves (CR 101.4, 800.4a)', () => {
  it('one who had answered leaves: the one who is asked keeps their answer, and the last is asked too', () => {
    const t = table();
    choose(t, 1, 'fortune');
    t.d.act(1, { t: 'concede' });
    choose(t, 2, 'fame');
    choose(t, 3, 'fortune');
    t.settle();
    expect([whose(t, 'Yak'), whose(t, 'Elk'), countNamed(t, 'Treasure')]).toEqual([0, 3, 1]);
  });
  it('the one who is asked leaves: the next is asked, and is not given their answer', () => {
    const t = table();
    choose(t, 1, 'fortune');
    t.d.act(2, { t: 'concede' });
    choose(t, 3, 'fortune');
    t.settle();
    expect([whose(t, 'Elk'), countNamed(t, 'Treasure')]).toEqual([3, 2]);
  });
  it('everybody stays: each is asked once', () => {
    const t = table();
    for (const seat of [1, 2, 3]) choose(t, seat, seat === 2 ? 'fame' : 'fortune');
    t.settle();
    expect([whose(t, 'Ox'), whose(t, 'Yak'), whose(t, 'Elk'), countNamed(t, 'Treasure')]).toEqual([1, 0, 3, 2]);
  });
});
