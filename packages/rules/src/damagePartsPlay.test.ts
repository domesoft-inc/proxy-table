// One sentence that deals several amounts, each to somebody of its own (CR 115.3, 120.1), and damage to
// the controller of what was named before, also after it has left (CR 608.2c, 608.2h).
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects/automatic.js';
import { explainAbility } from './text/explain.js';
import { both, playTable, readCard, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, placed } from './testing/scenario.js';

const rod = (text: string) => readCard('Test Rod', 'Artifact', '{2}', '{0}: ' + text);
const table = (text: string): PlayTable => playTable({ battlefield: [
  [placed(rod(text), {}), placed(creature('Test Own', '{1}', 5, 5), {})],
  [placed(creature('Test Ox', '{1}', 5, 5), {}), placed(creature('Test Yak', '{1}', 5, 5), {}), placed(basic('Forest'), {})]] });
/** Aims at these names or seats, one target of each phrase in turn. */
const at = (t: PlayTable, ...what: (string | number)[]): Chooser => (p) => (p.body.k !== 'targets' ? undefined
  : { k: 'targets', chosen: what.map((w) => [typeof w === 'number' ? { player: w } : { obj: t.sc.id(w) }]) });
const hurt = (t: PlayTable, name: string): number => t.sc.find(name).damage;

describe('each amount to its own', () => {
  it('a target and you', () => {
    const t = table('Test Rod deals 4 damage to any target and 2 damage to you.');
    const life = t.life(0);
    t.activate(0, 'Test Rod', 0, at(t, 'Test Ox'));
    expect([hurt(t, 'Test Ox'), t.life(0), t.life(1)]).toStrictEqual([4, life - 2, life]);
  });
  it.each(["its controller", "that creature's controller", "the creature's controller"])('a target and %s', (who) => {
    const t = table('Test Rod deals 3 damage to target creature and 2 damage to ' + who + '.');
    const life = t.life(1);
    t.activate(0, 'Test Rod', 0, at(t, 'Test Ox'));
    expect([hurt(t, 'Test Ox'), t.life(0), t.life(1)]).toStrictEqual([3, life, life - 2]);
  });
  it('three targets, all different', () => {
    const t = table('Test Rod deals 1 damage to any target, 2 damage to another target, and 3 damage to a third target.');
    const life = t.life(1);
    t.activate(0, 'Test Rod', 0, at(t, 'Test Ox', 1, 'Test Yak'));
    expect([hurt(t, 'Test Ox'), t.life(1), hurt(t, 'Test Yak')]).toStrictEqual([1, life - 2, 3]);
    const twice = table('Test Rod deals 1 damage to any target, 2 damage to another target, and 3 damage to a third target.');
    expect(() => twice.activate(0, 'Test Rod', 0, at(twice, 'Test Ox', 1, 'Test Ox'))).toThrow();
  });
  it('the others of the same controller', () => {
    const t = table('Test Rod deals 3 damage to target creature and 1 damage to each other creature with the same controller.');
    t.activate(0, 'Test Rod', 0, at(t, 'Test Ox'));
    expect([hurt(t, 'Test Ox'), hurt(t, 'Test Yak'), hurt(t, 'Test Own')]).toStrictEqual([3, 1, 0]);
  });
  it('one that taps to hurt itself too', () => {
    const imp = readCard('Test Imp', 'Creature — Imp', '{1}', '{T}: Test Imp deals 2 damage to any target and 1 damage to itself.', '3/3');
    const t = playTable({ battlefield: [[placed(imp, { sick: false })], [placed(creature('Test Ox', '{1}', 5, 5), {})]] });
    t.activate(0, 'Test Imp', 0, at(t, 'Test Ox'));
    expect([hurt(t, 'Test Ox'), hurt(t, 'Test Imp')]).toStrictEqual([2, 1]);
  });
  it('a trigger whose source is "it" deals both', () => {
    const imp = readCard('Test Imp', 'Creature — Imp', '{0}', 'When Test Imp enters, it deals 2 damage to target creature and 1 damage to you.', '3/3');
    const t = playTable({ hands: [[imp], []], battlefield: [[], [placed(creature('Test Ox', '{1}', 5, 5), {})]] });
    const life = t.life(0);
    t.cast(0, 'Test Imp', at(t, 'Test Ox'));
    t.settle(at(t, 'Test Ox'));
    expect([hurt(t, 'Test Ox'), t.life(0)]).toStrictEqual([2, life - 1]);
  });
});

