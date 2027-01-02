// "Five times X damage to each of up to X targets", "three times X life" (CR 107.3a, 107.3e), and a cost for "one or more
// commanders you control" among the targets (CR 601.2f).
import { describe, expect, it } from 'vitest';
import type { PlayTable } from './testing/play.js';
import { aimAt, both, playedWhole, readCard, readings, written } from './testing/play.js';
import type { Chooser } from './testing/play.js';

const xIs = (x: number): Chooser => (p) => (p.body.k === 'x' ? { k: 'x', x } : undefined);
const pool = (t: PlayTable, seat = 0): number => t.sc.state.players[seat]!.pool.length;

describe('N times X', () => {
  it('five times X to each of up to X targets, with {X}{X}{X} in the cost', () => {
    const t = playedWhole({ hands: [[readCard('Test Crackle', 'Sorcery', '{X}{X}{X}{R}{R}', 'Test Crackle deals five times X damage to each of up to X targets.')], []], pools: ['R'.repeat(8), ''], battlefield: [[], [readCard('Test Ox', 'Creature — Ox', '{1}', '', '2/12')]] });
    t.cast(0, 'Test Crackle', both(xIs(2), aimAt([1, 'Test Ox'])));
    expect([t.life(1), t.sc.find('Test Ox').damage, pool(t)]).toEqual([30, 10, 0]);
  });
  it('three times X life for the X cards revealed', () => {
    const plains = (n: string) => readCard(n, 'Sorcery', '{W}', '');
    const t = playedWhole({ hands: [[plains('Test A'), plains('Test B'), readCard('Test C', 'Sorcery', '{R}', '')], []], battlefield: [[readCard('Test Martyr', 'Creature — Human', '{W}', '{1}, Reveal X white cards from your hand, Sacrifice this creature: You gain three times X life.', '1/1')], []], pools: ['W', ''] });
    t.activate(0, 'Test Martyr', 0, xIs(2));
    expect([t.life(0), t.hand(0).length]).toEqual([46, 3]);
  });
});

it('one or more commanders among the targets: {3} more once, and nothing for another creature or its own player', () => {
  const bird = { ...readCard('Test Bird', 'Legendary Creature — Bird', '{1}', 'Spells your opponents cast that target one or more commanders you control cost {3} more to cast.', '1/3'), commander: true };
  const mate = { ...readCard('Test Mate', 'Legendary Creature — Elk', '{1}', '', '2/2'), commander: true };
  const pat = (n: 1 | 2) => readCard('Test Pat', 'Sorcery', '{0}', n === 1 ? 'Tap target creature.' : 'Tap two target creatures.');
  const spent = (seat: 0 | 1, n: 1 | 2, ...aim: string[]): number => {
    const t = playedWhole({ turn: { active: seat, priority: seat }, hands: seat === 0 ? [[pat(n)], []] : [[], [pat(n)]], battlefield: [[], [bird, mate, readCard('Test Yak', 'Creature — Ox', '{1}', '', '2/2')]], pools: ['C'.repeat(9), 'C'.repeat(9)] });
    t.cast(seat, 'Test Pat', aimAt(aim));
    return 9 - pool(t, seat);
  };
  expect([spent(0, 1, 'Test Bird'), spent(0, 2, 'Test Bird', 'Test Mate'), spent(0, 1, 'Test Yak'), spent(1, 1, 'Test Mate')]).toEqual([3, 3, 0, 0]);
});

it.each(['You gain some times X life.', 'Spells your opponents cast that target two or more commanders you control cost {3} more to cast.'])('left by hand: %s', (text) => {
  expect(readings(written('Test Odd', 'Sorcery', '{X}', text))).not.toContain('understood');
});
