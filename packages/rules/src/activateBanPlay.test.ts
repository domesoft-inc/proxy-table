import { describe, expect, it } from 'vitest';
import { playTable, written } from './testing/play.js';

const orb = written('Still Orb', 'Artifact', '{1}', "Activated abilities of creatures can't be activated.");
const healer = written('Plain Healer', 'Creature — Cleric', '{W}', '{T}: You gain 1 life.', { pt: '1/1' });
const charm = written('Heavy Chain', 'Enchantment — Aura', '{W}', "Enchant creature\nEnchanted creature can't block, and its activated abilities can't be activated.");

describe('activated abilities that cannot be activated', () => {
  it('stops them while the permanent is there', () => {
    const t = playTable({ battlefield: [[orb, healer], []] });
    expect(() => t.activate(0, 'Plain Healer', 0)).toThrow(/can't be activated/);
  });

  it('stops only the enchanted creature', () => {
    const t = playTable({ hands: [[charm], []], battlefield: [[healer], []] });
    t.cast(0, 'Heavy Chain');
    expect(() => t.activate(0, 'Plain Healer', 0)).toThrow(/can't be activated/);
  });
});

describe('lands that give every land a type', () => {
  it('lets a land tap for the added type', () => {
    const wood = written('Deep Root', 'Legendary Land', '', 'Each land is a Forest in addition to its other land types.');
    const sand = written('Dry Waste', 'Land', '', '');
    const t = playTable({ battlefield: [[wood, sand], []] });
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Dry Waste'), ability: 0, choice: null });
    expect(t.sc.state.players[0]?.pool.filter((u) => u.type === 'G').length).toBeGreaterThan(3);
  });
});
