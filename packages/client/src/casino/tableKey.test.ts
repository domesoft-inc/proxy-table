import { beforeEach, describe, expect, it, vi } from 'vitest';

/** The keys as a freshly started app has them: nothing in memory, only what was saved. */
async function start(): Promise<typeof import('./tableKey.js')> {
  vi.resetModules();
  return import('./tableKey.js');
}

describe('seat keys', () => {
  beforeEach(() => {
    const saved = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => void saved.set(k, v) });
  });

  it('saves the key of the seat that was given when another was asked for meanwhile', async () => {
    const app = await start();
    const first = app.seatKey('t-one');
    expect(app.seatKey('t-two')).not.toBe(first);
    app.keepKey('t-one');
    expect((await start()).seatKey('t-one')).toBe(first);
  });

  it('does not let a table that was never opened replace a saved key', async () => {
    const app = await start();
    const first = app.seatKey('t-one');
    app.keepKey('t-one');
    app.seatKey();
    app.seatKey('t-one');
    app.keepKey('t-one');
    expect((await start()).seatKey('t-one')).toBe(first);
  });
});
