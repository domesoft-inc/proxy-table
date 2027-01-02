// One that may only attack alone against those that may only attack beside another: who obeys the most requirements (CR 506.5, 508.1c, 508.1d).
import { describe, expect, it } from 'vitest';
import { playTable, readCard } from './testing/play.js';
import { creature, placed, type CardSpec, type Placement } from './testing/scenario.js';

const KEEN = ' attacks each combat if able.';
const beast = (name: string, text: string): CardSpec => readCard(name, 'Creature — Beast', '{1}', text, '2/2');
const lone = beast('Test Loner', 'Test Loner can only attack alone.\nTest Loner' + KEEN);
const shy = (n: string): CardSpec => beast('Test Shy ' + n, `Test Shy ${n} can't attack alone.\nTest Shy ${n}${KEEN}`);
const goad = (on: string, n = ''): Placement => placed(readCard('Test Goad ' + on + n, 'Enchantment — Aura', '{1}', 'Enchant creature\nEnchanted creature' + KEEN), { attachedTo: on });
const ox = creature('Test Ox', '{1}', 2, 2);

const ask = (mine: Placement[], theirs: Placement[] = []) => {
  const t = playTable({ battlefield: [mine, theirs] });
  t.d.run((s) => s.pending?.prompts[0]?.body.k === 'attackers');
  const p = t.sc.state.pending!.prompts[0]!;
  return {
    suggested: p.default?.k === 'attackers' ? t.names(p.default.attacks.map((a) => a.id)).sort() : [],
    act: (...names: string[]) => () => { t.d.act(0, { t: 'answer', prompt: p.id, answer: { k: 'attackers', attacks: names.map((n) => ({ id: t.sc.id(n), target: { player: 1 } })) } }); },
  };
};

describe('creatures that cannot attack alone beside one that can only attack alone', () => {
  it('the pair obeys more than the one: it attacks', () => {
    const board = [lone, shy('A'), shy('B')];
    expect(ask(board).suggested).toStrictEqual(['Test Shy A', 'Test Shy B']);
    expect(ask(board).act('Test Loner')).toThrow('Test Shy A attacks this combat if able');
    expect(ask(board).act()).toThrow('attacks this combat if able');
    expect(ask(board).act('Test Shy A', 'Test Shy B')).not.toThrow();
  });
  it('on a tie either will do', () => {
    const board = [lone, goad('Test Loner'), shy('A'), shy('B')];
    expect(ask(board).act('Test Loner')).not.toThrow();
    expect(ask(board).act('Test Shy A', 'Test Shy B')).not.toThrow();
    expect(ask(board).act('Test Shy A')).toThrow("can't attack unless");
  });
  it('where the one obeys more, it attacks', () => {
    const board = [lone, goad('Test Loner'), goad('Test Loner', ' again'), shy('A'), shy('B')];
    expect(ask(board).suggested).toStrictEqual(['Test Loner']);
    expect(ask(board).act('Test Shy A', 'Test Shy B')).toThrow('Test Loner attacks this combat if able');
  });
  it('a companion nothing tells to attack comes along where that obeys more, and only where it must', () => {
    const board = [lone, shy('A'), goad('Test Shy A'), ox];
    expect(ask(board).suggested).toStrictEqual(['Test Ox', 'Test Shy A']);
    expect(ask(board).act('Test Loner')).toThrow('attacks this combat if able');
    expect(ask([lone, shy('A'), shy('B'), ox]).suggested).toStrictEqual(['Test Shy A', 'Test Shy B']);
  });
  it('with no companion there is nothing it could obey', () => {
    expect(ask([lone, shy('A'), goad('Test Shy A')]).suggested).toStrictEqual(['Test Loner']);
  });
  it('nor where only one creature can attack each combat', () => {
    const law = readCard('Test Law', 'Enchantment', '{1}', 'No more than one creature can attack each combat.');
    expect(ask([lone, shy('A'), shy('B')], [law]).suggested).toStrictEqual(['Test Loner']);
  });
  it('where no creature attacks alone they are still left to the players', () => {
    expect(ask([shy('A'), shy('B')]).act()).not.toThrow();
  });
  describe('where no more than two creatures can attack each combat', () => {
    const two = readCard('Test Gate', 'Enchantment', '{1}', 'No more than two creatures can attack each combat.');
    it('beside a rule that all attack if one does, the pair that obeys the most is a legal attack', () => {
      const all = readCard('Test Law', 'Enchantment', '{1}', 'If a creature an opponent controls attacks, all creatures that opponent controls attack if able.');
      const board = [lone, shy('A'), shy('B'), ox];
      expect(ask(board, [two, all]).suggested).toStrictEqual(['Test Shy A', 'Test Shy B']);
      expect(ask(board, [two, all]).act('Test Shy A', 'Test Shy B')).not.toThrow();
      expect(ask(board, [two, all]).act('Test Shy A', 'Test Ox')).toThrow('attacks this combat if able');
      expect(ask(board, [two, all]).act('Test Loner')).toThrow('attacks this combat if able');
    });
    it('the companion one needs comes before another that obeys less', () => {
      const page = beast('Test Page', "Test Page can't attack unless a Knight is also attacking.\nTest Page" + KEEN);
      const keen = beast('Test Keen', 'Test Keen' + KEEN);
      const knight = readCard('Test Sir', 'Creature — Knight', '{1}', '', '2/2');
      const board = [lone, goad('Test Loner'), page, goad('Test Page'), goad('Test Page', ' again'), keen, knight];
      expect(ask(board, [two]).suggested).toStrictEqual(['Test Page', 'Test Sir']);
      expect(ask(board, [two]).act('Test Loner')).toThrow('Test Page attacks this combat if able');
      expect(ask(board, [two]).act('Test Page', 'Test Sir')).not.toThrow();
      // With room for three, all of them.
      expect(ask(board).suggested).toStrictEqual(['Test Keen', 'Test Page', 'Test Sir']);
    });
  });
});
