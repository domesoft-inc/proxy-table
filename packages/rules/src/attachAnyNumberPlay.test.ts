// "Attach any number of Auras and Equipment you control to target permanent or player" (CR 701.3, 608.2d, 303.4).
import { describe, expect, it } from 'vitest';
import type { PlayTable } from './testing/play.js';
import { aimAt, both, pick, playTable, readCard, readings, say, written } from './testing/play.js';
import { explainAbility } from './text/explain.js';

const words = (text: string): string[] => {
  const s = written('Test Card', 'Creature — Bear', '{1}', text, { pt: '2/2' });
  return s.extra.map((a, i) => (readings(s)[i] === 'understood' ? explainAbility(a) : 'by hand'));
};
const bear = (name = 'Test Bear') => readCard(name, 'Creature — Bear', '{1}', '', '2/2');
const blade = readCard('Test Blade', 'Artifact — Equipment', '{1}', 'Equipped creature gets +1/+1.\nEquip {1}');
const helm = readCard('Test Helm', 'Artifact — Equipment', '{1}', 'Equipped creature gets +0/+2.\nEquip {1}');
const hex = readCard('Test Hex', 'Enchantment — Aura Curse', '{B}', "Enchant player\nAt the beginning of enchanted player's upkeep, that player loses 1 life.");
const on = (t: PlayTable, name: string): string => {
  const o = t.sc.state.zones.battlefield.map((id) => t.sc.state.objects[id]!).find((x) => t.names([x.id])[0] === name);
  const to = o?.attachedTo;
  return !to ? 'nothing' : 'obj' in to ? t.names([to.obj])[0]! : 'player ' + to.player;
};
const byHand = (t: PlayTable): number => t.asked.filter((p) => p.body.k === 'resolveByHand').length;

describe('read, and near misses left by hand', () => {
  it.each([
    ['When this creature enters, you may attach any number of Auras and Equipment you control to target permanent or player.', 'When ~ enters, you may attach any number of Auras and Equipment you control to target permanent or player.'],
    ['When this creature enters, attach any number of Equipment you control to it.', 'When ~ enters, attach any number of Equipment you control to it.'],
    ['When this creature enters, attach any number of creatures you control to it.', 'by hand'],
    ['When this creature enters, attach any number of Equipment you control to two target creatures.', 'by hand'],
  ])('%s', (text, says) => expect(words(text)).toStrictEqual([says]));
});

describe('at the table', () => {
  const smith = (to: string) => readCard('Test Smith', 'Creature — Dwarf', '{1}', 'When this creature enters, you may attach any number of Auras and Equipment you control to ' + to + '.', '1/1');
  it('moves those chosen and only what can go there', () => {
    const t = playTable({ hands: [[smith('target permanent or player')], []], battlefield: [[bear(), blade, helm, hex], [bear('Test Ox')]] });
    t.cast(0, 'Test Smith', both(aimAt(['Test Bear']), say(true), pick('Test Blade')));
    expect([on(t, 'Test Blade'), on(t, 'Test Helm'), byHand(t)]).toEqual(['Test Bear', 'nothing', 0]);
    const asked = t.asked.find((p) => p.body.k === 'chooseObjects');
    expect(asked?.body.k === 'chooseObjects' && t.names([...asked.body.from]).sort()).toEqual(['Test Blade', 'Test Helm']);
  });
  it('a player takes only an Aura that enchants players', () => {
    const t = playTable({ hands: [[hex, smith('target permanent or player')], []], battlefield: [[bear(), blade], []], players: 3 });
    t.cast(0, 'Test Hex', aimAt([1]));
    expect(on(t, 'Test Hex')).toBe('player 1');
    t.cast(0, 'Test Smith', both(aimAt([2]), say(true), pick('Test Hex')));
    expect([on(t, 'Test Hex'), on(t, 'Test Blade'), byHand(t)]).toEqual(['player 2', 'nothing', 0]);
  });
  it('to itself, or not at all', () => {
    const go = (yes: boolean): string[] => {
      const t = playTable({ hands: [[smith('it')], []], battlefield: [[bear(), blade, helm], []] });
      t.cast(0, 'Test Smith', both(say(yes), pick('Test Blade', 'Test Helm')));
      expect(byHand(t)).toBe(0);
      return [on(t, 'Test Blade'), on(t, 'Test Helm')];
    };
    expect(go(true)).toEqual(['Test Smith', 'Test Smith']);
    expect(go(false)).toEqual(['nothing', 'nothing']);
  });
  it('all Equipment on the battlefield, whoever controls it', () => {
    const t = playTable({ hands: [[readCard('Test Master', 'Creature — Human', '{1}', 'When this creature enters, attach all Equipment on the battlefield to it.', '2/2')], []], battlefield: [[bear(), blade], [helm]] });
    t.cast(0, 'Test Master');
    expect([on(t, 'Test Blade'), on(t, 'Test Helm'), byHand(t)]).toEqual(['Test Master', 'Test Master', 0]);
  });
  it('all of several targets, not the first alone', () => {
    const t = playTable({ hands: [[readCard('Test Forge', 'Sorcery', '{1}', 'Attach any number of target Equipment you control to target creature you control.')], []], battlefield: [[bear(), blade, helm], []] });
    t.cast(0, 'Test Forge', aimAt(['Test Blade', 'Test Helm'], ['Test Bear']));
    expect([on(t, 'Test Blade'), on(t, 'Test Helm'), byHand(t)]).toEqual(['Test Bear', 'Test Bear', 0]);
  });
});
