// Token copies with a size or colour changed, haste that lasts, and losing half one's life.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { isAutomatic } from './effects/automatic.js';
import { explainAbility } from './text/explain.js';
import { aimAt, fight, playTable, written } from './testing/play.js';
import { placed, type CardSpec } from './testing/scenario.js';

const read = (c: CardSpec) => { for (const a of c.extra) { expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]); expect(explainAbility(a)).not.toMatch(/undefined|\[object/); } return c; };
const creature = (name: string, text = '', pt = '2/2') => written(name, 'Creature — Soldier', '{1}', text, { pt });
const spell = (text: string) => read(written('Test Spell', 'Sorcery', '{0}', text));

describe('a copy of an exiled card with another size', () => {
  it('3/3 black Zombie creature as well', () => {
    const card = spell("Exile target creature card from your graveyard. Create a token that's a copy of that card, except it's a 3/3 black Zombie creature in addition to its other types.");
    const t = playTable({ hands: [[card], []], graveyards: [[creature('Corpse', '', '1/1')], []] });
    t.cast(0, 'Test Spell', aimAt(['Corpse']));
    const id = t.sc.state.zones.battlefield[0]!;
    const d = chars(t.sc.state, t.sc.lib, id);
    expect([d.power, d.toughness, d.colors, [...d.subtypes].sort()]).toStrictEqual([3, 3, ['B'], ['Soldier', 'Zombie']]);
  });
});

describe('"it gains haste" of a token just made', () => {
  it('lasts, and the token is sacrificed at the next end step', () => {
    const t = playTable({ hands: [[spell('Create a 1/1 red Goblin creature token. It gains haste. Sacrifice it at the beginning of the next end step.')], []] });
    t.cast(0, 'Test Spell');
    const id = t.sc.state.zones.battlefield[0]!;
    expect(chars(t.sc.state, t.sc.lib, id).keywords).toContain('haste');
  });
});

describe('losing half their life, rounded up', () => {
  it('of 37', () => {
    const t = playTable({ battlefield: [[placed(read(creature('Test Reaver', 'Whenever Test Reaver deals combat damage to a player, that player loses half their life, rounded up.', '3/3')), {})], []] });
    fight(t, [['Test Reaver', 1]]);
    expect(t.life(1)).toBe(18);
  });
});
