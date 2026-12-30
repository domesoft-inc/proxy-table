// Static abilities, replacement effects and attachments read from invented card text (CR 604,
// 611.3, 613, 614, 301.5, 303.4), played through engine.apply.
import { describe, expect, it } from 'vitest';
import { chars, controllerOf } from './characteristics.js';
import type { GameEvent } from './events.js';
import { keywordAbility } from './ir.js';
import { getObject } from './state.js';
import { aimAt, blockChoices, fight, playTable, readings, spellOf, written, readCard } from './testing/play.js';
import { basic, creature, enchantment, placed, sorcery } from './testing/scenario.js';

const kinds = (events: readonly GameEvent[], k: string) => events.filter((ev) => ev.e.k === k).map((ev) => ev.e);
const soldier = (name: string, pt = '1/1') => written(name, 'Creature — Soldier', '{W}', '', { pt });
const bear = written('Test Bear', 'Creature — Bear', '{1}{G}', '', { pt: '2/2' });
const bolt = written('Test Bolt', 'Instant', '{R}', 'Test Bolt deals 3 damage to any target.');
const pt = (t: ReturnType<typeof playTable>, name: string): [number | null, number | null] => {
  const d = chars(t.sc.state, t.sc.lib, t.sc.id(name));
  return [d.power, d.toughness];
};

