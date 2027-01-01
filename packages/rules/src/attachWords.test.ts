// What an Aura or Equipment may be attached to, by everything its text says (CR 303.4, 702.5a, 704.5m, 704.5n); spells
// that can't be copied (CR 707.10); counters as a card is turned face up (CR 708.11); entering under an opponent's control (CR 110.2).
import { describe, expect, it } from 'vitest';
import { compileText } from './text/compile.js';
import { explainAbility } from './text/explain.js';
import { chars } from './characteristics.js';
import { findObject, objectsIn } from './state.js';
import { turnUp } from './cloak.js';
import { placed } from './testing/scenario.js';
import { aimAt, playTable, readCard } from './testing/play.js';
import type { PlayTable } from './testing/play.js';

const said = (text: string, type = 'Creature — Beast'): string[] => (readCard('Test Card', type, '{1}', text, type.startsWith('Creature') ? '2/2' : undefined).extra ?? []).map((a) => (a.conf === 'understood' ? explainAbility(a) : a.conf));
const ox = (name = 'Ox', pt = '1/1', type = 'Creature — Ox') => readCard('Test ' + name, type, '{1}', '', pt);
const aura = (name: string, text: string) => readCard('Test ' + name, 'Enchantment — Aura', '{1}', text);
const there = (t: PlayTable, seat: number): string[] => t.names(objectsIn(t.sc.state, 'battlefield').filter((o) => o.controller === seat).map((o) => o.id));
const equip = (t: PlayTable): number => chars(t.sc.state, t.sc.lib, t.sc.id('Test Spear')).abilities.findIndex((a) => a.ir.kind === 'activated');
const on = (t: PlayTable, name: string): string | null => {
  const at = findObject(t.sc.state, t.sc.id(name))?.attachedTo;
  return at && 'obj' in at ? chars(t.sc.state, t.sc.lib, at.obj).name : null;
};

it('reads them and says them back', () => {
  expect(said('Enchant creature with another Aura attached to it', 'Enchantment — Aura')).toEqual(['Enchant creature with another Aura attached to it']);
  expect(said('Test Card can be attached only to a legendary creature.', 'Artifact — Equipment')).toEqual(['~ can be attached only to a legendary creature.']);
  expect(said('Test Card can be attached only to a creature with power 3 or greater.', 'Artifact — Equipment')).toEqual(['~ can be attached only to a creature with power 3 or greater.']);
  expect(said("This spell can't be copied.\nYou gain 1 life.", 'Sorcery')).toEqual(["~ can't be copied.", 'You gain 1 life.']);
  expect(said('As Test Card is turned face up, put five +1/+1 counters on it.')).toEqual(['As ~ is turned face up, put 5 +1/+1 counters on it.']);
  expect(said('Test Card enters under the control of an opponent of your choice.')).toEqual(["As ~ enters, choose an opponent. It enters under that player's control."]);
});
it.each([
  'Test Card can be attached only to a land.',
  'Test Card can be attached only to creatures.',
  "Creature spells you cast can't be copied.",
  'As Test Card is turned face up, put five +1/+1 counters on target creature.',
  'Test Card enters under the control of a player of your choice.',
])('leaves %s', (text) => expect(compileText(text.replaceAll('Test Card', '~'), { isSpell: false }).every((a) => a.conf === 'understood')).toBe(false));

