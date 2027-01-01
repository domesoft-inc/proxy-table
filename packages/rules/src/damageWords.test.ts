// Damage that is prevented or changed only of some amount, from some sources, or while something is so (CR 614.1a, 614.9, 615.1).
import { describe, expect, it } from 'vitest';
import { compileText } from './text/compile.js';
import { explainAbility } from './text/explain.js';
import { placed } from './testing/scenario.js';
import { aimAt, countNamed, fight, playTable, readCard } from './testing/play.js';
import type { PlayTable } from './testing/play.js';

const said = (text: string): string[] => (readCard('Test Card', 'Creature — Beast', '{1}', text, '2/2').extra ?? []).map((a) => (a.conf === 'understood' ? explainAbility(a) : a.conf));
const being = (name: string, text = '', pt = '2/2', cost = '{1}', type = 'Creature — Beast') => readCard('Test ' + name, type, cost, text, pt);
const rule = (name: string, text: string) => readCard('Test ' + name, 'Enchantment', '{1}', text);
const bolt = (n: number) => readCard('Test Bolt', 'Instant', '{R}', `Test Bolt deals ${n} damage to any target.`);
const HALF = 'If a source would deal damage to you or a permanent you control, prevent half that damage, rounded up.';
const CAP = 'If a source would deal 4 or more damage to a permanent or player, that source deals 3 damage to that permanent or player instead.';

it.each([
  [HALF, HALF],
  [CAP, 'If a source would deal 4 or more damage to a permanent or player, it deals 3 damage to that permanent or player instead.'],
  ['If a source would deal 3 or less damage to ~, prevent that damage.', 'If a source would deal 3 or less damage to ~, prevent that damage.'],
  ['If a spell would deal damage to a permanent or player, prevent 1 damage that spell would deal to that permanent or player.', 'If a spell would deal damage to a permanent or player, prevent 1 of that damage.'],
  ["Prevent all damage that would be dealt to ~ by creatures it's blocking.", 'Prevent all damage that would be dealt to ~ by creatures blocked by ~.'],
  ['Prevent all combat damage that would be dealt to ~ by creatures blocking it.', 'Prevent all combat damage that would be dealt to ~ by creatures blocking ~.'],
  ['Prevent all damage that would be dealt by instant and sorcery spells.', 'Prevent all damage that would be dealt by instant or sorcery spells.'],
  ['Prevent all damage that would be dealt to ~ during your turn.', "Prevent all damage that would be dealt to ~ as long as it's your turn."],
  ['As long as ~ is untapped, all combat damage that would be dealt to you by unblocked creatures is dealt to ~ instead.', 'All combat damage that would be dealt to you by unblocked attacking creatures is dealt to ~ instead as long as ~ is untapped.'],
])('reads %s', (text, want) => expect(said(text)).toEqual([want]));

it.each([
  'If a source would deal damage to you, prevent half that damage.',
  'If a source would deal 4 or less damage to a permanent or player, that source deals 3 damage to that permanent or player instead.',
  'If a source would deal 2 or more damage to a permanent or player, that source deals 3 damage to that permanent or player instead.',
  'All damage that would be dealt to you by creatures of the chosen type is dealt to ~ instead.',
])('leaves %s', (text) => expect(compileText(text, { isSpell: false }).every((a) => a.conf === 'understood')).toBe(false));

const shot = (n: number, mine: Parameters<typeof playTable>[0], target: string | number = 1): PlayTable => {
  const t = playTable({ hands: [[bolt(n)], []], ...mine });
  t.cast(0, 'Test Bolt', aimAt([target]));
  return t;
};

describe('amounts', () => {
  it('half of it, rounded up, is prevented: of five, three', () => {
    const board = { battlefield: [[], [rule('Ward', HALF)]] };
    expect([5, 4, 1].map((n) => shot(n, board).life(1))).toEqual([38, 38, 40]);
    expect(shot(5, { battlefield: [[], [rule('Ward', HALF)]] }, 0).life(0)).toBe(35);
  });
  it('four or more becomes three, less stays as it is, and what doubles it first is asked first', () => {
    const board = { battlefield: [[rule('Measure', CAP)], []] };
    expect([3, 4, 9].map((n) => shot(n, board).life(1))).toEqual([37, 37, 37]);
    const twice = rule('Twice', 'If a source you control would deal damage to an opponent, it deals double that damage instead.');
    // Three is not four or more, so only the doubling applies first; then six is (CR 616.1f).
    expect(shot(3, { battlefield: [[rule('Measure', CAP), twice], []] }).life(1)).toBe(37);
    expect(shot(1, { battlefield: [[rule('Measure', CAP), twice], []] }).life(1)).toBe(38);
  });
  it('three or less does nothing to it, four does all four', () => {
    const giant = being('Giant', 'If a source would deal 3 or less damage to ~, prevent that damage.', '4/4');
    expect([3, 4].map((n) => countNamed(shot(n, { battlefield: [[], [giant]] }, 'Test Giant'), 'Test Giant'))).toEqual([1, 0]);
  });
  it('one of what a spell deals, and nothing of what a creature does', () => {
    const pony = being('Pony', 'If a spell would deal damage to a permanent or player, prevent 1 damage that spell would deal to that permanent or player.');
    const t = shot(3, { battlefield: [[being('Ox')], [pony]] });
    expect(t.life(1)).toBe(38);
    fight(t, [['Test Ox', 1]]);
    expect(t.life(1)).toBe(36);
  });
});

describe('sources', () => {
  it('spells deal none, creatures as ever', () => {
    const t = shot(3, { battlefield: [[being('Ox')], [rule('Calm', 'Prevent all damage that would be dealt by instant and sorcery spells.')]] });
    fight(t, [['Test Ox', 1]]);
    expect(t.life(1)).toBe(38);
  });
  it('what it blocks does it no harm, a spell does', () => {
    const wall = being('Mist', "Prevent all damage that would be dealt to ~ by creatures it's blocking.", '0/1');
    const t = playTable({ battlefield: [[being('Ox')], [wall]] });
    fight(t, [['Test Ox', 1]], [['Test Mist', 'Test Ox']]);
    expect([t.life(1), countNamed(t, 'Test Mist')]).toEqual([40, 1]);
    expect(countNamed(shot(1, { battlefield: [[], [wall]] }, 'Test Mist'), 'Test Mist')).toBe(0);
  });
  it('an untapped guard takes what unblocked creatures deal; a tapped one, or a spell, does not send it there', () => {
    const guard = being('Guard', 'As long as ~ is untapped, all combat damage that would be dealt to you by unblocked creatures is dealt to ~ instead.', '2/5');
    const after = (tapped: boolean): (number | undefined)[] => {
      const t = playTable({ hands: [[bolt(1)], []], battlefield: [[being('Ox')], [placed(guard, { tapped })]] });
      t.cast(0, 'Test Bolt', aimAt([1]));
      fight(t, [['Test Ox', 1]]);
      return [t.life(1), t.sc.find('Test Guard').damage];
    };
    expect([after(false), after(true)]).toEqual([[39, 2], [37, 0]]);
  });
});

it('a permanent of each color, one of them of three colors', () => {
  const spirit = rule('Spirit', 'As long as you control a permanent of each color, prevent all damage that would be dealt to you.');
  const five = [being('Trio', '', '1/1', '{W}{U}{B}'), being('Pair', '', '1/1', '{R}{G}')];
  expect([five, five.slice(1)].map((more) => shot(3, { battlefield: [[], [spirit, ...more]] }).life(1))).toEqual([40, 37]);
});