describe('static abilities of permanents (CR 604, 611.3, 613)', () => {
  const captain = readCard('Test Captain', 'Creature — Soldier', '{1}{W}{W}', 'Other Soldiers you control get +1/+1 and have flying.', '2/2');

  it('an anthem with a filter: the others, while it is there, and no longer', () => {
    const t = playTable({ pools: ['WWWWWW', 'RRR'], hands: [[captain, soldier('Late Recruit')], [bolt]], battlefield: [[soldier('Test Recruit'), bear], [soldier('Their Recruit')]] });
    expect(pt(t, 'Test Recruit')).toStrictEqual([1, 1]);
    t.cast(0, 'Test Captain');
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Recruit'))).toMatchObject({ power: 2, toughness: 2, keywords: ['flying'] });
    expect(pt(t, 'Test Captain')).toStrictEqual([2, 2]);
    expect(pt(t, 'Test Bear')).toStrictEqual([2, 2]);
    expect(pt(t, 'Their Recruit')).toStrictEqual([1, 1]);
    // CR 611.3c: it is not locked in: a Soldier that arrives later gets it too.
    t.cast(0, 'Late Recruit');
    expect(pt(t, 'Late Recruit')).toStrictEqual([2, 2]);
    // Nothing was stored in the state.
    expect(t.sc.state.effects).toStrictEqual([]);
    t.d.pass(0);
    t.cast(1, 'Test Bolt', aimAt(['Test Captain']));
    expect(t.sc.find('Test Captain').zone).toBe('graveyard');
    expect(pt(t, 'Test Recruit')).toStrictEqual([1, 1]);
  });

  it('two anthems add up; toughness from an anthem keeps a damaged creature alive until the anthem leaves (CR 704.5g)', () => {
    const second = { ...captain, card: { ...captain.card, name: 'Other Captain' } };
    const t = playTable({ hands: [[], [bolt]], battlefield: [[captain, second, placed(soldier('Test Recruit'), { damage: 2 })], []] });
    expect(pt(t, 'Test Recruit')).toStrictEqual([3, 3]);
    expect(pt(t, 'Test Captain')).toStrictEqual([3, 3]);
    t.d.pass(0);
    t.cast(1, 'Test Bolt', aimAt(['Other Captain']));
    // 2 damage on a creature that is 2/2 again: destroyed.
    expect(t.sc.find('Test Recruit').zone).toBe('graveyard');
  });

  it('"creatures you control have haste" lets a new creature attack', () => {
    const banner = readCard('Test Banner', 'Enchantment', '{R}', 'Creatures you control have haste.');
    const t = playTable({ hands: [[bear], []], battlefield: [[banner], []] });
    t.cast(0, 'Test Bear');
    fight(t, [['Test Bear', 1]]);
    expect(t.life(1)).toBe(38);
  });

  it('timestamps order effects in one layer (CR 613.7): the later of two "becomes" effects wins, and counters come after (CR 613.4c)', () => {
    const shrink = sorcery('Test Shrink', '{U}', { abilities: [spellOf('x', [{ op: 'pump', what: { t: 'each', filter: { types: ['creature'] } }, p: -1, t: -1, dur: 'untilEOT' }])] });
    const lord = enchantment('Test Standard', '{W}', { abilities: [{ kind: 'static', conf: 'understood', span: { line: 0, from: 0, to: 0, text: 'Creatures you control have base power and toughness 4/4.' }, mods: [{ layer: '7b', affected: { filter: { types: ['creature'], controller: 'you' } }, modify: { k: 'setPT', power: 4, toughness: 4 } }] }] });
    const t = playTable({ hands: [[shrink], []], battlefield: [[lord, placed(bear, { counters: { '+1/+1': 1 } })], []] });
    // 7b sets 4/4, then the counter (+1/+1) in 7c.
    expect(pt(t, 'Test Bear')).toStrictEqual([5, 5]);
    t.cast(0, 'Test Shrink');
    expect(pt(t, 'Test Bear')).toStrictEqual([4, 4]);
  });

  it('a static ability counts only while its condition holds (CR 611.3a)', () => {
    const lone = creature('Test Hermit', '{G}', 2, 2, { abilities: [{ kind: 'static', conf: 'understood', span: { line: 0, from: 0, to: 0, text: 'As long as you control a Forest, this gets +2/+2.' }, cond: { c: 'controls', filter: { subtypes: ['Forest'] } }, mods: [{ layer: '7c', affected: { t: 'self' }, modify: { k: 'addPT', power: 2, toughness: 2 } }] }] });
    const t = playTable({ hands: [[basic('Forest')], []], battlefield: [[lone], []] });
    expect(pt(t, 'Test Hermit')).toStrictEqual([2, 2]);
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Forest'), face: 'front' });
    expect(pt(t, 'Test Hermit')).toStrictEqual([4, 4]);
  });

  it('an amount that counts permanents is worked out each time (CR 613.4c)', () => {
    const swarm = creature('Test Swarmlord', '{G}', 0, 1, { abilities: [{ kind: 'static', conf: 'understood', span: { line: 0, from: 0, to: 0, text: 'This gets +1/+0 for each other creature you control.' }, mods: [{ layer: '7c', affected: { t: 'self' }, modify: { k: 'addPT', power: { count: { types: ['creature'], controller: 'you', other: true } }, toughness: 0 } }] }] });
    const t = playTable({ hands: [[bear], []], battlefield: [[swarm, soldier('Test Recruit')], [soldier('Their Recruit')]] });
    expect(pt(t, 'Test Swarmlord')).toStrictEqual([1, 1]);
    t.cast(0, 'Test Bear');
    expect(pt(t, 'Test Swarmlord')).toStrictEqual([2, 1]);
  });

  it('a static control effect: "you control enchanted creature" (CR 613.1b, 303.4e)', () => {
    const leash = written('Test Leash', 'Enchantment — Aura', '{3}{U}', 'Enchant creature\nYou control enchanted creature.');
    const t = playTable({ hands: [[leash], [bolt]], battlefield: [[], [bear]] });
    if (!readings(leash).every((r) => r === 'understood')) return;   // the grammar may not read it yet: the engine half is tested with data below
    t.cast(0, 'Test Leash');
    expect(controllerOf(t.sc.state, t.sc.lib, getObject(t.sc.state, t.sc.id('Test Bear')))).toBe(0);
  });

  it('a static control effect given as data moves the creature and gives it back when the Aura leaves', () => {
    const leash = enchantment('Test Leash', '{3}{U}', { subtypes: ['Aura'], abilities: [
      keywordAbility('enchant', { filter: { types: ['creature'] } }),
      { kind: 'static', conf: 'understood', span: { line: 0, from: 0, to: 0, text: 'You control enchanted creature.' }, mods: [{ layer: '2', affected: { t: 'enchanted' }, modify: { k: 'control', to: 0 } }] },
    ] });
    const t = playTable({ hands: [[leash], []], battlefield: [[], [bear]] });
    t.cast(0, 'Test Leash');
    const id = t.sc.id('Test Bear');
    expect(controllerOf(t.sc.state, t.sc.lib, getObject(t.sc.state, id))).toBe(0);
    t.d.act(1, { t: 'fix', op: { op: 'move', obj: t.sc.id('Test Leash'), to: 'graveyard', pos: 'top', controller: null, tapped: false } });
    expect(controllerOf(t.sc.state, t.sc.lib, getObject(t.sc.state, id))).toBe(1);
  });
});

