// "Becomes the color / creature type / basic land type of your choice", "becomes an Island" (CR 105.3, 205.1a, 305.7, 608.2d), played through the engine.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { isAutomatic } from './effects/automatic.js';
import { explainAbility } from './text/explain.js';
import { aimAt, both, playTable, readCard, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, placed } from './testing/scenario.js';

type Read = { extra: Parameters<typeof isAutomatic>[0][] };
const read = (text: string): Read => written('Test Words', 'Artifact', '{1}', text) as unknown as Read;
const reads = (text: string): boolean => read(text).extra.every(isAutomatic);
const said = (text: string): string => read(text).extra.map((a) => explainAbility(a)).join(' ');
const color = (c: 'W' | 'U' | 'B' | 'R' | 'G'): Chooser => (p) => (p.body.k === 'chooseColor' ? { k: 'chooseColor', color: c } : undefined);
const type = (name: string): Chooser => (p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type: name } : undefined);
const cave = readCard('Test Cave', 'Land — Gate', '', '{T}: You gain 1 life.');
const table = (text: string): PlayTable => playTable({ battlefield: [
  [placed(readCard('Test Lens', 'Artifact', '{1}', '{0}: ' + text), {}), placed(creature('Test Ox', '{1}{G}', 2, 2), {}), placed(cave, {}), placed(basic('Forest', 'Test Grove'), {})], []] });
const is = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));

describe('of your choice', () => {
  it('a color, chosen as it resolves', () => {
    const t = table('Target creature becomes the color of your choice until end of turn.');
    t.activate(0, 'Test Lens', 0, both(aimAt(['Test Ox']), color('U')));
    expect(is(t, 'Test Ox').colors).toStrictEqual(['U']);
  });
  it('a creature type, in place of those it had; its size grows in the same sentence', () => {
    const t = playTable({ battlefield: [[placed(readCard('Test Shifter', 'Creature — Illusion', '{1}', '{0}: Test Shifter gets +1/+1 and becomes the creature type of your choice until end of turn.', '2/2'), {})], []] });
    t.activate(0, 'Test Shifter', 0, type('goblin'));
    const d = is(t, 'Test Shifter');
    expect([d.subtypes, d.power]).toStrictEqual([['Goblin'], 3]);
  });
  it('a basic land type: it makes that mana and has lost what its text said (CR 305.7)', () => {
    const t = table('Target land becomes the basic land type of your choice until end of turn.');
    t.activate(0, 'Test Lens', 0, both(aimAt(['Test Cave']), type('Island')));
    const d = is(t, 'Test Cave');
    expect([d.subtypes, d.types, d.abilities.length]).toStrictEqual([['Island'], ['land'], 1]);
    expect(d.abilities[0]!.ir).toMatchObject({ kind: 'activated', mana: true, effect: { steps: [{ op: 'addMana', choices: [['U']] }] } });
  });
  it('in addition to its other types it keeps them all', () => {
    const t = table('Until end of turn, target land you control becomes the basic land type of your choice in addition to its other types.');
    t.activate(0, 'Test Lens', 0, both(aimAt(['Test Cave']), type('Swamp')));
    const d = is(t, 'Test Cave');
    expect([[...d.subtypes].sort(), d.abilities.length]).toStrictEqual([['Gate', 'Swamp'], 2]);
  });
  it('one of two that are named', () => {
    const t = table('Target land becomes a Plains or an Island until end of turn.');
    t.activate(0, 'Test Lens', 0, both(aimAt(['Test Grove']), type('Island')));
    const asked = t.asked.find((p) => p.body.k === 'chooseType')!;
    expect(asked.body.k === 'chooseType' ? asked.body.options : []).toStrictEqual(['Plains', 'Island']);
    expect(is(t, 'Test Grove').subtypes).toStrictEqual(['Island']);
  });
});

describe('"becomes a Swamp"', () => {
  it('nothing is asked; a creature type of a land that is a creature stays', () => {
    const t = playTable({ battlefield: [[placed(readCard('Test Lens', 'Artifact', '{1}', '{0}: Target land becomes a Swamp until end of turn.'), {}), placed(readCard('Test Dryad', 'Land Creature — Forest Dryad', '', '', '1/1'), {})], []] });
    t.activate(0, 'Test Lens', 0, aimAt(['Test Dryad']));
    expect([...is(t, 'Test Dryad').subtypes].sort()).toStrictEqual(['Dryad', 'Swamp']);
    expect(t.asked.some((p) => p.body.k === 'chooseType')).toBe(false);
  });
});

describe('a duration said first', () => {
  it('is that of both (CR 611.2a)', () => {
    const t = table('Until end of turn, all creatures become black and all lands become Swamps.');
    t.activate(0, 'Test Lens', 0);
    expect([is(t, 'Test Ox').colors, is(t, 'Test Grove').subtypes]).toStrictEqual([['B'], ['Swamp']]);
    expect(t.sc.state.effects.map((e) => e.duration)).toStrictEqual([t.sc.state.effects[0]!.duration, t.sc.state.effects[0]!.duration]);
    expect(JSON.stringify(t.sc.state.effects[0]!.duration)).not.toContain('permanent');
  });
});

describe('the words', () => {
  it('are said back', () => {
    expect(said('{0}: Target creature becomes the color of your choice until end of turn.')).toMatch(/target creature becomes the color of your choice until end of turn/i);
    expect(said('{0}: Target land becomes a Plains or an Island until end of turn.')).toMatch(/target land becomes a Plains or an Island until end of turn/i);
    expect(said('{0}: Target land becomes a Swamp until end of turn.')).toMatch(/target land becomes a Swamp until end of turn/i);
  });
  it('and close ones stay by hand', () => {
    expect(reads('{0}: Target creature becomes a Swamp until end of turn.')).toBe(false);
    expect(reads('{0}: Target creature becomes the basic land type of your choice until end of turn.')).toBe(false);
    expect(reads('{0}: Target spell or permanent becomes the basic land type of your choice until end of turn.')).toBe(false);
    expect(reads('{0}: Target land becomes a Gate until end of turn.')).toBe(false);
    expect(reads('Lands you control become the color of your choice.')).toBe(false);
  });
});
