// A soft thud under every button press, wherever in the app the button is, with its own volume and
// mute in Settings.
//
// Everything about it is here, so that it can be taken out again. To remove it: delete this file
// and clicks.test.ts, the two `import '.../clicks.js'` lines (audio/register.ts and
// progress/main.ts), the sentence about it in docs/PLAYING.md, and the button press test in
// ui/settingsDialog.test.ts (registerVolumeRow in settingsSection.ts is then unused).
import './audio.css';
import { getPref, setPref } from '../prefs.js';
import { Mix, RATE } from '../store/sound/dsp.js';
import * as F from '../store/sound/foley.js';
import { h } from '../ui/dom.js';
import { audioContext } from './context.js';
import { registerVolumeRow } from './settingsSection.js';
import { gainFor, getVolume } from './volumes.js';

const PREF = 'audio.buttons';
/** How loud it sits under the other sounds, 0 to 1. */
const LEVEL = 0.35;

const PRESSABLE = 'button, summary, [role="button"], [role="tab"], [role="menuitem"]';
/** Buttons whose whole point is another sound: the thud would only muddy it. */
const SILENT = '.audio-slot, .audition';

type Pressed = { closest(selector: string): unknown };

export function pressSound(target: unknown, play: () => void): void {
  const el = target as Partial<Pressed> | null;
  if (typeof el?.closest !== 'function' || !el.closest(PRESSABLE) || el.closest(SILENT)) return;
  play();
}

interface Setting {
  /** 0 to 100. */
  level: number;
  muted: boolean;
}

export function buttonSetting(): Setting {
  const { level, muted } = getPref<Partial<Setting>>(PREF, {});
  return { level: typeof level === 'number' && Number.isFinite(level) ? Math.max(0, Math.min(100, level)) : 70, muted: muted === true };
}

const change = (part: Partial<Setting>): void => setPref(PREF, { ...buttonSetting(), ...part });

/** 0 to 1: the button volume under the master volume. */
export function buttonGain(): number {
  const own = buttonSetting();
  const master = getVolume('master');
  return own.muted || master.muted ? 0 : (master.level / 100) * (own.level / 100);
}

/** Made at the first press and played again after that. */
let made: { of: AudioContext; buffer: AudioBuffer } | null = null;
let last = -Infinity;

function thud(): void {
  const gain = buttonGain();
  if (gain <= 0) return;
  // Quick presses may follow one another, but not on top of each other.
  if (performance.now() - last < 60) return;
  last = performance.now();
  try {
    const context = audioContext();
    if (!context) return;
    // A press is what lets a browser start audio.
    if (context.state !== 'running') void context.resume().catch(() => undefined);
    if (made?.of !== context) {
      const mix = new Mix();
      F.thud(mix, 0, 1, 95);
      F.wood(mix, 0, 240, 0.55);
      mix.reverb(0.3, 0.14);
      const take = mix.render();
      const buffer = context.createBuffer(2, take[0].length, RATE);
      buffer.getChannelData(0).set(take[0]);
      buffer.getChannelData(1).set(take[1]);
      made = { of: context, buffer };
    }
    const source = context.createBufferSource();
    source.buffer = made.buffer;
    const out = context.createGain();
    // Squared, as the other sliders are, so it sounds even across its range.
    out.gain.value = LEVEL * gain * gain;
    source.connect(out).connect(context.destination);
    source.start();
  } catch {
    // Sound is a nicety: never let it disturb a button.
  }
}

function volumeRow(): HTMLElement {
  const { level, muted } = buttonSetting();
  const out = h('span.audio-level', null, `${level}%`);
  const slider = h('input', { type: 'range', min: '0', max: '100', ariaLabel: 'Button sound volume' });
  slider.value = String(level); // after min and max, which would otherwise clamp it
  slider.addEventListener('input', () => {
    change({ level: Number(slider.value) });
    out.textContent = `${slider.value}%`;
  });
  const mute = h('input', { type: 'checkbox', checked: muted });
  mute.addEventListener('change', () => change({ muted: mute.checked }));
  return h('div.audio-volume', null, h('span', null, 'Button press'), slider, out, h('label', null, mute, ' Mute'));
}

registerVolumeRow(volumeRow);

// In capture, so that a button that stops the click from going further still sounds.
if (typeof document !== 'undefined') document.addEventListener('click', (e) => pressSound(e.target, thud), true);
