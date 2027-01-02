// "If that player has more cards in hand than each other player", "if a player controls more creatures than each other
// player, the player who controls the most creatures gains control of ~" (CR 603.4, 608.2c): more than any, so no tie.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { basic } from './testing/scenario.js';
import { countNamed, fight, playedWhole, readCard, readings, written } from './testing/play.js';
import type { PlayTable } from './testing/play.js';

const idea = (n: number) => readCard('Test Idea ' + n, 'Sorcery', '{U}', 'Draw a card.');
const ox = (n: number) => readCard('Test Ox ' + n, 'Creature — Ox', '{1}', '', '2/2');

describe('read, and near misses left by hand', () => {
  it.each([
    ['At the beginning of your upkeep, if a player has more life than each other player, the player with the most life gains control of this creature.', true],
    ['At the beginning of your upkeep, if a player controls more Oxen than each other player, the player who controls the most Oxen gains control of this creature.', true],
    // With a tie nobody is the one with the most, and without the question nobody rules a tie out.
    ['At the beginning of your upkeep, the player with the most life gains control of this creature.', false],
    ['At the beginning of your upkeep, if a player has more life than each other player, the player who has the most cards in hand gains control of this creature.', false],
  ])('%s', (text, whole) => expect(readings(written('Test Card', 'Creature — Ox', '{1}', text, { pt: '2/2' })).every((x) => x === 'understood')).toBe(whole));
});

describe('at the table', () => {
  const ANGEL = 'Whenever this creature deals combat damage to a player, draw a card if that player has more cards in hand than each other player. Then you create a Treasure token if that player controls more lands than each other player. Then you gain 3 life if that player has more life than each other player.';
  const hit = (hands: number[], lands: number[], lives: number[]): [number | undefined, number, number] => {
    const t = playedWhole({ players: 3, hands: hands.map((n) => Array.from({ length: n }, (_, i) => idea(i))), libraries: [[idea(8), idea(9)], [idea(8)], [idea(8)]],
      battlefield: lands.map((n, s) => [...(s === 0 ? [readCard('Test Host', 'Creature — Angel', '{1}', ANGEL, '2/2')] : []), ...Array.from({ length: n }, (_, i) => basic('Forest', 'F' + s + i))]) });
    lives.forEach((life, s) => { const p = t.sc.state.players[s]; if (p) p.life = life; });
    fight(t, [['Test Host', 1]]);
    return [t.sc.state.zones.hand[0]?.length, countNamed(t, 'Treasure'), t.life(0)];
  };
  it('each question by itself, of the player dealt damage', () => {
    expect(hit([0, 2, 1], [1, 2, 1], [30, 40, 30])).toEqual([1, 1, 33]);
    expect(hit([0, 1, 2], [1, 2, 1], [30, 30, 40])).toEqual([0, 1, 30]);
  });
  it('a tie is not more; life is compared after the damage', () => {
    expect(hit([0, 2, 2], [2, 2, 1], [30, 32, 30])).toEqual([0, 0, 30]);
  });

  const turn = (t: PlayTable): number => { t.settle(); return chars(t.sc.state, t.sc.lib, t.sc.id('Test Rover')).controller; };
  const rover = (what: string, most: string) => readCard('Test Rover', 'Creature — Dog', '{1}', 'At the beginning of your upkeep, if a player ' + what + ' than each other player, the player ' + most + ' gains control of this creature.', '3/3');
  const upkeep = (card: ReturnType<typeof rover>, more: { oxen?: number[]; hands?: number[]; lives?: number[]; gone?: number }): number => {
    const t = playedWhole({ players: 3, turn: { active: 2 }, hands: (more.hands ?? [0, 0, 0]).map((n) => Array.from({ length: n }, (_, i) => idea(i))), libraries: [[idea(7)], [idea(7)], [idea(7)]],
      battlefield: (more.oxen ?? [0, 0, 0]).map((n, s) => [...(s === 0 ? [card] : []), ...Array.from({ length: n }, (_, i) => ox(i))]) });
    (more.lives ?? []).forEach((life, s) => { const p = t.sc.state.players[s]; if (p) p.life = life; });
    if (more.gone !== undefined) t.d.act(more.gone, { t: 'concede' });
    for (let i = 0; i < 60 && !(t.sc.state.turn.active === 0 && t.sc.state.turn.step === 'draw'); i++) { t.settle(); if (t.sc.state.turn.priority !== null) t.d.pass(t.sc.state.turn.priority); }
    return turn(t);
  };
  it('the one with the most gets it', () => {
    expect(upkeep(rover('has more life', 'with the most life'), { lives: [20, 25, 30] })).toBe(2);
    expect(upkeep(rover('controls more creatures', 'who controls the most creatures'), { oxen: [1, 3, 0] })).toBe(1);
    expect(upkeep(rover('has more cards in hand', 'who has the most cards in hand'), { hands: [1, 1, 3] })).toBe(2);
  });
  it('a tie: nobody', () => {
    expect(upkeep(rover('has more life', 'with the most life'), { lives: [20, 30, 30] })).toBe(0);
    expect(upkeep(rover('controls more creatures', 'who controls the most creatures'), { oxen: [1, 2, 0] })).toBe(0);
  });
  it('a player who left the game has no part in it (CR 800.4a)', () => {
    expect(upkeep(rover('has more life', 'with the most life'), { lives: [20, 25, 30], gone: 2 })).toBe(1);
  });
  it('as long as an opponent has more than each other player', () => {
    const banner = readCard('Test Banner', 'Enchantment', '{W}', 'As long as an opponent has more life than each other player, creatures you control get +1/+1.');
    const power = (lives: number[]): number | null | undefined => {
      const t = playedWhole({ players: 3, battlefield: [[banner, ox(1)], [], []] });
      lives.forEach((life, s) => { const p = t.sc.state.players[s]; if (p) p.life = life; });
      return chars(t.sc.state, t.sc.lib, t.sc.id('Test Ox 1')).power;
    };
    expect([power([20, 30, 20]), power([20, 30, 30]), power([40, 30, 20])]).toEqual([3, 2, 2]);
  });
});
