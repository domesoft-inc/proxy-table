// Damage that is changed, prevented or sent elsewhere, and what a permanent enters with on a condition
// (text/grammar/damageInstead.ts, replacementWhen.ts): read and played with invented cards
// (CR 614.1a, 614.1c, 614.9, 615.1, 615.5, 702.98a).
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects.js';
import { compileText } from './text/compile.js';
import { aimAt, countersOf, countNamed, fight, playTable, readCard, say, type PlayTable } from './testing/play.js';
import { chars } from './characteristics.js';
import type { CardSpec } from './testing/scenario.js';

const auto = (text: string): boolean => compileText(text, {}).every((a) => a.conf === 'understood' && isAutomatic(a));
const bolt = readCard('Test Bolt', 'Instant', '{R}', 'Test Bolt deals 3 damage to any target.');
const again = (c: CardSpec, name: string): CardSpec => ({ ...c, card: { ...c.card, name } });
const bear = readCard('Test Bear', 'Creature — Bear', '{1}{G}', '', '2/2');
const ox = readCard('Test Ox', 'Creature — Ox', '{1}{G}', '', '1/5');
const marked = (t: PlayTable, name: string): number => t.sc.find(name).damage;

describe('reading', () => {
  it.each([
    'If a source you control would deal damage to a permanent or player, it deals triple that damage instead.',
    'If a red or artifact source you control would deal damage to an opponent or a permanent an opponent controls, it deals that much damage plus 1 instead.',
    'If a source would deal damage to another Dinosaur you control, prevent all but 1 of that damage.',
    'Prevent all noncombat damage that would be dealt to you and other permanents you control.',
    'During your turn, prevent all damage that would be dealt to ~.',
    'If damage would be dealt to ~ while it has a +1/+1 counter on it, prevent that damage and remove that many +1/+1 counters from it.',
    'All damage that would be dealt to you and other permanents you control is dealt to ~ instead.',
    'If an opponent was dealt damage this turn, ~ enters with two +1/+1 counters on it.',
    '~ enters with a divinity counter on it if you cast it from your hand.',
    "You may have ~ enter with a +1/+1 counter on it. It can't block as long as it has a +1/+1 counter on it.",
  ])('is read: %s', (text) => expect(auto(text)).toBe(true));
  it.each([
    'If a purple source you control would deal damage to a permanent or player, it deals triple that damage instead.',
    'If a source would deal damage to ~, prevent that damage and remove a -1/-1 counter from target creature.',
    // Two kinds of counter: which one goes is not what this says.
    'If damage would be dealt to ~ while it has a +1/+1 counter on it, prevent that damage and remove a charge counter from it.',
    'If damage would be dealt to you, prevent that damage and remove a +1/+1 counter from it.',
    'All damage that would be dealt to you and other players is dealt to ~ instead.',
    // Asked before it is there: what it is itself nobody can tell then.
    '~ enters with a +1/+1 counter on it if ~ is tapped.',
    'You may have ~ enter with a +1/+1 counter on it. It sings as long as it has a +1/+1 counter on it.',
    'Each creature you control enters with a +1/+1 counter on it if you sang it from your hand.',
  ])('is left by hand: %s', (text) => expect(auto(text)).toBe(false));
});

describe('changes', () => {
  it('triples, adds the power it has now, takes one off, halves', () => {
    const hit = (text: string, pt = '4/4'): number => {
      const t = playTable({ battlefield: [[readCard('Test Engine', 'Creature — Golem', '{3}', text, pt)], []], hands: [[bolt], []] });
      t.cast(0, 'Test Bolt', aimAt([1]));
      return 40 - t.life(1);
    };
    expect(hit('If a source you control would deal damage to a permanent or player, it deals triple that damage instead.')).toBe(9);
    expect(hit("If a source you control would deal noncombat damage to an opponent or a permanent an opponent controls, instead it deals that much damage plus X, where X is Test Engine's power.")).toBe(7);
    expect(hit('If a source would deal damage to a permanent or player, it deals half that damage, rounded down, to that permanent or player instead.')).toBe(1);
    expect(hit('If a source would deal damage to a player, it deals that much damage minus 1 instead.')).toBe(2);
    expect(hit('If a green or artifact source you control would deal damage to a player, it deals double that damage instead.')).toBe(3);
    expect(hit('If a red or artifact source you control would deal damage to a player, it deals double that damage instead.')).toBe(6);
  });
});