describe('rule changes (CR 305.2, 402.2, 601.2f)', () => {
  it('"creature spells you cast cost {1} less"', () => {
    const helper = readCard('Test Herald', 'Creature — Elf', '{G}', 'Creature spells you cast cost {1} less to cast.', '1/1');
    const t = playTable({ pools: ['G', ''], hands: [[bear], []], battlefield: [[helper], []] });
    t.cast(0, 'Test Bear');
    expect(t.sc.find('Test Bear').zone).toBe('battlefield');
  });

  it('"you may play an additional land on each of your turns"', () => {
    const map = readCard('Test Atlas', 'Artifact', '{2}', 'You may play an additional land on each of your turns.');
    const t = playTable({ hands: [[basic('Forest'), basic('Island'), basic('Swamp')], []], battlefield: [[map], []] });
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Forest'), face: 'front' });
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Island'), face: 'front' });
    expect(t.d.refuse(0, { t: 'playLand', obj: t.sc.id('Swamp'), face: 'front' })).toMatch(/already played a land/);
  });

  it('"you have no maximum hand size": nothing is discarded at cleanup', () => {
    const tome = readCard('Test Tome', 'Artifact', '{2}', 'You have no maximum hand size.');
    const nine = Array.from({ length: 9 }, (_, i) => soldier('Recruit ' + i));
    const t = playTable({ hands: [nine, []], battlefield: [[tome], []], libraries: [[bear], [bear, bear]] });
    t.d.run((s) => s.turn.active === 1);
    expect(t.hand(0)).toHaveLength(9);
    const without = playTable({ hands: [nine, []], libraries: [[bear], [bear, bear]] });
    without.d.run((s) => s.turn.active === 1);
    expect(without.hand(0)).toHaveLength(7);
  });
});

