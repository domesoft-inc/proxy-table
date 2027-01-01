// Counters put on another permanent as they were (CR 122.8), moved in any number (CR 122.5), a choice among
// what got one, and sunburst given to a spell (CR 702.44).
import { describe, expect, it } from 'vitest';
import type { Chooser } from './testing/play.js';
import { aimAt, countersOf, playTable, readCard, readings, written } from './testing/play.js';
import { creature } from './testing/scenario.js';

const kill = readCard('Test Bolt', 'Instant', '{W}', 'Destroy target creature.');
const guard = readCard('Test Guard', 'Enchantment', '{2}{W}', 'Whenever a permanent you control leaves the battlefield, if it had counters on it, put those counters on target permanent you control.\n{4}{W}: Move any number of counters from target permanent you control onto a second target permanent you control.');
const ant = creature('Test Ant', '{G}', 1, 1);
const bee = creature('Test Bee', '{G}', 1, 1);
const cow = creature('Test Cow', '{G}', 1, 1);

describe('"put those counters on target permanent you control"', () => {
  const table = () => playTable({ battlefield: [[guard, ant, bee], [cow]], hands: [[kill], []] });
  const aim = (dead: string): Chooser => (p, t) => aimAt([t.sc.find(dead).zone === 'battlefield' ? dead : 'Test Bee'])(p, t);
  it('as many of each kind as it had', () => {
    const t = table();
    Object.assign(t.sc.find('Test Ant').counters, { '+1/+1': 2, charge: 3 });
    t.cast(0, 'Test Bolt', aim('Test Ant'));
    expect([countersOf(t, 'Test Bee'), countersOf(t, 'Test Bee', 'charge')]).toStrictEqual([2, 3]);
  });
  it('without counters nothing triggers, nor for what an opponent controls', () => {
    const t = table();
    t.sc.find('Test Cow').counters['+1/+1'] = 2;
    t.cast(0, 'Test Bolt', aim('Test Cow'));
    expect(countersOf(t, 'Test Bee')).toBe(0);
    const u = table();
    u.cast(0, 'Test Bolt', aim('Test Ant'));
    expect(u.asked.filter((p) => p.body.k === 'targets')).toHaveLength(1);
  });
  it('is not read of something that did not leave', () => {
    expect(readings(written('Test Odd', 'Creature — Cat', '{W}', 'Whenever ~ attacks, put its counters on target creature.', { pt: '1/1' }))).not.toContain('understood');
  });
});

describe('"Move any number of counters"', () => {
  it('asks for a number of each kind', () => {
    const t = playTable({ battlefield: [[guard, ant, bee], []] });
    Object.assign(t.sc.find('Test Ant').counters, { '+1/+1': 3, charge: 2 });
    t.activate(0, 'Test Guard', 1, (p, x) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n: p.title.includes('charge') ? 0 : 2 } : aimAt(['Test Ant'], ['Test Bee'])(p, x)));
    expect([countersOf(t, 'Test Ant'), countersOf(t, 'Test Ant', 'charge'), countersOf(t, 'Test Bee'), countersOf(t, 'Test Bee', 'charge')]).toStrictEqual([1, 2, 2, 0]);
  });
});

describe('"Proliferate, then choose any number of permanents you control that had a counter put on them this way"', () => {
  const ripple = readCard('Test Ripple', 'Instant', '{1}{U}', 'Proliferate, then choose any number of permanents you control that had a counter put on them this way. Those permanents phase out.');
  const play = (chosen: string[]) => {
    const t = playTable({ battlefield: [[ant, bee, creature('Test Dog', '{G}', 1, 1)], [cow]], hands: [[ripple], []] });
    for (const n of ['Test Ant', 'Test Bee', 'Test Cow']) t.sc.find(n).counters['+1/+1'] = 1;
    const offers: string[][] = [];
    t.cast(0, 'Test Ripple', (p, x) => {
      if (p.body.k !== 'chooseObjects') return undefined;
      offers.push(x.names(p.body.from));
      const want = offers.length === 1 ? ['Test Ant', 'Test Cow'] : chosen;
      return { k: 'chooseObjects', objs: p.body.from.filter((id) => want.includes(x.names([id])[0] as string)) };
    });
    return { t, offers };
  };
  it('only your own that got one are offered, and those chosen phase out', () => {
    const { t, offers } = play(['Test Ant']);
    expect(offers[1]).toStrictEqual(['Test Ant']);
    expect([t.sc.find('Test Ant').zone, countersOf(t, 'Test Cow'), countersOf(t, 'Test Bee')]).toStrictEqual(['phased', 2, 1]);
  });
  it('none chosen: nothing phases out', () => {
    const { t } = play([]);
    expect(t.sc.find('Test Ant').zone).toBe('battlefield');
  });
});

describe('"Whenever you cast an artifact creature spell, it gains sunburst"', () => {
  const lamp = readCard('Test Lamp', 'Artifact', '{4}', 'Whenever you cast an artifact creature spell, it gains sunburst.');
  const play = (type: string, cost: string) => {
    const t = playTable({ battlefield: [[lamp], []], hands: [[readCard('Test Golem', type, cost, '', '1/1')], []] });
    t.cast(0, 'Test Golem');
    return countersOf(t, 'Test Golem');
  };
  it('a counter for each colour of mana spent', () => {
    expect([play('Artifact Creature — Golem', '{W}{U}{B}'), play('Artifact Creature — Golem', '{W}{W}'), play('Creature — Golem', '{W}{U}')]).toStrictEqual([3, 1, 0]);
  });
  it('of a spell that may be no creature it is left alone', () => {
    expect(readings(written('Test Odd', 'Artifact', '{4}', 'Whenever you cast an artifact spell, it gains sunburst.'))).not.toContain('understood');
  });
});
