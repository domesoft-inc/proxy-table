// The few sounds the effects ask for, made in the browser so there are no files to ship.
import { env, filter, Mix, noise, RATE } from '../../store/sound/dsp.js';
import { audioContext } from '../../audio/context.js';
import { Throttle } from '../../audio/policy.js';
import * as F from '../../store/sound/foley.js';

export type FxSound = 'clank' | 'ping' | 'anvil' | 'snap';

const BUILD: Record<FxSound, (m: Mix) => void> = {
  clank: (m) => {
    F.iron(m, 0, 340, 1, 0.6);
    F.thud(m, 0, 0.8, 80);
  },
  ping: (m) => {
    F.chime(m, 0, 93, 1, 0.9);
    F.chime(m, 0.04, 100, 0.6, 0.7, 0.4);
    F.thud(m, 0, 0.3, 130);
  },
  anvil: (m) => {
    F.anvil(m, 0, 1);
    F.boom(m, 0, 0.8, 55, 0.6);
  },
  snap: (m) => {
    m.add(env(filter(noise(0.06, 'white', 501), 'high', 1500), 0.0005, 6), 0, 1.2);
    F.wood(m, 0, 420, 0.9);
    F.boom(m, 0, 0.6, 65, 0.35);
  },
};

/** The same sound twice at one moment is only louder. A wide combat's follow each other by more than this (`STAGGER_MS`). */
const voices = new Throttle(80, 4);
/** How long a sound holds one of the voices: its hit, not its tail. */
const VOICE_MS = 700;

/** Each is made once and played again after that. */
const made = new Map<FxSound, { of: AudioContext; buffer: AudioBuffer }>();

export function fxSound(sound: FxSound, volume: number): void {
  const context = volume > 0 ? audioContext() : null;
  if (!context) return;
  // Before the first click a browser keeps the context asleep: stay silent instead of queueing.
  if (context.state !== 'running') return void context.resume().catch(() => undefined);
  if (!voices.take(sound, context.currentTime * 1000, VOICE_MS)) return;
  let ready = made.get(sound);
  if (ready?.of !== context) {
    const mix = new Mix();
    BUILD[sound](mix);
    mix.reverb(0.5, 0.25);
    const take = mix.render();
    const buffer = context.createBuffer(2, take[0].length, RATE);
    buffer.getChannelData(0).set(take[0]);
    buffer.getChannelData(1).set(take[1]);
    made.set(sound, (ready = { of: context, buffer }));
  }
  const source = context.createBufferSource();
  source.buffer = ready.buffer;
  const gain = context.createGain();
  gain.gain.value = 0.45 * Math.min(1, volume);
  source.connect(gain).connect(context.destination);
  source.start();
}
