// Things said of other players (CR 101.4, 111.2, 603.2, 701.68a): three things one opponent does, each opponent blights, a copy made by the
// creature's controller, what "they" are in an opponent's upkeep; and a card put from hand whose mana value is measured.
import { expect, it } from 'vitest';
import type { PlayTable } from './testing/play.js';
import { aimAt, both, countersOf, countNamed, fight, pick, playedWhole, readings, say, written } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { basic } from './testing/scenario.js';

const host = (text: string): CardSpec => written('Test Host', 'Enchantment', '{0}', text);
const being = (name: string, pt = '2/2', cost = '{0}', text = ''): CardSpec => written(name, 'Creature \u{2014} Ox', cost, text, { pt });
const wood = (tag: string, n = 20): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', tag + i));
const on = (t: PlayTable, seat: number): string[] => t.names(t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]?.controller === seat));

it('an opponent attacks with two, draws a second card, casts a second spell: each of the three, and no less', () => {
  const pairs = host('Whenever an opponent attacks you with two or more creatures, draws their second card each turn, or casts their second spell each turn, you draw a card.');
  expect(readings(pairs)).toEqual(['understood']);
  const drink = (n: string): CardSpec => written(n, 'Instant', '{0}', 'You gain 1 life.');
  const draw = (n: string): CardSpec => written(n, 'Instant', '{0}', 'Draw a card.');
  const t = playedWhole({ battlefield: [[pairs], [being('Test One'), being('Test Two')]], hands: [[], [drink('Test A'), draw('Test B'), draw('Test C'), drink('Test D')]], libraries: [wood('A'), wood('B')], turn: { active: 1, step: 'main1', priority: 1 } });
  t.cast(1, 'Test A'); expect(t.hand(0)).toHaveLength(0);
  t.cast(1, 'Test B'); expect(t.hand(0)).toHaveLength(1);   // the second spell
  t.cast(1, 'Test C'); expect(t.hand(0)).toHaveLength(2);   // the second card
  t.cast(1, 'Test D'); expect(t.hand(0)).toHaveLength(2);
  const one = playedWhole({ battlefield: [[pairs], [being('Test One'), being('Test Two')]], libraries: [wood('A'), wood('B')], turn: { active: 1, step: 'main1', priority: 1 } });
  fight(one, [['Test One', 0]]); expect(one.hand(0)).toHaveLength(0);
  const two = playedWhole({ battlefield: [[pairs], [being('Test One'), being('Test Two')]], libraries: [wood('A'), wood('B')], turn: { active: 1, step: 'main1', priority: 1 } });
  fight(two, [['Test One', 0], ['Test Two', 0]]); expect(two.hand(0)).toHaveLength(1);
});
it('each opponent blights 1, target opponent blights 2: a creature of theirs, which they choose', () => {
  const t = playedWhole({ battlefield: [[host('Whenever you gain life, each opponent blights 1.'), being('Test Mine')], [being('Test One', '3/3'), being('Test Two', '3/3')]], hands: [[written('Test Draught', 'Instant', '{0}', 'You gain 1 life.'), written('Test Curse', 'Sorcery', '{0}', 'Target opponent blights 2.')], []] });
  t.cast(0, 'Test Draught', (p, at) => { if (p.body.k === 'chooseObjects') expect(p.seat).toBe(1); return pick('Test Two')(p, at); });
  expect(['Test Mine', 'Test One', 'Test Two'].map((n) => countersOf(t, n, '-1/-1'))).toEqual([0, 0, 1]);
  t.cast(0, 'Test Curse', both(aimAt([1]), pick('Test One')));
  expect(['Test Mine', 'Test One', 'Test Two'].map((n) => countersOf(t, n, '-1/-1'))).toEqual([0, 2, 1]);
});
it("a copy is made by the creature's controller; nothing when it is not paid for", () => {
  const vow = host("Whenever another nontoken creature enters, you may pay {1}. If you do, that creature's controller creates a token that's a copy of that creature.");
  for (const yes of [true, false]) {
    const t = playedWhole({ battlefield: [[vow, ...wood('L', 2)], []], hands: [[], [being('Test Elk')]], turn: { active: 1, step: 'main1', priority: 1 } });
    t.cast(1, 'Test Elk', say(yes));
    expect([countNamed(t, 'Test Elk'), on(t, 1).filter((n) => n === 'Test Elk').length]).toEqual(yes ? [2, 2] : [1, 1]);
  }
});
it("each opponent's upkeep: they lose life, and only a creature of theirs can be the target", () => {
  const t = playedWhole({ battlefield: [[host("At the beginning of each opponent's upkeep, they lose 1 life and you put a -1/-1 counter on up to one target creature they control."), being('Test Mine')], [being('Test One')]], libraries: [wood('A'), wood('B')], turn: { active: 0, step: 'main2', priority: 0 } });
  const lives = [t.life(0), t.life(1)];
  const choose = aimAt(['Test One']);
  for (let i = 0; i < 60 && t.sc.state.turn.step !== 'upkeep'; i++) { t.settle(choose); t.d.pass(t.sc.state.turn.priority!); }
  t.settle((p, at) => { if (p.body.k === 'targets') expect(JSON.stringify(p.body)).not.toContain(at.sc.id('Test Mine')); return choose(p, at); });
  expect([lives[0]! - t.life(0), lives[1]! - t.life(1), countersOf(t, 'Test One', '-1/-1')]).toEqual([0, 1, 1]);
});
it('a card from hand with mana value up to the number of lands you control, tapped', () => {
  const rift = being('Test Rift', '1/1', '{0}', 'When ~ enters, you may put a permanent card with mana value less than or equal to the number of lands you control from your hand onto the battlefield tapped.');
  let offered: string[] = [];
  const t = playedWhole({ battlefield: [wood('L', 2), wood('M', 5)], hands: [[rift, being('Test Two', '2/2', '{2}'), being('Test Three', '3/3', '{3}')], []] });
  t.cast(0, 'Test Rift', both(say(true), (p, at) => { if (p.body.k !== 'chooseObjects') return undefined; offered = at.names(p.body.from); return pick('Test Two')(p, at); }));
  expect(offered).toEqual(['Test Two']);
  expect(t.sc.find('Test Two')).toMatchObject({ zone: 'battlefield', status: { tapped: true } });
});
it('each of two opponents blights, and each puts the counter on their own creature', () => {
  const t = playedWhole({ players: 3, battlefield: [[host('Whenever you gain life, each opponent blights 1.'), being('Test Mine')], [being('Test One', '3/3')], [being('Test Two', '3/3')]], hands: [[written('Test Draught', 'Instant', '{0}', 'You gain 1 life.')], [], []] });
  t.cast(0, 'Test Draught');
  expect(['Test Mine', 'Test One', 'Test Two'].map((n) => countersOf(t, n, '-1/-1'))).toEqual([0, 1, 1]);
});
