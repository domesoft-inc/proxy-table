// Bestow played from invented cards (CR 702.103): cast as an Aura or as a creature, what becomes of it
// when its creature is gone before or after it resolves, copies of it, and what may forbid it.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { legalActions } from './index.js';
import { aimAt, both, playTable, readCard, readings, written, type Chooser, type PlayTable } from './testing/play.js';
import { creature } from './testing/scenario.js';

const spirit = readCard('Test Spirit', 'Enchantment Creature — Spirit', '{1}{W}', 'Bestow {3}{W}\nFlying\nEnchanted creature gets +2/+3 and has flying.', '2/3');
const bear = creature('Test Bear', '{1}{G}', 2, 2);
const ogre = creature('Test Ogre', '{3}{R}', 4, 4);
const doom = readCard('Test Doom', 'Instant', '{0}', 'Destroy target creature.');
const see = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
const on = (t: PlayTable): string[] => t.names(t.sc.state.zones.battlefield).sort();
/** Picks the way whose words hold this. */
const way = (words: string): Chooser => (p) => {
  if (p.body.k !== 'modes') return undefined;
  const at = p.body.texts.findIndex((x) => x.includes(words));
  if (at < 0) throw new Error('no such way: ' + p.body.texts.join(' | '));
  return { k: 'modes', modes: [at] };
};
const bestow = (on_: string): Chooser => both(way('bestowed'), aimAt([on_]));
const offered = (t: PlayTable, name: string): boolean => legalActions(t.sc.state, t.sc.lib, 0).some((h) => h.action.t === 'cast' && t.names([h.obj as string])[0] === name);

describe('bestow (CR 702.103)', () => {
  it('for its mana cost it is a creature, for its bestow cost an Aura that is no creature', () => {
    const up = playTable({ hands: [[spirit], []], battlefield: [[bear], []] });
    up.cast(0, 'Test Spirit', way('mana cost {1}{W}'));
    expect(see(up, 'Test Spirit')).toMatchObject({ types: ['enchantment', 'creature'], subtypes: ['Spirit'], power: 2, toughness: 3, attachedTo: null });
    expect(see(up, 'Test Bear').power).toBe(2);
    const t = playTable({ hands: [[spirit], []], battlefield: [[bear], []] });
    t.cast(0, 'Test Spirit', bestow('Test Bear'));
    expect(see(t, 'Test Spirit')).toMatchObject({ types: ['enchantment'], subtypes: ['Aura'], power: null, toughness: null, attachedTo: { obj: t.sc.id('Test Bear') } });
    expect(see(t, 'Test Bear')).toMatchObject({ power: 4, toughness: 5, keywords: ['flying'] });
  });
  it('is a creature again when what it enchants is gone, and stays (CR 702.103f)', () => {
    const t = playTable({ hands: [[spirit, doom], []], battlefield: [[bear], []] });
    t.cast(0, 'Test Spirit', bestow('Test Bear'));
    t.cast(0, 'Test Doom', aimAt(['Test Bear']));
    expect(on(t)).toStrictEqual(['Test Spirit']);
    expect(see(t, 'Test Spirit')).toMatchObject({ types: ['enchantment', 'creature'], subtypes: ['Spirit'], power: 2, toughness: 3, attachedTo: null });
    expect(t.sc.find('Test Spirit').designations ?? []).toStrictEqual([]);
  });
  it('resolves as a creature when its target is gone before (CR 702.103e, 608.3b)', () => {
    const t = playTable({ hands: [[spirit, doom], []], battlefield: [[bear], []] });
    t.put(0, 'Test Spirit', bestow('Test Bear'));
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Spirit')).subtypes).toStrictEqual(['Aura']);
    t.cast(0, 'Test Doom', aimAt(['Test Bear']));
    expect(on(t)).toStrictEqual(['Test Spirit']);
    expect(see(t, 'Test Spirit')).toMatchObject({ types: ['enchantment', 'creature'], attachedTo: null });
  });
  it('an ordinary Aura goes to the graveyard in both cases (CR 704.5m, 608.2b)', () => {
    const aura = readCard('Test Aura', 'Enchantment — Aura', '{W}', 'Enchant creature\nEnchanted creature gets +2/+3.');
    for (const first of [true, false]) {
      const t = playTable({ hands: [[aura, doom], []], battlefield: [[bear], []] });
      if (first) t.put(0, 'Test Aura', aimAt(['Test Bear'])); else t.cast(0, 'Test Aura', aimAt(['Test Bear']));
      t.cast(0, 'Test Doom', aimAt(['Test Bear']));
      expect(on(t)).toStrictEqual([]);
    }
  });
  it('is not offered with nothing to enchant, and is an Aura for what forbids or reacts to creature spells (CR 702.103d)', () => {
    const bare = playTable({ hands: [[spirit], []] });
    bare.cast(0, 'Test Spirit');
    expect([bare.asked.filter((p) => p.body.k !== 'pay').length, see(bare, 'Test Spirit').types]).toStrictEqual([0, ['enchantment', 'creature']]);
    const ban = readCard('Test Ban', 'Enchantment', '{0}', "Players can't cast creature spells.");
    const none = playTable({ hands: [[spirit], []], battlefield: [[ban], []] });
    expect(offered(none, 'Test Spirit')).toBe(false);
    const only = playTable({ hands: [[spirit], []], battlefield: [[ban, bear], []] });
    expect(offered(only, 'Test Spirit')).toBe(true);
    only.cast(0, 'Test Spirit', aimAt(['Test Bear']));
    expect(see(only, 'Test Bear').power).toBe(4);
    const keen = readCard('Test Keen', 'Enchantment', '{0}', 'Whenever you cast a creature spell, you gain 1 life.');
    const t = playTable({ hands: [[spirit], []], battlefield: [[keen, bear], []] });
    t.cast(0, 'Test Spirit', bestow('Test Bear'));
    expect(t.life(0)).toBe(40);
  });
  it('costs what it says', () => {
    const poor = playTable({ hands: [[spirit], []], battlefield: [[bear], []], pools: ['WWW', ''] });
    poor.cast(0, 'Test Spirit');
    expect(see(poor, 'Test Spirit').types).toStrictEqual(['enchantment', 'creature']);
    const rich = playTable({ hands: [[spirit], []], battlefield: [[bear], []], pools: ['WWWWW', ''] });
    rich.cast(0, 'Test Spirit', bestow('Test Bear'));
    expect(rich.sc.state.players[0]?.pool.length).toBe(1);
  });
  it('a copy of the spell is bestowed too, and so is the token it becomes (CR 702.103c)', () => {
    const twin = readCard('Test Twin', 'Instant', '{0}', 'Copy target spell. You may choose new targets for the copy.');
    const t = playTable({ hands: [[spirit, twin, doom], []], battlefield: [[bear], []] });
    t.put(0, 'Test Spirit', bestow('Test Bear'));
    let aimed = false;
    t.cast(0, 'Test Twin', (p, x) => { if (p.body.k !== 'targets' || aimed) return undefined; aimed = true; return aimAt(['Test Spirit'])(p, x); });
    expect(on(t)).toStrictEqual(['Test Bear', 'Test Spirit', 'Test Spirit']);
    expect(see(t, 'Test Bear').power).toBe(6);
    t.cast(0, 'Test Doom', aimAt(['Test Bear']));
    expect(t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id).power)).toStrictEqual([2, 2]);
  });
  it('the reader: a bestow line needs its cost', () => {
    expect(readings(written('Test A', 'Enchantment Creature — Spirit', '{W}', 'Bestow', { pt: '1/1' }))).not.toStrictEqual(['understood']);
    expect(readings(written('Test A', 'Enchantment Creature — Spirit', '{W}', 'Bestow {3}{W}', { pt: '1/1' }))).toStrictEqual(['understood']);
  });
});

