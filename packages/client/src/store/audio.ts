// Plays a store sound or an emote's voice, at the volume the player set for card sounds.
import { audioContext } from '../audio/context.js';
import { Throttle } from '../audio/policy.js';
import { gainFor, VOLUMES_KEY } from '../audio/volumes.js';
import { onPref } from '../prefs.js';
import { SOUNDS } from './content/sounds.js';
import { buildSound } from './sound/builder.js';
import { RATE } from './sound/dsp.js';
import type { SoundRequest } from './sound/render.js';

/** The last few sounds, so one spammed in a match is only made once. */
const ready = new Map<string, AudioBuffer>();
const KEEP = 24;
/** Sounds being made, with the moment each was first asked for. */
const making = new Map<string, { asked: number; buffer: Promise<AudioBuffer | null> }>();

export const requestFor = (id: string): SoundRequest => ({ kind: 'recipe', key: SOUNDS.find((s) => s.id === id)?.name ?? id });

async function make(ctx: AudioContext, id: string): Promise<AudioBuffer | null> {
  const made = await buildSound(requestFor(id));
  making.delete(id);
  if (!made) return null;
  const buffer = ctx.createBuffer(2, made[0].length, RATE);
  buffer.getChannelData(0).set(made[0]);
  buffer.getChannelData(1).set(made[1]);
  ready.set(id, buffer);
  if (ready.size > KEEP) ready.delete(ready.keys().next().value!);
  return buffer;
}

/** A sound that had to wait longer than this for the browser to allow audio is old news. */
const FRESH_MS = 1000;
let asleep = 0;
/** Nor is one heard that took longer than this to make. */
const LATE_MS = 4000;
/** The same sound twice at one moment is only louder, and many at once are only noise. On the context's clock. */
const voices = new Throttle(40, 6);
/** How long a sound holds one of the voices, at most. */
const VOICE_S = 1.5;

/** Every sound goes out through this one, so that a mute also reaches those booked but not yet heard. */
let out: { ctx: AudioContext; gain: GainNode } | null = null;
const level = (): number => gainFor('cards') * 0.7;
function output(ctx: AudioContext): GainNode {
  if (out?.ctx !== ctx) {
    out = { ctx, gain: ctx.createGain() };
    out.gain.gain.value = level();
    out.gain.connect(ctx.destination);
  }
  return out.gain;
}
onPref(VOLUMES_KEY, () => {
  if (out) out.gain.gain.value = level();
});

/**
 * Whether a sound asked for now may be heard. A browser keeps audio off until the first click, and
 * whatever was started before it would all sound at once on that click: so only the newest sound
 * waits, and not for long. It has to wait a little: a new context is never running straight away,
 * not even after a click. One asked for with a delay belongs to the sound before it (the horns and the
 * jingle of a new level), and waits with it.
 */
async function awake(ctx: AudioContext, after: number): Promise<boolean> {
  if (ctx.state === 'running') return true;
  const mine = after > 0 ? asleep : ++asleep;
  const asked = performance.now();
  await ctx.resume();
  return mine === asleep && performance.now() - asked < FRESH_MS;
}

async function start(id: string, after: number): Promise<void> {
  const wanted = performance.now();
  if (gainFor('cards') <= 0) return;
  const ctx = audioContext();
  if (!ctx || !(await awake(ctx, after))) return;
  let buffer = ready.get(id) ?? null;
  let delay = after;
  if (!buffer) {
    const asked = performance.now();
    let entry = making.get(id);
    if (!entry) making.set(id, (entry = { asked, buffer: make(ctx, id) }));
    buffer = await entry.buffer;
    // Asked for twice while it was being made: they keep their distance instead of landing together.
    delay += (asked - entry.asked) / 1000;
  }
  // Read again: it may have been muted in the meantime.
  if (!buffer || gainFor('cards') <= 0 || performance.now() - wanted > LATE_MS) return;
  const at = ctx.currentTime + delay;
  if (!voices.take(id, at * 1000, Math.min(VOICE_S, buffer.duration) * 1000)) return;
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(output(ctx));
  source.start(at);
}

/**
 * Plays it as soon as it is made: at once when it was heard lately. `after`: that many seconds later,
 * kept by the sound's own clock; a timer is late in a hidden window, and two of them fire together.
 */
export function playSound(id: string, after = 0): void {
  if (typeof AudioContext === 'undefined') return;
  // Sound is a nicety: never let it disturb the game.
  void start(id, after).catch(() => undefined);
}
