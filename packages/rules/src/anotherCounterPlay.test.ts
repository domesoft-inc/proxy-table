// One more counter of a kind that is there already (CR 122.1, 608.2d): of the one chosen, or of each.
import { describe, expect, it } from 'vitest';
import { aimAt, both, playedWhole, readCard, written } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const lib = () => [basic('Forest'), basic('Forest')];
const table = (text: string) => {
  const t = playedWhole({ hands: [[readCard('Test More', 'Sorcery', '{0}', text)], []], battlefield: [[creature('Ox A', '{1}', 2, 2)], []], libraries: [lib(), lib()] });
  t.sc.find('Ox A').counters = { charge: 2, '+1/+1': 1 };
  return t;
};
const CHOOSE = 'Choose a counter on target permanent or player. Give that permanent or player another counter of that kind.';
const EACH = 'For each kind of counter on target permanent or player, give that permanent or player another counter of that kind.';

describe('another counter of that kind', () => {
  it('of the kind chosen', () => {
    const t = table(CHOOSE);
    t.cast(0, 'Test More', both(aimAt(['Ox A']), (p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type: '+1/+1' } : undefined)));
    expect(t.sc.find('Ox A').counters).toStrictEqual({ charge: 2, '+1/+1': 2 });
  });
  it('of each kind', () => {
    const t = table(EACH);
    t.cast(0, 'Test More', aimAt(['Ox A']));
    expect(t.sc.find('Ox A').counters).toStrictEqual({ charge: 3, '+1/+1': 2 });
  });
  it.each([CHOOSE, EACH])('on a player, poison too: %s', (text) => {
    const t = table(text);
    (t.sc.state.players[1] as { poison: number }).poison = 3;
    t.cast(0, 'Test More', aimAt([1]));
    expect(t.sc.state.players[1]?.poison).toBe(4);
  });
  it.each([CHOOSE, EACH])('nothing where there is none: %s', (text) => {
    const t = table(text);
    t.cast(0, 'Test More', aimAt([1]));
    expect([t.sc.state.players[1]?.poison, t.sc.state.players[1]?.counters]).toStrictEqual([0, {}]);
  });
});

it.each([
  ['Choose a counter on target creature you control. Put an additional counter of that kind on that permanent.', 'understood'],
  ['Choose a counter on target permanent. Put another counter of that kind on it.', 'understood'],
  ['Choose a counter on target permanent or player. Put another counter of that kind on it.', 'none'],
  ['Choose a counter on target player. Put another counter of that kind on it.', 'none'],
  ['Choose a counter on up to two target permanents. Put another counter of that kind on it.', 'none'],
  ['For each kind of counter on target permanent, remove a counter of that kind from it.', 'none'],
])('%s: %s', (text, conf) => { expect(written('Test Card', 'Sorcery', '{U}', text).extra.map((a) => a.conf)).toStrictEqual([conf]); });
