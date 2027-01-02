// A card of a hand shown for two things at once (two spells it paid for, its forecast and a spell) lies open until the last of them is over (CR 701.20a).
import { describe, expect, it } from 'vitest';
import type { PlayTable } from './testing/play.js';
import { playTable, readCard } from './testing/play.js';
import { showInHand } from './hidden.js';
import { viewFor } from './view.js';

const drake = readCard('Test Drake', 'Creature — Dragon', '{1}{G}', '', '2/2');
const roar = (name: string) => readCard(name, 'Instant', '{G}', 'As an additional cost to cast this spell, reveal a Dragon card from your hand.\nYou gain 3 life.');
const stop = readCard('Test Stop', 'Instant', '{U}', 'Counter target spell.');
const seen = (t: PlayTable): boolean => JSON.stringify(viewFor(t.sc.state, t.sc.lib, 1)).includes('Test Drake');
const passBoth = (t: PlayTable): void => { const n = t.sc.state.zones.stack.length; for (let i = 0; i < 6 && t.sc.state.zones.stack.length === n; i++) t.d.pass(t.sc.state.turn.priority!); };

describe('a card shown to pay for two spells', () => {
  const twice = (): PlayTable => {
    const t = playTable({ hands: [[roar('Test First Roar'), roar('Test Second Roar'), drake, stop], []] });
    t.put(0, 'Test First Roar');
    t.put(0, 'Test Second Roar');
    return t;
  };
  it.each([['Test First Roar'], ['Test Second Roar']])('stays shown when %s is countered, and is hidden with the other', (gone) => {
    const t = twice();
    t.put(0, 'Test Stop', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id(gone) }]] } : undefined));
    passBoth(t);
    expect([t.sc.state.zones.stack.length, seen(t)]).toStrictEqual([1, true]);
    passBoth(t);
    expect([t.sc.state.zones.stack.length, seen(t), t.sc.find('Test Drake').revealedTo, t.sc.find('Test Drake').shownFor]).toStrictEqual([0, false, [], undefined]);
  });
  it('a card all know for good is not hidden by it', () => {
    const t = playTable({ hands: [[roar('Test First Roar'), drake], []] });
    t.d.act(0, { t: 'fix', op: { op: 'reveal', objs: [t.sc.id('Test Drake')], to: 'all' } });
    t.cast(0, 'Test First Roar');
    expect([seen(t), t.sc.find('Test Drake').shownFor]).toStrictEqual([true, undefined]);
  });
  it('one shown for its forecast and for a spell outlives each of the two', () => {
    const t = playTable({ hands: [[roar('Test First Roar'), drake], []], turn: { step: 'upkeep' } });
    const card = t.sc.find('Test Drake');
    showInHand(t.sc.state, card.id, 'all', 'upkeep');
    t.cast(0, 'Test First Roar');
    expect(seen(t)).toBe(true);
    for (let i = 0; i < 6 && t.sc.state.turn.step === 'upkeep'; i++) t.d.pass(t.sc.state.turn.priority!);
    expect(seen(t)).toBe(false);
  });
});
