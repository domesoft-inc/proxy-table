import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const owl = written('Owl', 'Creature — Spirit', '{B}', "Whenever a creature that's enchanted dies, draw a card for each Aura you controlled that was attached to it.", { pt: '1/1' });
const charm = (tag: string) => written(tag, 'Enchantment — Aura', '{W}', 'Enchant creature');
const ox = written('Ox', 'Creature — Ox', '{G}', '', { pt: '2/2' });
const zap = written('Zaplet', 'Instant', '{R}', 'Destroy target creature.');
const fill = Array.from({ length: 8 }, (_x, i) => written('F' + i, 'Sorcery', '{9}', ''));

describe('a card for each Aura the dead creature had', () => {
  it('draws two for two Auras', () => {
    const t = playTable({ hands: [[charm('A'), charm('B'), zap], []], battlefield: [[owl, ox], []], libraries: [fill, []] });
    t.cast(0, 'A', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Ox') }]] } : undefined));
    t.cast(0, 'B', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Ox') }]] } : undefined));
    t.cast(0, 'Zaplet', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Ox') }]] } : undefined));
    expect(t.sc.state.zones.hand[0]!.length).toBe(2);
  });
});
