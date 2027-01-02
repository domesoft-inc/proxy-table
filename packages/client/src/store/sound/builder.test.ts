import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeWorkers } from '../../audio/fakeAudio.js';
import { createBuilder, IDLE_MS, type BuildReply } from './builder.js';
import { render, type SoundRequest } from './render.js';

const DRAW: SoundRequest = { kind: 'slot', slot: 'draw' };
const SMUG: SoundRequest = { kind: 'recipe', key: 'voice-smug' };

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('the sound worker', () => {
  it('answers with the very same samples, and hands them over', async () => {
    const sent: [BuildReply, unknown[]][] = [];
    const scope = { onmessage: null as ((event: { data: unknown }) => void) | null, postMessage: (m: BuildReply, transfer: unknown[]) => void sent.push([m, transfer]) };
    vi.stubGlobal('self', scope);
    await import('./soundWorker.js');
    [DRAW, SMUG, { kind: 'recipe', key: 'no such sound' }].forEach((request, id) => scope.onmessage!({ data: { id, request } }));

    expect(sent.map(([m]) => m.id)).toEqual([0, 1, 2]);
    [DRAW, SMUG].forEach((request, i) => {
      const [{ made }, transfer] = sent[i]!;
      const direct = render(request)!;
      for (const side of [0, 1] as const) {
        expect(made![side].length).toBe(direct[side].length);
        expect(made![side].every((v, k) => v === direct[side][k])).toBe(true);
        expect(transfer[side]).toBe(made![side].buffer);
      }
    });
    expect(sent[2]).toEqual([{ id: 2, made: null }, []]);
  });
});

describe('giving up what is being made', () => {
  it('stops the worker, answers what was waiting with nothing, and starts a new worker for what is asked next', async () => {
    const workers = fakeWorkers();
    const build = createBuilder({ onPage: false });
    const asked = [build(DRAW), build(SMUG)];
    build.drop();
    expect(await Promise.all(asked)).toEqual([null, null]);
    expect(workers[0]!.terminated).toBe(true);
    void build(DRAW);
    expect(workers).toHaveLength(2);
    expect(workers[1]!.terminated).toBe(false);
  });

  it('does nothing before a worker was ever started', () => {
    const workers = fakeWorkers();
    createBuilder({ onPage: false }).drop();
    expect(workers).toHaveLength(0);
  });
});

describe('a worker with nothing to do', () => {
  it('is ended after a while, which frees its memory, and never while something is being made', async () => {
    vi.useFakeTimers();
    try {
      const workers = fakeWorkers();
      const build = createBuilder({ onPage: false });
      const [first, second] = [build(DRAW), build(SMUG)];
      workers[0]!.onmessage!({ data: { id: 1, made: null } });
      await first;
      vi.advanceTimersByTime(IDLE_MS * 3);
      expect(workers[0]!.terminated).toBe(false);
      workers[0]!.onmessage!({ data: { id: 2, made: null } });
      await second;
      vi.advanceTimersByTime(IDLE_MS - 1);
      // Asked again just in time: the wait starts over once that is made.
      const third = build(DRAW);
      vi.advanceTimersByTime(IDLE_MS);
      expect(workers).toHaveLength(1);
      expect(workers[0]!.terminated).toBe(false);
      workers[0]!.onmessage!({ data: { id: 3, made: null } });
      await third;
      vi.advanceTimersByTime(IDLE_MS);
      expect(workers[0]!.terminated).toBe(true);
      void build(DRAW);
      expect(workers).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('a builder that is told how long to keep its worker', () => {
  it('ends it then, and has the next sound made by a new one', async () => {
    vi.useFakeTimers();
    try {
      const workers = fakeWorkers();
      const build = createBuilder({ onPage: false, idleMs: 1000 });
      const first = build(DRAW);
      workers[0]!.onmessage!({ data: { id: 1, made: null } });
      await first;
      vi.advanceTimersByTime(999);
      expect(workers[0]!.terminated).toBe(false);
      vi.advanceTimersByTime(1);
      expect(workers[0]!.terminated).toBe(true);
      void build(DRAW);
      expect(workers).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('a worker that does not work', () => {
  it('leaves nothing unanswered: the page makes what was asked, and what is asked later', async () => {
    const workers = fakeWorkers();
    const build = createBuilder();
    const asked = [build(DRAW), build(SMUG)];
    workers[0]!.onerror!({ message: 'could not load' });
    const made = await Promise.all(asked);
    expect(made.map((m) => m?.[0].length)).toEqual([DRAW, SMUG].map((r) => render(r)![0].length));
    expect(workers[0]!.terminated).toBe(true);
    expect(await build(DRAW)).not.toBeNull();
    expect(workers).toHaveLength(1);
  });

  it('is tried once more where workers have worked before, and given up when that fails too', async () => {
    const workers = fakeWorkers();
    const build = createBuilder({ onPage: false });
    const first = build(DRAW);
    workers[0]!.onmessage!({ data: { id: 1, made: null } });
    await first;
    // The one after it does not start: what was asked for goes to a third.
    const second = build(SMUG);
    workers[0]!.onerror!({ message: 'gone' });
    expect(workers).toHaveLength(2);
    const made = render(SMUG)!;
    workers[1]!.onmessage!({ data: { id: 3, made } });
    expect(await second).toBe(made);
    const third = build(DRAW);
    workers[1]!.onerror!({ message: 'gone' });
    workers[2]!.onerror!({ message: 'gone' });
    expect(await third).toBeNull();
    expect(await build(DRAW)).toBeNull();
    expect(workers).toHaveLength(3);
  });

  it('makes nothing on the page for one who would rather go without', async () => {
    vi.stubGlobal('Worker', undefined);
    expect(await createBuilder({ onPage: false })(DRAW)).toBeNull();
  });

  it('may refuse to start at all', async () => {
    vi.stubGlobal('Worker', class {
      constructor() {
        throw new Error('blocked');
      }
    });
    expect(await createBuilder()(DRAW)).not.toBeNull();
  });
});

describe('a worker with nothing to do', () => {
  const answer = (worker: ReturnType<typeof fakeWorkers>[number], id: number): void => worker.onmessage!({ data: { id, made: null } });

  it('is stopped after a while, not between two sounds, and one is started again when needed', async () => {
    vi.useFakeTimers();
    try {
      const workers = fakeWorkers();
      const build = createBuilder();
      const first = build(DRAW);
      const second = build(SMUG);
      answer(workers[0]!, 1);
      vi.advanceTimersByTime(IDLE_MS * 2);
      expect(workers[0]!.terminated).toBe(false); // the second is still being made
      answer(workers[0]!, 2);
      vi.advanceTimersByTime(IDLE_MS - 1);
      void build(DRAW);
      vi.advanceTimersByTime(IDLE_MS * 2);
      expect(workers[0]!.terminated).toBe(false);
      answer(workers[0]!, 3);
      vi.advanceTimersByTime(IDLE_MS);
      expect(workers[0]!.terminated).toBe(true);
      expect(await Promise.all([first, second])).toEqual([null, null]);
      void build(DRAW);
      expect(workers).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
