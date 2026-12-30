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
});
