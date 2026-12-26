// "At the beginning of your end step, if a creature or planeswalker an opponent controlled was dealt
// excess damage this turn, ..." (CR 120.10, 120.4a, 603.4): the turn's log remembers each permanent
// dealt more than lethal damage, or more than its loyalty, with who controlled it then. And
// "other Dragons you control have ward {2}" (CR 702.21).
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects.js';
import { explainAbility } from './text/explain.js';
import { aimAt, fight, playTable, written, type PlayTable } from './testing/play.js';
import { basic, placed, type CardSpec, type Placement } from './testing/scenario.js';

const primeval = () => written('Test Primeval', 'Legendary Creature — Dragon', '{2}{R}{G}{W}',
  'Flying, ward {2}\nOther Dragons you control have ward {2}.\nAt the beginning of your end step, if a creature or planeswalker an opponent controlled was dealt excess damage this turn, create a 4/4 red Dragon creature token with flying.', { pt: '5/5' });
const body = (name: string, pt: string, text = '') => written(name, 'Creature — Beast', '{2}', text, { pt });
const walker = () => placed(written('Test Walker', 'Legendary Planeswalker — Walker', '{3}', '[+1]: You gain 1 life.', { loyalty: '3' }), { counters: { loyalty: 3 } });
const bolt = (name: string, n: number) => written(name, 'Instant', '{R}', name + ' deals ' + n + ' damage to any target.');
const snuff = () => written('Test Snuff', 'Instant', '{B}', 'Destroy target creature.');
const deck = (n = 10): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Mountain', 'Spare Mountain ' + i));

/** Plays on to the cleanup of this turn and says how many Dragon tokens the end step made. */
function tokensAtEnd(t: PlayTable): number {
  const turn = t.sc.state.turn.number;
  t.d.run((s) => s.turn.number !== turn, 400);
  return Object.values(t.sc.state.objects).filter((o) => o.kind === 'token' && o.zone === 'battlefield').length;
}
const table = (mine: CardSpec[], theirs: Placement[], hand: CardSpec[]): PlayTable =>
  playTable({ hands: [hand, []], battlefield: [[primeval(), ...mine], theirs], libraries: [deck(), deck()] });

