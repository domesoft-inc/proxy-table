// "That source's controller sacrifices that many permanents of their choice", "each opponent sacrifices that many creatures" (CR 701.21a, 120.3, 603.12).
import { describe, expect, it } from 'vitest';
import type { Chooser, PlayTable } from './testing/play.js';
import { countNamed, fight, playTable, readCard, readings, written } from './testing/play.js';
import { explainAbility } from './text/explain.js';

const words = (text: string): string[] => {
  const s = written('Test Card', 'Creature — Bear', '{1}', text, { pt: '2/2' });
  return s.extra.map((a, i) => (readings(s)[i] === 'understood' ? explainAbility(a) : 'by hand'));
};
const byHand = (t: PlayTable): number => t.asked.filter((p) => p.body.k === 'resolveByHand').length;
const thing = (name: string, type = 'Artifact', pt?: string, text = '') => readCard(name, type, '{1}', text, pt);
const counts = (t: PlayTable): number[] => [0, 1].map((seat) => t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]?.controller === seat).length);

describe('read, and near misses left by hand', () => {
  it.each([
    ["Whenever a source deals damage to this creature, that source's controller sacrifices that many permanents of their choice.", "Whenever ~ is dealt damage, that source's controller sacrifices that many permanents."],
    ['Whenever this creature is dealt damage, sacrifice that many permanents.', 'Whenever ~ is dealt damage, sacrifice that many permanents.'],
    // No number is behind the words.
    ['When this creature enters, each opponent sacrifices that many creatures of their choice.', 'by hand'],
    ['Whenever this creature attacks, sacrifice that many permanents.', 'by hand'],
  ])('%s', (text, says) => expect(words(text)).toStrictEqual([says]));
});

describe('at the table', () => {
  const rocks = (n: number, name: string) => Array.from({ length: n }, () => thing(name));
  it('of each source, from its controller', () => {
    const horror = thing('Test Horror', 'Creature — Horror', '5/9', "Whenever a source deals damage to this creature, that source's controller sacrifices that many permanents of their choice.");
    const t = playTable({ battlefield: [[horror, ...rocks(3, 'Test Mine')], [thing('Test Big', 'Creature — Ox', '2/9'), thing('Test Small', 'Creature — Elk', '1/9'), ...rocks(6, 'Test Rock')]] });
    fight(t, [['Test Horror', 1]], [['Test Big', 'Test Horror'], ['Test Small', 'Test Horror']]);
    // Two and one: three of the eight.
    expect([counts(t), byHand(t)]).toEqual([[4, 5], 0]);
  });
  it('of your own when you are told to, and all there are when there are fewer', () => {
    const play = (toughness: number, mine: number) => {
      const wretch = thing('Test Wretch', 'Creature — Horror', '1/' + toughness, 'Whenever this creature is dealt damage, sacrifice that many permanents.');
      const t = playTable({ hands: [[readCard('Test Bolt', 'Instant', '{R}', 'Test Bolt deals 3 damage to target creature.')], []], battlefield: [[wretch, ...rocks(mine, 'Test Mine')], rocks(2, 'Test Rock')] });
      t.cast(0, 'Test Bolt', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Test Wretch') }]] } : undefined));
      return [counts(t), byHand(t)];
    };
    expect([play(9, 6), play(9, 1)]).toEqual([[[4, 2], 0], [[0, 2], 0]]);
  });
  it.each([[0, 3], [1, 2], [3, 0]])('as many as were sacrificed: %i', (n, left) => {
    const zombie = thing('Test Zombie', 'Creature — Zombie', '1/1');
    const maw = thing('Test Maw', 'Creature — Zombie', '1/1', 'When this creature enters, you may sacrifice up to three Zombies. When you sacrifice one or more Zombies this way, each opponent sacrifices that many creatures of their choice.');
    const choose: Chooser = (p, t) => {
      if (p.body.k === 'yesNo') return { k: 'yesNo', yes: true };
      return p.body.k === 'chooseObjects' && p.seat === 0 ? { k: 'chooseObjects', objs: p.body.from.filter((id) => t.names([id])[0] === 'Test Zombie').slice(0, n) } : undefined;
    };
    const t = playTable({ hands: [[maw], []], battlefield: [[zombie, zombie, zombie], [1, 2, 3].map(() => thing('Test Bear', 'Creature — Bear', '2/2'))] });
    t.cast(0, 'Test Maw', choose);
    expect([countNamed(t, 'Test Zombie'), countNamed(t, 'Test Bear'), byHand(t)]).toEqual([3 - n, left, 0]);
  });
});
