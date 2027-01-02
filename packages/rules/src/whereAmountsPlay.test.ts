// Amounts a trigger works out from the board, from what the event was about or from two hands (CR 107.1b, 122.1, 205.2a, 608.2h):
// each is played, with something beside it that must not be counted.
import { describe, expect, it } from 'vitest';
import type { PlayTable } from './testing/play.js';
import { aimAt, countNamed, fight, playedWhole, readings, say, written } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { basic, creature } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';

const wood = (tag: string): CardSpec[] => Array.from({ length: 12 }, (_x, i) => basic('Forest', tag + i));
const host = (text: string, pt?: string): CardSpec => written('Test Host', pt ? 'Creature \u{2014} Ox' : 'Enchantment', '{1}', text, pt ? { pt } : {});
const two = (name: string, colors: string): CardSpec => written(name, 'Creature \u{2014} Elf', colors, '', { pt: '1/1' });
const libraries = [wood('A'), wood('B')];
/** On to the end step of this turn, and through what triggers there. */
function toEnd(t: PlayTable, choose = say(true)): PlayTable {
  for (let i = 0; i < 40 && t.sc.state.turn.step !== 'end'; i++) { t.settle(choose); t.d.pass(t.sc.state.turn.priority!); }
  t.settle(choose);
  return t;
}
const late = (active: number): { active: number; step: 'main2'; priority: number } => ({ active, step: 'main2', priority: active });

describe('read and said', () => {
  it.each<[CardSpec, RegExp]>([
    [host('At the beginning of your upkeep, you gain X life, where X is the number of card types among other nonland permanents you control.'), /card types? among other nonland permanents you control/],
    [host('At the beginning of your upkeep, you gain X life, where X is the number of different kinds of counters among permanents you control.'), /number of different kinds of counters among permanents you control/],
    [host('At the beginning of your upkeep, you gain X life, where X is the number of your opponents with four or more cards in hand.'), /opponents? who (has|have) 4 or more cards in hand/],
    [host('Whenever you attack, you gain X life, where X is the number of players being attacked.'), /player being attacked|players being attacked/],
    // Said of each player in turn, so not of "that player" (a step of your own turn names nobody).
    [host('At the beginning of your end step, if a player lost 4 or more life this turn, you gain 1 life.'), /if a player lost 4 or more life this turn/],
  ])('%#', (card, want) => { expect(readings(card)).toEqual(['understood']); expect(explainAbility(card.extra[0]!)).toMatch(want); });
});

const X = (what: string): CardSpec => host('At the beginning of your end step, you gain X life, where X is ' + what + '.');
describe('counted at the end step', () => {
  it.each<[string, CardSpec[], CardSpec[], CardSpec[][], number]>([
    ['card types, the land, the source and theirs left out', [X('the number of card types among other nonland permanents you control'), basic('Forest', 'F'), written('Test Golem', 'Artifact Creature \u{2014} Golem', '{1}', '', { pt: '1/1' }), creature('Test Elk', '{G}', 2, 2)], [written('Test Shrine', 'Enchantment', '{1}', '')], [[], []], 2],
    ['color pairs: the same pair once, one and three colors not at all', [X('the number of different color pairs among permanents you control that are exactly two colors'), two('Test A', '{W}{U}'), two('Test B', '{U}{W}'), two('Test C', '{B}{G}'), two('Test D', '{R}'), two('Test E', '{W}{U}{B}')], [two('Test F', '{R}{G}')], [[], []], 2],
    ['opponents with so many cards', [X('the number of your opponents with four or more cards in hand')], [], [[], wood('H').slice(0, 4)], 1],
    ['and with fewer', [X('the number of your opponents with four or more cards in hand')], [], [wood('I').slice(0, 5), wood('H').slice(0, 3)], 0],
  ])('%s', (_n, mine, theirs, hands, gain) => { const t = playedWhole({ battlefield: [mine, theirs], hands, libraries, turn: late(0) }); const life = t.life(0); toEnd(t); expect(t.life(0) - life).toBe(gain); });
});

it('kinds of counters: each kind once among all of them, loyalty and +1/+1 alike', () => {
  const t = playedWhole({ battlefield: [[host('Whenever ~ attacks, you gain X life, where X is the number of different kinds of counters among permanents you control.', '1/1'), creature('Test Elk', '{G}', 2, 2), creature('Test Ram', '{G}', 2, 2)], [creature('Test Yak', '{G}', 2, 2)]], libraries });
  t.sc.find('Test Elk').counters = { '+1/+1': 2, shield: 1 }; t.sc.find('Test Ram').counters = { '+1/+1': 1 }; t.sc.find('Test Yak').counters = { stun: 1 };
  const life = t.life(0);
  fight(t, [['Test Host', 1]]);
  expect(t.life(0) - life).toBe(2);
});

