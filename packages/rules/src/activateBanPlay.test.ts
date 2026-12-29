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
