// The end-of-match screen of someone watching: one at a time, and gone when the ending is taken back.
import { finishGame, freshProfile, noStats, type ClientMsg, type ReceiptRow, type ServerMsg } from '@proxytable/shared';
import { describe, expect, it } from 'vitest';
import { emitServerMessage } from '../net/serverBus.js';
import { asFake } from '../testing/fakeDom.js';
import { useFakeDom } from '../testing/tableKit.js';
import { showTableResults } from './scoreboard.js';
import { onSpectatorResult, shareReceipt } from './social.js';

useFakeDom();
// As main.ts does, once for the page.
onSpectatorResult(showTableResults);

const send = (_: ClientMsg): boolean => true;
const say = (message: ServerMsg | { t: 'spectator'; room: string }): void => emitServerMessage(message as ServerMsg, send);
const rows: ReceiptRow[] = [{ seat: 0, name: 'Ann', level: 3, won: true }, { seat: 1, name: 'Bob', level: 2, won: false }];
const screens = () => asFake(document.body).elements().filter((el) => el.classList.contains('sb-over'));

describe('the match results of someone watching', () => {
  it('are shown once, also when the connection drops and comes back', () => {
    say({ t: 'spectator', room: 'ZZZA' });
    say({ t: 'tableReceipts', gameId: 'g1', rows });
    expect(screens()).toHaveLength(1);
    say({ t: 'spectator', room: 'ZZZA' });
    say({ t: 'tableReceipts', gameId: 'g1', rows });
    expect(screens()).toHaveLength(1);
  });

  it('are not brought back by a reconnect once the watcher has closed them', () => {
    say({ t: 'spectator', room: 'ZZZB' });
    say({ t: 'tableReceipts', gameId: 'g2', rows });
    screens()[0]!.find('Continue', (el) => el.tagName === 'button' && el.textContent === 'Continue').click();
    expect(screens()).toHaveLength(0);
    say({ t: 'spectator', room: 'ZZZB' });
    say({ t: 'tableReceipts', gameId: 'g2', rows });
    expect(screens()).toHaveLength(0);
  });

  it('go when the players take the ending back, and the next ending has one screen of its own', () => {
    say({ t: 'spectator', room: 'ZZZC' });
    say({ t: 'tableReceipts', gameId: 'g3', rows });
    expect(screens()).toHaveLength(1);
    say({ t: 'tableReceipts', gameId: '', rows: [] });
    expect(screens()).toHaveLength(0);
    say({ t: 'tableReceipts', gameId: 'g4', rows });
    expect(screens()).toHaveLength(1);
  });
});

describe('a player\'s own receipt', () => {
  const receipt = finishGame(freshProfile(), noStats(), { won: true });
  /** Taking a seat, as at joining and at every reconnect; what the room is then told of finished games. */
  const sit = (room?: string): string[] => {
    const told: ClientMsg[] = [];
    const to = (m: ClientMsg): boolean => told.push(m) > 0;
    emitServerMessage({ t: 'seat', seatKey: 'zz', seat: 0, ...(room === undefined ? {} : { room }) }, to);
    emitServerMessage({ t: 'room', id: room ?? '', name: 'A room', mode: 'rules', spectators: 0, ready: [] }, to);
    return told.flatMap((m) => (m.t === 'matchReceipt' ? [m.gameId] : []));
  };

  it('is told again to its own room at every reconnect, and to no room joined later', () => {
    sit('ZZZD');
    shareReceipt('g5', receipt);
    expect(sit('ZZZD')).toEqual(['g5']);
    expect(sit('ZZZD')).toEqual(['g5']);
    expect(sit('ZZZE')).toEqual([]);
    expect(sit('ZZZE')).toEqual([]);
  });

  it('is told to the room after a reconnect when the game ended while the connection was down', () => {
    sit('ZZZF');
    emitServerMessage({ t: 'seat', seatKey: 'zz', seat: 0, room: 'ZZZF' }, () => true);
    shareReceipt('g6', receipt); // Before the room has said that it knows these messages.
    expect(sit('ZZZF')).toEqual(['g6']);
  });
});