describe('prevention', () => {
  it('all but 1, for you and a described permanent, not for others', () => {
    const guard = readCard('Test Guard', 'Creature — Human', '{W}', 'If a source would deal damage to you or an Ox you control, prevent all but 1 of that damage.', '1/4');
    const t = playTable({ battlefield: [[guard, ox], []], hands: [[], [bolt, again(bolt, 'Test Bolt B'), again(bolt, 'Test Bolt C')]], turn: { active: 1 } });
    t.cast(1, 'Test Bolt', aimAt([0]));
    t.cast(1, 'Test Bolt B', aimAt(['Test Ox']));
    t.cast(1, 'Test Bolt C', aimAt(['Test Guard']));
    expect([t.life(0), marked(t, 'Test Ox'), marked(t, 'Test Guard')]).toStrictEqual([39, 1, 3]);
  });
  it('one counter goes however many creatures deal it damage at once; none left, it is dealt', () => {
    const ghost = readCard('Test Ghost', 'Creature — Spirit', '{W}', 'Test Ghost enters with a +1/+1 counter on it.\nIf damage would be dealt to Test Ghost, prevent that damage. Remove a +1/+1 counter from Test Ghost.', '0/3');
    const t = playTable({ hands: [[ghost, bolt], []], battlefield: [[], [bear, again(bear, 'Test Cub')]] });
    t.cast(0, 'Test Ghost');
    const id = t.sc.id('Test Ghost');
    (t.sc.state.objects[id] as { counters: Record<string, number> }).counters['+1/+1'] = 3;
    (t.sc.state.objects[id] as { status: { summoningSick?: boolean } }).status.summoningSick = false;
    t.sc.state.turn.active = 0;
    t.cast(0, 'Test Bolt', aimAt(['Test Ghost']));
    expect([countersOf(t, 'Test Ghost'), marked(t, 'Test Ghost')]).toStrictEqual([2, 0]);
  });
  it('two attackers at once take one counter from the blocker that both hit', () => {
    const ghost = readCard('Test Ghost', 'Creature — Spirit', '{W}', 'If damage would be dealt to Test Ghost while it has a +1/+1 counter on it, prevent that damage and remove a +1/+1 counter from it.', '3/3');
    const t = playTable({ battlefield: [[{ spec: ghost, counters: { '+1/+1': 2 } }], [bear, again(bear, 'Test Cub')]] });
    fight(t, [['Test Ghost', 1]], [['Test Bear', 'Test Ghost'], ['Test Cub', 'Test Ghost']]);
    expect([countersOf(t, 'Test Ghost'), marked(t, 'Test Ghost')]).toStrictEqual([1, 0]);
  });
  it('gives life for what it prevented, of the damage it speaks of', () => {
    const angel = readCard('Test Angel', 'Creature — Angel', '{W}', 'If noncombat damage would be dealt to you, prevent that damage. You gain life equal to the damage prevented this way.', '1/1');
    const t = playTable({ battlefield: [[angel], []], hands: [[], [bolt]], turn: { active: 1 } });
    t.cast(1, 'Test Bolt', aimAt([0]));
    expect(t.life(0)).toBe(43);
  });
  it('damage goes to the permanent itself while it is there', () => {
    const wall = readCard('Test Wall', 'Creature — Wall', '{W}', 'All damage that would be dealt to you and other permanents you control is dealt to Test Wall instead.', '0/5');
    const t = playTable({ battlefield: [[wall, bear], []], hands: [[], [bolt, again(bolt, 'Test Bolt B'), again(bolt, 'Test Bolt C')]], turn: { active: 1 } });
    t.cast(1, 'Test Bolt', aimAt(['Test Bear']));
    expect([marked(t, 'Test Wall'), marked(t, 'Test Bear')]).toStrictEqual([3, 0]);
    t.cast(1, 'Test Bolt B', aimAt([0]));
    expect([t.life(0), countNamed(t, 'Test Wall')]).toStrictEqual([40, 0]);
    t.cast(1, 'Test Bolt C', aimAt([0]));
    expect(t.life(0)).toBe(37);
  });
});

describe('what it enters with', () => {
  it('counters only after an opponent was dealt damage', () => {
    const wurm = readCard('Test Wurm', 'Creature — Wurm', '{G}', 'If an opponent was dealt damage this turn, Test Wurm enters with two +1/+1 counters on it.', '1/1');
    const t = playTable({ hands: [[wurm, again(wurm, 'Test Wurm B'), bolt, again(bolt, 'Test Bolt B')], []] });
    t.cast(0, 'Test Bolt', aimAt([0]));
    t.cast(0, 'Test Wurm');
    expect(countersOf(t, 'Test Wurm')).toBe(0);
    t.cast(0, 'Test Bolt B', aimAt([1]));
    t.cast(0, 'Test Wurm B');
    expect(countersOf(t, 'Test Wurm B')).toBe(2);
  });
  it('a counter when cast from hand, none when put there', () => {
    const myth = readCard('Test Myth', 'Creature — Spirit', '{B}', 'Test Myth enters with a divinity counter on it if you cast it from your hand.', '2/2');
    const rise = readCard('Test Rise', 'Sorcery', '{B}', 'Return target creature card from your graveyard to the battlefield.');
    const t = playTable({ hands: [[myth, rise], []], graveyards: [[again(myth, 'Test Tale')], []] });
    t.cast(0, 'Test Myth');
    t.cast(0, 'Test Rise', aimAt(['Test Tale']));
    expect([countersOf(t, 'Test Myth', 'divinity'), countersOf(t, 'Test Tale', 'divinity')]).toStrictEqual([1, 0]);
  });
  it('a copy only when the condition holds', () => {
    const raider = readCard('Test Raider', 'Creature — Shapeshifter', '{U}', 'If an opponent was dealt damage this turn, you may have Test Raider enter as a copy of any creature on the battlefield.', '1/1');
    for (const first of [false, true]) {
      const t = playTable({ hands: [[raider, bolt], []], battlefield: [[], [ox]] });
      if (first) t.cast(0, 'Test Bolt', aimAt([1]));
      t.cast(0, 'Test Raider', say(true));
      const mine = t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id)).filter((d) => d.controller === 0).map((d) => d.name);
      expect(mine).toStrictEqual([first ? 'Test Ox' : 'Test Raider']);
    }
  });
  it.each([[true, 1], [false, 0]])('unleashed or not: %s', (yes, n) => {
    const imp = readCard('Test Imp', 'Creature — Imp', '{R}', "You may have Test Imp enter with a +1/+1 counter on it. It can't block as long as it has a +1/+1 counter on it.", '2/2');
    const t = playTable({ hands: [[imp], []] });
    t.cast(0, 'Test Imp', say(yes));
    expect(countersOf(t, 'Test Imp')).toBe(n);
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Imp')).power).toBe(2 + n);
  });
});
