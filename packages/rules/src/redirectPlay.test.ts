import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';

const stand = written('Stand', 'Enchantment — Aura', '{W}', 'Enchant creature\nAll damage that would be dealt to you is dealt to enchanted creature instead.');
const bear = written('Bear', 'Creature — Bear', '{1}{G}', '', { pt: '2/7' });
const zap = written('Zap', 'Instant', '{R}', 'Zap deals 3 damage to any target.');

describe('damage to you goes to the enchanted creature (CR 614.9)', () => {
  it('leaves the life total alone and marks the creature', () => {
    const t = playTable({ hands: [[stand, zap], []], battlefield: [[bear], []] });
    const at = (what: { obj: string } | { player: number }) => (p: { body: { k: string } }) => (p.body.k === 'targets' ? { k: 'targets' as const, chosen: [[what]] } : undefined);
    t.cast(0, 'Stand', at({ obj: t.sc.id('Bear') }) as never);
    t.cast(0, 'Zap', at({ player: 0 }) as never);
    expect([t.life(0), t.sc.find('Bear').damage]).toEqual([40, 3]);
  });
});