describe('"if a creature or planeswalker an opponent controlled was dealt excess damage this turn"', () => {
  it('reads whole and says so', () => {
    const a = primeval().extra[3]!;
    expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
    expect(explainAbility(a)).toBe('At the beginning of your end step, if a creature or planeswalker an opponent controlled was dealt excess damage this turn, create a 4/4 red Dragon creature token with flying.');
  });

  it('more than lethal damage makes the token, also when the creature is gone by the end step', () => {
    const t = table([], [body('Test Beast', '2/2')], [bolt('Test Bolt', 3)]);
    t.cast(0, 'Test Bolt', aimAt(['Test Beast']));
    expect(t.sc.find('Test Beast').zone).toBe('graveyard');
    expect(tokensAtEnd(t)).toBe(1);
  });

  it('exactly lethal damage is no excess', () => {
    const t = table([], [body('Test Beast', '3/3')], [bolt('Test Bolt', 3)]);
    t.cast(0, 'Test Bolt', aimAt(['Test Beast']));
    expect(tokensAtEnd(t)).toBe(0);
  });

  it('damage already dealt this turn counts: 2 and then 3 to a 4/4', () => {
    const t = table([], [body('Test Beast', '4/4')], [bolt('Test Spark', 2), bolt('Test Bolt', 3)]);
    t.cast(0, 'Test Spark', aimAt(['Test Beast']));
    expect(t.sc.state.turn.log?.excess ?? []).toStrictEqual([]);
    t.cast(0, 'Test Bolt', aimAt(['Test Beast']));
    expect(tokensAtEnd(t)).toBe(1);
  });

  it('from a source with deathtouch 1 is lethal, so 2 to a 4/4 is excess (CR 120.4a)', () => {
    const t = table([body('Test Asp', '2/2', 'Deathtouch')], [body('Test Beast', '4/4')], []);
    fight(t, [['Test Asp', 1]], [['Test Beast', 'Test Asp']]);
    // (The Asp itself took 4 on a toughness of 2: excess too, and its controller's own.)
    expect((t.sc.state.turn.log?.excess ?? []).map((x) => x.controller).sort()).toStrictEqual([0, 1]);
    expect(tokensAtEnd(t)).toBe(1);
  });

  it('two blockers with deathtouch deal 1 each to a 4/4 at once: together that is excess (CR 120.10, 702.2c)', () => {
    const t = playTable({ turn: { active: 1 }, hands: [[], []], battlefield: [[primeval(), body('Test Asp A', '1/1', 'Deathtouch'), body('Test Asp B', '1/1', 'Deathtouch')], [body('Test Beast', '4/4')]], libraries: [deck(), deck()] });
    fight(t, [['Test Beast', 0]], [['Test Asp A', 'Test Beast'], ['Test Asp B', 'Test Beast']]);
    expect((t.sc.state.turn.log?.excess ?? []).filter((x) => x.controller === 1)).toHaveLength(1);
  });

  it('one blocker with deathtouch dealing 1 to a 4/4 is exactly lethal: no excess', () => {
    const t = playTable({ turn: { active: 1 }, hands: [[], []], battlefield: [[primeval(), body('Test Asp A', '1/1', 'Deathtouch')], [body('Test Beast', '4/4')]], libraries: [deck(), deck()] });
    fight(t, [['Test Beast', 0]], [['Test Asp A', 'Test Beast']]);
    expect((t.sc.state.turn.log?.excess ?? []).filter((x) => x.controller === 1)).toHaveLength(0);
  });

  it('a planeswalker dealt more than its loyalty counts; exactly its loyalty does not', () => {
    const over = table([], [walker()], [bolt('Test Bolt', 4)]);
    over.cast(0, 'Test Bolt', aimAt(['Test Walker']));
    expect(tokensAtEnd(over)).toBe(1);
    const exact = table([], [walker()], [bolt('Test Bolt', 3)]);
    exact.cast(0, 'Test Bolt', aimAt(['Test Walker']));
    expect(exact.sc.find('Test Walker').zone).toBe('graveyard');
    expect(tokensAtEnd(exact)).toBe(0);
  });

  it('a battle dealt more than its defense counts; exactly its defense does not (CR 120.10)', () => {
    const watcher = () => written('Test Watcher', 'Creature — Dragon', '{2}', 'At the beginning of your end step, if a battle an opponent controlled was dealt excess damage this turn, create a 4/4 red Dragon creature token with flying.', { pt: '5/5' });
    expect(watcher().extra.map((a) => [a.conf, isAutomatic(a)])).toStrictEqual([['understood', true]]);
    const siege = () => placed(written('Test Siege', 'Battle — Siege', '{2}', ''), { counters: { defense: 5 } });
    const play = (n: number): PlayTable => {
      const t = playTable({ hands: [[bolt('Test Bolt', n)], []], battlefield: [[watcher()], [siege()]], libraries: [deck(), deck()] });
      t.cast(0, 'Test Bolt', aimAt(['Test Siege']));
      return t;
    };
    const over = play(6);
    expect((over.sc.state.turn.log?.excess ?? []).map((x) => x.types)).toStrictEqual([['battle']]);
    expect(tokensAtEnd(over)).toBe(1);
    expect(tokensAtEnd(play(5))).toBe(0);
  });

  it('a creature dealt excess damage again after it became an artifact too counts as an artifact', () => {
    const smith = () => written('Test Smith', 'Creature — Dragon', '{2}', 'At the beginning of your end step, if an artifact an opponent controlled was dealt excess damage this turn, create a 4/4 red Dragon creature token with flying.', { pt: '5/5' });
    const forge = () => written('Test Forge', 'Instant', '{U}', 'Target creature becomes an artifact in addition to its other types until end of turn.');
    expect([...smith().extra, ...forge().extra].map((a) => [a.conf, isAutomatic(a)])).toStrictEqual([['understood', true], ['understood', true]]);
    const play = (again: boolean): PlayTable => {
      const t = playTable({ hands: [[bolt('Test Spark', 3), forge(), bolt('Test Bolt', 3)], []], battlefield: [[smith()], [body('Test Rock', '2/2', 'Indestructible')]], libraries: [deck(), deck()] });
      t.cast(0, 'Test Spark', aimAt(['Test Rock']));
      t.cast(0, 'Test Forge', aimAt(['Test Rock']));
      if (again) t.cast(0, 'Test Bolt', aimAt(['Test Rock']));
      return t;
    };
    const twice = play(true);
    expect(twice.sc.state.turn.log?.excess).toHaveLength(1);
    expect(tokensAtEnd(twice)).toBe(1);
    // Only dealt excess damage before it was an artifact: no artifact was dealt any.
    expect(tokensAtEnd(play(false))).toBe(0);
  });

  it('excess damage to your own creature is nothing', () => {
    const t = table([body('Test Pet', '1/1')], [], [bolt('Test Bolt', 3)]);
    t.cast(0, 'Test Bolt', aimAt(['Test Pet']));
    expect(tokensAtEnd(t)).toBe(0);
  });
});

describe('"Flying, ward {2}" and "other Dragons you control have ward {2}"', () => {
  const whelp = () => written('Test Whelp', 'Creature — Dragon', '{1}{R}', 'Flying', { pt: '2/2' });

  it('a spell an opponent aims at another Dragon is countered when they do not pay', () => {
    const t = playTable({ pools: ['', 'B'], turn: { active: 1 }, hands: [[], [snuff()]], battlefield: [[primeval(), whelp(), body('Test Pet', '1/1')], []], libraries: [deck(), deck()] });
    t.cast(1, 'Test Snuff', aimAt(['Test Whelp']));
    expect(t.sc.find('Test Whelp').zone).toBe('battlefield');
    expect(t.sc.find('Test Snuff').zone).toBe('graveyard');
  });

  it('a creature that is no Dragon has no ward', () => {
    const t = playTable({ pools: ['', 'B'], turn: { active: 1 }, hands: [[], [snuff()]], battlefield: [[primeval(), whelp(), body('Test Pet', '1/1')], []], libraries: [deck(), deck()] });
    t.cast(1, 'Test Snuff', aimAt(['Test Pet']));
    expect(t.sc.find('Test Pet').zone).toBe('graveyard');
  });
});
