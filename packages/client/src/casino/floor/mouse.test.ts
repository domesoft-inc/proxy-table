import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Mouse } from './mouse.js';

/** A page whose browser gives the mouse away, or refuses it, as the test says. */
class Page extends EventTarget {
  pointerLockElement: unknown = null;
  refuse = false;
  asked = 0;
  canvas = Object.assign(new EventTarget(), {
    ownerDocument: this,
    requestPointerLock: () => {
      this.asked++;
      if (!this.refuse) return this.give();
      this.dispatchEvent(new Event('pointerlockerror'));
      return Promise.reject(new Error('refused'));
    },
  });
  give(): void {
    this.pointerLockElement = this.canvas;
    this.dispatchEvent(new Event('pointerlockchange'));
  }
  exitPointerLock(): void {
    this.pointerLockElement = null;
    this.dispatchEvent(new Event('pointerlockchange'));
  }
}

describe('the mouse in the casino', () => {
  let page: Page;
  let walking: boolean;
  let lost: ReturnType<typeof vi.fn<() => void>>;
  let on: AbortController;
  let mouse: Mouse;
  beforeEach(() => {
    vi.useFakeTimers();
    page = new Page();
    walking = true;
    lost = vi.fn<() => void>();
    on = new AbortController();
    mouse = new Mouse(page.canvas as unknown as HTMLCanvasElement, () => walking, lost, on.signal);
  });
  afterEach(() => {
    on.abort();
    vi.useRealTimers();
  });

  it('asks again when the browser refuses just after Esc, until it is given', () => {
    page.refuse = true;
    mouse.take();
    expect(mouse.free).toBe(true);
    vi.advanceTimersByTime(1000);
    page.refuse = false;
    vi.advanceTimersByTime(500);
    expect(mouse.free).toBe(false);
    const { asked } = page;
    vi.advanceTimersByTime(5000);
    expect(page.asked).toBe(asked);
  });

  it('stops asking a browser that never gives it', () => {
    page.refuse = true;
    mouse.take();
    vi.advanceTimersByTime(10_000);
    const { asked } = page;
    expect(asked).toBeLessThan(12);
    vi.advanceTimersByTime(10_000);
    expect(page.asked).toBe(asked);
  });

  it('does not ask again once you no longer walk, or have left', () => {
    page.refuse = true;
    mouse.take();
    walking = false;
    vi.advanceTimersByTime(5000);
    expect(page.asked).toBe(1);
    walking = true;
    mouse.take();
    on.abort();
    vi.advanceTimersByTime(5000);
    expect(page.asked).toBe(2);
  });

  it('gives back a mouse that arrives after you sat down, without opening the menu', () => {
    walking = false;
    page.give();
    expect(mouse.free).toBe(true);
    expect(lost).not.toHaveBeenCalled();
  });

  it('tells a mouse let go by Esc from one let go here', () => {
    mouse.take();
    mouse.letGo();
    expect(lost).not.toHaveBeenCalled();
    mouse.take();
    page.exitPointerLock();
    expect(lost).toHaveBeenCalledOnce();
  });

  it('takes the mouse with a click, also one that slid while the button was down', () => {
    const used = vi.fn<() => void>();
    page.refuse = true;
    mouse.click(used);
    page.refuse = false;
    page.canvas.dispatchEvent(new Event('pointermove'));
    mouse.click(used);
    expect(mouse.free).toBe(false);
    expect(used).not.toHaveBeenCalled();
    mouse.click(used);
    expect(used).toHaveBeenCalledOnce();
  });
});
