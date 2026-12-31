// Station (CR 702.184) and station symbols (CR 722), played with invented cards.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { legalActions } from './engine.js';
import { countersOf, playTable, readCard, readings, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, placed } from './testing/scenario.js';

const hauler = readCard('Test Hauler', 'Artifact — Spacecraft', '{3}',
  "Station (Tap another creature you control: Put charge counters equal to its power on this Spacecraft. Station only as a sorcery. It's an artifact creature at 6+.)\n3+ | Whenever you cast an artifact spell, draw a card.\n6+ | Flying\nThis Spacecraft gets +1/+0 for each artifact you control.", '2/5');
const ogre = readCard('Test Ogre', 'Creature — Ogre', '{2}{R}', '', '3/3');
const cog = readCard('Test Cog', 'Artifact', '{1}', '');
const taps = (name: string): Chooser => (p, t) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [t.sc.id(name)] } : undefined);
const now = (t: PlayTable, name = 'Test Hauler') => chars(t.sc.state, t.sc.lib, t.sc.id(name));
/** The place of the station ability among those the engine offers. */
const stationOf = (t: PlayTable, name = 'Test Hauler'): number | undefined => {
  const h = legalActions(t.sc.state, t.sc.lib, 0).find((x) => x.action.t === 'activate' && x.action.obj === t.sc.id(name));
  return h?.action.t === 'activate' ? h.action.ability : undefined;
};
const station = (t: PlayTable, by: string): void => { t.activate(0, 'Test Hauler', stationOf(t) as number, taps(by)); };

describe('station', () => {
  it('taps another creature, also one that just came, for counters equal to its power', () => {
    const t = playTable({ battlefield: [[hauler, placed(ogre, { sick: true })], []] });
    station(t, 'Test Ogre');
    expect([countersOf(t, 'Test Hauler', 'charge'), t.sc.find('Test Ogre').status.tapped]).toStrictEqual([3, true]);
    expect(stationOf(t)).toBeUndefined();
  });
  it('abilities and the creature come at their own numbers of counters', () => {
    const t = playTable({ battlefield: [[hauler, ogre, readCard('Other Ogre', 'Creature — Ogre', '{2}{R}', '', '3/3')], []], hands: [[cog, readCard('Second Cog', 'Artifact', '{1}', '')], []], libraries: [[basic('Forest', 'A Forest'), basic('Forest', 'B Forest')], []] });
    t.cast(0, 'Test Cog');
    expect(t.hand(0)).toHaveLength(1);                        // no counters: the trigger is not there yet
    station(t, 'Test Ogre');
    expect(now(t).types).not.toContain('creature');
    t.cast(0, 'Second Cog');
    expect(t.hand(0)).toHaveLength(1);                        // drew one
    station(t, 'Other Ogre');
    const c = now(t);
    expect(countersOf(t, 'Test Hauler', 'charge')).toBe(6);
    expect([c.types.includes('creature'), c.types.includes('artifact'), c.power, c.toughness]).toStrictEqual([true, true, 5, 5]);   // 2 and one for each of three artifacts
    expect(c.keywords.includes('flying')).toBe(true);
  });
  it('a Spacecraft with no power and toughness never becomes a creature', () => {
    const scout = readCard('Test Sphere', 'Artifact — Spacecraft', '{2}', 'Station\n3+ | Artifact creatures you control have flying.');
    const t = playTable({ battlefield: [[scout, ogre, readCard('Test Drone', 'Artifact Creature — Construct', '{2}', '', '1/1')], []] });
    const flies = (): boolean => now(t, 'Test Drone').keywords.includes('flying');
    expect(flies()).toBe(false);
    t.activate(0, 'Test Sphere', stationOf(t, 'Test Sphere') as number, taps('Test Ogre'));
    expect([flies(), now(t, 'Test Sphere').types.includes('creature')]).toStrictEqual([true, false]);
  });
  it('a line beside a symbol that is not read stays by hand, and the others still work', () => {
    expect(readings(written('Test Odd', 'Artifact — Spacecraft', '{2}', 'Station\n2+ | Whenever you frobnicate, draw a card.\n4+ | Flying', { pt: '1/1' }))).toStrictEqual(['understood', 'none', 'understood', 'understood']);
  });
});
