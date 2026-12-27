// The sound check page (sounds.html, dev server only): every built-in sound at a button, the new
// one beside the one it replaced. The app has no button to it.
import '../ui/theme.css';
import './audio.css';
import { h } from '../ui/dom.js';
import { fxSound, type FxSound } from '../ui/fx/sfx.js';
import { playRecipe, RECIPES } from './classic.js';
import { AudioManager } from './engine.js';
import { coalesce } from './events.js';
import { SLOTS, VOLUMES, type SlotId } from './slots.js';
import { gainFor } from './volumes.js';

const manager = new AudioManager();
let old: AudioContext | null = null;

function playOld(slot: SlotId, group: (typeof SLOTS)[number]['group']): void {
  old ??= new AudioContext();
  void old.resume();
  const out = old.createGain();
  out.gain.value = gainFor(group) ** 2;
  out.connect(old.destination);
  playRecipe(old, out, slot, old.currentTime);
}

const press = (label: string, onClick: () => void): HTMLButtonElement => h('button.btn', { type: 'button', onclick: onClick }, label);
const row = (name: string, ...buttons: HTMLElement[]): HTMLElement =>
  h('div.audition-row', null, h('span', null, name), ...buttons);

const moments: readonly (readonly [string, readonly SlotId[]])[] = [
  ['A creature attacks you', ['attacked', 'cardTap']],
  ['Combat: damage, a death', ['damage', 'combat', 'destroyed']],
  ['Your turn starts and you draw', ['yourTurn', 'draw']],
  ['Tap a land, cast a sorcery', ['tapR', 'sorcery']],
];

const sections = VOLUMES.filter((v) => SLOTS.some((s) => s.group === v.id)).flatMap((v) => [
  h('h2', null, v.label),
  ...SLOTS.filter((s) => s.group === v.id).map((s) =>
    row(s.label, press('▶ New', () => manager.test(s.id)), ...(RECIPES[s.id] ? [press('Old', () => playOld(s.id, s.group))] : [h('span.muted', null, '(no old sound)')])),
  ),
]);

document.getElementById('app')!.append(
  h(
    'div.audition',
    null,
    h('h1', null, 'Sound check'),
    h('p.muted', null, 'Volumes are the ones set in Settings → Sound. “Old” is the sound this one replaced.'),
    h('h2', null, 'Moments, as the table plays them'),
    ...moments.map(([name, slots]) => row(name, press('▶ Play', () => {
      manager.unlock();
      manager.play(coalesce(slots));
    }))),
    ...sections,
    h('h2', null, 'Card effect sounds'),
    ...(['clank', 'ping', 'anvil', 'snap'] satisfies FxSound[]).map((s) => row(s, press('▶ New', () => fxSound(s, 1)))),
  ),
);
