// The mouse while you walk the hall: held by the picture, so that moving it looks around. A browser
// gives it only after a click or a key, and refuses for about a second after Esc let go of it.

/** Milliseconds between two tries, and for how long it is tried. */
const AGAIN = 250;
const PATIENCE = 2000;

export class Mouse {
  /** Lets go without that counting as a press of Esc. */
  private letting = false;
  private tries = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly page: Document;

  /** `walking`: whether the mouse is for looking around now. `lost`: Esc let go of it. */
  constructor(private readonly canvas: HTMLCanvasElement, private readonly walking: () => boolean, lost: () => void, private readonly signal: AbortSignal) {
    this.page = canvas.ownerDocument;
    this.page.addEventListener('pointerlockchange', () => {
      if (!this.free) {
        clearTimeout(this.timer);
        // Given too late: you sat down or opened the menu meanwhile.
        if (!walking()) this.letGo();
        return;
      }
      const meant = this.letting;
      this.letting = false;
      if (!meant) lost();
    }, { signal });
    this.page.addEventListener('pointerlockerror', () => {
      clearTimeout(this.timer);
      if (this.tries * AGAIN < PATIENCE) this.timer = setTimeout(() => this.ask(), AGAIN);
    }, { signal });
    signal.addEventListener('abort', () => clearTimeout(this.timer));
  }

  get free(): boolean {
    return this.page.pointerLockElement !== this.canvas;
  }

  /** Takes the mouse, trying for a moment. A browser may still refuse; then dragging looks around. */
  take(): void {
    this.tries = 0;
    this.ask();
  }

  letGo(): void {
    clearTimeout(this.timer);
    if (this.free) return;
    this.letting = true;
    this.page.exitPointerLock();
  }

  /** A click on the picture: takes the mouse, however much it slid; with the mouse taken, `use`. */
  click(use: () => void): void {
    if (this.free) this.take();
    else use();
  }

  private ask(): void {
    clearTimeout(this.timer);
    if (this.signal.aborted || !this.free || !this.walking()) return;
    this.tries++;
    try {
      // A refusal is heard as pointerlockerror, which every browser sends.
      void Promise.resolve(this.canvas.requestPointerLock() as unknown).catch(() => {});
    } catch {
      // As above.
    }
  }
}
