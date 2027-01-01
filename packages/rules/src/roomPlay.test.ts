import { describe, expect, it } from 'vitest';
import { written, playTable } from './testing/play.js';
import { chars } from './characteristics.js';

const hall = written('Attic // Cellar', 'Enchantment — Room', '{1}{B} // {4}{B}', 'Whenever a creature you control dies, you gain 2 life.\n(You may cast either half.)\n\n---\n\nWhen you unlock this door, return all creature cards from your graveyard to the battlefield.\n(You may cast either half.)', { layout: 'split' });
const ox = written('Ox', 'Creature — Ox', '{G}', '', { pt: '2/2' });

describe('a Room with two doors (CR 709.5)', () => {
  it('enters with the cast door unlocked and unlocks the other as a special action', () => {
    const t = playTable({ hands: [[hall], []], battlefield: [[], []], graveyards: [[ox], []] });
    t.cast(0, 'Attic // Cellar', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
    const room = t.sc.state.zones.battlefield[0]!;
    const before = chars(t.sc.state, t.sc.lib, room);
    expect([before.name, before.manaValue, t.sc.find('Ox').zone]).toEqual(['Attic', 2, 'graveyard']);
    const at = before.abilities.findIndex((a) => a.ir.kind === 'activated');
    t.d.act(0, { t: 'activate', obj: room, ability: at });
    t.settle();
    const after = chars(t.sc.state, t.sc.lib, room);
    expect([after.name, after.manaValue, t.sc.find('Ox').zone]).toEqual(['Attic // Cellar', 7, 'battlefield']);
  });
});
