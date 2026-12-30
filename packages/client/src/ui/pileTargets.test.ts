// Cards doing the same to different permanents do not share a pile.
import { describe, expect, it } from 'vitest';
import { cardView, useFakeDom } from '../testing/tableKit.js';
import { factsOf } from './playerArea.js';

useFakeDom();

describe('the rules table signature', () => {
  it('tells apart two blockers of different attackers with one name', () => {
    const [a, b] = [cardView('Recruit'), cardView('Recruit')];
    const rules = { object: (iid: string) => ({ rules: { types: ['creature'], blocking: [iid === a.iid ? 'x' : 'y'], attacking: null, attachedTo: null } }) };
    const table = { ...rules, hintsFor: () => [], flashing: () => false, names: { objects: new Map(), stack: [], players: [] }, draft: null, lastManaTap: null, undoable: false, view: null, pendingFor: () => [] };
    const facts = factsOf({ view: { players: [] }, rules: table } as never);
    expect(facts.signature!(a)).not.toBe(facts.signature!(b));
  });

  it('tells apart two cards picked to block, or attack, differently and not yet confirmed', () => {
    const [a, b] = [cardView('Recruit'), cardView('Recruit')];
    const object = () => ({ rules: { types: ['creature'], blocking: [], attacking: null, attachedTo: null } });
    const names = { objects: new Map(), stack: [], players: [] };
    const signatures = (blocks: Map<string, string[]>, attacks: Map<string, unknown>) => {
      const draft = { prompt: { body: { k: 'other' } }, blocks, attacks, objs: [], candidates: () => undefined, selected: () => undefined };
      const table = { object, hintsFor: () => [], flashing: () => false, names, draft, lastManaTap: null, undoable: false, view: null, pendingFor: () => [] };
      const facts = factsOf({ view: { players: [] }, rules: table } as never);
      return [facts.signature!(a), facts.signature!(b)];
    };
    const [x, y] = signatures(new Map([[a.iid, ['x']], [b.iid, ['y']]]), new Map());
    expect(x).not.toBe(y);
    const [p, q] = signatures(new Map(), new Map([[a.iid, { obj: 'x' }], [b.iid, { obj: 'y' }]]));
    expect(p).not.toBe(q);
  });
});
