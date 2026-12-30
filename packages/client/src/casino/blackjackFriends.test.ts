import { describe, expect, it, vi } from 'vitest';
import { applyAction, freshProfile, type Profile } from '@proxytable/shared';

const held = vi.hoisted(() => ({ profile: undefined as unknown as Profile }));
vi.mock('../progress/profile.js', async (original) => ({
  ...await original(),
  profile: () => held.profile,
  myPlayerId: () => 'ann-00000000',
  act: async (action: Parameters<typeof applyAction>[1]) => applyAction(held.profile, action, 1000, Math.random),
}));
vi.mock('../net/serverAddress.js', () => ({ findServer: async () => 'ws://table/ws' }));
vi.mock('./sound.js');

import { joinBlackjack } from './blackjackFriends.js';
import { useFakeDom } from '../testing/tableKit.js';

useFakeDom();

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('blackjack with friends', () => {
  it('gives the stake back for a hand that ended while the connection was down', async () => {
    held.profile = { ...freshProfile(), rolls: 100 };
    let socket!: { onmessage: (event: { data: string }) => void };
    vi.stubGlobal('WebSocket', class { constructor() { socket = this as never; } send(): void {} close(): void {} });
    const friends = joinBlackjack(() => {}, () => {});
    await settle();
    const table = (round: number, phase: string, bet: number) => socket.onmessage({ data: JSON.stringify({
      t: 'blackjackTable', id: 'ABCD', seat: 0, round, phase, turn: phase === 'playing' ? 0 : null, dealer: [],
      players: [{ name: 'Ann', bet, cards: [], outcome: null, here: true }, null, null, null],
    }) });
    table(1, 'playing', 25);
    await settle();
    expect(held.profile.rolls).toBe(75);
    table(2, 'betting', 0);
    await settle();
    expect(held.profile.rolls).toBe(100);
    table(3, 'playing', 10);
    await settle();
    socket.onmessage({ data: JSON.stringify({ t: 'blackjackError', text: 'That table is gone.' }) });
    await settle();
    expect(held.profile.rolls).toBe(100);
    friends.leave();
    vi.unstubAllGlobals();
  });

  it('keeps the seat of a stake brought back when left before the table answers', async () => {
    held.profile = { ...freshProfile(), rolls: 75, tableStake: { round: 'bj1-abc:1', bet: 25, over: false } };
    let socket!: { onopen: () => void };
    const sent: { a: string }[] = [];
    vi.stubGlobal('WebSocket', class { constructor() { socket = this as never; } send(data: string): void { sent.push(JSON.parse(data) as never); } close(): void {} });
    const friends = joinBlackjack(() => {}, () => {});
    await settle();
    socket.onopen();
    friends.leave();
    expect(sent.map((m) => m.a)).toEqual(['sit']);
    expect(held.profile.tableStake).toMatchObject({ over: false });
    vi.unstubAllGlobals();
  });
});
