// A machine's own panel: what it says of the chest that the top goal gives.
import { ARCADE } from '@proxytable/shared';
import { beforeEach, expect, it, vi } from 'vitest';
import { changeLocal, profile, resetLocal } from '../../../progress/profile.js';
import { useFakeDom } from '../../../testing/tableKit.js';
import type { Host } from '../play.js';
import { arcadeStand, type Round } from './cabin.js';

vi.mock('../../sound.js', () => ({ blip: () => {}, count: () => {}, deny: () => {}, jingle: () => {}, womp: () => {} }));
useFakeDom();
beforeEach(() => resetLocal());

it('says when the next chest is, counts down, and promises none before', async () => {
  let now = Date.UTC(2026, 5, 1);
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  changeLocal((p) => void (p.rolls = 1000));
  let score: number = ARCADE.swarm.goals[3];
  const stand = arcadeStand<Round>('swarm', 'Stars', {
    how: 'Play.', place: { x: 0, z: 0, yaw: 0 },
    fresh: () => ({ score: 0, left: -1, over: false, say: '' }),
    tick: (s) => void ((s.score = score), (s.over = true)),
    draw: () => {}, view: () => ({}) as never,
  });
  const played = stand.sit!({ show: () => {}, purse: () => {} } as unknown as Host);
  const says = (): string => played.panel!.textContent ?? '';
  const round = async (): Promise<void> => {
    played.panel!.querySelector<HTMLButtonElement>('.cs-arcade-go')!.click();
    await vi.waitFor(() => expect(played.panel!.querySelector('.cs-arcade-go')).toBeNull());
    played.move!(0.1);
    await vi.waitFor(() => expect(played.panel!.querySelector('.cs-arcade-go')).not.toBeNull());
  };
  const had = profile().chests.length;
  expect(says()).toContain('pays 120 and a chest, once every 6 hours');
  await round();
  expect(says()).toContain('You won 120 Pizza Rolls and a chest!');
  expect(says()).toContain('next chest in 06:00:00');
  now += 61_000;
  played.move!(0.1);
  expect(says()).toContain('next chest in 05:58:59');
  await round();
  expect(says()).toContain('You won 120 Pizza Rolls!');
  expect(profile().chests).toHaveLength(had + 1);
  now += 6 * 60 * 60 * 1000;
  played.move!(0.1);
  expect(says()).toContain('and a chest, once every 6 hours');
  await round();
  expect(profile().chests).toHaveLength(had + 2);
  // Bronze only gives the price back, and does not call that a win.
  const rolls = profile().rolls;
  score = ARCADE.swarm.goals[0];
  await round();
  expect(profile().rolls).toBe(rolls);
  expect(says()).toContain('You got your 30 Pizza Rolls back.');
  played.close();
  vi.restoreAllMocks();
});