it('two hands compared: the difference, and nothing when it is the other way', () => {
  for (const [mine, theirs, lost] of [[1, 4, 3], [4, 1, 0]] as const) {
    const t = playedWhole({ battlefield: [[host("At the beginning of each opponent's end step, that player loses X life, where X is the number of cards in that player's hand minus the number of cards in your hand.")], []], hands: [wood('H').slice(0, mine), wood('I').slice(0, theirs)], libraries, turn: late(1) });
    const life = t.life(1);
    toEnd(t);
    expect(life - t.life(1)).toBe(lost);
  }
});
it("against a target: that player's hand is the target's", () => {
  const t = playedWhole({ players: 3, battlefield: [[host("At the beginning of your end step, ~ deals X damage to target opponent, where X is the number of cards in your hand minus the number of cards in that player's hand.")], [], []], hands: [wood('H').slice(0, 5), wood('I').slice(0, 1), wood('J').slice(0, 3)], libraries: [wood('A'), wood('B'), wood('C')], turn: late(0) });
  const before = [t.life(1), t.life(2)];
  toEnd(t, aimAt([2]));
  expect([before[0]! - t.life(1), before[1]! - t.life(2)]).toEqual([0, 2]);
});
it('counters a creature died with', () => {
  const t = playedWhole({ battlefield: [[host('Whenever a nontoken creature you control dies, if it had counters on it, create X tapped 2/1 white and black Inkling creature tokens with flying, where X is the number of counters it had on it.'), creature('Test Elk', '{G}', 2, 2), creature('Test Ram', '{G}', 2, 2)], []], hands: [[written('Test Doom', 'Instant', '{0}', 'Destroy target creature.'), written('Test Fall', 'Instant', '{0}', 'Destroy target creature.')], []], libraries });
  t.sc.find('Test Elk').counters = { '+1/+1': 2, trample: 1 };
  t.cast(0, 'Test Fall', aimAt(['Test Ram'])); expect(countNamed(t, 'Inkling')).toBe(0);
  t.cast(0, 'Test Doom', aimAt(['Test Elk'])); expect(countNamed(t, 'Inkling')).toBe(3);
});
it("a countered spell's mana value, for the one who cast it", () => {
  const t = playedWhole({ battlefield: [[], [host("Whenever a player casts a noncreature spell, counter that spell. That player creates X 1/1 white and blue Bird creature tokens with flying, where X is the spell's mana value.")]], hands: [[written('Test Hymn', 'Sorcery', '{2}{W}', 'You gain 5 life.')], []], libraries });
  const life = t.life(0);
  t.cast(0, 'Test Hymn');
  const birds = t.sc.state.zones.battlefield.map((id) => t.sc.state.objects[id]!).filter((o) => o.kind === 'token');
  expect([t.life(0) - life, birds.length, birds.every((o) => o.controller === 0)]).toEqual([0, 3, true]);
});
it('what I own and another controls', () => {
  const t = playedWhole({ battlefield: [[host('At the beginning of your end step, you gain X life and draw X cards, where X is the number of permanents you own that your opponents control.'), creature('Test Elk', '{G}', 2, 2), creature('Test Ram', '{G}', 2, 2)], []], hands: [[written('Test Present', 'Sorcery', '{0}', 'Target opponent gains control of target creature you control.')], []], libraries });
  t.cast(0, 'Test Present', aimAt([1], ['Test Elk']));
  const life = t.life(0);
  toEnd(t);
  expect([t.life(0) - life, t.hand(0).length]).toEqual([1, 1]);
});
it('players being attacked, and half the power of what blocks', () => {
  const t = playedWhole({ players: 3, battlefield: [[host("Whenever you attack, you gain X life, where X is the number of players being attacked.\nWhenever ~ becomes blocked by a creature, that creature gets -X/-0 until end of turn, where X is half the creature's power, rounded down.", '3/9'), creature('Test Elk', '{G}', 2, 2), creature('Test Ram', '{G}', 2, 2)], [creature('Test Yak', '{G}', 5, 5)], []], libraries: [wood('A'), wood('B'), wood('C')] });
  const life = t.life(0);
  fight(t, [['Test Host', 1], ['Test Elk', 1], ['Test Ram', 2]], [['Test Yak', 'Test Host']]);
  expect([t.life(0) - life, t.sc.find('Test Host').damage]).toEqual([2, 3]);
});
