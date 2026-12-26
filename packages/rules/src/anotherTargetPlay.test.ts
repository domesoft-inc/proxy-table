// "Another target" between the target requirements of one spell or ability (CR 601.2c, 115.3):
// the second may not be what the first is; without the word, the same thing may be chosen twice.
import { describe, expect, it } from 'vitest';
import { legalActions } from './engine.js';
import type { AbilityIR, StepIR, TargetReq } from './ir.js';
import { dataSpan } from './ir.js';
import { firstTargets } from './targetChoice.js';
import { aimAt, playTable, spellOf, written } from './testing/play.js';
import { creature, sorcery } from './testing/scenario.js';

const mine: TargetReq = { what: 'object', filter: { types: ['creature'], controller: 'you' }, min: 1, max: 1, text: 'target creature you control' };
const another: TargetReq = { what: 'object', filter: { types: ['creature'] }, min: 1, max: 1, apart: true, text: 'another target creature' };
const any: TargetReq = { what: 'object', filter: { types: ['creature'] }, min: 1, max: 1, text: 'target creature' };
const fight = (second: TargetReq): StepIR[] => [{ op: 'fight', a: { t: 'target', i: 0, req: mine }, b: { t: 'target', i: 1, req: second } }];
const brawl = (second: TargetReq = another) => sorcery('Test Brawl', '{1}', { abilities: [spellOf('Target creature you control fights another target creature.', fight(second))] });
const bear = creature('Test Bear', '{1}{G}', 2, 2);
const ogre = creature('Test Ogre', '{2}{R}', 3, 3);
const castable = (t: ReturnType<typeof playTable>, name: string): boolean => legalActions(t.sc.state, t.sc.lib, 0).some((h) => h.action.t === 'cast' && h.action.obj === t.sc.id(name));
const targetsPrompt = (t: ReturnType<typeof playTable>) => t.sc.state.pending?.prompts.find((p) => p.body.k === 'targets');

describe('"another target" (CR 601.2c, 115.3)', () => {
  it('the same creature for both is refused, and a different one is taken', () => {
    const t = playTable({ battlefield: [[bear], [ogre]], hands: [[brawl()], []] });
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Brawl'), face: 'front' });
    const p = targetsPrompt(t);
    expect(p).toBeDefined();
    const same = { k: 'targets' as const, chosen: [[{ obj: t.sc.id('Test Bear') }], [{ obj: t.sc.id('Test Bear') }]] };
    expect(t.d.refuse(0, { t: 'answer', prompt: p!.id, answer: same })).toMatch(/another target/);
    t.d.act(0, { t: 'answer', prompt: p!.id, answer: { k: 'targets', chosen: [[{ obj: t.sc.id('Test Bear') }], [{ obj: t.sc.id('Test Ogre') }]] } });
    t.settle();
    expect(t.sc.find('Test Bear').zone).toBe('graveyard');
    expect(t.sc.find('Test Ogre')).toMatchObject({ zone: 'battlefield', damage: 2 });
  });

  it('the default answer is a legal one: not the first creature twice', () => {
    const t = playTable({ battlefield: [[bear], [ogre]], hands: [[brawl()], []] });
    t.cast(0, 'Test Brawl');
    expect(t.sc.find('Test Ogre')).toMatchObject({ zone: 'battlefield', damage: 2 });
  });

  it('with only one creature there is no legal set of targets: the spell cannot be cast', () => {
    const t = playTable({ battlefield: [[bear], []], hands: [[brawl()], []] });
    expect(castable(t, 'Test Brawl')).toBe(false);
    expect(t.d.refuse(0, { t: 'cast', obj: t.sc.id('Test Brawl'), face: 'front' })).toMatch(/no legal target/);
    const two = playTable({ battlefield: [[bear], [ogre]], hands: [[brawl()], []] });
    expect(castable(two, 'Test Brawl')).toBe(true);
  });

  it('without "another" the same creature may be chosen for two different "target"s (CR 115.3)', () => {
    const t = playTable({ battlefield: [[bear], []], hands: [[brawl(any)], []] });
    expect(castable(t, 'Test Brawl')).toBe(true);
    t.cast(0, 'Test Brawl', aimAt(['Test Bear'], ['Test Bear']));
    expect(t.sc.state.zones.stack.length).toBe(0);
  });

  it('a triggered ability whose only choices would be the same thing twice is removed (CR 603.3d)', () => {
    const [read] = written('Reader', 'Creature — Beast', '{1}', 'When ~ enters, draw a card.').extra;
    expect(read?.kind).toBe('triggered');
    const trigger = { ...read, span: dataSpan('When ~ enters, target creature you control fights another target creature.'), effect: { steps: fight(another) } } as AbilityIR;
    const brawler = () => creature('Test Brawler', '{1}', 2, 2, { abilities: [trigger] });
    const t = playTable({ battlefield: [[], []], hands: [[brawler()], []] });
    t.cast(0, 'Test Brawler');
    expect(t.asked.filter((p) => p.body.k === 'targets')).toStrictEqual([]);
    expect(t.sc.find('Test Brawler')).toMatchObject({ zone: 'battlefield', damage: 0 });
    // With a second creature there, the same ability fights it.
    const two = playTable({ battlefield: [[], [ogre]], hands: [[brawler()], []] });
    two.cast(0, 'Test Brawler');
    expect(two.sc.find('Test Ogre')).toMatchObject({ damage: 2 });
  });

  it('firstTargets finds the choice that leaves something for the requirement after it', () => {
    const a = { obj: 'a' }, b = { obj: 'b' };
    expect(firstTargets([any, another], [[a, b], [a]])).toStrictEqual([[b], [a]]);
    expect(firstTargets([any, another], [[a], [a]])).toBeNull();
    expect(firstTargets([any, any], [[a], [a]])).toStrictEqual([[a], [a]]);
  });

  it('firstTargets finds a choice of many targets that the order offered hides', () => {
    const all = Array.from({ length: 18 }, (_x, i) => ({ obj: 'a' + i }));
    const ten: TargetReq = { ...any, min: 10, max: 10, text: 'ten target creatures' };
    const found = firstTargets([ten, another], [all, [all[0]!]]);
    expect(found?.[0]?.length).toBe(10);
    expect(found?.[1]).toStrictEqual([all[0]]);
    expect(found?.[0]).not.toContainEqual(all[0]);
  });

  it('firstTargets says there is none without trying every part of a choice that cannot be completed', () => {
    const all = Array.from({ length: 30 }, (_x, i) => ({ obj: 'a' + i }));
    const every: TargetReq = { ...any, min: 30, max: 30, text: 'thirty target creatures' };
    expect(firstTargets([every, another], [all, all])).toBeNull();
    const most: TargetReq = { ...any, min: 15, max: 15, text: 'fifteen target creatures' };
    expect(firstTargets([most, { ...another, min: 16, max: 16 }], [all, all])).toBeNull();
  });
});
