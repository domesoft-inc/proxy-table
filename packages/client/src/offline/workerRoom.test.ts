// The offline room in its worker, seen from the page: the same Connection, with the room and the
// computer player on the other side of the messages. The fake worker carries them as a real one
// does: copied, and later.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConnectionStatus } from '../net/connection.js';
import type { ServerIn } from '../net/rulesTypes.js';

type Handler = ((event: { data: unknown }) => void) | null;
let workers: FakeWorker[] = [];
const later = (fn: () => void): void => queueMicrotask(fn);

class FakeWorker {
  onmessage: Handler = null;
  onerror: (() => void) | null = null;
  terminated = false;
  readonly scope: { onmessage: Handler; postMessage(m: unknown): void } = {
    onmessage: null,
    postMessage: (m) => {
      const data = structuredClone(m);
      later(() => void (this.terminated || this.onmessage?.({ data })));
    },
  };
  readonly loaded: Promise<unknown>;
  constructor() {
    workers.push(this);
    vi.resetModules();
    vi.stubGlobal('self', this.scope);
    this.loaded = import('./offlineWorker.js');
  }
  postMessage(m: unknown): void {
    const data = structuredClone(m);
    void this.loaded.then(() => void (this.terminated || this.scope.onmessage?.({ data })));
  }
  terminate(): void {
    this.terminated = true;
  }
}

beforeEach(() => {
  workers = [];
  vi.stubGlobal('Worker', FakeWorker);
});
afterEach(() => vi.unstubAllGlobals());

async function open(name: string) {
  const { connectOffline } = await import('./workerRoom.js');
  const connection = connectOffline(name, 'Practice');
  const messages: ServerIn[] = [];
  const statuses: ConnectionStatus[] = [];
  connection.onAnyMessage((m) => messages.push(m));
  connection.onStatus((s) => statuses.push(s));
  // The worker loads the whole engine before it hears anything.
  await (workers.at(-1) as FakeWorker).loaded;
  return { connection, messages, statuses };
}

describe('the offline room in a worker', () => {
  it('seats the player and answers what they send', async () => {
    const { connection, messages } = await open('Ann');
    expect(connection).toMatchObject({ room: 'SOLO', name: 'Ann', spectator: false, status: { state: 'joined' } });
    await vi.waitFor(() => expect(messages.map((m) => m.t)).toContain('state'));
    expect(messages[0]).toMatchObject({ t: 'seat', seat: 0, room: 'SOLO' });
    expect(connection.send({ t: 'chat', text: 'hello' })).toBe(true);
    await vi.waitFor(() => expect(JSON.stringify(messages.at(-1))).toContain('Ann: hello'));
  });

  it('says why when the room will not seat the player', async () => {
    vi.doMock('./offlineRoom.js', () => ({
      connectOffline: () => {
        throw new Error('That name cannot be used.');
      },
    }));
    const { connection, statuses } = await open('Ann');
    await vi.waitFor(() => expect(statuses.at(-1)).toEqual({ state: 'refused', text: 'That name cannot be used.' }));
    expect(connection.status).toEqual(statuses.at(-1));
    expect(workers[0]!.terminated).toBe(true);
    vi.doUnmock('./offlineRoom.js');
  });

  it('says so when the worker cannot be loaded', async () => {
    const { statuses } = await open('Ann');
    workers[0]!.onerror!();
    expect(statuses.at(-1)).toEqual({ state: 'refused', text: 'The game against the computer could not be loaded. Check your connection and try again.' });
  });

  it('keeps the game going when something fails in a room already under way', async () => {
    const { connection, messages, statuses } = await open('Ann');
    await vi.waitFor(() => expect(messages.map((m) => m.t)).toContain('state'));
    workers[0]!.onerror!();
    expect(statuses).toEqual([]);
    expect(workers[0]!.terminated).toBe(false);
    expect(connection.send({ t: 'chat', text: 'still here' })).toBe(true);
  });

  it('stops the worker on close and sends nothing after', async () => {
    const { connection, statuses } = await open('Ann');
    connection.close();
    expect(workers[0]!.terminated).toBe(true);
    expect(statuses.at(-1)).toEqual({ state: 'closed' });
    expect(connection.send({ t: 'chat', text: 'late' })).toBe(false);
  });
});
