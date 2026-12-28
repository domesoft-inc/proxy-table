// X that comes from a cost other than mana (CR 107.3a), and "that many" more tokens (CR 614.1a).
import { describe, expect, it } from 'vitest';
import { aimAt, both, pick, playTable, written } from './testing/play.js';
import type { Chooser } from './testing/play.js';

const creature = (name: string, type = 'Creature — Soldier') => written(name, type, '{1}', '', { pt: '2/2' });
const x = (n: number): Chooser => (p) => (p.body.k === 'x' ? { k: 'x', x: n } : undefined);

describe('sacrifice X as a cost', () => {
  it('of a spell: X is asked, then that many are sacrificed and targeted', () => {
    const card = written('Test Purge', 'Sorcery', '{0}', 'As an additional cost to cast this spell, sacrifice X creatures.\nDestroy X target creatures.');
    const t = playTable({ hands: [[card], []], battlefield: [[creature('F1'), creature('F2')], [creature('V1'), creature('V2'), creature('V3')]] });
    t.cast(0, 'Test Purge', both(x(2), pick('F1', 'F2'), aimAt(['V1', 'V2'])));
    expect(['F1', 'F2', 'V1', 'V2', 'V3'].map((n) => t.sc.find(n).zone)).toStrictEqual(['graveyard', 'graveyard', 'graveyard', 'graveyard', 'battlefield']);
  });
  it('of an ability', () => {
    const card = written('Test Warlord', 'Creature — Soldier', '{1}', '{B}, Sacrifice X Rats: Target creature gets +X/-X until end of turn.', { pt: '3/3' });
    const t = playTable({ battlefield: [[card, creature('R1', 'Creature — Rat'), creature('R2', 'Creature — Rat')], [creature('V')]] });
    t.activate(0, 'Test Warlord', 0, both(x(2), pick('R1', 'R2'), aimAt(['V'])));
    expect([t.sc.find('R1').zone, t.sc.find('V').zone]).toStrictEqual(['graveyard', 'graveyard']);
  });
});

describe('"those tokens plus that many" others', () => {
  it('as many as were being created', () => {
    const host = written('Test Burrow', 'Enchantment', '{G}', 'If one or more tokens would be created under your control, those tokens plus that many 1/1 green Squirrel creature tokens are created instead.');
    const spell = written('Sp', 'Sorcery', '{0}', 'Create two 1/1 white Soldier creature tokens.');
    const t = playTable({ hands: [[spell], []], battlefield: [[host], []] });
    t.cast(0, 'Sp');
    const made = t.sc.state.zones.battlefield.map((id) => t.names([id])[0]!).filter((n) => n !== 'Test Burrow').sort();
    expect(made).toStrictEqual(['Soldier', 'Soldier', 'Squirrel', 'Squirrel']);
  });
});
