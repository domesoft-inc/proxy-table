// Cards that an effect puts onto the battlefield face down, and what they are there (CR 708.2a, 708.3, 708.8), from card text to the table.
import { describe, expect, it } from 'vitest';

import { chars } from './characteristics.js';
import type { PlayTable } from './testing/play.js';
import { aimAt, fight, playedWhole, readings, say, written } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';
import type { CardSpec, ScenarioOptions } from './testing/scenario.js';

const wood = (tag: string): CardSpec[] => Array.from({ length: 12 }, (_x, i) => basic('Forest', tag + i));
const END = written('Test End', 'Sorcery', '{1}', 'Destroy target creature.');
const table = (mine: CardSpec[], more: ScenarioOptions = {}): PlayTable => {
  for (const c of mine) expect(readings(c).filter((r) => r !== 'understood')).toEqual([]);
  return playedWhole({ battlefield: [mine, []], libraries: [wood('A'), wood('B')], turn: { active: 0, step: 'main1', priority: 0 }, ...more });
};
const down = (t: PlayTable): ReturnType<typeof chars>[] => t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]!.status.faceDown).map((id) => chars(t.sc.state, t.sc.lib, id));

describe('put onto the battlefield face down', () => {
  it('the top two cards of a library, an Aura too, as artifact creatures of a kind', () => {
    const ship = written('Test Ship', 'Creature — Ship', '{1}', "Whenever Test Ship deals combat damage to a player, put the top two cards of that player's library onto the battlefield face down under your control. They're 2/2 Cyberman artifact creatures.", { pt: '3/3' });
    const t = table([ship], { libraries: [wood('A'), [written('Test Veil', 'Enchantment — Aura', '{1}', 'Enchant creature\nEnchanted creature gets +1/+1.'), creature('Test Ox', '{1}', 5, 5), ...wood('B')]] });
    fight(t, [['Test Ship', 1]]);
    expect(down(t).map((d) => [d.name, d.types, d.subtypes, d.power, d.toughness, d.controller])).toEqual([0, 1].map(() => ['', ['artifact', 'creature'], ['Cyberman'], 2, 2, 0]));
  });
  it('"it\'s a Forest land": no creature, and it taps for mana (CR 305.6)', () => {
    const grave = written('Test Grove', 'Enchantment', '{1}', "Whenever another nontoken creature you control dies, you may return it to the battlefield face down under its owner's control. It's a Forest land.");
    const t = table([grave, creature('Test Ox', '{1}', 5, 5)], { hands: [[END], []] });
    t.cast(0, 'Test End', (p, at) => aimAt(['Test Ox'])(p, at) ?? say(true)(p, at));
    const [d] = down(t);
    expect([d?.types, d?.subtypes, d?.power, d?.abilities.length]).toEqual([['land'], ['Forest'], null, 1]);
  });
  it('a creature that comes back face down is a plain 2/2 without its ability, and dies as what it then is', () => {
    const ash = written('Test Ash', 'Creature — Phoenix', '{1}', 'When Test Ash dies, return it to the battlefield face down under your control.', { pt: '4/1' });
    const t = table([ash], { hands: [[END], []] });
    t.cast(0, 'Test End', aimAt(['Test Ash']));
    expect(down(t).map((d) => [d.name, d.power, d.abilities.length, d.controller])).toEqual([['', 2, 0, 0]]);
  });
});
