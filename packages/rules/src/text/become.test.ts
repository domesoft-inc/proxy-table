// What the reader makes of "becomes", "loses", base power and toughness (grammar/become.ts), and
// what it leaves alone. The cards are played in ../becomePlay.test.ts.
import { describe, expect, it } from 'vitest';
import { isAutomatic } from '../effects.js';
import type { AbilityIR, StepIR } from '../ir.js';
import { compileText } from './compile.js';
import { explainAbility } from './explain.js';

const one = (text: string, isSpell = false): AbilityIR => {
  const got = compileText(text, { isSpell });
  expect(got, text).toHaveLength(1);
  return got[0] as AbilityIR;
};
const steps = (a: AbilityIR): StepIR[] => (a.kind === 'spell' || a.kind === 'activated' || a.kind === 'triggered' ? a.effect.steps : []);
const mods = (a: AbilityIR): unknown[] => steps(a).flatMap((s) => (s.op === 'become' ? s.mods.map((m) => [m.layer, m.modify.k]) : []));

describe('what a "becomes" changes, layer by layer (CR 613.1d-f, 613.4b, 205.1a-b)', () => {
  it.each<[string, unknown[]]>([
    // CR 205.1a: a creature type alone replaces the creature types; colour and base power and toughness with it.
    ['Target creature becomes a 0/1 Sheep until end of turn.', [['4', 'setTypes'], ['7b', 'setPT']]],
    ['Target creature becomes a green Frog with base power and toughness 1/1 until end of turn.', [['4', 'setTypes'], ['5', 'setColors'], ['7b', 'setPT']]],
    // CR 205.1b: "in addition", "it's still a land" and "artifact creature" keep what it was.
    ["Target land becomes a 3/3 Elemental creature with haste until end of turn. It's still a land.", [['4', 'addTypes'], ['7b', 'setPT'], ['6', 'addAbilities']]],
    ['Target artifact becomes a 2/2 Golem artifact creature until end of turn.', [['4', 'addTypes'], ['7b', 'setPT']]],
    ['Target creature becomes a black Zombie in addition to its other colors and types.', [['4', 'addTypes'], ['5', 'addColors']]],
    ['Target creature loses all abilities and has base power and toughness 1/1 until end of turn.', [['6', 'removeAbilities'], ['7b', 'setPT']]],
    ['Target creature loses flying and reach until end of turn.', [['6', 'removeAbilities']]],
    ['Target creature becomes blue until end of turn.', [['5', 'setColors']]],
    ["Switch target creature's power and toughness until end of turn.", [['7d', 'switchPT']]],
  ])('%s', (text, want) => {
    const a = one(text, true);
    expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
    expect(mods(a)).toStrictEqual(want);
    // What the players are shown reads back as the same thing.
    const again = one(explainAbility(a), true);
    expect(steps(again)).toStrictEqual(steps(a));
  });

  it('a sentence that only gives keywords stays a grant', () => {
    expect(steps(one('Target creature gains flying until end of turn.', true)).map((s) => s.op)).toStrictEqual(['grant']);
  });
});

describe('whose it is and for how long', () => {
  it('a duration the sentence begins with also covers "and becomes ..." (CR 611.2a)', () => {
    const a = one('{2}: Until end of turn, target creature gets +1/+0 and becomes an artifact in addition to its other types.');
    expect(steps(a).map((s) => [s.op, 'dur' in s ? s.dur : null])).toStrictEqual([['pump', 'untilEOT'], ['become', 'untilEOT']]);
  });

  it('"it" after the ability spoke of its own source is that source, not what the event was about', () => {
    const hidden = one('Whenever an opponent plays a land, if Test Thicket is an enchantment, it becomes a 3/2 Elk creature.'.replace('Test Thicket', 'this permanent'));
    expect(steps(hidden).map((s) => (s.op === 'become' ? s.what.t : s.op))).toStrictEqual(['self']);
    const grown = one('{R}: If this creature is a Spirit, it becomes a Spirit Warrior with base power and toughness 4/4.');
    const first = steps(grown)[0];
    expect(first?.op === 'if' && first.then?.steps.map((s) => (s.op === 'become' ? s.what.t : s.op))).toStrictEqual(['self']);
    // The creature that attacked is the event's.
    expect(steps(one('Whenever a creature attacks, it becomes a 1/1 Frog until end of turn.')).map((s) => (s.op === 'become' ? s.what.t : s.op))).toStrictEqual(['it']);
  });

  it('a spell that becomes something is read, and left to the players (the engine changes permanents)', () => {
    const a = one('Whenever you cast a creature spell from your graveyard, it becomes a black Zombie Knight.');
    expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', false]);
  });
});

describe('what is left to the players', () => {
  it.each([
    // As well as its colours, or instead of them? (CR 105.3, 205.1b)
    'Target creature becomes a black Zombie in addition to its other types.',
    // A card type with nothing said of the old ones and no creature type to go by.
    'Target creature becomes an artifact until end of turn.',
    // An artifact type or a land type is no creature type (CR 205.3, 305.7).
    'Target creature becomes a Treasure until end of turn.',
    'Target creature becomes a Forest until end of turn.',
  ])('%s', (text) => {
    const a = one(text, true);
    expect(isAutomatic(a)).toBe(false);
    expect(mods(a)).toStrictEqual([]);
  });

  it('"0070:" is not taken for a loyalty cost', () => {
    const a = one('0070: Target creature loses all abilities until end of turn.');
    expect([a.kind, a.conf]).toStrictEqual(['unread', 'none']);
    const zero = one('0: Target creature loses all abilities until end of turn.');
    expect(zero.kind === 'activated' && zero.loyalty).toBe(0);
  });
});

describe('slips of the pen', () => {
  it('"Creatures with Haste, loose Haste." and "all-abilities" are read; a card called Loose Something keeps its name', () => {
    const a = one('Creatures with Haste, loose Haste.');
    expect(a.kind === 'static' && a.mods).toStrictEqual([{ layer: '6', affected: { filter: { types: ['creature'], keyword: 'haste' } }, modify: { k: 'removeAbilities', which: ['haste'] } }]);
    expect(mods(one('Target creature loses all-abilities until end of turn.', true))).toStrictEqual([['6', 'removeAbilities']]);
    expect(explainAbility(one('Loose Cannon deals 2 damage to any target.', true))).toContain('Loose Cannon');
  });

  it('"Werewolves" are Werewolf creatures', () => {
    const a = one('Werewolves you control get +1/+1.');
    expect(a.kind === 'static' && a.mods).toMatchObject([{ affected: { filter: { subtypes: ['Werewolf'], controller: 'you' } } }]);
  });
});
