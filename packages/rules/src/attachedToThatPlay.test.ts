// What is attached to the creature an effect is about, or to what the source is attached to itself (CR 301.5, 303.4, 608.2c).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { isAutomatic } from './effects/automatic.js';
import type { Answer, Prompt } from './prompts.js';
import { playTable, readCard, written, type PlayTable } from './testing/play.js';
import { creature, placed } from './testing/scenario.js';

const reads = (text: string, type = 'Instant'): boolean => { const a = written('Test Words', type, '{1}', text).extra; return a.length > 0 && a.every(isAutomatic); };
const gear = (name: string, text = 'Equip {1}') => readCard(name, 'Artifact — Equipment', '{1}', text);
const at = (t: PlayTable, name: string) => (p: Prompt): Answer | undefined => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id(name) }]] } : undefined);
const zones = (t: PlayTable, ...names: string[]): string[] => names.map((n) => t.sc.find(n).zone);

const board = (spell: ReturnType<typeof readCard>, sword = gear('Test Sword')) => {
  const t = playTable({ hands: [[spell], []], battlefield: [[placed(creature('Test Ox', '{G}', 1, 9), {}), placed(creature('Test Cow', '{G}', 1, 9), {}), placed(sword, {}), placed(gear('Test Shield'), {}), placed(gear('Test Boots'), {})], []] });
  const put = (what: string, on: string): void => { t.sc.find(what).attachedTo = { obj: t.sc.id(on) }; };
  put('Test Sword', 'Test Ox'); put('Test Shield', 'Test Ox'); put('Test Boots', 'Test Cow');
  return t;
};

describe('attached to that creature', () => {
  it('all of it is destroyed, and nothing on another creature', () => {
    const t = board(readCard('Test Slag', 'Sorcery', '{1}', '~ deals 5 damage to target creature. Destroy all Equipment attached to that creature.'));
    t.cast(0, 'Test Slag', at(t, 'Test Ox'));
    expect(zones(t, 'Test Ox', 'Test Sword', 'Test Shield', 'Test Boots')).toStrictEqual(['battlefield', 'graveyard', 'graveyard', 'battlefield']);
  });
  it('the creature and what is on it go at once', () => {
    const t = board(readCard('Test Strip', 'Instant', '{1}', 'Destroy target creature and all Equipment attached to that creature.'));
    t.cast(0, 'Test Strip', at(t, 'Test Ox'));
    expect(zones(t, 'Test Ox', 'Test Sword', 'Test Shield', 'Test Boots')).toStrictEqual(['graveyard', 'graveyard', 'graveyard', 'battlefield']);
  });
  it('the creature alone is the target', () => {
    const t = board(readCard('Test Strip', 'Instant', '{1}', 'Destroy all Auras and Equipment attached to target creature.'));
    t.cast(0, 'Test Strip', at(t, 'Test Cow'));
    expect(zones(t, 'Test Cow', 'Test Sword', 'Test Shield', 'Test Boots')).toStrictEqual(['battlefield', 'battlefield', 'battlefield', 'graveyard']);
  });
  it('up to one of them, chosen as it resolves', () => {
    const t = board(readCard('Test Light', 'Instant', '{1}', '~ deals 6 damage to target creature. Destroy up to one Equipment attached to that creature.'));
    let from: string[] = [];
    t.cast(0, 'Test Light', (p) => { if (p.body.k !== 'chooseObjects') return at(t, 'Test Ox')(p); from = t.names(p.body.from); return { k: 'chooseObjects', objs: [t.sc.id('Test Shield')] }; });
    expect([[...from].sort(), zones(t, 'Test Sword', 'Test Shield')]).toStrictEqual([['Test Shield', 'Test Sword'], ['battlefield', 'graveyard']]);
  });
  it('counted for the creature the source is attached to', () => {
    const t = board(readCard('Test Slag', 'Sorcery', '{1}', 'Draw a card.'), gear('Test Sword', 'Equipped creature gets +1/+0 for each Equipment attached to it.\nEquip {1}'));
    expect([chars(t.sc.state, t.sc.lib, t.sc.id('Test Ox')).power, chars(t.sc.state, t.sc.lib, t.sc.id('Test Cow')).power]).toStrictEqual([3, 1]);
  });
});

describe('not read', () => {
  it.each([
    ['Destroy all Equipment attached to that creature.', 'Instant'],
    ['~ deals 5 damage to target creature. Exile up to one target Equipment attached to that creature.', 'Instant'],   // a target judged by another target
    ['~ deals 5 damage to target creature. Create a 1/1 red Goblin creature token. Destroy all Equipment attached to each creature.', 'Instant'],
  ])('%s', (text, type) => expect(reads(text, type)).toBe(false));
});
