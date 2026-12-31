// A color, a creature type or a card name chosen as an ability resolves (chosen.ts pinChosen; CR
// 608.2d, 201.4), and hands that are revealed for what is in them (CR 701.20, 701.9), played through the engine.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { isAutomatic } from './effects/automatic.js';
import type { Answer, Prompt } from './prompts.js';
import { both, playTable, readCard, written, type PlayTable } from './testing/play.js';
import { basic, creature, placed } from './testing/scenario.js';

const reads = (text: string, type = 'Instant'): boolean => { const a = written('Test Words', type, '{1}', text).extra; return a.length > 0 && a.every(isAutomatic); };
const grove = basic('Forest', 'Test Grove');
const elf = readCard('Test Elf', 'Creature — Elf', '{G}', '', '1/1');
const ogre = readCard('Test Ogre', 'Creature — Ogre', '{R}', '', '3/3');
const page = (i: number) => written('Test Page ' + i, 'Sorcery', '{9}', '');
const names = (t: PlayTable, zone: 'hand' | 'graveyard' | 'library', seat = 0): string[] => (t.sc.state.zones[zone][seat] ?? []).map((id) => chars(t.sc.state, t.sc.lib, id).name).sort();
const typed = (type: string) => (p: Prompt): Answer | undefined => (p.body.k === 'chooseType' ? { k: 'chooseType', type } : undefined);
const at1 = (p: Prompt): Answer | undefined => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ player: 1 }]] } : undefined);
const color = (c: 'R' | 'G') => (p: Prompt): Answer | undefined => (p.body.k === 'chooseColor' ? { k: 'chooseColor', color: c } : undefined);

describe('chosen as an ability resolves', () => {
  it('a creature type: only those; each activation chooses anew', () => {
    const horn = readCard('Test Horn', 'Artifact', '{1}', '{0}: Choose a creature type. Creatures you control of the chosen type get +2/+2 until end of turn.');
    const t = playTable({ battlefield: [[placed(horn, {}), placed(elf, {}), placed(ogre, {})], []] });
    const power = (n: string) => chars(t.sc.state, t.sc.lib, t.sc.id(n)).power;
    t.activate(0, 'Test Horn', 0, typed('elf'));
    expect([power('Test Elf'), power('Test Ogre')]).toStrictEqual([3, 3]);
    t.activate(0, 'Test Horn', 0, typed('Ogre'));
    expect([power('Test Elf'), power('Test Ogre')]).toStrictEqual([3, 5]);
  });
  it('a color, against what the permanent itself remembers', () => {
    const ward = readCard('Test Ward', 'Artifact', '{1}', 'As ~ enters, choose a creature type.\n{0}: Choose a color. Destroy all creatures of that color.');
    const t = playTable({ battlefield: [[placed(ward, {})], [placed(elf, {}), placed(ogre, {})]] });
    t.activate(0, 'Test Ward', 1, color('R'));
    expect([t.sc.find('Test Elf').zone, t.sc.find('Test Ogre').zone]).toStrictEqual(['battlefield', 'graveyard']);
  });
  it('a name, compared with a card revealed at random; the others in the hand stay hidden', () => {
    const roll = readCard('Test Scroll', 'Artifact', '{1}', '{0}: Choose a card name, then reveal a card at random from your hand. If that card has the chosen name, ~ deals 2 damage to any target.');
    for (const [name, lost] of [['test elf', 2], ['Test Ogre', 0]] as const) {
      const t = playTable({ hands: [[elf], []], battlefield: [[placed(roll, {})], []] });
      const life = t.sc.state.players[1]?.life ?? 0;
      t.activate(0, 'Test Scroll', 0, both(at1, typed(name)));
      expect(life - (t.sc.state.players[1]?.life ?? 0)).toBe(lost);
    }
    const u = playTable({ hands: [[elf, ogre, grove], []], battlefield: [[placed(roll, {})], []] });
    u.activate(0, 'Test Scroll', 0, both(at1, typed('Nothing')));
    expect(u.sc.state.events.flatMap((x) => (x.e.k === 'reveal' ? [x.e.objs.length] : []))).toStrictEqual([1]);
    // Shown only while the ability resolves (CR 701.20a).
    expect((u.sc.state.zones.hand[0] ?? []).filter((id) => u.sc.state.objects[id]?.revealedTo === 'all')).toHaveLength(0);
  });
  it('a type other than the one named', () => {
    const image = readCard('Test Mask', 'Artifact', '{1}', '{0}: Choose a creature type other than Wall. Target creature becomes that type until end of turn.');
    for (const [said, wall] of [['Wall', false], ['Goblin', false]] as const) {
      const t = playTable({ battlefield: [[placed(image, {}), placed(elf, {})], []] });
      t.activate(0, 'Test Mask', 0, typed(said));
      const { subtypes } = chars(t.sc.state, t.sc.lib, t.sc.id('Test Elf'));
      expect(subtypes.includes('Wall')).toBe(wall);
      if (said === 'Goblin') expect(subtypes).toStrictEqual(['Goblin']);
    }
  });
});

