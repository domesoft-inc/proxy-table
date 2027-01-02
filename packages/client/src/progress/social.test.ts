// The win streak told to the room: only to a server that knows of it, again on a new connection, and when it changes.
import { finishGame, noStats, type ClientMsg, type ServerMsg } from '@proxytable/shared';
import { expect, it } from 'vitest';
import { emitServerMessage } from '../net/serverBus.js';
import { useFakeDom } from '../testing/tableKit.js';
import { changeLocal } from './profile.js';
import './social.js';

useFakeDom();

const sent: ClientMsg[] = [];
const send = (m: ClientMsg): boolean => (sent.push(m), true);
const say = (m: object): void => emitServerMessage(m as ServerMsg, send);
const room = (extra: object = {}): void => say({ t: 'room', id: 'ABCD', name: 'R', mode: 'rules', spectators: 0, ready: [], ...extra });
const wins = (): number[] => sent.flatMap((m) => (m.t === 'myStreak' ? [m.wins] : []));
const play = (won: boolean): unknown => changeLocal((p) => finishGame(p, { ...noStats(), turns: 8, ownTurns: 4, spells: 4 }, { won }));

it('tells the win streak, and again only when it is another one', () => {
  say({ t: 'seat', room: 'ABCD', seat: 0 });
  room({ streaks: [] });
  expect(wins()).toEqual([]);
  play(true);
  play(true);
  room({ streaks: [[0, 2]] });
  expect(wins()).toEqual([1, 2]);
  say({ t: 'seat', room: 'ABCD', seat: 0 });
  room();
  expect(wins()).toEqual([1, 2]);
  room({ streaks: [] });
  play(false);
  expect(wins()).toEqual([1, 2, 2, 0]);
  say({ t: 'spectator', room: 'ABCD' });
  play(true);
  room({ streaks: [] });
  expect(wins()).toEqual([1, 2, 2, 0]);
});
