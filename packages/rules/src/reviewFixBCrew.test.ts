// "Crews Vehicles as though its power were 2 greater" counts for crewing alone; "saddles Mounts and crews Vehicles ..." for both (CR 702.122a, 702.171a).
import { describe, expect, it } from 'vitest';
import { playableActions } from './casting.js';
import { chars } from './characteristics.js';
import { explainAbility } from './text/explain.js';
import type { PlayTable } from './testing/play.js';
import { playTable, readCard } from './testing/play.js';

const steed = readCard('Test Steed', 'Creature — Horse Mount', '{1}{W}', 'Saddle 3', '5/5');
const wagon = readCard('Test Wagon', 'Artifact — Vehicle', '{2}', 'Crew 3', '4/4');
const can = (t: PlayTable, name: string): boolean => playableActions(t.sc.state, t.sc.lib, 0).some((h) => h.action.t === 'activate' && h.obj === t.sc.id(name));
const at = (t: PlayTable, name: string): number => chars(t.sc.state, t.sc.lib, t.sc.id(name)).abilities.findIndex((a) => a.ir.kind === 'activated');

describe.each([
  ['~ crews Vehicles as though its power were 2 greater.', '1/1', false],
  ['~ saddles Mounts and crews Vehicles as though its power were 2 greater.', '1/1', true],
  ['~ crews Vehicles using its toughness rather than its power.', '1/3', false],
  ['~ saddles Mounts and crews Vehicles using its toughness rather than its power.', '1/3', true],
])('%s', (text, pt, saddles) => {
  const pilot = readCard('Test Pilot', 'Creature — Pilot', '{1}', text, pt);
  it('pays for what it says', () => {
    const t = playTable({ battlefield: [[steed, wagon, pilot], []] });
    // The Mount could crew by itself: it is tapped.
    t.sc.find('Test Steed').status.tapped = true;
    expect([can(t, 'Test Wagon'), can(t, 'Test Steed')]).toStrictEqual([true, saddles]);
    if (!saddles) return;
    t.activate(0, 'Test Steed', at(t, 'Test Steed'));
    expect([t.sc.find('Test Pilot').status.tapped, t.sc.find('Test Steed').designations]).toStrictEqual([true, ['saddled']]);
  });
  it('is explained as what it says', () => { expect(explainAbility(pilot.extra[0]!).toLowerCase().includes('saddle')).toBe(saddles); });
});
