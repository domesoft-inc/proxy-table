import { noStats, type ClientMsg, type Receipt } from '@proxytable/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { emitServerMessage } from './net/serverBus.js';
import { fakeGlobals, FakeElement } from './testing/fakeDom.js';

const did = vi.hoisted(() => [] as string[]);
const shown = vi.hoisted(() => [] as { receipt: unknown; practice: boolean }[]);
vi.mock('./screens.js', async (original) => ({
  ...(await original<object>()),
  showScoreboardLater: async (receipt: unknown, _done: unknown, _result: unknown, _index: unknown, practice = false) => void shown.push({ receipt, practice }),
}));
const uploaded = vi.hoisted(() => [] as string[]);
vi.mock('./desktop/statsUpload.js', () => ({ saveStats: (_player: string, result: { gameId: string }) => void uploaded.push(result.gameId), sendWaitingStats: () => {}, readStats: async () => [] }));
vi.mock('./store/apply.js', () => ({
  startCosmetics: () => {
    did.push('cosmetics');
    throw new Error('a theme that cannot be drawn');
  },
}));
vi.mock('./desktop/update.js', () => ({ shellUpdateDeps: async () => ({}), updateBar: () => ({}), offerUpdate: async () => void did.push('update check') }));
vi.mock('./desktop/profileFile.js', () => ({ profileFile: async () => ({ read: async () => (did.push('profile'), null), write: async () => {} }) }));
vi.mock('./desktop/startScreen.js', () => ({ prepareLibrary: () => (did.push('start screen'), new Promise(() => {})), savedHosts: () => [], libraryRow: () => null }));
vi.mock('./data/kvStore.js', async (original) => ({ ...(await original<object>()), defaultStore: () => ({ get: async () => undefined, set: async () => {}, delete: async () => {}, keys: async () => [], entries: async () => [] }) }));

/** What starting it said was wrong. */
let problems: unknown[][] = [];

// Importing main.ts starts the app, once for the file: every test here needs that, whichever of them run.
beforeAll(async () => {
  const globals = fakeGlobals();
  Object.assign(globals.document, { getElementById: () => new FakeElement('div') });
  for (const [name, value] of Object.entries(globals)) vi.stubGlobal(name, value);
  vi.stubGlobal('location', { search: '', protocol: 'http:', host: 'tauri.localhost' });
  vi.stubGlobal('__TAURI_INTERNALS__', {});
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  await import('./main.js');
  await vi.waitFor(() => expect(did).toContain('start screen'));
  problems = [...errors.mock.calls];
});

afterAll(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('starting the desktop app', () => {
  it('looks for an update before anything a broken theme could stop, and still gets to the start screen', () => {
    expect(did).toContain('start screen');
    expect(did).toContain('update check');
    expect(did.indexOf('update check')).toBeLessThan(did.indexOf('cosmetics'));
    expect(problems).toHaveLength(1);
  });
});

describe('the receipt of a finished game', () => {
  const result = (gameId: string) => ({ t: 'gameResult' as const, gameId, stats: { ...noStats(), damage: 40 }, won: true, draw: false, players: 2, place: 1, deck: null, table: [], seconds: 60 });

  it('is sent to Drive again when the ending is corrected, also when that pays nothing, and not when it only comes twice', async () => {
    const [{ progression }, { act }] = await Promise.all([import('./main.js'), import('./progress/profile.js')]);
    const { paid } = progression(() => {}, () => {});
    const pay = (more: object) => paid({ ...result('u1'), ...more }, () => {}, {} as never);
    pay({});
    await vi.waitFor(() => expect(uploaded).toEqual(['u1']));
    // Something else has happened to the profile, so the payment stands and only the record is put right.
    await act({ k: 'key', kind: 'emote', at: 'open', key: 'p' });
    pay({});
    pay({ gameId: 'u2', supersedes: 'u1', won: false, place: 2 });
    await vi.waitFor(() => expect(uploaded).toEqual(['u1', 'u2']));
    pay({ gameId: 'u2', supersedes: 'u1', won: false, place: 2 });
    pay({ gameId: 'u3' });
    await vi.waitFor(() => expect(uploaded).toContain('u3'));
    expect(uploaded).toEqual(['u1', 'u2', 'u3']);
    shown.length = 0;
  });

  it('is the same one on the player\'s screen and on everyone else\'s, against the computer too', async () => {
    const { progression } = await import('./main.js');
    const told: Receipt[] = [];
    const send = (m: ClientMsg): boolean => (m.t === 'matchReceipt' && told.push(m.receipt), true);
    emitServerMessage({ t: 'seat', seatKey: 'zz', seat: 0, room: 'ZZZA' }, send);
    emitServerMessage({ t: 'room', id: 'ZZZA', name: 'A room', mode: 'rules', spectators: 0, ready: [] }, send);
    const rewards = progression(() => {}, () => {});
    rewards.noted(result('zz-computer'), {} as never);
    expect(shown.map((s) => s.practice)).toEqual([true]);
    expect(told).toHaveLength(1);
    // Working it out twice deals and rolls twice: it must be the very same receipt.
    expect(told[0]).toBe(shown[0]!.receipt);
    rewards.paid(result('zz-people'), () => {}, {} as never);
    await vi.waitFor(() => expect(shown).toHaveLength(2));
    expect(shown[1]!.practice).toBe(false);
    expect(told[1]).toBe(shown[1]!.receipt);
  });
});
