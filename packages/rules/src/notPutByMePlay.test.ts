import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const tree = written('Tree', 'Creature — Spirit', '{G}', "Whenever another permanent you control enters, if it wasn't put onto the battlefield with this ability, you may put a permanent card with equal or lesser mana value from your hand onto the battlefield.", { pt: '2/2' });
const two = written('Two', 'Artifact', '{2}', '');
const one = written('One', 'Artifact', '{1}', '');
const other = written('Other', 'Artifact', '{1}', '');

describe('an entrance that brings another once', () => {
  it('does not fire for what it put there itself', () => {
    const t = playTable({ hands: [[two, one, other], []], battlefield: [[tree], []] });
    t.cast(0, 'Two', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : undefined));
    expect([t.sc.state.zones.battlefield.length, t.sc.state.zones.hand[0]!.length]).toEqual([3, 1]);
  });
});
