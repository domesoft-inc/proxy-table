import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const bones = written('Bones', 'Creature — Skeleton Rogue', '{B}', "Whenever an opponent discards a card, exile it with a stash counter on it.\nDuring your turn, you may play cards you don't own with stash counters on them from exile, and mana of any type can be spent to cast those spells.", { pt: '1/3' });
const rot = written('Rot', 'Sorcery', '{B}', 'Target opponent discards a card.');
const rock = written('Rock', 'Artifact', '{R}', '');
const lord = written('Lord', 'Creature — Vampire', '{B}', "Whenever this creature or another Vampire you control enters, exile the top card of each player's library with a collection counter on it.\nOnce each turn, you may play a card from exile with a collection counter on it if it was exiled by an ability you controlled, and you may spend mana as though it were mana of any color to cast it.", { pt: '2/5' });

describe('cards set aside with a counter', () => {
  it("casts an opponent's discarded card with mana of any type", () => {
    const t = playTable({ hands: [[rot], [rock]], battlefield: [[bones], []], pools: ['BGGG', ''] });
    t.cast(0, 'Rot', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ player: 1 }]] } : undefined));
    const card = t.sc.state.zones.exile[0]!;
    t.d.act(0, { t: 'cast', obj: card, face: 'front' });
    t.settle();
    const made = t.sc.state.zones.battlefield.map((id) => t.sc.state.objects[id]!);
    expect(made.filter((o) => o.owner === 1 && o.controller === 0).length).toBe(1);
  });

  it('collects the top cards and lets its controller play one a turn', () => {
    const t = playTable({ hands: [[lord], []], battlefield: [[], []], libraries: [[rock], [rock]] });
    t.cast(0, 'Lord');
    const [first, second] = t.sc.state.zones.exile;
    expect(t.sc.state.zones.exile.length).toBe(2);
    t.d.act(0, { t: 'cast', obj: first!, face: 'front' });
    t.settle();
    expect(() => t.d.act(0, { t: 'cast', obj: second!, face: 'front' })).toThrow();
  });
});
