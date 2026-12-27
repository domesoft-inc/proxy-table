// The "Sound" part of the Settings window: volumes, and the files behind each sound.
import './audio.css';
import { h, setChildren } from '../ui/dom.js';
import type { AudioManager } from './engine.js';
import { SLOTS, VOLUMES, type SlotId, type VolumeId } from './slots.js';
import { getVolume, setVolume } from './volumes.js';

function volumeRow(id: VolumeId, label: string): HTMLElement {
  const { level, muted } = getVolume(id);
  const out = h('span.audio-level', null, `${level}%`);
  const slider = h('input', { type: 'range', min: '0', max: '100', ariaLabel: `${label} volume` });
  slider.value = String(level); // after min and max, which would otherwise clamp it
  slider.addEventListener('input', () => {
    setVolume(id, { level: Number(slider.value) });
    out.textContent = `${slider.value}%`;
  });
  const mute = h('input', { type: 'checkbox', checked: muted });
  mute.addEventListener('change', () => setVolume(id, { muted: mute.checked }));
  return h('div.audio-volume', null, h('span', null, label), slider, out, h('label', null, mute, ' Mute'));
}

/** Volumes that are not one of the sound groups, listed after them. */
const extraRows: (() => HTMLElement)[] = [];

export function registerVolumeRow(row: () => HTMLElement): void {
  extraRows.push(row);
}

export function renderAudioSettings(body: HTMLElement, manager: AudioManager): () => void {
  const rows = new Map<SlotId, () => Promise<void>>();

  const slotRow = (slot: SlotId, label: string): HTMLElement => {
    const names = h('span.audio-files.muted');
    const problem = h('div.audio-problem');
    const reset = h('button.mini', { type: 'button', onclick: () => void manager.library.reset(slot) }, 'Reset to default');
    const refresh = async (): Promise<void> => {
      const files = await manager.library.files(slot);
      names.textContent = files.length ? files.map((f) => f.name).join(', ') : 'Built-in sound';
      reset.disabled = files.length === 0;
    };
    const input = h('input', { type: 'file', accept: '.mp3,.wav,.ogg', multiple: true, hidden: true });
    input.addEventListener('change', () => {
      const chosen = Array.from(input.files ?? []);
      input.value = '';
      void manager.library.add(slot, chosen).then((problems) => {
        problem.textContent = problems.join(' ');
      });
    });
    rows.set(slot, refresh);
    void refresh();
    return h(
      'div.audio-slot',
      { dataset: { slot } },
      h('span.audio-name', null, label),
      names,
      h('button.mini', { type: 'button', title: 'Add mp3, wav or ogg files (2 MB each). With several, one is picked at random.', onclick: () => input.click() }, 'Add files'),
      h('button.mini', { type: 'button', onclick: () => manager.test(slot) }, 'Test'),
      reset,
      input,
      problem,
    );
  };

  const groups = VOLUMES.filter((v) => SLOTS.some((s) => s.group === v.id)).map((v) =>
    h('details', null, h('summary', null, `${v.label} sounds`), ...SLOTS.filter((s) => s.group === v.id).map((s) => slotRow(s.id, s.label))),
  );
  setChildren(body, [...VOLUMES.map((v) => volumeRow(v.id, v.label)), ...extraRows.map((row) => row()), ...groups]);
  return manager.library.onChange((slot) => void rows.get(slot)?.());
}
