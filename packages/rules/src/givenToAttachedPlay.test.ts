// A permanent given an ability about the creature it is attached to (CR 613.8a): "As long as
// enchanted permanent is an Equipment, it has 'Equipped creature gets +1/+1 and has trample.'"
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { isAutomatic } from './effects.js';
import { aimAt, playTable, readCard, written } from './testing/play.js';
import { placed } from './testing/scenario.js';

const rune = readCard('Test Rune', 'Enchantment — Aura Rune', '{G}', 'Enchant permanent\nAs long as enchanted permanent is a creature, it gets +1/+1 and has trample.\nAs long as enchanted permanent is an Equipment, it has "Equipped creature gets +1/+1 and has trample."');
const blade = readCard('Test Blade', 'Artifact — Equipment', '{1}', 'Equip {1}');
const ox = readCard('Test Ox', 'Creature — Ox', '{1}{W}', '', '2/4');
const silence = readCard('Test Silence', 'Enchantment', '{W}', 'All creatures lose all abilities.');

describe('an Equipment given an ability', () => {
  it('is understood whole', () => {
    expect(rune.extra.every(isAutomatic)).toBe(true);
    // An ability given to a whole kind of thing changes others in a layer that is past: by hand as before.
    expect(written('Test Banner', 'Artifact', '{1}', 'Artifacts you control have "Creatures you control are Goblins."').extra.every(isAutomatic)).toBe(false);
  });

  const seen = (t: ReturnType<typeof playTable>) => { const c = chars(t.sc.state, t.sc.lib, t.sc.id('Test Ox')); return [c.power, c.toughness, c.keywords.includes('trample')]; };
  it('gives it to the creature it is attached to, and to nobody while it is not attached', () => {
    const t = playTable({ hands: [[rune], []], battlefield: [[blade, ox], []] });
    t.cast(0, 'Test Rune', aimAt(['Test Blade']));
    expect(seen(t)).toEqual([2, 4, false]);
    const on = playTable({ hands: [[rune], []], battlefield: [[ox, placed(blade, { attachedTo: 'Test Ox' })], []] });
    expect(seen(on)).toEqual([2, 4, false]);
    on.cast(0, 'Test Rune', aimAt(['Test Blade']));
    expect(seen(on)).toEqual([3, 5, true]);
  });

  it('on the creature itself works as it did', () => {
    const t = playTable({ hands: [[rune], []], battlefield: [[blade, ox], []] });
    t.cast(0, 'Test Rune', aimAt(['Test Ox']));
    expect(seen(t)).toEqual([3, 5, true]);
  });

  it('is left to the players where another effect takes the abilities of the creature', () => {
    const t = playTable({ hands: [[rune], []], battlefield: [[ox, placed(blade, { attachedTo: 'Test Ox' }), silence], []] });
    t.cast(0, 'Test Rune', aimAt(['Test Blade']));
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Ox')).partial).toBe(true);
  });
});
