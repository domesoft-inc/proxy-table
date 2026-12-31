// "~ or another artifact entered under your control this turn" asks under whose control ~ came too, and
// a size such as "-1/-0" is explained with the sign the card prints.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { playableActions } from './casting.js';
import type { PlayTable } from './testing/play.js';
import { aimAt, playTable, readCard } from './testing/play.js';
import { explainAbility } from './text/explain.js';

const offered = (t: PlayTable, seat: 0 | 1, name: string): boolean => playableActions(t.sc.state, t.sc.lib, seat).some((h) => h.obj === t.sc.id(name) && h.action.t === 'activate');

describe('"~ or another artifact entered under your control this turn" (CR 109.5, 603.6a)', () => {
  const press = readCard('Test Press', 'Artifact', '{1}', 'Flash\n{0}: You gain 1 life. Activate only if ~ or another artifact entered the battlefield under your control this turn.');
  const take = readCard('Test Take', 'Instant', '{1}', 'Gain control of target artifact.');
  it('~ that I put there myself', () => {
    const t = playTable({ hands: [[press], []] });
    t.cast(0, 'Test Press');
    expect(offered(t, 0, 'Test Press')).toBe(true);
  });
  it('not ~ that came under the control of another player and was taken this turn', () => {
    const t = playTable({ hands: [[take], [press]] });
    t.sc.state.turn.priority = 1;
    t.cast(1, 'Test Press');
    t.sc.state.turn.priority = 0;
    t.cast(0, 'Test Take', aimAt(['Test Press']));
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Press')).controller).toBe(0);
    expect(offered(t, 0, 'Test Press')).toBe(false);
  });
  it('says so', () => expect(explainAbility(press.extra[1]!)).toContain('~ entered under your control this turn'));
});

it.each([
  ['Target creature gets -1/-0 until end of turn.', '-1/-0'], ['Target creature gets -0/-2 until end of turn.', '-0/-2'], ['Target creature gets +0/+3 until end of turn.', '+0/+3'],
  ['Target creature gets +2/+0 until end of turn.', '+2/+0'], ['Target creature gets -0/+1 until end of turn.', '+0/+1'], ['Target creature gets -X/-0 until end of turn, where X is the number of cards in your hand.', '-X/-0'],
  ['Target creature gets -1/-0 until end of turn for each creature you control.', '-1/-0'], ['Target creature gets -1/-0 and gains flying until end of turn.', '-1/-0'],
])('%s', (text, size) => expect(explainAbility(readCard('Test Size', 'Instant', '{U}', text).extra[0]!)).toContain(' ' + size + ' '));
it('"creatures your opponents control get -1/-0"', () => expect(explainAbility(readCard('Test Damp', 'Enchantment', '{U}', 'Creatures your opponents control get -1/-0.').extra[0]!)).toContain('-1/-0'));
