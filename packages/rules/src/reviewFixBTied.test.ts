// "For as long as ~ remains tapped" ends as ~ untaps, and does not go on when ~ is tapped again in the same resolution (CR 611.2b).
import { describe, expect, it } from 'vitest';
import { chars, controllerOf } from './characteristics.js';
import { aimAt, playTable, readCard } from './testing/play.js';
import { creature } from './testing/scenario.js';

const thief = readCard('Test Thief', 'Artifact', '{1}', '{T}: Gain control of target creature for as long as ~ remains tapped.');
const banner = readCard('Test Banner', 'Artifact', '{1}', '{T}: Target creature gets +2/+2 for as long as ~ remains tapped.');
const ox = creature('Test Ox', '{1}', 2, 2);
const twist = readCard('Test Twist', 'Instant', '{0}', 'Untap target artifact. Tap it.');
const tug = readCard('Test Tug', 'Instant', '{0}', 'Tap target artifact.');

describe('an effect that lasts while its source remains tapped', () => {
  it.each([['Test Twist', 0], ['Test Tug', 1]])('after %s', (name, still) => {
    const t = playTable({ hands: [[twist, tug], []], battlefield: [[thief, banner], [ox]] });
    t.activate(0, 'Test Thief', 0, aimAt(['Test Ox']));
    t.activate(0, 'Test Banner', 0, aimAt(['Test Ox']));
    const now = (): number[] => [controllerOf(t.sc.state, t.sc.lib, t.sc.find('Test Ox')), chars(t.sc.state, t.sc.lib, t.sc.id('Test Ox')).power ?? 0];
    expect(now()).toStrictEqual([0, 4]);
    t.cast(0, name, aimAt(['Test Thief']));
    expect([t.sc.find('Test Thief').status.tapped, ...now()]).toStrictEqual([true, still ? 0 : 1, 4]);
  });
  it('a pump ends the same way', () => {
    const t = playTable({ hands: [[twist], []], battlefield: [[banner], [ox]] });
    t.activate(0, 'Test Banner', 0, aimAt(['Test Ox']));
    t.cast(0, 'Test Twist', aimAt(['Test Banner']));
    expect([t.sc.find('Test Banner').status.tapped, chars(t.sc.state, t.sc.lib, t.sc.id('Test Ox')).power]).toStrictEqual([true, 2]);
  });
});
