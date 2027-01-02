// What is done to a chosen player until their own next turn (CR 611.2a, 702.16j, 119.7-8, 702.26).
import { describe, expect, it } from 'vitest';
import { advance } from './testing/advance.js';
import { aimAt, playTable, readCard, type PlayTable } from './testing/play.js';
import { basic, creature, type CardSpec } from './testing/scenario.js';

const ox = (name: string): CardSpec => creature('Test ' + name, '{1}', 2, 2);
const lands = (n = 12): CardSpec[] => Array.from({ length: n }, () => basic('Plains'));
const spell = (name: string, text: string): CardSpec => readCard('Test ' + name, 'Instant', '{0}', text);
const words = "Choose target opponent. Until that player's next turn, they gain protection from everything and their life total can't change. All nonland permanents they control phase out. (While they're phased out, they're treated as though they don't exist.)\nExile Test Hush.";
const drain = (n: string): CardSpec => spell('Drain ' + n, 'Each player loses 5 life.');
const zap = spell('Zap', 'Test Zap deals 3 damage to any target.');
const legalPlayers = (t: PlayTable, seat: number): number[] => {
  let out: number[] = [];
  t.cast(seat, 'Test Zap', (p) => {
    if (p.body.k !== 'targets') return undefined;
    out = (p.body.legal[0] ?? []).flatMap((x) => ('player' in x ? [x.player] : []));
    return { k: 'targets', chosen: [[{ player: seat }]] };
  });
  return out;
};
const hushed = (active = 0): PlayTable => {
  const t = playTable({
    players: 3, turn: { active, priority: active, number: 10 }, libraries: [lands(), lands(), lands()],
    battlefield: [[ox('Mine')], [ox('Theirs'), basic('Plains')], [ox('Third')]],
    hands: [[spell('Hush', words), zap, drain('1'), drain('2'), drain('3')], [], []],
  });
  while (t.sc.state.turn.priority !== 0) t.d.pass(t.sc.state.turn.priority as number);
  t.cast(0, 'Test Hush', aimAt([1]));
  return t;
};
const lives = (t: PlayTable): number[] => t.sc.state.players.map((p) => p.life);
const upkeepOf = (seat: number, after: number) => (s: PlayTable['sc']['state']): boolean => s.turn.active === seat && s.turn.number > after && s.turn.step === 'upkeep' && s.turn.priority === seat && !s.pending;
const castIn = (t: PlayTable, name: string): void => { while (t.sc.state.turn.priority !== 0) t.d.pass(t.sc.state.turn.priority as number); t.cast(0, name); };

describe('"until that player\'s next turn, they gain protection from everything and their life total can\'t change"', () => {
  it('only the chosen player, whose nonland permanents are gone; the spell is exiled', () => {
    const t = hushed();
    expect([t.sc.find('Test Theirs').zone, t.sc.find('Test Mine').zone, t.sc.find('Test Third').zone, t.sc.find('Test Hush').zone]).toStrictEqual(['phased', 'battlefield', 'battlefield', 'exile']);
    expect(t.sc.all('Plains', { zone: 'battlefield' })).toHaveLength(1);
    expect(legalPlayers(t, 0)).toStrictEqual([0, 2]);
    castIn(t, 'Test Drain 1');
    expect(lives(t)).toStrictEqual([32, 40, 35]);
  });
  it('over as their next turn begins, not as yours does', () => {
    const t = hushed();
    advance(t, upkeepOf(1, 10));
    expect(t.sc.find('Test Theirs').zone).toBe('battlefield');
    castIn(t, 'Test Drain 1');
    expect(lives(t)).toStrictEqual([35, 35, 35]);
  });
  it('cast in their own turn it lasts through yours to the next of theirs', () => {
    const t = hushed(1);
    advance(t, upkeepOf(0, 10));
    castIn(t, 'Test Drain 1');
    expect(lives(t)).toStrictEqual([35, 40, 35]);
    expect(t.sc.find('Test Theirs').zone).toBe('phased');
    advance(t, upkeepOf(1, 10));
    castIn(t, 'Test Drain 2');
    expect(lives(t)).toStrictEqual([30, 35, 30]);
    expect(t.sc.find('Test Theirs').zone).toBe('battlefield');
  });
  it('the same said in other orders, of you and of a target', () => {
    const one = (text: string, seat: number): void => {
      const t = playTable({ players: 3, libraries: [lands(), lands(), lands()], hands: [[spell('Veil', text), zap, drain('1')], [], []] });
      t.cast(0, 'Test Veil', aimAt([seat]));
      expect(legalPlayers(t, 0), text).toStrictEqual([0, 1, 2].filter((s) => s !== seat));
    };
    one('Target opponent gains protection from everything until their next turn.', 1);
    one('Target player gains protection from everything until their next turn.', 2);
    const t = playTable({ libraries: [lands(), lands()], hands: [[spell('Veil', 'You gain protection from everything until your next turn.'), drain('1')], [zap]] });
    t.cast(0, 'Test Veil');
    t.d.pass(0);
    expect(legalPlayers(t, 1)).toStrictEqual([1]);
    const l = playTable({ libraries: [lands(), lands()], hands: [[spell('Veil', "Until your next turn, your life total can't change."), drain('1')], []] });
    l.cast(0, 'Test Veil');
    l.cast(0, 'Test Drain 1');
    expect(lives(l)).toStrictEqual([40, 35]);
  });
  it('"all nonland permanents target opponent controls phase out"', () => {
    const t = playTable({ players: 3, libraries: [lands(), lands(), lands()], battlefield: [[ox('Mine')], [ox('Theirs')], [ox('Third')]], hands: [[spell('Fade', 'All nonland permanents target opponent controls phase out.')], [], []] });
    t.cast(0, 'Test Fade', aimAt([2]));
    expect(['Test Mine', 'Test Theirs', 'Test Third'].map((n) => t.sc.find(n).zone)).toStrictEqual(['battlefield', 'battlefield', 'phased']);
  });
});
