// "Change a target of target spell or ability to ~" (CR 115.7b): where ~ is a legal target in that place, and else nothing.
import { describe, expect, it } from 'vitest';
import { aimAt, both, playedWhole, readCard, written } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const lib = () => [basic('Forest'), basic('Forest')];
const ox = (name: string) => creature(name, '{1}', 2, 9);
const bait = () => readCard('Test Bait', 'Artifact Creature — Horror', '{2}', '{0}: Change a target of target spell or ability to ~.', '0/9');
const instant = (text: string) => readCard('Test Bolt', 'Instant', '{0}', text);

describe('a target changed to the card itself', () => {
  const table = (text: string) => playedWhole({ hands: [[instant(text)], []], battlefield: [[], [bait(), ox('Ox A'), ox('Ox B')]], libraries: [lib(), lib()], life: [20, 20] });
  const answer = (t: ReturnType<typeof table>, aims: Parameters<typeof aimAt>, more: Parameters<typeof both> = []) => {
    const id = t.put(0, 'Test Bolt', aimAt(...aims));
    t.d.pass(0);
    t.activate(1, 'Test Bait', 0, both((p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: id }]] } : undefined), ...more));
    return ['Test Bait', 'Ox A', 'Ox B'].map((n) => t.sc.find(n).damage);
  };
  it('of one', () => { expect(answer(table('~ deals 3 damage to target creature.'), [['Ox A']])).toStrictEqual([3, 0, 0]); });
  it('a player becomes it, where any target will do', () => {
    const t = table('~ deals 3 damage to any target.');
    expect([answer(t, [[1]]), t.life(1)]).toStrictEqual([[3, 0, 0], 20]);
  });
  it('not where it is no legal target', () => {
    const t = table('~ deals 3 damage to target player.');
    expect([answer(t, [[1]]), t.life(1)]).toStrictEqual([[0, 0, 0], 17]);
  });
  it('of two, the one that is named', () => {
    const t = table('~ deals 3 damage to each of two target creatures.');
    const asked: string[][] = [];
    expect(answer(t, [['Ox A', 'Ox B']], [(p) => (p.body.k === 'modes' ? (asked.push(p.body.texts), { k: 'modes', modes: [1] }) : undefined)])).toStrictEqual([3, 3, 0]);
    expect(asked).toStrictEqual([['Change the target Ox A.', 'Change the target Ox B.']]);
  });
  it('not twice for one "target"', () => {
    const t = table('~ deals 3 damage to each of two target creatures.');
    expect(answer(t, [['Ox A', 'Test Bait']])).toStrictEqual([3, 3, 0]);
  });
});

it('of a spell with a single target, or none at all', () => {
  const drubb = readCard('Test Drubb', 'Creature — Beast', '{0}', 'Flash\nWhen ~ enters, you may change the target of target instant or sorcery spell with a single target to ~.', '0/9');
  const t = playedWhole({ hands: [[instant('~ deals 3 damage to target creature.')], [drubb]], battlefield: [[], [ox('Ox A')]], libraries: [lib(), lib()] });
  const id = t.put(0, 'Test Bolt', aimAt(['Ox A']));
  t.d.pass(0);
  t.cast(1, 'Test Drubb', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: id }]] } : p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
  expect([t.sc.find('Test Drubb').damage, t.sc.find('Ox A').damage]).toStrictEqual([3, 0]);
});

it.each([
  ['Change the target of target spell with a single target.', 'understood'],
  ['Change the target of target activated ability with a single target.', 'understood'],
  ['Change a target of target spell.', 'none'],
  ['Change the target of target spell to ~.', 'none'],
  ['Change a target of target spell with a single target to ~.', 'none'],
])('%s: %s', (text, conf) => { expect(written('Test Card', 'Instant', '{U}', text).extra.map((a) => a.conf)).toStrictEqual([conf]); });