describe('the controller of what was named', () => {
  it.each([
    ["Destroy target land. Test Rod deals 3 damage to that land's controller.", 'Forest'],
    ["Destroy target land. Test Rod deals 3 damage to the land's controller.", 'Forest'],
    ["Exile target permanent. Test Rod deals 3 damage to that permanent's controller.", 'Test Ox'],
  ])('%s', (text, aim) => {
    const t = table(text);
    const life = t.life(1);
    t.activate(0, 'Test Rod', 0, at(t, aim));
    expect([t.sc.find(aim).zone === 'battlefield', t.life(0), t.life(1)]).toStrictEqual([false, life, life - 3]);
  });
  it('a spell that was countered', () => {
    const no = readCard('Test No', 'Instant', '{0}', "Counter target spell. Test No deals 2 damage to that spell's controller.");
    const t = playTable({ hands: [[creature('Test Elk', '{0}', 2, 2)], [no]] });
    const life = t.life(0);
    t.put(0, 'Test Elk');
    const spell = t.sc.state.zones.stack[0] as string;
    t.d.pass(0);
    t.cast(1, 'Test No', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: spell }]] } : undefined));
    expect([t.sc.find('Test Elk').zone, t.life(0), t.life(1)]).toStrictEqual(['graveyard', life - 2, life]);
  });
});

describe('what is not read, and what is said', () => {
  it.each([
    // The land is no creature; a creature that deals the damage is not "it" for the second amount; a player has no controller.
    "Destroy target land. ~ deals 2 damage to that creature's controller.",
    'Target creature you control deals 2 damage to target creature an opponent controls and 1 damage to its controller.',
    "~ deals 2 damage to each creature and 1 damage to its controller.",
    '~ deals 2 damage to any target and 1 damage to another frob.',
  ])('%s', (text) => {
    const read = written('Test Odd', 'Sorcery', '{1}{R}', text).extra;
    expect(read.length > 0 && read.every(isAutomatic)).toBe(false);
  });
  it.each([
    '~ deals 4 damage to any target and 2 damage to you.',
    '~ deals 1 damage to any target, 2 damage to another target, and 3 damage to a third target.',
    "~ deals 3 damage to target creature and 2 damage to that creature's controller.",
  ])('explained as it is read: %s', (text) => {
    const steps = (s: string) => written('Test Odd', 'Sorcery', '{1}{R}', s).extra.map((a) => ('effect' in a ? a.effect : a));
    const said = written('Test Odd', 'Sorcery', '{1}{R}', text).extra.map((a) => explainAbility(a)).join(' ');
    expect(said).not.toContain('undefined');
    expect(JSON.stringify(steps(said)).replace(/,"withNext":true/g, '')).toBe(JSON.stringify(steps(text)).replace(/,"withNext":true/g, ''));
  });
});

it('"that creature\'s controller" after damage to a creature is the damaged one\'s, not the source\'s', () => {
  const imp = readCard('Test Imp', 'Creature — Imp', '{1}', "{T}: Test Imp deals 1 damage to target creature.\nWhenever Test Imp deals damage to a creature, Test Imp deals 3 damage to that creature's controller and 1 damage to you.", '3/3');
  const t = playTable({ battlefield: [[placed(imp, { sick: false })], [placed(creature('Test Ox', '{1}', 5, 5), {})]] });
  const life = t.life(0);
  t.activate(0, 'Test Imp', 0, at(t, 'Test Ox'));
  expect([t.life(0), t.life(1)]).toStrictEqual([life - 1, life - 3]);
});
