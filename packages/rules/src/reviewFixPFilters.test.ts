// Descriptions that look at another object while the layers are being worked out, and what is counted by kind (CR 613.5, 202.1b).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { kindsAmong } from './kinds.js';
import { attach } from './effects.js';
import { playedWhole, readCard } from './testing/play.js';
import type { PlayTable } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { creature } from './testing/scenario.js';

const keywords = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name)).keywords;
const lone = readCard('Test Lone', 'Enchantment', '{G}', "Each creature you control that doesn't have the same name as another permanent you control gets +1/+1.");
const plate = readCard('Test Plate', 'Artifact — Equipment', '{1}', 'Equip {1}');
const ox = creature('Test Ox', '{1}', 2, 2);

describe('"attached to a creature you control" in an effect that is part of the layers', () => {
  const wings = readCard('Test Wings', 'Enchantment', '{U}', 'Equipment attached to creatures you control have flying.');
  const table = (field: CardSpec[], theirs: CardSpec[] = []): PlayTable => playedWhole({ battlefield: [field, theirs], hands: [[], []] });
  it.each([['alone', [wings]], ['beside an effect that compares every permanent', [wings, lone]]])('%s', (_how, field) => {
    const t = table([...field, plate, ox]);
    expect(keywords(t, 'Test Plate')).not.toContain('flying');
    attach(t.sc.state, t.sc.lib, t.sc.id('Test Plate'), t.sc.id('Test Ox'));
    expect(keywords(t, 'Test Plate')).toContain('flying');
  });
  it('not on a creature of another player', () => {
    const t = table([wings, lone, plate], [ox]);
    attach(t.sc.state, t.sc.lib, t.sc.id('Test Plate'), t.sc.id('Test Ox'));
    expect(keywords(t, 'Test Plate')).not.toContain('flying');
  });
  it('asks what the host is by then, not what is printed on it: a creature an earlier layer gave you (CR 613.5)', () => {
    const t = table([wings, lone, plate], [ox]);
    attach(t.sc.state, t.sc.lib, t.sc.id('Test Plate'), t.sc.id('Test Ox'));
    t.sc.state.effects.push({ id: 'e1', layer: '2', timestamp: 999, source: null, controller: 0, affected: { locked: [t.sc.id('Test Ox')] }, modify: { k: 'control', to: 0 }, cda: false, duration: 'permanent', createdTurn: 1, origin: 'resolved' });
    expect(keywords(t, 'Test Plate')).toContain('flying');
  });
});

describe('different mana costs (CR 202.1b)', () => {
  it('a cost of {0} is one of them; no mana cost is none', () => {
    const d = { subtypes: [], manaValue: 0, manaCost: [] };
    expect([kindsAmong('manaCost', [{ ...d, zeroCost: true }, { ...d, zeroCost: true }]), kindsAmong('manaCost', [d]), kindsAmong('manaCost', [d, { ...d, zeroCost: true }, { ...d, manaCost: [{ kind: 'generic', n: 1 }] }])]).toStrictEqual([1, 0, 2]);
  });
  it('on the table, for an amount of a static ability and of a spell', () => {
    const text = 'the number of different mana costs among artifacts you control';
    const t = playedWhole({
      battlefield: [[readCard('Test Nought', 'Artifact', '{0}', ''), readCard('Test One', 'Artifact', '{1}', ''), readCard('Test Count', 'Creature — Ox', '{1}', '~ gets +X/+X, where X is ' + text + '.', '1/1')], []],
      hands: [[readCard('Test Tally', 'Sorcery', '{1}', 'You gain X life, where X is ' + text + '.')], []],
    });
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Count')).power).toBe(3);
    t.cast(0, 'Test Tally');
    expect(t.life(0)).toBe(42);
  });
});
