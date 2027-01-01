// The fix that turns a permanent over, for a token with two faces: no card stands behind it, its faces are kept with it (CR 111.10i, 701.27).
import { expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { playTable, readCard } from './testing/play.js';
import { token } from './testing/scenario.js';

it('a token with two faces is turned over by hand, and back; one with a single face is not', () => {
  const t = playTable({ battlefield: [[token('Test Spirit', 1, 1)], []], hands: [[readCard('Test Egg', 'Sorcery', '{1}', 'Incubate 2.')], []] });
  t.cast(0, 'Test Egg');
  const id = t.sc.state.zones.battlefield.find((x) => t.sc.state.objects[x]?.tokenDef?.back) as string;
  const now = () => { const d = chars(t.sc.state, t.sc.lib, id); return [d.types.join(' '), d.power, t.sc.state.objects[id]?.face]; };
  expect(now()).toEqual(['artifact', null, 'front']);
  t.d.act(0, { t: 'fix', op: { op: 'transform', obj: id } });
  expect(now()).toEqual(['artifact creature', 2, 'back']);
  t.d.act(0, { t: 'fix', op: { op: 'transform', obj: id } });
  expect(now()).toEqual(['artifact', null, 'front']);
  expect(t.d.refuse(0, { t: 'fix', op: { op: 'transform', obj: t.sc.id('Test Spirit') } })).toBe('That token has only one face.');
});
