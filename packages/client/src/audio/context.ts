// The page's two AudioContexts: one for every sound effect, one for the music. The table sounds, the
// Store's sounds, the keyword effects, the button thud and the crate reel each made their own, and a
// browser gives a page only a few; none was ever closed. Each still has its own volume on the way out.
//
// The music has one to itself because the two want opposite things. An effect must answer at once, so
// its context hands Windows about a hundredth of a second of sound at a time. That is all there is to
// fall back on when the computer is busy with the program the player has switched to, and each time it
// runs dry the music stops and jumps: a stutter and a loud crack. Nobody notices the music starting a
// moment later, so it is handed over in much larger pieces.

interface Made {
  from: unknown;
  context: AudioContext;
}
let effects: Made | null = null;
let music: Made | null = null;

/** How much of the music is handed over at a time, in seconds. Chromium goes up to 8192 samples, about 0.17. */
export const MUSIC_LATENCY_S = 0.15;

// A test puts its own AudioContext in for each case: one made from another is not this page's.
const current = (made: Made | null): made is Made => made !== null && made.from === AudioContext;

/**
 * The context of the sound effects, made the first time anything wants to sound; null without Web
 * Audio. Until the first click a browser keeps it asleep, and whoever uses it decides whether to
 * wait or stay silent, as before.
 */
export function audioContext(): AudioContext | null {
  if (typeof AudioContext === 'undefined') return null;
  if (!current(effects)) effects = { from: AudioContext, context: new AudioContext() };
  return effects.context;
}

/** The context of the music; null without Web Audio. */
export function musicContext(): AudioContext | null {
  if (typeof AudioContext === 'undefined') return null;
  if (!current(music)) music = { from: AudioContext, context: new AudioContext({ latencyHint: MUSIC_LATENCY_S }) };
  return music.context;
}

/** Call from a user gesture. True once the music can be heard, or while there is none: a context made after a gesture starts by itself. */
export function wakeMusic(): boolean {
  if (typeof AudioContext === 'undefined' || !current(music)) return true;
  const { context } = music;
  if (context.state !== 'running') void context.resume().catch(() => {});
  return context.state === 'running';
}
