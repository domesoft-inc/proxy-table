import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const deal = written('Deal', 'Sorcery', '{B}', 'Target opponent reveals their hand. You may choose a nonland card from it. If you do, they discard it. Otherwise, you may put a face-up exiled card they own into their graveyard.');
const rift = written('Riftlet', 'Land', '', "{T}, Exile this land: Roll a d10. Put target artifact, creature, or planeswalker into its owner's library just beneath the top X cards of that library, where X is the result.");
const grove = written('Grove', 'Land', '', "{T}, Sacrifice this land: Create a token that's a copy of target creature you control, except it enters with an additional +1/+1 counter on it.");
const ox = written('Ox', 'Creature — Ox', '{G}', '', { pt: '2/2' });
const rock = written('Rock', 'Artifact', '{1}', '');

describe('one-off instructions', () => {
  it('takes a card, or else buries an exiled one', () => {
    const t = playTable({ hands: [[deal], [rock]], battlefield: [[], []] });
    t.cast(0, 'Deal', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ player: 1 }]] } : p.body.k === 'chooseObjects' && p.body.max > 0 ? ({ k: 'chooseObjects', objs: p.body.from.slice(0, 1) }) : undefined));
    expect(t.sc.find('Rock').zone).toBe('graveyard');
  });

  it('puts the target under as many cards as the die shows', () => {
    const t = playTable({ hands: [[], []], battlefield: [[rift], [ox]], libraries: [[], Array.from({ length: 12 }, () => rock)] });
    const id = t.sc.id('Ox');
    const events = [...t.activate(0, 'Riftlet', 0, (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: id }]] } : undefined)), ...t.settle()];
    const library = t.sc.state.zones.library[1]!;
    const at = library.indexOf(t.sc.find('Ox').id);
    const rolls = events.flatMap((e) => (e.e.k === 'roll' ? [e.e.result] : []));
    expect(rolls).toHaveLength(1);
    expect(library.length - 1 - at).toBe(rolls[0]);   // the top of a library is its end
  });

  it('copies with one more counter', () => {
    const t = playTable({ hands: [[], []], battlefield: [[grove, ox], []] });
    t.activate(0, 'Grove', 0, (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Ox') }]] } : undefined));
    t.settle();
    const counted = t.sc.state.zones.battlefield.map((card) => t.sc.state.objects[card]!.counters['+1/+1'] ?? 0);
    expect(counted.sort()).toEqual([0, 1]);
  });
});
