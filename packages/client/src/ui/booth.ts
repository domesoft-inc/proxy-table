// The commentary booth at the table (docs/BOOTH.md): what the server says J.A.R.V.I.S. and Veronica say
// is shown as a caption and said aloud. Everyone is sent the same lines a few seconds before they are
// due, so the whole table hears them together. The host opens the booth; whether you hear it is yours.
import './booth.css';
import type { AnyServerMsg, BoothLine, BoothOptions, ClientMsg } from '@proxytable/shared';
import { audioContext } from '../audio/context.js';
import { gainFor, VOLUMES_KEY } from '../audio/volumes.js';
import { pieces, SAMPLE_RATE } from '../booth/model.js';
import { createVoices, voicesWanted, wantVoices, type Say, type Voices } from '../booth/voice.js';
import { onLeftRoom, onServerMessage } from '../net/serverBus.js';
import { getPref, onPref, setPref } from '../prefs.js';
import { h, setText } from './dom.js';
import { registerSettingsSection } from './settingsDialog.js';
import { registerTableFeature } from './tableFeatures.js';

const NAMES = { jarvis: 'J.A.R.V.I.S.', veronica: 'Veronica' } as const;
export const CAPTIONS_PREF = 'booth.captions';
/** Half a beat before her answer: most of the joke. */
const BEAT_MS = { jarvis: 350, veronica: 750 } as const;
/** How long words without a voice stay up. */
const readMs = (text: string): number => 1_200 + text.length * 60;
/** A voice this much later than it was due does not come any more: the words are shown by themselves. */
const LATE_MS = 1_000;
/** In the middle of a line there is more patience: cutting it short is worse than a pause. */
const PAUSE_MS = 3_000;

/** The sound of each line, in pieces, still being made. */
export type Made = Promise<Float32Array | null>[][];
/** Asks for all of it at once; each piece arrives when it is ready. Without a voice there is none. */
export const voiced = (lines: readonly BoothLine[], say: Say | null): Made =>
  lines.map((line) => (say ? pieces(line.who, line.text).map((text) => say(line.who, text).catch(() => null)) : []));

export interface Stage {
  /** Resolves when it has been heard. */
  play(pcm: Float32Array): Promise<void>;
  /** null: nobody is speaking. */
  show(line: BoothLine | null): void;
  wait(ms: number): Promise<void>;
}

/** Says what has come, one after the other. `going` is asked before each line: false, and the rest is dropped. */
export async function perform(lines: readonly BoothLine[], made: Made, leadMs: number, stage: Stage, going: () => boolean): Promise<void> {
  await stage.wait(leadMs);
  for (const [i, line] of lines.entries()) {
    if (i > 0) await stage.wait(BEAT_MS[line.who]);
    if (!going()) break;
    const [first, ...rest] = made[i]!;
    const start = first ? await Promise.race([first, stage.wait(LATE_MS).then(() => null)]) : null;
    if (!going()) break;
    stage.show(line);
    if (!start) {
      await stage.wait(readMs(line.text));
      continue;
    }
    await stage.play(start);
    const words = pieces(line.who, line.text).slice(1);
    for (const [j, next] of rest.entries()) {
      const pcm = await Promise.race([next, stage.wait(PAUSE_MS).then(() => null)]);
      if (!going()) break;
      await (pcm ? stage.play(pcm) : stage.wait(readMs(words[j] ?? '')));
    }
  }
  stage.show(null);
}

type Playing = Map<AudioBufferSourceNode, GainNode>;
const loudness = (): number => gainFor('booth') * 1.6;

function playPcm(pcm: Float32Array, playing: Playing): Promise<void> {
  const context = audioContext();
  const lasts = (pcm.length / SAMPLE_RATE) * 1000;
  // Without sound it still takes its time, so that the captions keep up with what the others hear.
  if (!context || context.state !== 'running' || pcm.length === 0) return new Promise((done) => setTimeout(done, lasts));
  const buffer = context.createBuffer(1, pcm.length, SAMPLE_RATE);
  buffer.getChannelData(0).set(pcm);
  const source = context.createBufferSource(), gain = context.createGain();
  gain.gain.value = loudness();
  source.buffer = buffer;
  source.connect(gain).connect(context.destination);
  playing.set(source, gain);
  return new Promise((done) => {
    source.onended = () => {
      playing.delete(source);
      done();
    };
    source.start();
  });
}

// ---- what the room says about its booth ----------------------------------------------------------

