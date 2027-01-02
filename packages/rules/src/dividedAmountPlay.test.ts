// An amount divided as an ability is put on the stack, that is counted then (CR 601.2d, 603.3d), and damage dealt back by what was hit.
import { expect, it } from 'vitest';
import type { Chooser } from './testing/play.js';
import { aimAt, both, countersOf, written } from './testing/play.js';
import { basic } from './testing/scenario.js';
import { beast, ox, tableOf } from './testing/wordingTable.js';

const shares = (...amounts: number[]): Chooser => (p) => (p.body.k === 'divide' ? { k: 'divide', amounts } : undefined);
const hurt = (t: ReturnType<typeof tableOf>, name: string) => t.sc.find(name).damage;

it('as much as ~ is big, or as you have lands; never more targets than that', () => {
  const t = tableOf([[basic('Island', 'Lake A'), basic('Island', 'Lake B'), basic('Island', 'Lake C')], [ox('Ox A', 1, 9), ox('Ox B', 2, 9), ox('Ox C', 3, 9)]],
    { hands: [[beast('Test Giant', 'When Test Giant enters, it deals X damage divided as you choose among up to X target creatures, where X is its power. Each of those creatures deals damage equal to its power to Test Giant.', '5/9'),
      beast('Test Song', 'When Test Song enters, distribute X +1/+1 counters among any number of target creatures, where X is the number of lands you control.', '2/2')], []] });
  t.cast(0, 'Test Giant', both(aimAt(['Ox A', 'Ox B']), shares(4, 1)));
  expect([hurt(t, 'Ox A'), hurt(t, 'Ox B'), hurt(t, 'Ox C'), hurt(t, 'Test Giant')]).toEqual([4, 1, 0, 3]);
  let most = 0;
  t.cast(0, 'Test Song', both((p) => { if (p.body.k === 'targets') most = Math.max(most, ...p.body.reqs.map((r) => r.max)); return undefined; }, both(aimAt(['Ox C', 'Ox A']), shares(1, 2))));
  expect([countersOf(t, 'Ox C'), countersOf(t, 'Ox A')]).toEqual([1, 2]);
  expect(most).toBe(3);
});

it('the X of the ability that made it monstrous', () => {
  const eater = written('Test Eater', 'Creature — Hydra', '{G}', '{X}{X}: Monstrosity X.\nWhen Test Eater becomes monstrous, it deals X damage divided as you choose among any number of target creatures your opponents control. Each of those creatures deals damage equal to its power to Test Eater.', { pt: '5/5' });
  const t = tableOf([[eater], [ox('Ox A', 1, 9), ox('Ox B', 2, 9)]]);
  t.activate(0, 'Test Eater', 0, both((p) => (p.body.k === 'x' ? { k: 'x', x: 3 } : undefined), both(aimAt(['Ox A', 'Ox B']), shares(1, 2))));
  expect([countersOf(t, 'Test Eater'), hurt(t, 'Ox A'), hurt(t, 'Ox B'), hurt(t, 'Test Eater')]).toEqual([3, 1, 2, 3]);
});