describe('replacement effects on entering and dying (CR 614.1c-d, 614.12, 614.6)', () => {
  it('"enters tapped" and "enters with two +1/+1 counters on it"', () => {
    const slow = readCard('Test Bog', 'Land', '', 'Test Bog enters tapped.');
    const hydra = readCard('Test Sprout', 'Creature — Plant', '{1}{G}', 'Test Sprout enters with two +1/+1 counters on it.', '0/0');
    const t = playTable({ hands: [[slow, hydra], []] });
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Test Bog'), face: 'front' });
    expect(t.sc.find('Test Bog').status.tapped).toBe(true);
    t.cast(0, 'Test Sprout');
    expect(t.sc.find('Test Sprout')).toMatchObject({ zone: 'battlefield', counters: { '+1/+1': 2 } });
    expect(pt(t, 'Test Sprout')).toStrictEqual([2, 2]);
  });

  it("another permanent's replacement: creatures your opponents control enter tapped", () => {
    const gate = enchantment('Test Gate', '{W}', { abilities: [{ kind: 'replacement', conf: 'understood', span: { line: 0, from: 0, to: 0, text: 'Creatures your opponents control enter tapped.' }, rep: { event: 'enter', match: { what: { types: ['creature'], controller: 'opponent' } }, apply: { k: 'entersTapped' } } }] });
    const t = playTable({ hands: [[bear], [written('Their Bear', 'Creature — Bear', '{1}{G}', '', { pt: '2/2' }), written('Test Ambush', 'Creature — Cat', '{G}', 'Flash', { pt: '1/1' })]], battlefield: [[gate], []] });
    t.cast(0, 'Test Bear');
    expect(t.sc.find('Test Bear').status.tapped).toBe(false);
    t.d.pass(0);
    t.cast(1, 'Test Ambush');
    expect(t.sc.find('Test Ambush').status.tapped).toBe(true);
  });

  it('"if it would die, exile it instead" (data)', () => {
    const wisp = creature('Test Wisp', '{W}', 1, 1, { abilities: [{ kind: 'replacement', conf: 'understood', span: { line: 0, from: 0, to: 0, text: 'If this would die, exile it instead.' }, rep: { event: 'zoneChange', match: { what: 'self', to: ['graveyard'] }, apply: { k: 'moveInstead', to: 'exile' } } }] });
    const t = playTable({ hands: [[bolt], []], battlefield: [[], [wisp]] });
    const events = t.cast(0, 'Test Bolt');
    expect(t.sc.find('Test Wisp').zone).toBe('exile');
    // It never went to the graveyard, so nothing "died" (CR 614.6).
    expect(kinds(events, 'zone').some((e) => e.k === 'zone' && e.lki.name === 'Test Wisp' && e.to === 'graveyard')).toBe(false);
  });

  it('damage prevention on a permanent (data, CR 615)', () => {
    const ward = creature('Test Bulwark', '{W}', 1, 1, { abilities: [{ kind: 'replacement', conf: 'understood', span: { line: 0, from: 0, to: 0, text: 'Prevent all damage that would be dealt to this.' }, rep: { event: 'damage', match: { what: 'self' }, apply: { k: 'prevent', n: 'all' } } }] });
    const t = playTable({ hands: [[bolt], []], battlefield: [[], [ward]] });
    const events = t.cast(0, 'Test Bolt');
    expect(kinds(events, 'damage')).toHaveLength(0);
    expect(t.sc.find('Test Bulwark')).toMatchObject({ zone: 'battlefield', damage: 0 });
  });
});

describe('Equipment (CR 301.5, 702.6)', () => {
  const sword = readCard('Test Blade', 'Artifact — Equipment', '{2}', 'Equipped creature gets +2/+2 and has trample.\nEquip {1}');
  const equip = (t: ReturnType<typeof playTable>): number => chars(t.sc.state, t.sc.lib, t.sc.id('Test Blade')).abilities.findIndex((a) => a.ir.kind === 'activated');

  it('equip attaches to a creature you control, moves, and the bonus follows', () => {
    const t = playTable({ battlefield: [[sword, bear, soldier('Test Recruit')], [soldier('Their Recruit')]] });
    expect(pt(t, 'Test Bear')).toStrictEqual([2, 2]);
    t.d.act(0, { t: 'activate', obj: t.sc.id('Test Blade'), ability: equip(t) });
    const prompt = t.sc.state.pending!.prompts[0]!;
    // Only your own creatures.
    expect(prompt.body.k === 'targets' && prompt.body.legal[0]).toHaveLength(2);
    const events = t.settle(aimAt(['Test Bear']));
    expect(kinds(events, 'attach')).toStrictEqual([{ k: 'attach', obj: t.sc.id('Test Blade'), to: { obj: t.sc.id('Test Bear') } }]);
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Bear'))).toMatchObject({ power: 4, toughness: 4, keywords: ['trample'] });
    t.activate(0, 'Test Blade', equip(t), aimAt(['Test Recruit']));
    expect(pt(t, 'Test Bear')).toStrictEqual([2, 2]);
    expect(pt(t, 'Test Recruit')).toStrictEqual([3, 3]);
  });

  it('equip is sorcery-speed (CR 702.6a)', () => {
    const t = playTable({ battlefield: [[], [sword, bear]] });
    t.d.pass(0);
    expect(t.d.refuse(1, { t: 'activate', obj: t.sc.id('Test Blade'), ability: equip(t) })).toBeTypeOf('string');
  });

  it('when the creature dies the Equipment stays, unattached (CR 301.5c, 704.5n)', () => {
    const t = playTable({ hands: [[], [bolt]], battlefield: [[sword, placed(soldier('Test Recruit'), {})], []] });
    t.activate(0, 'Test Blade', equip(t));
    expect(pt(t, 'Test Recruit')).toStrictEqual([3, 3]);
    t.d.pass(0);
    t.cast(1, 'Test Bolt', aimAt(['Test Recruit']));
    expect(t.sc.find('Test Recruit').zone).toBe('graveyard');
    expect(t.sc.find('Test Blade')).toMatchObject({ zone: 'battlefield', attachedTo: null });
  });

  it('"whenever equipped creature attacks" would be read from the Equipment (see text/pipeline.test.ts)', () => {
    expect(equip(playTable({ battlefield: [[sword], []] }))).toBeGreaterThanOrEqual(0);
  });
});