describe('what it is attached to', () => {
  it('"Enchant tapped creature" falls off when the creature untaps, and not before', () => {
    const t = playTable({ hands: [[aura('Chain', 'Enchant tapped creature')], []], battlefield: [[placed(ox(), { tapped: true })], []] });
    t.cast(0, 'Test Chain', aimAt(['Test Ox']));
    expect(on(t, 'Test Chain')).toBe('Test Ox');
    (findObject(t.sc.state, t.sc.id('Test Ox')) as { status: { tapped: boolean } }).status.tapped = false;
    t.d.pass(0);
    expect([there(t, 0), t.names(t.sc.state.zones.graveyard[0] ?? [])]).toEqual([['Test Ox'], ['Test Chain']]);
  });
  it('another Aura: it does not count itself', () => {
    const crown = aura('Crown', 'Enchant creature with another Aura attached to it\nEnchanted creature gets +3/+3.');
    expect(() => playTable({ hands: [[crown], []], battlefield: [[ox()], []] }).cast(0, 'Test Crown', aimAt(['Test Ox']))).toThrow();
    const smash = readCard('Test Smash', 'Sorcery', '{1}', 'Destroy target enchantment.');
    const t = playTable({ hands: [[crown, aura('Band', 'Enchant creature'), smash], []], battlefield: [[ox()], []] });
    t.cast(0, 'Test Band', aimAt(['Test Ox']));
    t.cast(0, 'Test Crown', aimAt(['Test Ox']));
    expect(on(t, 'Test Crown')).toBe('Test Ox');
    t.cast(0, 'Test Smash', aimAt(['Test Band']));
    expect(there(t, 0)).toEqual(['Test Ox']);
  });
  it('an Equipment only on a creature it allows; it comes off when that one shrinks', () => {
    const spear = readCard('Test Spear', 'Artifact — Equipment', '{1}', 'Test Spear can be attached only to a creature with power 3 or greater.\nEquipped creature gets +0/+2.\nEquip {1}');
    const wane = readCard('Test Wane', 'Instant', '{1}', 'Target creature gets -1/-0 until end of turn.');
    const t = playTable({ hands: [[wane], []], battlefield: [[spear, ox('Ox', '3/3'), ox('Mouse')], []] });
    t.activate(0, 'Test Spear', equip(t), aimAt(['Test Mouse']));
    expect(on(t, 'Test Spear')).toBe(null);
    t.activate(0, 'Test Spear', equip(t), aimAt(['Test Ox']));
    expect(on(t, 'Test Spear')).toBe('Test Ox');
    t.cast(0, 'Test Wane', aimAt(['Test Ox']));
    expect(on(t, 'Test Spear')).toBe(null);
    expect(there(t, 0)).toContain('Test Spear');
  });
});

it("a spell that can't be copied is not, another is", () => {
  const twin = readCard('Test Twin', 'Instant', '{1}', 'Copy target instant or sorcery spell. You may choose new targets for the copy.');
  const life = (text: string): number => {
    const t = playTable({ hands: [[readCard('Test Song', 'Sorcery', '{1}', text), twin], []] });
    t.put(0, 'Test Song');
    t.cast(0, 'Test Twin', aimAt(['Test Song']));
    t.settle();
    return t.life(0);
  };
  expect(life('You gain 1 life.')).toBe(42);
  expect(life("This spell can't be copied.\nYou gain 1 life.")).toBe(41);
});

it('five counters as it is turned face up, none when it enters face up', () => {
  const hydra = readCard('Test Hydra', 'Creature — Hydra', '{1}', 'As Test Hydra is turned face up, put five +1/+1 counters on it.\nMorph {3}', '1/1');
  const t = playTable({ hands: [[hydra], []] });
  t.cast(0, 'Test Hydra');
  const obj = findObject(t.sc.state, t.sc.id('Test Hydra')) as Parameters<typeof turnUp>[2];
  expect(obj.counters['+1/+1'] ?? 0).toBe(0);
  obj.status.faceDown = true;
  turnUp(t.sc.state, t.sc.lib, obj);
  expect(chars(t.sc.state, t.sc.lib, obj.id).power).toBe(6);
});

it('it enters under the control of the opponent chosen', () => {
  const spy = readCard('Test Spy', 'Creature — Spy', '{1}', 'Test Spy enters under the control of an opponent of your choice.', '2/2');
  const t = playTable({ players: 3, hands: [[spy], [], []] });
  t.cast(0, 'Test Spy', (p) => (p.body.k === 'choosePlayer' ? { k: 'choosePlayer', seat: 2 } : undefined));
  expect([0, 1, 2].map((s) => there(t, s).length)).toEqual([0, 0, 1]);
});