describe('a revealed hand', () => {
  it('all cards of a kind are discarded, by name only those the name could be of (CR 201.4a)', () => {
    const t = playTable({ hands: [[readCard('Test Purge', 'Sorcery', '{1}', 'Target player reveals their hand and discards all nonland cards.')], [elf, grove, page(1)]] });
    t.cast(0, 'Test Purge', at1);
    expect([names(t, 'hand', 1), names(t, 'graveyard', 1)]).toStrictEqual([['Test Grove'], ['Test Elf', 'Test Page 1']]);
    for (const [name, left] of [['Test Elf', ['Test Grove']], ['Test Grove', ['Test Elf', 'Test Elf', 'Test Grove']]] as const) {
      const u = playTable({ hands: [[readCard('Test Therapy', 'Sorcery', '{1}', 'Choose a nonland card name. Target player reveals their hand and discards all cards with that name.')], [elf, elf, grove]] });
      u.cast(0, 'Test Therapy', both(at1, typed(name)));
      expect(names(u, 'hand', 1)).toStrictEqual(left);
    }
  });
  it('"if you don\'t": when nothing was chosen', () => {
    const snare = readCard('Test Snare', 'Sorcery', '{1}', "Target opponent reveals their hand. You may choose a nonland card from it. If you do, that player discards that card. If you don't, that player discards two cards.");
    for (const yes of [true, false]) {
      const t = playTable({ hands: [[snare], [elf, grove, page(1)]] });
      t.cast(0, 'Test Snare', both(at1, (p) => (p.body.k === 'chooseObjects' && p.seat === 0 && p.body.max > 0 ? { k: 'chooseObjects', objs: yes ? [t.sc.id('Test Elf')] : [] } : undefined)));
      expect(names(t, 'graveyard', 1)).toHaveLength(yes ? 1 : 2);
    }
  });
  it('a creature card at random; and an amount by a card revealed at random', () => {
    const t = playTable({ hands: [[readCard('Test Snatch', 'Sorcery', '{1}', 'Target opponent reveals their hand and discards a creature card at random.')], [elf, grove, page(1)]] });
    t.cast(0, 'Test Snatch', at1);
    expect(names(t, 'graveyard', 1)).toStrictEqual(['Test Elf']);
    const u = playTable({ hands: [[readCard('Test Mirth', 'Sorcery', '{1}', "Target opponent reveals a card at random from their hand. You gain life equal to the revealed card's mana value.")], [creature('Test Hulk', '{6}', 6, 6)]] });
    const life = u.sc.state.players[0]?.life ?? 0;
    u.cast(0, 'Test Mirth', at1);
    expect(u.sc.state.players[0]?.life).toBe(life + 6);
  });
});

describe('not read', () => {
  it.each([
    // The target is chosen before the color (CR 601.2c, 602.2b).
    ['{1}: Choose a color. Destroy target creature of the chosen color.', 'Artifact'],
    // Nothing was chosen when it speaks of it.
    ['{1}: Destroy all creatures of the chosen type. Choose a creature type.', 'Artifact'],
    ['{1}: Choose a color. Destroy all creatures of the chosen type.', 'Artifact'],
    ["Target opponent reveals their hand. You choose a nonland card from it. That player discards that card. If you don't, draw a card.", 'Instant'],
  ])('%s', (text, type) => expect(reads(text, type)).toBe(false));
});
