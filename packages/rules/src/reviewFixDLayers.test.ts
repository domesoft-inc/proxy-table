// Filters and layers: what a description compares with the other permanents, and what the layers give (CR 613).
import { describe, expect, it } from 'vitest';
import { allChars, chars } from './characteristics.js';
import { kindsAmong } from './kinds.js';
import { matchesObjectFilter } from './layers.js';
import { aimAt, playTable, readCard } from './testing/play.js';
import type { PlayTable } from './testing/play.js';
import { placed, planeswalker } from './testing/scenario.js';

const being = (name: string, pt = '2/2', text = '', kind = 'Ox', cost = '{2}') => readCard(name, 'Creature — ' + kind, cost, text, pt);
const now = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
const size = (t: PlayTable, name: string) => { const d = now(t, name); return [d.power, d.toughness]; };

describe('"attacking you or a planeswalker you control" with more asked of it', () => {
  it('asks the rest of a creature that attacks the planeswalker too (CR 508.1b)', () => {
    const t = playTable({ battlefield: [[being('Test Odd', '2/2', '', 'Ox', '{3}'), being('Test Even')], [planeswalker('Test Walker', '{3}', 4)]] });
    const walker = t.sc.id('Test Walker');
    t.sc.state.turn.combat = { attackers: ['Test Odd', 'Test Even'].map((n) => ({ id: t.sc.id(n), target: { obj: walker }, defender: 1, blockedBy: [], blocked: false })), blockers: [] } as never;
    const fits = (name: string) => matchesObjectFilter(t.sc.state, { types: ['creature'], attackingYou: 'orWalker', manaValueIs: 'even' }, now(t, name), 1, null, { lib: t.sc.lib });
    expect([fits('Test Odd'), fits('Test Even')]).toStrictEqual([false, true]);
  });
});

describe('a static ability that compares a creature with the others there', () => {
  it('ends, and sees the names as they are (CR 613.5)', () => {
    const lone = readCard('Test Lone', 'Enchantment', '{G}', "Each creature you control that doesn't have the same name as another permanent you control gets +1/+1.");
    const t = playTable({ battlefield: [[lone, being('Test Ox'), being('Test Elk'), being('Test Twin'), being('Test Twin')], [being('Their Ox')]] });
    expect([size(t, 'Test Ox'), size(t, 'Test Elk'), size(t, 'Their Ox')]).toStrictEqual([[3, 3], [3, 3], [2, 2]]);
    expect(allChars(t.sc.state, t.sc.lib).filter((d) => d.name === 'Test Twin').map((d) => d.power)).toStrictEqual([2, 2]);
  });
});

describe('the kinds and types a permanent has', () => {
  it('the creature types of an animated planeswalker are not planeswalker types (CR 205.3j, 205.3m)', () => {
    const d = { types: ['planeswalker'], subtypes: ['Jace', 'Human', 'Soldier'], manaValue: 4 };
    expect([kindsAmong('planeswalkerType', [d]), kindsAmong('planeswalkerType', [{ ...d, types: ['planeswalker', 'creature'] }])]).toStrictEqual([3, 1]);
  });
  it('a changeling that became a Frog alone counts one creature type (CR 205.1a, 613.3)', () => {
    const pride = readCard('Test Pride', 'Enchantment', '{G}', 'Each creature you control gets +1/+1 for each of its creature types, to a maximum of 5.');
    const frog = readCard('Test Croak', 'Instant', '{U}', 'Until end of turn, target creature becomes a Frog.');
    const t = playTable({ battlefield: [[pride, being('Test Shifter', '2/2', 'Changeling', 'Shapeshifter')]], hands: [[frog]] });
    expect(size(t, 'Test Shifter')).toStrictEqual([7, 7]);
    t.cast(0, 'Test Croak', aimAt(['Test Shifter']));
    expect(size(t, 'Test Shifter')).toStrictEqual([3, 3]);
  });
});

describe('abilities given in layer 6', () => {
  it('the activated abilities its keywords stand for are among those another has (CR 702.87a, 702.122a)', () => {
    const mimic = being('Test Mimic', '2/2', '~ has all activated abilities of each other creature with a +1/+1 counter on it.');
    const climber = being('Test Climber', '1/1', 'Level up {1}');
    const t = playTable({ battlefield: [[mimic, placed(climber, { counters: { '+1/+1': 1 } })]] });
    const active = (name: string) => now(t, name).abilities.filter((a) => a.ir.kind === 'activated').length;
    expect([active('Test Climber'), active('Test Mimic')]).toStrictEqual([1, 1]);
  });
  it('an effect that takes abilities from others does not touch what an Equipment was given (CR 613.8a)', () => {
    const give = readCard('Test Forge', 'Enchantment', '{W}', 'Equipment you control have "Equipped creature has flying."');
    const hush = readCard('Test Hush', 'Enchantment', '{U}', 'Creatures your opponents control lose all abilities.');
    const blade = readCard('Test Blade', 'Artifact — Equipment', '{1}', 'Equip {1}');
    const flies = (mine: boolean) => {
      const t = playTable({ battlefield: [[give, being('Test Ox'), placed(blade, { attachedTo: 'Test Ox' }), ...(mine ? [hush] : [])], mine ? [] : [hush]] });
      return [now(t, 'Test Ox').keywords.includes('flying'), now(t, 'Test Ox').partial];
    };
    expect(flies(true)).toStrictEqual([true, false]);
    expect(flies(false)).toStrictEqual([false, true]);
  });
});
