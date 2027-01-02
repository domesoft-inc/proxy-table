// An ability given to another that speaks of both: "this creature" is the one that has it, the card's name the one that gives it (CR 201.5a).
import { describe, expect, it } from 'vitest';
import { aimAt, countNamed, countersOf, fight, pick, playedWhole, readCard, say } from './testing/play.js';
import { creature, placed } from './testing/scenario.js';

const aura = (text: string) => readCard('Test Veil', 'Enchantment — Aura', '{0}', 'Enchant creature\n' + text);
const ox = creature('Ox', '{0}', 2, 2);
const cow = creature('Cow', '{0}', 3, 3);

describe('what the giver and the creature each do', () => {
  const on = (text: string) => {
    const t = playedWhole({ hands: [[aura(text)], []], battlefield: [[ox], [placed(cow, { tapped: true })]], libraries: [[creature('Deer', '{1}', 1, 1)], []] });
    t.cast(0, 'Test Veil', aimAt(['Ox']));
    return t;
  };
  it('counters on the giver count; the creature deals the damage', () => {
    const t = on('~ enters with two arrow counters on it.\nEnchanted creature has haste and "{T}: This creature deals X damage to target creature, where X is the number of arrow counters on Test Veil."');
    t.activate(0, 'Ox', 1, aimAt(['Cow']));
    expect(t.sc.find('Cow').damage).toBe(2);
  });
  it('the last counter off the giver destroys the giver', () => {
    const t = on('~ enters with two task counters on it.\nEnchanted creature has haste and "{0}: Remove a task counter from Test Veil. Then if it has no task counters on it, destroy Test Veil."');
    t.activate(0, 'Ox', 1);
    expect(countersOf(t, 'Test Veil', 'task')).toBe(1);
    t.activate(0, 'Ox', 1);
    expect([countNamed(t, 'Test Veil'), countNamed(t, 'Ox')]).toEqual([0, 1]);
  });
  it('the giver goes to another as the creature is sacrificed', () => {
    const t = playedWhole({ hands: [[aura('Enchanted creature has haste and "{0}: Sacrifice this creature and attach Test Veil to a creature you control."')], []], battlefield: [[ox, cow], []] });
    t.cast(0, 'Test Veil', aimAt(['Ox']));
    t.activate(0, 'Ox', 1, pick('Cow'));
    expect([countNamed(t, 'Ox'), t.sc.find('Test Veil').attachedTo]).toEqual([0, { obj: t.sc.id('Cow') }]);
  });
  it('the giver counts for nothing where it says "other than"', () => {
    const t = on('Enchanted creature has haste and "Whenever this creature attacks, create a 1/1 green Squirrel creature token. Put a +1/+1 counter on that token for each Aura and Equipment attached to this creature other than Test Veil."');
    fight(t, [['Ox', 1]]);
    expect(countersOf(t, 'Squirrel')).toBe(0);
  });
  it('and is not what it has sacrificed', () => {
    const gun = readCard('Test Gun', 'Artifact — Equipment', '{0}', 'Equipped creature has "Whenever this creature attacks, you may sacrifice an artifact other than Test Gun. When you do, this creature deals damage equal to its power to target creature."\nEquip {0}');
    const t = playedWhole({ battlefield: [[ox, gun, readCard('Cog', 'Artifact', '{0}', '')], [cow]] });
    t.activate(0, 'Test Gun', 2, aimAt(['Ox']));
    fight(t, [['Ox', 1]], [], (p, u) => say(true)(p, u) ?? aimAt(['Cow'])(p, u));
    expect([countNamed(t, 'Cog'), countNamed(t, 'Test Gun'), t.sc.find('Cow').damage]).toEqual([0, 1, 2]);
  });
});

it('"when you do, ~ deals damage equal to its power": its own power, not that of what was sacrificed', () => {
  const g = readCard('Test Bull', 'Creature — Ox', '{0}', 'Haste\nWhenever Test Bull attacks, you may sacrifice another artifact. When you do, Test Bull deals damage equal to its power to target creature.', '2/2');
  const t = playedWhole({ battlefield: [[g, readCard('Cog', 'Artifact', '{0}', '')], [cow]] });
  fight(t, [['Test Bull', 1]], [], (p, u) => say(true)(p, u) ?? aimAt(['Cow'])(p, u));
  expect(t.sc.find('Cow').damage).toBe(2);
});