let options: BoothOptions | null = null;
let host = false;
let send: ((m: ClientMsg) => boolean) | null = null;
const watching = new Set<() => void>();
const changed = (): void => {
  for (const fn of [...watching]) fn();
};
onServerMessage((m, reply) => {
  const msg = m as AnyServerMsg;
  if (msg.t === 'seat') {
    host = msg.seat === 0;
    send = reply;
  } else if (msg.t === 'spectator') {
    host = false;
    send = null;
  } else if (msg.t === 'state') {
    // Before the start the host may leave, and the next in line takes over.
    if (host === (msg.view.seat === 0)) return;
    host = msg.view.seat === 0;
  } else if (msg.t === 'room') options = msg.booth ?? null;
  else return;
  changed();
});
onLeftRoom(() => {
  options = null;
  host = false;
  send = null;
  changed();
});

const check = (label: string, on: boolean, change: (on: boolean) => void): HTMLElement => {
  const box = h('input', { type: 'checkbox', checked: on });
  box.addEventListener('change', () => change(box.checked));
  return h('label.check', null, box, label);
};

/** The host's two boxes, for the waiting room and the settings; hidden where there is no booth to open. */
export function boothSwitches(frame: 'div.booth-switches' | 'section.ptl-card.ptl-boothcard' = 'div.booth-switches', ...head: HTMLElement[]): { element: HTMLElement; destroy(): void } {
  const open = h('input', { type: 'checkbox' }), clean = h('input', { type: 'checkbox' });
  const unsent = h('p.muted', { role: 'alert', hidden: true }, 'Not connected, so that was not changed.');
  const tell = (m: Partial<BoothOptions>): void => {
    if (send?.({ t: 'booth', ...m } as unknown as ClientMsg)) return;
    draw();
    unsent.hidden = false;
  };
  open.addEventListener('change', () => tell({ on: open.checked }));
  clean.addEventListener('change', () => tell({ clean: clean.checked }));
  const element = h(frame, null, ...head, h('label.check', null, open, 'J.A.R.V.I.S. and Veronica commentate this game'), h('label.check', null, clean, 'Keep it clean (no swearing)'), unsent);
  const draw = (): void => {
    unsent.hidden = true;
    element.hidden = options === null || !host;
    open.checked = options?.on === true;
    clean.checked = options?.clean === true;
  };
  watching.add(draw);
  draw();
  return { element, destroy: () => void watching.delete(draw) };
}

registerSettingsSection({
  id: 'booth',
  title: 'Commentary',
  group: 'display',
  order: 15,
  render(body) {
    const switches = boothSwitches();
    body.append(
      switches.element,
      check('Hear their voices', voicesWanted(), wantVoices),
      check('Show what they say', getPref<boolean>(CAPTIONS_PREF, true), (on) => setPref(CAPTIONS_PREF, on)),
      h('p.muted', null, 'The host of a rules game can put two commentators on it. How loud they are is under Sound. The app fetches their voices once, by itself (about 100 MB); until they are here you see the words.'),
    );
    return switches.destroy;
  },
});

// ---- at the table --------------------------------------------------------------------------------

registerTableFeature(({ root }) => {
  const name = h('b'), words = h('span');
  const caption = h('div.booth', { role: 'status', hidden: true }, name, words);
  root.append(caption);
  const playing: Playing = new Map();
  const offVolumes = onPref(VOLUMES_KEY, () => {
    for (const gain of playing.values()) gain.gain.value = loudness();
  });
  let voices: Voices | null = null;
  let gone = false;
  /** Goes up when the booth closes: what was waiting to be said then stays unsaid, even if it opens again. */
  let round = 0;
  let last: Promise<void> = Promise.resolve();
  const going = (): boolean => !gone && options?.on === true;
  const stop = (): void => {
    for (const source of playing.keys()) source.stop();
    playing.clear();
    voices?.close();
    voices = null;
  };
  const closed = (): void => {
    if (going()) return;
    round++;
    stop();
  };
  watching.add(closed);
  const stage: Stage = {
    play: (pcm) => playPcm(pcm, playing),
    show(line) {
      caption.hidden = line === null || !getPref<boolean>(CAPTIONS_PREF, true);
      if (!line) return;
      caption.dataset.who = line.who;
      setText(name, NAMES[line.who]);
      setText(words, line.text);
    },
    wait: (ms) => new Promise((done) => setTimeout(done, ms)),
  };
  const off = onServerMessage((m) => {
    if (m.t !== 'booth' || !going()) return;
    if (voicesWanted()) voices ??= createVoices();
    const { lines, leadMs } = m, came = performance.now(), mine = round;
    const made = voiced(lines, voicesWanted() && voices ? voices.say : null);
    // It begins when the one before is over, even if this computer took longer over that than the server thought.
    last = last.then(() => perform(lines, made, Math.max(0, leadMs - (performance.now() - came)), stage, () => going() && round === mine)).catch(() => stage.show(null));
  });
  return {
    destroy() {
      gone = true;
      off();
      offVolumes();
      watching.delete(closed);
      stop();
      caption.remove();
    },
  };
});
