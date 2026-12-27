import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeAudio, fakeWorkers, type FakeAudio } from './fakeAudio.js';

let made = 0;
let sound: FakeAudio;
let click: ((event: { target: unknown }) => void) | undefined;

beforeEach(() => {
  vi.resetModules();
  sound = fakeAudio();
  fakeWorkers();
  // Counts every context the page makes.
  const Fake = AudioContext;
  made = 0;
  vi.stubGlobal('AudioContext', class extends Fake {
    constructor() {
      super();
      made++;
    }
  });
  click = undefined;
  vi.stubGlobal('document', { addEventListener: (type: string, fn: (event: { target: unknown }) => void) => void (type === 'click' && (click = fn)) });
});
afterEach(() => vi.unstubAllGlobals());

describe('the one audio context', () => {
  it('is made when the first thing sounds and shared by the table sounds, the Store, the effects and the button thud', async () => {
    const { audioContext } = await import('./context.js');
    const { AudioManager } = await import('./engine.js');
    const { playSound } = await import('../store/audio.js');
    const { fxSound } = await import('../ui/fx/sfx.js');
    await import('./clicks.js');
    expect(made).toBe(0);

    new AudioManager().unlock();
    expect(made).toBe(1);
    new AudioManager().unlock();
    playSound('sound-none');
    // The effects stay silent on a context that is still starting up, and sound once it runs.
    fxSound('clank', 1);
    await Promise.resolve();
    fxSound('clank', 1);
    click!({ target: { closest: (selector: string) => (selector.includes('button') && !selector.includes('audio-slot') ? {} : null) } });
    expect(made).toBe(1);
    expect(audioContext()).toBe(audioContext());
    // The effect and the thud were both heard through it.
    expect(sound.played).toHaveLength(2);
  });

  it('is not made for a sound that is turned all the way down', async () => {
    const { fxSound } = await import('../ui/fx/sfx.js');
    fxSound('ping', 0);
    expect(made).toBe(0);
  });

  it('is none where the browser has no Web Audio', async () => {
    vi.stubGlobal('AudioContext', undefined);
    const { audioContext } = await import('./context.js');
    const { fxSound } = await import('../ui/fx/sfx.js');
    expect(audioContext()).toBeNull();
    expect(() => fxSound('ping', 1)).not.toThrow();
  });
});
