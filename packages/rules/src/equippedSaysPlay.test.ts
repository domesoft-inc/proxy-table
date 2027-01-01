// What an Equipment says with the creature it is on: a cost less by that creature's power (CR 601.2f), twice the combat
// damage dealt to it (CR 614.1a), the life its controller gained (CR 603.2), and the ability it gives that sacrifices the
// Equipment while the creature deals the damage (CR 201.5a).
import { describe, expect, it } from 'vitest';
import type { PlayTable } from './testing/play.js';
import { aimAt, both, fight, playedWhole, readCard, readings, say, written } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { chars } from './characteristics.js';

const gear = (name: string, text: string): CardSpec => readCard(name, 'Artifact — Equipment', '{1}', text + '\nEquip {1}');
const elk = (name = 'Test Elk', pt = '3/3'): CardSpec => readCard(name, 'Creature — Elk', '{1}', '', pt);
const wear = (t: PlayTable, what: string, who: string): void => { t.sc.find(what).attachedTo = { obj: t.sc.id(who) }; };
const on = (t: PlayTable, name: string): boolean => t.sc.state.zones.battlefield.some((id) => t.names([id])[0] === name);

it('spells cost less by the power of the creature it is on, and no less on none', () => {
  const spent = (worn: boolean): number => {
    const t = playedWhole({ hands: [[readCard('Test Bolt', 'Sorcery', '{5}{R}', 'You gain 1 life.')], []], battlefield: [[gear('Test Blade', "Instant and sorcery spells you cast cost {X} less to cast, where X is equipped creature's power."), elk()], []], pools: ['R'.repeat(8), ''] });
    if (worn) wear(t, 'Test Blade', 'Test Elk');
    t.cast(0, 'Test Bolt');
    return 8 - t.sc.state.players[0]!.pool.length;
  };
  expect([spent(true), spent(false)]).toEqual([3, 6]);
});

it('twice the combat damage, both ways', () => {
  const flail = gear('Test Flail', 'If equipped creature would deal combat damage, it deals double that damage instead.\nIf another creature would deal combat damage to equipped creature, it deals double that damage to equipped creature instead.');
  const t = playedWhole({ battlefield: [[flail, elk('Test Elk', '2/9')], [elk('Test Ox', '3/9')]] });
  wear(t, 'Test Flail', 'Test Elk');
  fight(t, [['Test Elk', 1]], [['Test Ox', 'Test Elk']]);
  expect([t.sc.find('Test Elk').damage, t.sc.find('Test Ox').damage]).toEqual([6, 4]);
});

it('the amount of life gained, in the ability it gives', () => {
  const pan = gear('Test Pan', 'Equipped creature has "Whenever you gain life, this creature gets +X/+X until end of turn, where X is the amount of life you gained."');
  const t = playedWhole({ hands: [[readCard('Test Gain', 'Instant', '{0}', 'You gain 4 life.')], []], battlefield: [[pan, elk()], []] });
  wear(t, 'Test Pan', 'Test Elk');
  t.cast(0, 'Test Gain');
  expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Elk')).power).toBe(7);
});

describe('"whenever this creature attacks, you may sacrifice" the Equipment', () => {
  const torch = (): CardSpec => gear('Test Torch', 'Equipped creature gets +1/+0 and has "Whenever this creature attacks, you may sacrifice Test Torch. When you do, this creature deals 2 damage to any target."');
  const run = (yes: boolean, whose: 0 | 1 = 0): PlayTable => {
    const t = playedWhole({ battlefield: [whose === 0 ? [torch(), elk()] : [elk()], [elk('Test Ox'), ...(whose === 1 ? [torch()] : [])]] });
    wear(t, 'Test Torch', 'Test Elk');
    fight(t, [['Test Elk', 1]], [], both(say(yes), aimAt(['Test Ox'])));
    return t;
  };
  it('the Equipment goes, the creature stays and deals the damage', () => {
    const t = run(true);
    expect([on(t, 'Test Torch'), on(t, 'Test Elk'), t.sc.find('Test Ox').damage, t.life(1)]).toEqual([false, true, 2, 37]);
  });
  it('a no keeps it', () => {
    const t = run(false);
    expect([on(t, 'Test Torch'), t.sc.find('Test Ox').damage, t.life(1)]).toEqual([true, 0, 36]);
  });
  it("another player's Equipment cannot be sacrificed (CR 701.21a)", () => {
    const t = run(true, 1);
    expect([on(t, 'Test Torch'), t.sc.find('Test Ox').damage]).toEqual([true, 0]);
  });
});

it.each(['Equipped creature has "Whenever this creature attacks, you may sacrifice Test Odd. When you do, Test Odd deals 2 damage to any target."', 'Equipped creature has "Whenever this creature attacks, draw a card, where X is the amount of life you gained."', 'You gain X life, where X is the amount of life you lost.'])('left by hand: %s', (text) => {
  expect(readings(written('Test Odd', 'Artifact — Equipment', '{1}', text))).not.toContain('understood');
});
