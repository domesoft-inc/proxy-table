// Faults found by a third round of playing every card the reader calls automatic, this time on a table
// set up for what each ability needs. One play for each shape, with invented cards, on a table that
// throws as soon as anything is left to the players.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { aimAt, playedWhole, readCard } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { basic } from './testing/scenario.js';

const woods = (): CardSpec[] => Array.from({ length: 12 }, (_x, i) => basic('Forest', 'Spare Wood ' + i));
const libraries = (): CardSpec[][] => [woods(), woods()];
const bear = (name: string, pt = '2/2'): CardSpec => readCard(name, 'Creature — Bear', '{G}', '', pt);
const kill = (): CardSpec => readCard('Test Doom', 'Instant', '{B}', 'Destroy target creature.');
const of = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name, { zone: 'battlefield' }));

/** Casts an Aura on a creature and stops with its enters ability on the stack; offered: what each target prompt of that ability offered. */
function withAbility(text: string, on: string, choose: Chooser): { t: PlayTable; offered: (string | number)[][] } {
  const t = playedWhole({ libraries: libraries(), hands: [[kill(), readCard('Test Ties', 'Enchantment — Aura', '{R}', 'Enchant creature\n' + text)], []], battlefield: [[bear('Test Cub')], [bear('Test Foe', '4/4')]] });
  const offered: (string | number)[][] = [];
  t.put(0, 'Test Ties', aimAt([on]));
  for (let i = 0; i < 40; i++) {
    const state = t.sc.state;
    const prompt = state.pending?.prompts[0];
    if (prompt) {
      if (prompt.body.k === 'targets') offered.push((prompt.body.legal[0] ?? []).map((x) => ('obj' in x ? t.names([x.obj])[0] as string : x.player)));
      t.d.act(prompt.seat, { t: 'answer', prompt: prompt.id, answer: choose(prompt, t) ?? prompt.default });
    } else if (state.objects[state.zones.stack.at(-1) ?? '']?.kind === 'ability') return { t, offered };
    else t.d.pass(state.turn.priority as number);
  }
  throw new Error('the ability was never put on the stack');
}

describe('the enters ability of an Aura whose creature has died since (CR 608.2h)', () => {
  const dies = (text: string, choose: Chooser): PlayTable => {
    const { t } = withAbility(text, 'Test Cub', choose);
    t.cast(0, 'Test Doom', aimAt(['Test Cub']));
    return t;
  };
  it('the creature deals its damage all the same, as it last was', () => {
    expect(dies('When Test Ties enters, enchanted creature deals 3 damage to any other target.', aimAt([1])).life(1)).toBe(37);
    expect(dies('When Test Ties enters, enchanted creature deals damage equal to its power to any other target.', aimAt([1])).life(1)).toBe(38);
  });
  it('its toughness is still known', () => {
    expect(dies("When Test Ties enters, you gain life equal to enchanted creature's toughness.", () => undefined).life(0)).toBe(42);
  });
  it('it fights nobody (CR 701.14b)', () => {
    const t = dies('When Test Ties enters, enchanted creature fights target creature an opponent controls.', aimAt(['Test Foe']));
    expect(t.sc.find('Test Foe').damage).toBe(0);
  });
  it('the creature still there does as before', () => {
    const { t } = withAbility('When Test Ties enters, enchanted creature deals damage equal to its power to any other target.', 'Test Cub', aimAt(['Test Foe']));
    t.settle();
    expect(t.sc.find('Test Foe').damage).toBe(2);
    expect(of(t, 'Test Cub').power).toBe(2);
  });
  it('an Equipment on nothing: nothing deals the damage', () => {
    const t = playedWhole({ libraries: libraries(), battlefield: [[readCard('Test Rod', 'Artifact — Equipment', '{1}', '{1}: Equipped creature deals 2 damage to any target.\nEquip {1}')], []] });
    t.activate(0, 'Test Rod', 0, aimAt([1]));
    expect(t.life(1)).toBe(40);
  });
});

describe('"any other target" of what an enchanted creature deals (CR 115.4)', () => {
  it('is any but that creature', () => {
    const { offered } = withAbility('When Test Ties enters, enchanted creature deals 3 damage to any other target.', 'Test Cub', aimAt([1]));
    expect(offered).toStrictEqual([['Test Foe', 0, 1]]);
  });
  it('"any target" may be the creature itself', () => {
    const { offered } = withAbility('When Test Ties enters, enchanted creature deals 3 damage to any target.', 'Test Cub', aimAt([1]));
    expect(offered).toStrictEqual([['Test Cub', 'Test Foe', 0, 1]]);
  });
  it('"fights another target creature" is another than the enchanted one', () => {
    // (The one creature it can be is taken without asking.)
    const { t, offered } = withAbility('When Test Ties enters, enchanted creature fights another target creature.', 'Test Cub', () => undefined);
    t.settle();
    expect(offered).toStrictEqual([]);
    expect(t.sc.find('Test Foe').damage).toBe(2);
  });
});

describe('tokens known by name alone', () => {
  const named = (name: string) => playedWhole({ libraries: libraries(), hands: [[readCard('Test Makers', 'Sorcery', '{G}', 'Create two ' + name + ' tokens.')], []] });
  it('a Walker token is a 2/2 black Zombie (CR 111.10d)', () => {
    const t = named('Walker');
    t.cast(0, 'Test Makers');
    const made = t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id));
    expect(made.map((d) => [d.name, d.types, d.subtypes, d.colors, d.power, d.toughness])).toStrictEqual(Array.from({ length: 2 }, () => ['Walker', ['creature'], ['Zombie'], ['B'], 2, 2]));
  });
  it('a Vibranium token is indestructible and taps for {C}, a Heartwood token is red and green (CR 111.10w, 111.10x)', () => {
    const t = named('Vibranium');
    t.cast(0, 'Test Makers');
    const v = chars(t.sc.state, t.sc.lib, t.sc.state.zones.battlefield[0] as string);
    expect([v.types, v.keywords, v.abilities.some((a) => a.ir.kind === 'activated' && a.ir.mana)]).toStrictEqual([['artifact'], ['indestructible'], true]);
    const u = named('Heartwood');
    u.cast(0, 'Test Makers');
    const h = chars(u.sc.state, u.sc.lib, u.sc.state.zones.battlefield[0] as string);
    expect([h.types, [...h.colors].sort()]).toStrictEqual([['artifact'], ['G', 'R']]);
  });
});
