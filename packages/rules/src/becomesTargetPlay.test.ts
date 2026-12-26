// "Whenever a Dragon you control becomes the target of a spell or ability an opponent controls,
// destroy target nonland permanent that player controls" (CR 603.2, 115.1, 608.2b): "that player" is
// who controls what targets it, and the ability resolves before that spell or ability does.
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects.js';
import type { GameEvent } from './events.js';
import { explainAbility } from './text/explain.js';
import { playTable, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic } from './testing/scenario.js';

const reckoner = () => written('Test Reckoner', 'Creature — Dragon', '{3}{W}{W}', 'Flying\nWhenever a Dragon you control becomes the target of a spell or ability an opponent controls, destroy target nonland permanent that player controls.', { pt: '4/4' });
const whelp = () => written('Test Whelp', 'Creature — Dragon', '{1}{R}', 'Flying', { pt: '2/2' });
const bear = (name: string) => written(name, 'Creature — Bear', '{1}{G}', '', { pt: '2/2' });
const snuff = (name = 'Test Snuff') => written(name, 'Instant', '{B}', 'Destroy target creature.');
const pinger = () => written('Test Pinger', 'Creature — Wizard', '{1}{R}', '{T}: Test Pinger deals 1 damage to any target.', { pt: '1/1' });

/** The first targets prompt aims the spell or ability; the second is the Reckoner's. */
const aims = (first: string, second: string, offered: string[] = []): Chooser => {
  let n = 0;
  return (prompt, t) => {
    if (prompt.body.k !== 'targets') return undefined;
    n += 1;
    if (n === 2) offered.push(...t.names(prompt.body.legal[0]!.flatMap((x) => ('obj' in x ? [x.obj] : []))).sort());
    return { k: 'targets', chosen: [[{ obj: t.sc.id(n === 1 ? first : second) }]] };
  };
};
const moved = (t: PlayTable, events: readonly GameEvent[]): string[] => events.flatMap((e) => (e.e.k === 'zone' && e.e.from === 'battlefield' && e.e.new !== null ? t.names([e.e.new]) : []));
const table = (): PlayTable => playTable({
  players: 3, turn: { active: 1 },
  hands: [[snuff('My Snuff')], [snuff()], []],
  battlefield: [[reckoner(), whelp(), bear('My Bear')], [bear('Their Bear'), pinger(), basic('Swamp', 'Their Swamp')], [bear('Other Bear')]],
});

describe('"becomes the target of a spell or ability an opponent controls, destroy target nonland permanent that player controls"', () => {
  it('reads whole', () => {
    const a = reckoner().extra[1]!;
    expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
    expect(explainAbility(a)).toBe('Whenever a Dragon you control becomes the target of a spell or ability an opponent controls, destroy target nonland permanent that player controls.');
  });

  it("only that player's nonland permanents may be targeted, and it resolves before the spell", () => {
    const t = table();
    const offered: string[] = [];
    const events = t.cast(1, 'Test Snuff', aims('Test Whelp', 'Their Bear', offered));
    expect(t.asked.filter((p) => p.body.k === 'targets')[1]!.seat).toBe(0);
    expect(offered).toStrictEqual(['Test Pinger', 'Their Bear']);
    // The Bear went first; the spell then resolved all the same.
    expect(moved(t, events)).toStrictEqual(['Their Bear', 'Test Whelp']);
  });

  it('an ability an opponent controls triggers it too, and so does a spell aimed at the Reckoner itself', () => {
    const t = table();
    t.activate(1, 'Test Pinger', 0, aims('Test Whelp', 'Test Pinger'));
    expect(t.sc.find('Test Pinger').zone).toBe('graveyard');
    const events = t.cast(1, 'Test Snuff', aims('Test Reckoner', 'Their Bear'));
    expect(moved(t, events)).toStrictEqual(['Their Bear', 'Test Reckoner']);
  });

  it('your own spell, and a spell aimed at a creature that is no Dragon, do not trigger it', () => {
    const t = table();
    t.cast(1, 'Test Snuff', aims('My Bear', 'My Bear'));
    expect(t.asked.filter((p) => p.body.k === 'targets')).toHaveLength(1);
    expect(t.sc.find('Their Bear').zone).toBe('battlefield');
    t.d.pass(1);
    t.d.pass(2);
    const t2 = playTable({ hands: [[snuff('My Snuff')], []], battlefield: [[reckoner(), whelp()], [bear('Their Bear')]] });
    t2.cast(0, 'My Snuff', aims('Test Whelp', 'Their Bear'));
    expect(t2.sc.find('Their Bear').zone).toBe('battlefield');
    expect(t2.sc.find('Test Whelp').zone).toBe('graveyard');
  });
});
