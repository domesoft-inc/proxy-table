// Telling watchers where the mouse is reads the layout of the page. It is done once a frame at
// most, never while nobody watches, and each element of a window is measured once.
import type { ClientMsg, ServerMsg } from '@proxytable/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { aimInWindow } from './mirror.js';
import { oncePerFrame } from './watchShare.js';

describe('the mouse, said to watchers', () => {
  it('is worked out once a frame, from where it was last', () => {
    const frames: (() => void)[] = [];
    const said: number[] = [];
    const mouse = oncePerFrame<number>(() => true, (x) => said.push(x), (run) => void frames.push(run));
    for (let x = 0; x < 50; x++) mouse.push(x);
    expect(frames).toHaveLength(1);
    expect(said).toEqual([]);
    frames.shift()!();
    expect(said).toEqual([49]);
    mouse.push(50);
    frames.shift()!();
    expect(said).toEqual([49, 50]);
  });

  it('is not worked out at all while nobody watches', () => {
    const frames: (() => void)[] = [];
    const said: number[] = [];
    let watched = false;
    const mouse = oncePerFrame<number>(() => watched, (x) => said.push(x), (run) => void frames.push(run));
    for (let x = 0; x < 50; x++) mouse.push(x);
    expect(frames).toEqual([]);
    // The watcher left between the move and the frame.
    watched = true;
    mouse.push(1);
    watched = false;
    frames.shift()!();
    expect(said).toEqual([]);
  });

  it('is not said after the mouse has left the page', () => {
    const frames: (() => void)[] = [];
    const said: number[] = [];
    const mouse = oncePerFrame<number>(() => true, (x) => said.push(x), (run) => void frames.push(run));
    mouse.push(1);
    mouse.cancel();
    frames.shift()!();
    expect(said).toEqual([]);
  });
});

describe('the page of a player, followed by the mouse', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  /** The module as the page loads it, over a page that holds one card. */
  async function page() {
    const handlers = new Map<string, ((e: object) => void)[]>();
    const frames: (() => void)[] = [];
    let looks = 0;
    let ghost = false;
    const card = {
      dataset: { iid: 'c1', aim: 'battlefield', me: '0' }, parentNode: null, childNodes: [], classList: { contains: () => false },
      // Measured each time it is worked out where on the card the mouse is.
      getBoundingClientRect: () => ((looks += 1), { left: 0, top: 0, width: 100, height: 100 }),
      closest: (sel: string) => (sel === '[data-iid]' ? card : null),
    };
    vi.stubGlobal('document', {
      addEventListener: (type: string, fn: (e: object) => void) => void handlers.set(type, [...(handlers.get(type) ?? []), fn]),
      querySelector: (sel: string) => (sel === '.drag-ghost' && ghost ? {} : null),
      querySelectorAll: () => [],
      elementFromPoint: () => card,
      createElement: () => ({ dataset: {}, style: {}, classList: { add() {} }, append() {}, remove() {}, setAttribute() {} }),
    });
    vi.stubGlobal('Node', class {});
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => frames.push(run));
    vi.resetModules();
    await import('./watchShare.js');
    const { emitServerMessage } = await import('../net/serverBus.js');
    const sent: ClientMsg[] = [];
    const say = (m: object): void => emitServerMessage(m as ServerMsg, (out) => (sent.push(out), true));
    return {
      fire: (type: string, e: object = {}) => (handlers.get(type) ?? []).forEach((fn) => fn({ target: card, clientX: 10, clientY: 10, ...e })),
      watchers: (spectators: number) => say({ t: 'room', spectators }),
      sit: () => say({ t: 'seat', seat: 0 }),
      drag: (on: boolean) => void (ghost = on),
      frame: () => {
        frames.splice(0).forEach((run) => run());
        if (vi.isFakeTimers()) vi.advanceTimersByTime(200);
      },
      frames,
      looks: () => looks,
      pointed: () => sent.flatMap((m) => (m.t === 'point' ? [m.aim] : [])),
    };
  }

  it('is worked out once in a frame that saw it move and the page scroll', async () => {
    const p = await page();
    p.sit();
    p.watchers(1);
    p.frame();
    const before = p.looks();
    p.fire('mousemove');
    p.fire('scroll');
    expect(p.frames).toHaveLength(1);
    p.frame();
    expect(p.looks() - before).toBe(1);
  });

  it('is not still dragging, for a new watcher, a card that was let go while nobody watched', async () => {
    // The clock moves with each frame: a place is sent only a while after the last.
    vi.useFakeTimers();
    const p = await page();
    p.sit();
    p.watchers(1);
    p.frame();
    p.fire('mousedown');
    p.drag(true);
    p.fire('mousemove');
    p.frame();
    expect(p.pointed().at(-1)).toMatchObject({ iid: 'c1', drag: 'c1' });
    p.watchers(0);
    p.fire('mouseup');
    p.drag(false);
    p.watchers(1);
    p.frame();
    expect(p.pointed().at(-1)).toMatchObject({ iid: 'c1' });
    expect(p.pointed().at(-1)).not.toHaveProperty('drag');
  });
});

describe('finding the choice under the mouse in a long list', () => {
  it('measures each line once, not once for every level it sits in', () => {
    let rects = 0;
    interface Fake {
      tagName: string;
      parentElement: Fake | null;
      scrollHeight: number;
      clientHeight: number;
      kids: Fake[];
      top: number;
      getBoundingClientRect(): object;
      closest(sel: string): Fake | null;
      contains(other: Fake): boolean;
      querySelectorAll(sel: string): Fake[];
    }
    const make = (tagName: string, parent: Fake | null, top: number, height: number, scrollHeight = height): Fake => {
      const el: Fake = {
        tagName, parentElement: parent, scrollHeight, clientHeight: height, kids: [], top,
        getBoundingClientRect: () => {
          rects += 1;
          return { top, bottom: top + height, left: 0, width: 100, height };
        },
        // Only the windows are asked for: the panel is the one at the top.
        closest: (sel) => (sel === '[hidden]' || sel === '.card' || sel === '.mirror-layer' ? null : panel),
        contains: (other) => {
          for (let at: Fake | null = other; at; at = at.parentElement) if (at === el) return true;
          return false;
        },
        querySelectorAll: () => {
          const all: Fake[] = [];
          const walk = (e: Fake): void => e.kids.forEach((k) => (all.push(k), walk(k)));
          walk(el);
          return all.filter((e) => e.tagName === 'LI' || e.tagName === 'P');
        },
      };
      parent?.kids.push(el);
      return el;
    };
    const panel: Fake = make('DIV', null, 0, 400);
    const wrap = make('DIV', panel, 0, 400);
    // A list 400 high that holds 300 lines of 20: the first 20 show.
    const list = make('UL', wrap, 0, 400, 6000);
    const lines = Array.from({ length: 300 }, (_, i) => make('LI', list, i * 20, 20));
    const words = lines.map((li) => make('P', li, li.top, 20));
    vi.stubGlobal('getComputedStyle', () => ({ overflowY: 'auto', paddingTop: '0px' }));
    const aim = aimInWindow({ querySelectorAll: () => [panel] } as unknown as Document, words[7] as unknown as Element, 50, 150);
    vi.unstubAllGlobals();
    // Lines and their words alternate: the eighth line's words are the sixteenth choice.
    expect(aim).toMatchObject({ zone: 'panel', panel: 0, index: 15 });
    // The panel, the list, each line once, and the choice itself.
    expect(rects).toBeLessThanOrEqual(300 + 5);
  });
});
