// "Each player's life total becomes the lowest life total among all players" and other totals written without "equal to"
// (CR 119.5); base power and toughness that "become" a size (CR 613.4b); tokens that are all colors (CR 105.2).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { playedWhole, readCard, readings, written } from './testing/play.js';

const lives = (t: PlayTable): number[] => t.sc.state.players.map((p) => p.life);
const set = (t: PlayTable, ...to: number[]): PlayTable => { to.forEach((n, i) => { t.sc.state.players[i]!.life = n; }); return t; };
const yes = (y: boolean): Chooser => (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: y } : undefined);
const size = (t: PlayTable, name: string): (number | null)[] => { const d = chars(t.sc.state, t.sc.lib, t.sc.id(name)); return [d.power, d.toughness]; };
const meadow = readCard('Test Meadow', 'Land', '', '{T}: Add {G}.');

describe('life totals', () => {
  const all = (which: string) => readCard('Test Level', 'Sorcery', '{0}', "Each player's life total becomes the " + which + ' life total among all players.');
  it('the lowest and the highest, of everybody, the caster too', () => {
    const run = (which: string): number[] => { const t = set(playedWhole({ players: 3, hands: [[all(which)], [], []] }), 12, 30, 7); t.cast(0, 'Test Level'); return lives(t); };
    expect([run('lowest'), run('highest')]).toEqual([[7, 7, 7], [30, 30, 30]]);
  });
  it('a player who has left is not asked', () => {
    const t = set(playedWhole({ players: 3, hands: [[all('lowest')], [], []] }), 12, 30, 7);
    t.d.act(2, { t: 'concede' });
    t.cast(0, 'Test Level');
    expect(lives(t).slice(0, 2)).toEqual([12, 12]);
  });
  it('"you may have your life total become" the number of counters, or not', () => {
    const urn = readCard('Test Urn', 'Artifact', '{0}', '~ enters with X charge counters on it, where X is your life total.\nLandfall — Whenever a land you control enters, you may have your life total become the number of charge counters on this artifact.');
    const run = (y: boolean): number => {
      const t = set(playedWhole({ hands: [[urn, meadow], []] }), 33);
      t.cast(0, 'Test Urn');
      set(t, 5);
      t.d.act(0, { t: 'playLand', obj: t.sc.id('Test Meadow'), face: 'front' });
      t.settle(yes(y));
      return t.life(0);
    };
    expect([run(true), run(false)]).toEqual([33, 5]);
  });
  it('the total toughness of creatures you control', () => {
    const t = playedWhole({ hands: [[readCard('Test Changer', 'Creature — Elk', '{0}', 'When ~ enters, you may have your life total become the total toughness of creatures you control.', '1/3')], []], battlefield: [[readCard('Test Wall', 'Creature — Wall', '{1}', '', '0/6')], [readCard('Test Foe', 'Creature — Wall', '{1}', '', '0/9')]] });
    t.cast(0, 'Test Changer', yes(true));
    expect(t.life(0)).toBe(9);
  });
});

describe('what a land entering makes of things', () => {
  const play = (t: PlayTable, choose: Chooser): PlayTable => { t.d.act(0, { t: 'playLand', obj: t.sc.id('Test Meadow'), face: 'front' }); t.settle(choose); return t; };
  it('base power and toughness become 4/2 until end of turn, if you want', () => {
    const scout = readCard('Test Scout', 'Creature — Elf', '{1}', "Landfall — Whenever a land you control enters, you may have this creature's base power and toughness become 4/2 until end of turn.", '1/3');
    const run = (y: boolean): (number | null)[] => size(play(playedWhole({ hands: [[meadow], []], battlefield: [[scout], []] }), yes(y)), 'Test Scout');
    expect([run(true), run(false)]).toEqual([[4, 2], [1, 3]]);
  });
  it('with no end said they stay', () => {
    const nine = readCard('Test Nine', 'Creature — Robot', '{1}', "{0}: Test Nine's base power and toughness become 7/9.", '1/1');
    const t = playedWhole({ battlefield: [[nine], []] });
    t.activate(0, 'Test Nine', 0);
    expect(size(t, 'Test Nine')).toEqual([7, 9]);
  });
  it('a land becomes a creature and stays a land', () => {
    const spirit = readCard('Test Spirit', 'Creature — Elemental', '{1}', "Landfall — Whenever a land you control enters, you may have target land you control become a 3/3 Elemental creature with haste until end of turn. It's still a land.", '2/2');
    const t = play(playedWhole({ hands: [[meadow], []], battlefield: [[spirit], []] }), yes(true));
    const d = chars(t.sc.state, t.sc.lib, t.sc.id('Test Meadow'));
    expect([d.types.slice().sort(), d.subtypes, d.power, d.keywords.includes('haste')]).toEqual([['creature', 'land'], ['Elemental'], 3, true]);
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Spirit')).power).toBe(2);
  });
});

it("a token that's all colors, with or without more said of it", () => {
  const make = readCard('Test Make', 'Sorcery', '{0}', "Create a 2/2 Elemental creature token that's all colors. Create two 3/3 Kavu creature tokens with trample that are all colors.");
  const t = playedWhole({ hands: [[make], []] });
  t.cast(0, 'Test Make');
  const made = t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id));
  expect(made.map((d) => [d.colors.length, d.power, d.keywords.includes('trample')])).toEqual([[5, 2, false], [5, 3, true], [5, 3, true]]);
});

it.each([
  "{0}: ~'s base power and toughness become 4/1 or 1/4 until end of turn.", "Each player's life total becomes the life total of target player.", "Create a token that's all colors.",
])('left by hand: %s', (text) => expect(readings(written('Test Odd', 'Creature — Elk', '{1}', text, { pt: '1/1' }))).not.toContain('understood'));
