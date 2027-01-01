// A card named as a permanent enters (CR 201.4, 607.2d), and costs that tap or sacrifice what an Aura is on (CR 303.4).
import { describe, expect, it } from 'vitest';
import { playedWhole, readCard } from './testing/play.js';

const bear = readCard('Cub', 'Creature — Bear', '{0}', '', '2/2');
const wolf = readCard('Pup', 'Creature — Wolf', '{0}', '{0}: You gain 1 life.', '2/2');

describe('a card named as it enters', () => {
  it('spells with that name can\'t be cast', () => {
    const mage = readCard('Test Mage', 'Creature — Wizard', '{0}', 'As ~ enters, choose a nonland card name.\nSpells with the chosen name can\'t be cast.'.replaceAll('~', 'Test Mage'), '2/2');
    const t = playedWhole({ hands: [[mage, bear, wolf], []] });
    t.cast(0, 'Test Mage', (p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type: 'Cub' } : undefined));
    expect(t.sc.state.objects[t.sc.find('Test Mage').id]!.chosen).toMatchObject({ name: 'Cub' });
    expect(() => t.cast(0, 'Cub')).toThrow();
    t.cast(0, 'Pup');
  });
  it('a hand is looked at first, and its abilities cost more', () => {
    const glass = readCard('Test Glass', 'Artifact', '{0}', 'As Test Glass enters, look at an opponent\'s hand, then choose any card name.\nActivated abilities of sources with the chosen name cost {2} more to activate unless they\'re mana abilities.');
    const t = playedWhole({ pools: ['', ''], hands: [[glass], [bear]], battlefield: [[wolf], []] });
    t.activate(0, 'Pup', 0);
    expect(t.sc.state.players[0]!.life).toBe(41);
    t.cast(0, 'Test Glass', (p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type: 'Pup' } : undefined));
    expect(t.sc.state.objects[t.sc.find('Test Glass').id]!.chosen).toMatchObject({ name: 'Pup' });
    expect(() => t.activate(0, 'Pup', 0)).toThrow();
  });
});

describe('what an Aura is on pays for its ability', () => {
  it('is tapped, whoever controls it, and only while untapped', () => {
    const plague = readCard('Test Plague', 'Enchantment — Aura', '{0}', 'Enchant creature\nTap enchanted creature: You gain 1 life.');
    const t = playedWhole({ hands: [[plague], []], battlefield: [[], [bear]] });
    t.cast(0, 'Test Plague');
    t.activate(0, 'Test Plague', 1);
    expect(t.sc.state.players[0]!.life).toBe(41);
    expect(t.sc.find('Cub').status.tapped).toBe(true);
    expect(() => t.activate(0, 'Test Plague', 1)).toThrow();
  });
});
