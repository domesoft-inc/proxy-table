// Plays a store sound or an emote's voice, at the volume the player set for card sounds.
import { audioContext } from '../audio/context.js';
import { gainFor } from '../audio/volumes.js';
import { SOUNDS } from './content/sounds.js';
import { buildSound } from './sound/builder.js';
import { RATE } from './sound/dsp.js';
import { render, type SoundRequest, type Take } from './sound/render.js';

/** The last few sounds, so one spammed in a match is only made once. */
const ready = new Map<string, AudioBuffer>();
const KEEP = 24;
/** Sounds being made, with the moment each was first asked for. */
const making = new Map<string, { asked: number; buffer: Promise<AudioBuffer | null> }>();

const requestFor = (id: string): SoundRequest => ({ kind: 'recipe', key: SOUNDS.find((s) => s.id === id)?.name ?? id });

/** The samples of a sound, made on the spot: for tests. The app plays through `playSound`. */
export const take = (id: string): Take | null => render(requestFor(id));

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

/**
 * Whether a sound asked for now may be heard. A browser keeps audio off until the first click, and
 * whatever was started before it would all sound at once on that click: so only the newest sound
 * waits, and not for long. It has to wait a little: a new context is never running straight away,
 * not even after a click.
 */
async function awake(ctx: AudioContext): Promise<boolean> {
  if (ctx.state === 'running') return true;
  const mine = ++asleep;
  const asked = performance.now();
  await ctx.resume();
  return mine === asleep && performance.now() - asked < FRESH_MS;
}

async function start(id: string): Promise<void> {
  if (gainFor('cards') <= 0) return;
  const ctx = audioContext();
  if (!ctx || !(await awake(ctx))) return;
  let buffer = ready.get(id) ?? null;
  let delay = 0;
  if (!buffer) {
    const asked = performance.now();
    let entry = making.get(id);
    if (!entry) making.set(id, (entry = { asked, buffer: make(ctx, id) }));
    buffer = await entry.buffer;
    // Asked for twice while it was being made: they keep their distance instead of landing together.
    delay = (asked - entry.asked) / 1000;
  }
  // Read again: it may have been muted in the meantime.
  const volume = gainFor('cards');
  if (!buffer || volume <= 0) return;
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const master = ctx.createGain();
  master.gain.value = volume * 0.7;
  source.connect(master).connect(ctx.destination);
  source.start(ctx.currentTime + delay);
}

/** Plays it as soon as it is made: at once when it was heard lately. */
export function playSound(id: string): void {
  if (typeof AudioContext === 'undefined') return;
  // Sound is a nicety: never let it disturb the game.
  void start(id).catch(() => undefined);
}
