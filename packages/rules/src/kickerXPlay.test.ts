// "Kicker {X}": the X is announced as the spell is cast and kicked (CR 107.3a, 601.2b, 702.33a), with "X can't be 0" too.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { aimAt, both, playedWhole, readCard, readings, say, written, type Chooser } from './testing/play.js';

const grove = () => readCard('Test Grove', 'Creature — Treefolk', '{G}', 'Kicker {X}\nWhen Test Grove enters, if it was kicked, create X 1/1 green Saproling creature tokens.', '2/2');
const THIEF = "Kicker {X}. X can't be 0.\nWhen Test Thief enters, if it was kicked, gain control of target artifact with mana value X or less.";
const thief = () => readCard('Test Thief', 'Creature — Merfolk', '{U}', THIEF, '2/1');
const rock = (name: string, cost: string) => readCard(name, 'Artifact', cost, '{T}: Add {C}.');
const x = (n: number): Chooser => (p) => (p.body.k === 'x' ? { k: 'x', x: n } : undefined);
const refused = (f: () => unknown): boolean => { try { f(); return false; } catch { return true; } };

describe('kicker {X}', () => {
  it('reads "X can\'t be 0" of a kicker', () => {
    expect(readings(written('Test Thief', 'Creature — Merfolk', '{U}', THIEF, { pt: '2/1' }))).toStrictEqual(['understood', 'understood']);
  });
  it('asks for X when the spell is kicked and has it paid', () => {
    const t = playedWhole({ hands: [[grove()], []], pools: ['GGGGG', ''] });
    t.cast(0, 'Test Grove', both(say(true), x(3)));
    t.settle();
    expect([t.sc.all('Saproling').length, t.sc.state.players[0]?.pool.length]).toStrictEqual([3, 1]);
    expect(t.asked.flatMap((p) => (p.body.k === 'x' ? [p.body.max] : []))).toStrictEqual([4]);
  });
  it('asks for no X when it is not kicked', () => {
    const t = playedWhole({ hands: [[grove()], []], pools: ['GGG', ''] });
    t.cast(0, 'Test Grove', say(false));
    t.settle();
    expect([t.sc.all('Saproling').length, t.sc.state.players[0]?.pool.length, t.asked.some((p) => p.body.k === 'x')]).toStrictEqual([0, 2, false]);
  });
  it('takes no X of 0 where it can\'t be, and aims at what X allows', () => {
    const table = () => playedWhole({ hands: [[thief()], []], battlefield: [[], [rock('Small Rock', '{2}'), rock('Big Rock', '{4}')]], pools: ['UUU', ''] });
    const t = table();
    t.cast(0, 'Test Thief', both(say(true), x(2), aimAt(['Small Rock'])));
    t.settle();
    expect(t.asked.flatMap((p) => (p.body.k === 'x' ? [[p.body.min, p.body.max]] : []))).toStrictEqual([[1, 2]]);
    expect(['Small Rock', 'Big Rock'].map((n) => chars(t.sc.state, t.sc.lib, t.sc.id(n)).controller)).toStrictEqual([0, 1]);
    expect(refused(() => table().cast(0, 'Test Thief', both(say(true), x(0))))).toBe(true);
  });
});
