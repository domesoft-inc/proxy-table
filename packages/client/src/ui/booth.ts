// The commentary booth at the table (docs/BOOTH.md): what the server says J.A.R.V.I.S. and Veronica say
// is shown as a caption and said aloud. Everyone is sent the same lines at the same moment. The host
// opens the booth; whether you see and hear it is yours.
import './booth.css';
import type { AnyServerMsg, BoothLine, BoothOptions, ClientMsg } from '@proxytable/shared';
import { createSpeaker, loadVoices, VOICES_PREF, voicesWanted } from '../booth/voices.js';
import { onLeftRoom, onServerMessage } from '../net/serverBus.js';
import { getPref, setPref } from '../prefs.js';
import { h, setText } from './dom.js';
import { registerSettingsSection } from './settingsDialog.js';
import { registerTableFeature } from './tableFeatures.js';

const NAMES = { jarvis: 'J.A.R.V.I.S.', veronica: 'Veronica' } as const;
export const CAPTIONS_PREF = 'booth.captions';
/** Half a beat before her answer: most of the joke. */
const BEAT_MS = { jarvis: 350, veronica: 750 } as const;
/** How long a line stays up, and how long it takes when somebody is reading it to you. */
const readMs = (text: string): number => 1_400 + text.length * 60;
const followMs = (text: string): number => 700 + text.length * 42;

export interface Stage {
  /** null: nobody is speaking. */
  show(line: BoothLine | null): void;
  /** Says it; false at once when there is nothing to hear. */
  say(line: BoothLine): Promise<boolean>;
  wait(ms: number): Promise<void>;
}

/** Shows and says what has come, one after the other. `going` is asked before each line: false, and the rest is dropped. */
export async function perform(lines: readonly BoothLine[], stage: Stage, going: () => boolean): Promise<void> {
  for (const [i, line] of lines.entries()) {
    if (i > 0) await stage.wait(BEAT_MS[line.who]);
    if (!going()) break;
    stage.show(line);
    const read = stage.wait(followMs(line.text));
    const aloud = await stage.say(line).catch(() => false);
    await read;
    if (!aloud) await stage.wait(readMs(line.text) - followMs(line.text));
  }
  stage.show(null);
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
      check('Hear their voices', voicesWanted(), (on) => setPref(VOICES_PREF, on)),
      check('Show what they say', getPref<boolean>(CAPTIONS_PREF, true), (on) => setPref(CAPTIONS_PREF, on)),
      h('p.muted', null, 'The host of a rules game can put two commentators on it. Their voices are recordings, so names are only written. How loud they are is under Sound.'),
    );
    return switches.destroy;
  },
});

// ---- at the table --------------------------------------------------------------------------------

registerTableFeature(({ root }) => {
  const name = h('b'), words = h('span');
  const caption = h('div.booth', { role: 'status', hidden: true }, name, words);
  root.append(caption);
  let gone = false;
  /** Goes up when the booth closes: what was waiting to be said then stays unsaid, even if it opens again. */
  let round = 0;
  let last: Promise<void> = Promise.resolve();
  const going = (): boolean => !gone && options?.on === true;
  const speaker = createSpeaker();
  const stage: Stage = {
    say: (line) => speaker.say(line),
    show(line) {
      caption.hidden = line === null || !getPref<boolean>(CAPTIONS_PREF, true);
      if (!line) return;
      caption.dataset.who = line.who;
      setText(name, NAMES[line.who]);
      setText(words, line.text);
    },
    wait: (ms) => new Promise((done) => setTimeout(done, ms)),
  };
  const closed = (): void => {
    // Here by the time there is something to say.
    if (going() && voicesWanted()) void loadVoices();
    if (going()) return;
    round++;
    speaker.stop();
    stage.show(null);
  };
  watching.add(closed);
  closed();
  const off = onServerMessage((m) => {
    if (m.t !== 'booth' || !going()) return;
    const { lines } = m, mine = round;
    last = last.then(() => perform(lines, stage, () => going() && round === mine)).catch(() => stage.show(null));
  });
  return {
    destroy() {
      gone = true;
      off();
      speaker.destroy();
      watching.delete(closed);
      caption.remove();
    },
  };
});
