import { afterEach, describe, expect, it, vi } from 'vitest';
import { motes } from './scoreboard.js';

afterEach(() => vi.unstubAllGlobals());

describe("the scoreboard's drifting motes", () => {
  it('give the canvas its size once and wipe it on the frames after, until the window changes size', () => {
    const frames: ((now: number) => void)[] = [];
    let now = 0;
    vi.stubGlobal('requestAnimationFrame', (fn: (now: number) => void) => frames.push(fn));
    vi.stubGlobal('performance', { now: () => now });
    const frame = (): void => {
      now += 16;
      for (const fn of frames.splice(0)) fn(now);
    };
    const calls: string[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (target, key: string) => target[key] ?? ((...args: unknown[]) => void calls.push(`${key}(${args.slice(0, 4).join(',')})`)),
      set: (target, key: string, value) => ((target[key] = value), true),
    });
    const sized: string[] = [];
    const size = { width: 300, height: 150 };
    const canvas = {
      clientWidth: 1280,
      clientHeight: 800,
      isConnected: true,
      getContext: () => ctx,
      get width() {
        return size.width;
      },
      set width(value: number) {
        sized.push(`width ${value}`);
        size.width = value;
      },
      get height() {
        return size.height;
      },
      set height(value: number) {
        sized.push(`height ${value}`);
        size.height = value;
      },
    };
    motes(canvas as unknown as HTMLCanvasElement, true);
    for (let i = 0; i < 10; i++) frame();
    expect(sized).toEqual(['width 1280', 'height 800']);
    expect(calls.filter((c) => c.startsWith('clearRect'))).toEqual(Array.from({ length: 9 }, () => 'clearRect(0,0,1280,800)'));
    // Ninety motes are drawn on every frame.
    expect(calls.filter((c) => c.startsWith('arc'))).toHaveLength(900);
    canvas.clientWidth = 900;
    frame();
    frame();
    expect(sized).toEqual(['width 1280', 'height 800', 'width 900', 'height 800']);
    // Gone from the page: no more frames are asked for.
    canvas.isConnected = false;
    frame();
    expect(frames).toHaveLength(0);
  });
});
