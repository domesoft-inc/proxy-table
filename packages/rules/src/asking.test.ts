// What is worked out once while a question is answered (asking.ts), and for how long it is kept.
import { describe, expect, it } from 'vitest';
import { once, whileAsking } from './asking.js';
import { chars } from './characteristics.js';
import { creature, scenario } from './testing/scenario.js';
import { viewFor } from './view.js';

describe('working something out once', () => {
  const sc = scenario({ battlefield: [[creature('Test Bear', '{1}{G}', 2, 2)], []] });
  const { state, lib } = sc;
  let made = 0;
  const ask = (of = state): number => once(of, lib, 'x', () => ++made);

  it('holds inside one question only, and only for that very state', () => {
    made = 0;
    ask(); ask();
    expect(made).toBe(2);
    whileAsking(state, lib, () => {
      expect([ask(), ask()]).toEqual([3, 3]);
      // A copy of the state may differ: it is read for itself.
      expect(ask({ ...state })).toBe(4);
      whileAsking(state, lib, () => expect(ask()).toBe(3));
      expect(ask()).toBe(3);
    });
    expect(ask()).toBe(5);
  });

  it('is forgotten when the question fails', () => {
    expect(() => whileAsking(state, lib, () => { ask(); throw new Error('no'); })).toThrow('no');
    const before = made;
    ask();
    expect(made).toBe(before + 1);
  });

  it('never carries over from one view to the next when the same state object changed', () => {
    const id = sc.id('Test Bear');
    const pt = () => viewFor(state, lib, 0).battlefield.find((o) => o.id === id)!.rules!.pt;
    expect(pt()).toEqual([2, 2]);
    state.objects[id]!.counters = { '+1/+1': 3 };
    expect(pt()).toEqual([5, 5]);
    expect(chars(state, lib, id).power).toBe(5);
  });
});