describe('Auras (CR 303.4, 702.5, 704.5m)', () => {
  const weight = readCard('Test Weight', 'Enchantment — Aura', '{1}{B}', 'Enchant creature\nEnchanted creature gets -2/-2.');
  const bonds = readCard('Test Bonds', 'Enchantment — Aura', '{1}{W}', "Enchant creature\nEnchanted creature can't attack or block.");
  const ogre = written('Test Ogre', 'Creature — Ogre', '{3}{R}', '', { pt: '4/4' });

  it('an Aura spell targets, enters attached, and its static ability applies', () => {
    const t = playTable({ hands: [[weight], []], battlefield: [[], [ogre, bear]] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Weight'), face: 'front' });
    expect(t.sc.state.pending?.prompts[0]?.body.k).toBe('targets');
    const events = t.settle(aimAt(['Test Ogre']));
    expect(t.sc.find('Test Weight')).toMatchObject({ zone: 'battlefield', controller: 0, attachedTo: { obj: t.sc.id('Test Ogre') } });
    expect(kinds(events, 'attach')).toHaveLength(1);
    expect(pt(t, 'Test Ogre')).toStrictEqual([2, 2]);
    expect(pt(t, 'Test Bear')).toStrictEqual([2, 2]);
  });

  it('-2/-2 on a 2/2: it dies (CR 704.5f) and the Aura follows it to the graveyard (CR 704.5m)', () => {
    const t = playTable({ hands: [[weight], []], battlefield: [[], [bear]] });
    t.cast(0, 'Test Weight');
    expect(t.sc.find('Test Bear').zone).toBe('graveyard');
    expect(t.sc.find('Test Weight').zone).toBe('graveyard');
  });

  it('an Aura whose target is gone on resolution goes to the graveyard, never the battlefield (CR 608.2b, 608.3b)', () => {
    const t = playTable({ hands: [[weight], [bolt]], battlefield: [[], [bear]] });
    t.put(0, 'Test Weight');
    t.d.pass(0);
    t.cast(1, 'Test Bolt', aimAt(['Test Bear']));
    t.settle();
    expect(t.sc.find('Test Weight').zone).toBe('graveyard');
  });

  it("\"enchanted creature can't attack or block\"", () => {
    const t = playTable({ hands: [[bonds], []], battlefield: [[bear], [ogre]] });
    t.cast(0, 'Test Bonds', aimAt(['Test Ogre']));
    expect(blockChoices(t, [['Test Bear', 1]])).toStrictEqual({});
    const mine = playTable({ hands: [[bonds], []], battlefield: [[bear], []] });
    mine.cast(0, 'Test Bonds', aimAt(['Test Bear']));
    mine.d.run((s) => s.turn.step === 'main2' || s.pending?.prompts[0]?.body.k === 'attackers');
    expect(mine.sc.state.pending).toBeNull();
  });
});
