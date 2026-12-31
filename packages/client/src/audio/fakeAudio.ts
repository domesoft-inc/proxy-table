// A stand-in for the browser's Web Audio and Worker, for tests: it records what was started and
// what was asked of a worker.
import { vi } from 'vitest';

export interface Played {
  buffer: { length: number; channels: Float32Array[] };
  /** When it was told to start, in seconds on the context's clock. */
  at: number;
  /** The gains on its way out multiplied, as they are now. */
  readonly volume: number;
}

interface Node {
  gain?: { value: number };
  to?: Node;
}

export interface FakeAudio {
  played: Played[];
  /** The options each context was made with. */
  options: (AudioContextOptions | undefined)[];
  /** What a click does in a browser: lets every context run, and wakes the ones that asked. */
  unlock(): void;
}

/** Installs `AudioContext`. A locked one stays suspended until `unlock()`, however often it is resumed. */
export function fakeAudio(options: { locked?: boolean } = {}): FakeAudio {
  let locked = options.locked === true;
  const played: Played[] = [];
  const asked: (AudioContextOptions | undefined)[] = [];
  const wake = new Set<() => void>();

  class Context {
    // A new context is never running at once, not even where sound is allowed: it has to start up.
    state: 'suspended' | 'running' = 'suspended';
    private since: number | null = null;
    /** Runs on with the test's clock, timers or no timers, as the sound card does. */
    get currentTime(): number {
      return this.since === null ? 0 : (Date.now() - this.since) / 1000;
    }
    destination = {};
    private asked: (() => void)[] = [];
    constructor(options?: AudioContextOptions) {
      asked.push(options);
      wake.add(() => this.run());
      if (!locked) queueMicrotask(() => this.run());
    }
    private run(): void {
      this.state = 'running';
      this.since ??= Date.now();
      for (const done of this.asked.splice(0)) done();
    }
    resume(): Promise<void> {
      return new Promise((done) => {
        this.asked.push(done);
        if (!locked) queueMicrotask(() => this.run());
      });
    }
    createBuffer(count: number, length: number, rate: number) {
      const channels = Array.from({ length: count }, () => new Float32Array(length));
      return { length, duration: length / rate, channels, getChannelData: (i: number) => channels[i]! };
    }
    createGain() {
      return {
        gain: { value: 1 },
        to: undefined as Node | undefined,
        connect<T>(to: T): T {
          this.to = to as Node;
          return to;
        },
      };
    }
    createBufferSource() {
      const context = this;
      return {
        buffer: null as unknown as Played['buffer'],
        to: undefined as Node | undefined,
        connect<T>(to: T): T {
          this.to = to as Node;
          return to;
        },
        start(at = 0) {
          const first = this.to;
          played.push({
            buffer: this.buffer,
            at: Math.max(at, context.currentTime),
            get volume() {
              let volume = 1;
              for (let node = first; node; node = node.to) volume *= node.gain?.value ?? 1;
              return volume;
            },
          });
        },
        stop() {},
      };
    }
  }
  vi.stubGlobal('AudioContext', Context);
  return {
    played,
    options: asked,
    unlock() {
      locked = false;
      for (const run of wake) run();
    },
  };
}

export class FakeWorker {
  static made: FakeWorker[] = [];
  sent: { id: number; request: unknown }[] = [];
  terminated = false;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: { message: string }) => void) | null = null;
  constructor() {
    FakeWorker.made.push(this);
  }
  postMessage(message: { id: number; request: unknown }): void {
    this.sent.push(message);
  }
  terminate(): void {
    this.terminated = true;
  }
}

/** Installs `Worker`; what it is sent waits in `sent` until the test answers. */
export function fakeWorkers(): FakeWorker[] {
  FakeWorker.made = [];
  vi.stubGlobal('Worker', FakeWorker);
  return FakeWorker.made;
}
