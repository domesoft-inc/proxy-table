// "Distribute ... counters among ..." with an amount the trigger knows (CR 601.2d, 603.3d, 603.10a), among other
// targets, offered by "you may", and among creatures that are no targets (CR 608.2d).
import { describe, expect, it } from 'vitest';
import type { Chooser } from './testing/play.js';
import { aimAt, both, countersOf, fight, playTable, readCard, readings, say, written } from './testing/play.js';
import { placed } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';

const words = (text: string): string[] => {
  const s = written('Test Card', 'Creature — Bear', '{1}', text, { pt: '2/2' });
  return s.extra.map((a, i) => (readings(s)[i] === 'understood' ? explainAbility(a) : 'by hand'));
};
const bear = (name: string, pt = '2/2'): ReturnType<typeof readCard> => readCard(name, 'Creature — Bear', '{1}', '', pt);
const doom = (name: string): ReturnType<typeof readCard> => readCard(name, 'Instant', '{B}', 'Destroy target creature.');
const kill = doom('Test Doom');
const split = (...amounts: number[]): Chooser => (p) => (p.body.k === 'divide' ? { k: 'divide', amounts } : undefined);

/** The targets of the first question, then those of the second. */
const inTurn = (...names: string[][]): Chooser => { let k = 0; return (p, t) => (p.body.k === 'targets' ? aimAt(names[k++] ?? [])(p, t) : undefined); };

describe('read, and near misses left by hand', () => {
  it.each([
    ['When this creature dies, you may distribute five +1/+1 counters among any number of target creatures.', 'When ~ dies, you may distribute 5 +1/+1 counters among any number of target creatures.'],
    ['When this creature dies, distribute X +1/+1 counters among any number of target creatures you control, where X is the number of +1/+1 counters on this creature.', 'When ~ dies, distribute X +1/+1 counters among any number of target creatures you control, where X is the number of +1/+1 counters on ~.'],
    ['Whenever this creature deals combat damage to a player, distribute that many +1/+1 counters among any number of other target creatures you control.', 'Whenever ~ deals combat damage to a player, distribute that many +1/+1 counters among any number of other target creatures you control.'],
    ['Whenever this creature deals combat damage to a player, distribute up to that many +1/+1 counters among any number of target creatures.', 'Whenever ~ deals combat damage to a player, distribute up to that many +1/+1 counters among any number of target creatures.'],
    // A number counted as the ability goes on the stack, which is when it is divided (CR 601.2d, 603.3d).
    ['When this creature dies, distribute X +1/+1 counters among any number of target creatures you control, where X is the number of creatures you control.', 'When ~ dies, distribute X +1/+1 counters among any number of target creatures you control, where X is the number of creatures you control.'],
    // A number nothing gave.
    ['When this creature enters, distribute that many +1/+1 counters among any number of creatures you control.', 'by hand'],
  ])('%s', (text, says) => expect(words(text)).toStrictEqual([says]));
});

describe('at the table', () => {
  it('as many as were on the one that died, split as its trigger is put on the stack', () => {
    const beast = readCard('Test Beast', 'Creature — Beast', '{1}', 'When this creature dies, distribute X +1/+1 counters among any number of target creatures you control, where X is the number of +1/+1 counters on this creature.', '1/1');
    const t = playTable({ hands: [[kill]], battlefield: [[placed(beast, { counters: { '+1/+1': 3 } }), bear('Test One'), bear('Test Two')], []] });
    t.cast(0, 'Test Doom', both(split(1, 2), inTurn(['Test Beast'], ['Test One', 'Test Two'])));
    expect([countersOf(t, 'Test One'), countersOf(t, 'Test Two')]).toStrictEqual([1, 2]);
  });
  it.each([[true, 5], [false, 0]])('"you may": %s', (yes, n) => {
    const star = readCard('Test Star', 'Creature — Dragon', '{1}', 'When this creature dies, you may distribute five +1/+1 counters among any number of target creatures.', '1/1');
    const t = playTable({ hands: [[kill]], battlefield: [[star, bear('Test One')], []] });
    t.cast(0, 'Test Doom', both(say(yes), inTurn(['Test Star'], ['Test One'])));
    expect(countersOf(t, 'Test One')).toBe(n);
  });
  it('the damage dealt, among others than itself', () => {
    const fang = readCard('Test Fang', 'Creature — Wolf', '{1}', 'Whenever this creature deals combat damage to a player, distribute that many +1/+1 counters among any number of other target creatures you control.', '3/3');
    const t = playTable({ battlefield: [[fang, bear('Test One'), bear('Test Two')], []] });
    fight(t, [['Test Fang', 1]], [], both(aimAt(['Test One', 'Test Two']), split(2, 1)));
    expect(['Test Fang', 'Test One', 'Test Two'].map((n) => countersOf(t, n))).toStrictEqual([0, 2, 1]);
  });
  it('no targets: shared out as it resolves, some may get none, and the number is that of the condition', () => {
    const feast = readCard('Test Feast', 'Enchantment', '{1}', 'At the beginning of your end step, if one or more creatures died this turn, you gain that much life and distribute that many +1/+1 counters among any number of creatures you control.');
    const t = playTable({ hands: [[kill, doom('Test End')]], battlefield: [[feast, bear('Test One'), bear('Test Two')], [bear('Test Foe'), bear('Test Rival')]] });
    const was = t.life(0);
    t.cast(0, 'Test Doom', aimAt(['Test Foe']));
    t.cast(0, 'Test End', aimAt(['Test Rival']));
    t.d.run((s) => s.turn.step === 'end' && s.zones.stack.length === 1, 300);
    t.settle(split(0, 2));
    expect([t.life(0) - was, countersOf(t, 'Test One'), countersOf(t, 'Test Two')]).toStrictEqual([2, 0, 2]);
  });
  it('doubles the counters of those creatures only', () => {
    const up = readCard('Test Upgrade', 'Sorcery', '{1}', 'Distribute three +1/+1 counters among one, two, or three target creatures, then double the number of +1/+1 counters on each of those creatures.');
    const t = playTable({ hands: [[up]], battlefield: [[bear('Test One'), placed(bear('Test Two'), { counters: { '+1/+1': 1 } }), placed(bear('Test Three'), { counters: { '+1/+1': 1 } })], []] });
    t.cast(0, 'Test Upgrade', both(aimAt(['Test One', 'Test Two']), split(2, 1)));
    expect(['Test One', 'Test Two', 'Test Three'].map((n) => countersOf(t, n))).toStrictEqual([4, 4, 1]);
  });
});
