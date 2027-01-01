// "You may pay {1}{G} if this permanent is attached to a creature you control. If you do, create a token that's a copy of
// that creature. If you didn't create a token this way, create ..." (CR 608.2c, 707.2), and "you may turn a permanent you
// control face up" (CR 708.8), the second time an ability resolves in a turn.
import { describe, expect, it } from 'vitest';
import type { PlayTable } from './testing/play.js';
import { playedWhole, readCard, readings, say, written } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';

const grove = (name = 'Test Grove'): CardSpec => readCard(name, 'Land', '', '{T}: Add {G}.');
const board = (t: PlayTable, seat: number): string[] => t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]!.controller === seat).map((id) => t.names([id])[0]!).sort();
const play = (t: PlayTable, name: string, yes: boolean): void => { t.d.act(0, { t: 'playLand', obj: t.sc.id(name, { zone: 'hand' }), face: 'front' }); t.settle(say(yes)); };

describe('a copy of the creature it is attached to, or the other token', () => {
  const nantuko = readCard('Test Nantuko', 'Enchantment — Aura', '{1}{G}', "Enchant creature\nWhenever a land you control enters, you may pay {1}{G} if this permanent is attached to a creature you control. If you do, create a token that's a copy of that creature. If you didn't create a token this way, create a 1/1 green Insect creature token.");
  const elk = (name: string): CardSpec => readCard(name, 'Creature — Elk', '{1}', '', '2/2');
  const run = (on: string, yes: boolean, pool = 'GG'): PlayTable => {
    const t = playedWhole({ hands: [[grove()], []], battlefield: [[elk('Test Elk'), nantuko], [elk('Test Ox')]], pools: [pool, ''] });
    t.sc.find('Test Nantuko').attachedTo = { obj: t.sc.id(on) };
    play(t, 'Test Grove', yes);
    return t;
  };
  const count = (t: PlayTable): number[] => ['Test Elk', 'Test Ox', 'Insect'].map((n) => board(t, 0).filter((x) => x === n).length);
  it('paid: the copy and no Insect', () => { const t = run('Test Elk', true); expect([count(t), t.sc.state.players[0]!.pool.length]).toEqual([[2, 0, 0], 0]); });
  it('not paid, or not able to: one Insect', () => { expect([count(run('Test Elk', false)), count(run('Test Elk', true, ''))]).toEqual([[1, 0, 1], [1, 0, 1]]); });
  it("on an opponent's creature nothing is asked: one Insect and the mana stays", () => {
    const t = run('Test Ox', true);
    expect([count(t), t.asked.length, t.sc.state.players[0]!.pool.length]).toEqual([[1, 0, 1], 0, 2]);
  });
});

describe('turn a permanent you control face up', () => {
  const sage = readCard('Test Sage', 'Creature — Wizard', '{2}', 'Whenever a land you control enters, manifest dread if this is the first time this ability has resolved this turn. Otherwise, you may turn a permanent you control face up.', '3/3');
  const more = readCard('Test More', 'Sorcery', '{0}', 'Put a land card from your hand onto the battlefield.');
  const game = (top: CardSpec, yes: boolean): PlayTable => {
    const t = playedWhole({ hands: [[grove(), grove('Test Vale'), more], []], battlefield: [[sage], []], libraries: [[top, top], []] });
    play(t, 'Test Grove', yes);
    t.cast(0, 'Test More', say(yes));
    return t;
  };
  const faceDown = (t: PlayTable): number => t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]!.status.faceDown).length;
  it('the one manifested the first time is turned up the second, or stays', () => {
    const bear = readCard('Test Bear', 'Creature — Bear', '{3}', '', '4/4');
    expect([faceDown(game(bear, true)), faceDown(game(bear, false))]).toEqual([0, 1]);
    expect(board(game(bear, true), 0)).toContain('Test Bear');
  });
  it('an instant card cannot be turned up (CR 701.40g)', () => {
    expect(faceDown(game(readCard('Test Flash', 'Instant', '{3}', 'You gain 1 life.'), true))).toBe(1);
  });
});

it.each(['Whenever a land you control enters, you may pay {1}{G} if this permanent is attached to a creature you control. If you do, draw a card. If you didn\'t create a token this way, you lose 1 life.', 'Whenever a land you control enters, turn a permanent an opponent controls face up.'])('left by hand: %s', (text) => {
  expect(readings(written('Test Odd', 'Enchantment', '{1}', text))).not.toContain('understood');
});
