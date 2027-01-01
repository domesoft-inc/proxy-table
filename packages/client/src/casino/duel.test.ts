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

import { randomFleet, shipCells } from '@proxytable/shared';
import { openBattleship } from './battleship.js';
import { openDuel } from './duel.js';
import { useFakeDom } from '../testing/tableKit.js';
import type { FakeElement } from '../testing/fakeDom.js';

useFakeDom();

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('a duel wager left open', () => {
  it('takes the player back to the table, and comes back when the server has forgotten it', async () => {
    held.profile = { ...freshProfile(), rolls: 75, duelStake: { round: 'b1-abc:1', bet: 25, over: false } };
    let socket!: { onopen: () => void; onmessage: (event: { data: string }) => void };
    const sent: { a: string; table?: string }[] = [];
    vi.stubGlobal('WebSocket', class { constructor() { socket = this as never; } send(data: string): void { sent.push(JSON.parse(data) as never); } close(): void {} });
    const root = document.createElement('div');
    document.body.append(root);
    openDuel(root, () => {}, 'battleship', 'Battleship', '', {} as never);
    (root as unknown as FakeElement).button('Play a friend').click();
    await settle();
    socket.onopen();
    expect(sent.at(-1)).toMatchObject({ a: 'sit', table: 'b1-abc' });
    socket.onmessage({ data: JSON.stringify({ t: 'duelError', text: 'That table is gone.' }) });
    await settle();
    expect(held.profile.rolls).toBe(100);
    vi.unstubAllGlobals();
  });

  it('does not take a second wager while another game has one open', async () => {
    held.profile = { ...freshProfile(), rolls: 100, duelStake: { round: 'a1-abc:1', bet: 25, over: false } };
    let socket!: { onopen: () => void; onmessage: (event: { data: string }) => void };
    vi.stubGlobal('WebSocket', class { constructor() { socket = this as never; } send(): void {} close(): void {} });
    const root = document.createElement('div');
    document.body.append(root);
    openDuel(root, () => {}, 'battleship', 'Battleship', '', { friend: () => ({ show() {}, stop() {}, ready: () => ({}) }) } as never);
    (root as unknown as FakeElement).button('Play a friend').click();
    await settle();
    socket.onopen();
    const player = { ready: false, here: true };
    socket.onmessage({ data: JSON.stringify({ t: 'duelTable', id: 'b2-xyz', seat: 0, match: 0, phase: 'setup', wager: 10, winner: null, players: [{ name: 'Ann', ...player }, { name: 'Bo', ...player }] }) });
    expect((root as unknown as FakeElement).button('Ready').disabled).toBe(true);
    vi.unstubAllGlobals();
  });

  it('takes a Ready back when the fleet changes, even before the table has answered it', async () => {
    held.profile = { ...freshProfile(), rolls: 100 };
    let socket!: { onopen: () => void; onmessage: (event: { data: string }) => void };
    const sent: { a: string; ready?: boolean }[] = [];
    vi.stubGlobal('WebSocket', class { constructor() { socket = this as never; } send(data: string): void { sent.push(JSON.parse(data) as never); } close(): void {} });
    const root = document.createElement('div');
    document.body.append(root);
    openBattleship(root, () => {});
    const page = root as unknown as FakeElement;
    page.button('Play a friend').click();
    await settle();
    socket.onopen();
    const player = { ready: false, here: true };
    socket.onmessage({ data: JSON.stringify({ t: 'duelTable', id: 'b3-xyz', seat: 0, match: 0, phase: 'setup', wager: 0, winner: null, players: [{ name: 'Ann', ...player }, { name: 'Bo', ...player }] }) });
    page.button('Place them for me').click();
    page.button('Ready').click();
    page.button('Clear').click();
    expect(sent.at(-1)).toMatchObject({ a: 'ready', ready: false });
    vi.unstubAllGlobals();
  });
});


describe('the enemy fleet of a finished friend game', () => {
  it('lists as sunk only the ships that were sunk', async () => {
    held.profile = { ...freshProfile(), rolls: 100 };
    let socket!: { onopen: () => void; onmessage: (event: { data: string }) => void };
    vi.stubGlobal('WebSocket', class { constructor() { socket = this as never; } send(): void {} close(): void {} });
    const root = document.createElement('div');
    document.body.append(root);
    openBattleship(root, () => {});
    const page = root as unknown as FakeElement;
    page.button('Play a friend').click();
    await settle();
    socket.onopen();
    const player = { ready: true, here: true };
    const theirs = randomFleet(Math.random);
    const outgoing = shipCells(theirs[0]!).map((cell) => ({ cell, hit: true }));
    const sea = { turn: 1, mine: randomFleet(Math.random), incoming: [], outgoing, theirs };
    socket.onmessage({ data: JSON.stringify({ t: 'duelTable', id: 'b4-xyz', seat: 0, match: 1, phase: 'over', wager: 0, winner: 1, players: [{ name: 'Ann', ...player }, { name: 'Bo', ...player }], sea }) });
    expect(page.textContent.match(/Sunk!/g)).toHaveLength(1);
    vi.unstubAllGlobals();
  });
});
