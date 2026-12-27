// The page's one AudioContext. The table sounds, the Store's sounds, the keyword effects, the button
// thud and the crate reel each made their own, and a browser gives a page only a few; none was ever
// closed. One is enough: each still has its own volume on the way out.

let made: { from: unknown; context: AudioContext } | null = null;

/**
 * The shared context, made the first time anything wants to sound; null without Web Audio. Until
 * the first click a browser keeps it asleep, and whoever uses it decides whether to wait or stay
 * silent, as before.
 */
export function audioContext(): AudioContext | null {
  if (typeof AudioContext === 'undefined') return null;
  // A test puts its own AudioContext in for each case: one made from another is not this page's.
  if (!made || made.from !== AudioContext) made = { from: AudioContext, context: new AudioContext() };
  return made.context;
}
