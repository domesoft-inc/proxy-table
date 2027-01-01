// "Starting with you, each player may pay any amount of mana": each says how much, and X is the total (CR 101.4, 107.3f).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { fight, playTable, readCard, readings, written } from './testing/play.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { basic } from './testing/scenario.js';

const lead = 'Join forces — Starting with you, each player may pay any amount of mana. ';
const lands = (n: number) => Array.from({ length: n }, () => basic('Forest'));
/** Each player offers so much. */
const offers = (a: number, b: number): Chooser => (p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n: p.seat === 0 ? a : b } : undefined);
const numbers = (t: PlayTable) => t.asked.flatMap((p) => (p.body.k === 'chooseNumber' ? [[p.seat, p.body.max]] : []));

describe('join forces', () => {
  const spell = readCard('Test Banquet', 'Sorcery', '{G}', lead + 'Each player draws X cards, where X is the total amount of mana paid this way.');
  const cast = (a: number, b: number): PlayTable => {
    const t = playTable({ pools: ['', ''], hands: [[spell], []], battlefield: [lands(3), lands(2)], libraries: [lands(20), lands(20)] });
    t.cast(0, 'Test Banquet', offers(a, b));
    expect(t.asked.some((p) => p.body.k === 'resolveByHand')).toBe(false);
    return t;
  };
  const hands = (t: PlayTable): number[] => [0, 1].map((s) => t.sc.state.zones.hand[s]?.length ?? 0);
  it('both pay, both draw the total', () => {
    const t = cast(2, 1);
    expect(numbers(t)).toEqual([[0, 2], [1, 2]]);
    expect(hands(t)).toEqual([3, 3]);
  });
  it('one alone pays', () => expect(hands(cast(0, 2))).toEqual([2, 2]));
  it('nobody pays', () => expect(hands(cast(0, 0))).toEqual([0, 0]));
  it('nobody may offer more than they can pay', () => expect(() => cast(0, 3)).toThrow('from 0 to 2'));

  it('an attacker of the one who began', () => {
    const drake = readCard('Test Drake', 'Creature — Drake', '{3}', 'Join forces — Whenever this creature attacks or blocks, each player starting with you may pay any amount of mana. This creature gets +X/+0 until end of turn, where X is the total amount of mana paid this way.', '2/2');
    const t = playTable({ battlefield: [[drake, ...lands(2)], lands(2)] });
    fight(t, [['Test Drake', 1]], [], offers(1, 2));
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Drake')).power).toBe(5);
  });
});

describe('what is read', () => {
  const read = (text: string) => readings(written('Test Banquet', 'Sorcery', '{G}', text));
  it.each([
    'Each player creates X 1/1 white Soldier creature tokens, where X is the total amount of mana paid this way.',
    'Each player mills X cards, where X is the total amount of mana paid this way.',
    'Each player searches their library for up to X basic land cards, where X is the total amount of mana paid this way, puts them onto the battlefield tapped, then shuffles.',
  ])('%s', (text) => expect(read(lead + text)).toEqual(['understood']));
  it.each([
    'Each player draws X cards, where X is the total amount of mana paid this way.',
    'Starting with you, each player may pay any amount of life. Each player draws X cards, where X is the total amount of mana paid this way.',
  ])('stays by hand: %s', (text) => expect(read(text)).not.toEqual(['understood']));
});