describe('sizes of two counts, for the permanent and what it enchants (CR 613.4c)', () => {
  const text = 'This creature and enchanted creature each get +1/+1 for each creature you control and +1/+1 for each Aura you control.';
  const host = readCard('Test Host', 'Enchantment Creature — Spirit', '{1}{W}', 'Bestow {3}{W}\n' + text, '0/0');
  it('as an Aura it counts for the enchanted creature, as a creature for itself', () => {
    const t = playTable({ hands: [[host, doom], []], battlefield: [[bear, ogre], [ogre]] });
    t.cast(0, 'Test Host', bestow('Test Bear'));
    // Two creatures and one Aura.
    expect(see(t, 'Test Bear')).toMatchObject({ power: 5, toughness: 5 });
    t.cast(0, 'Test Doom', aimAt(['Test Bear']));
    // The ogre and itself, and no Aura.
    expect(see(t, 'Test Host')).toMatchObject({ power: 2, toughness: 2 });
  });
  it('is not read with a second change that counts nothing', () => {
    expect(readings(written('Test A', 'Creature — Bird', '{2}', 'Test A and enchanted creature each get +1/+1 for each creature you control and +1/+1.', { pt: '2/2' }))).not.toStrictEqual(['understood']);
  });
});

describe('bestow when an effect casts the card (CR 118.9a, 601.2b, 702.103a, 702.103d)', () => {
  const cast = (text: string, how: Chooser): PlayTable => {
    const t = playTable({ hands: [[readCard('Test Call', 'Sorcery', '{0}', text), spirit], []], battlefield: [[bear], []] });
    t.cast(0, 'Test Call', (p, x) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : how(p, x)));
    return t;
  };
  const ways = (t: PlayTable): string[] => t.asked.flatMap((p) => (p.body.k === 'modes' ? p.body.texts : []));
  it('for its mana cost: the bestow cost may be paid rather than it', () => {
    const text = 'You may cast an enchantment spell from your hand.';
    const t = cast(text, bestow('Test Bear'));
    expect(ways(t)).toHaveLength(2);
    expect([see(t, 'Test Bear').power, see(t, 'Test Spirit').types]).toStrictEqual([4, ['enchantment']]);
    expect(see(cast(text, way('mana cost')), 'Test Spirit').types).toStrictEqual(['enchantment', 'creature']);
  });
  it('not when a creature spell is asked for, which the Aura spell is not', () => {
    const t = cast('You may cast a creature spell from your hand.', () => undefined);
    expect([ways(t), see(t, 'Test Spirit').types]).toStrictEqual([[], ['enchantment', 'creature']]);
  });
  it('without paying its mana cost: that is the one alternative cost, so it is a creature', () => {
    const t = cast('You may cast an enchantment spell from your hand without paying its mana cost.', () => undefined);
    expect([ways(t), see(t, 'Test Spirit').types, see(t, 'Test Bear').power]).toStrictEqual([[], ['enchantment', 'creature'], 2]);
  });
});
