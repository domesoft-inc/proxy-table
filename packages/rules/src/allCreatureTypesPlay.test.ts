// "Gains all creature types", "loses all creature types" (CR 205.3m, 613.1d), a card named after a word its
// text begins with, and mana for each card in an opponent's hand.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { hasSubtype } from './state.js';
import type { Answer, Prompt } from './prompts.js';
import { playTable, readCard, type PlayTable } from './testing/play.js';
import { basic, placed } from './testing/scenario.js';

const elf = readCard('Test Elf', 'Creature — Elf Warrior', '{G}', '', '1/1');
const shape = readCard('Test Shape', 'Creature — Shapeshifter', '{G}', 'Changeling', '1/1');
const at = (t: PlayTable, name: string) => (p: Prompt): Answer | undefined => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id(name) }]] } : undefined);
const is = (t: PlayTable, name: string, kind: string): boolean => hasSubtype(chars(t.sc.state, t.sc.lib, t.sc.id(name)), kind);
const stone = (text: string) => readCard('Test Stone', 'Artifact', '{1}', '{0}: ' + text);

describe('all creature types', () => {
  it('gained, with a size, by a target or by all of yours', () => {
    const t = playTable({ battlefield: [[placed(stone('Until end of turn, creatures you control have base power and toughness 4/4 and gain all creature types.'), {}), placed(elf, {})], [placed(shape, {})]] });
    expect(is(t, 'Test Elf', 'Goblin')).toBe(false);
    t.activate(0, 'Test Stone', 0);
    expect([is(t, 'Test Elf', 'Goblin'), is(t, 'Test Elf', 'Elf'), chars(t.sc.state, t.sc.lib, t.sc.id('Test Elf')).power, chars(t.sc.state, t.sc.lib, t.sc.id('Test Shape')).power]).toStrictEqual([true, true, 4, 1]);
  });
  it('lost, also by one with changeling', () => {
    for (const name of ['Test Elf', 'Test Shape']) {
      const t = playTable({ battlefield: [[placed(stone('Target creature gets +0/+2 and loses all creature types until end of turn.'), {}), placed(elf, {}), placed(shape, {})], []] });
      t.activate(0, 'Test Stone', 0, at(t, name));
      const d = chars(t.sc.state, t.sc.lib, t.sc.id(name));
      expect([is(t, name, 'Elf'), is(t, name, 'Goblin'), d.types, d.toughness]).toStrictEqual([false, false, ['creature'], 3]);
    }
  });
  it('by what an Equipment says', () => {
    const t = playTable({ battlefield: [[placed(readCard('Test Dagger', 'Artifact — Equipment', '{1}', 'Equipped creature gets +1/+1 and is all creature types.\nEquip {2}'), {}), placed(elf, {})], []] });
    t.sc.find('Test Dagger').attachedTo = { obj: t.sc.id('Test Elf') };
    expect([is(t, 'Test Elf', 'Goblin'), chars(t.sc.state, t.sc.lib, t.sc.id('Test Elf')).power]).toStrictEqual([true, 2]);
  });
});

it('mana for each card in the hand of an opponent who is a target', () => {
  const land = basic('Forest', 'Test Grove');
  const t = playTable({ hands: [[readCard('Test Will', 'Sorcery', '{1}', "Add {R} for each card in target opponent's hand.")], [land, land, land]], battlefield: [[], []] });
  const had = t.sc.state.players[0]?.pool.length ?? 0;
  t.cast(0, 'Test Will', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ player: 1 }]] } : undefined));
  expect(t.sc.state.players[0]?.pool).toHaveLength(had - 1 + 3);
  expect(t.hand(1)).toHaveLength(3);
});

it('"Search your library" on a card whose name begins with that word', () => {
  readCard('Search for Dawn', 'Sorcery', '{1}', 'Search your library for a basic land card, put it onto the battlefield, then shuffle.');
});
