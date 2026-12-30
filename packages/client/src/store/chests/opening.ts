// Opening a chest: it shakes and throws its lid back, a reel of prizes spins and slows, and what it
// stops on is yours. All timing runs off the dt given to frame(), so closing leaves nothing behind.
// Its own styles: the Inventory opens a chest without the Store's chest tab ever having loaded.
import './chests.css';
import { STORE_TIERS } from '../rarities.js';
import { playSound } from '../audio.js';
import { preview, type Preview } from '../preview.js';
import type { Category, StoreItem } from '../types.js';
import { isCardKind } from '@proxytable/shared';
import { act } from '../../progress/profile.js';
import { motionLevel } from '../../ui/motion.js';
import { itemById } from '../catalog.js';
import { isEquipped, onWallet, toggle } from '../wallet.js';
import { drawChest } from './art.js';
import { roll } from './loot.js';
import { LAND, LENGTH, reel, type Reel } from './reel.js';
import type { Box, Chest, Pull } from './types.js';

export interface Opening {
  frame(now: number, dt: number): void;
  close(): void;
}

const CATEGORY: Record<Category, string> = { border: 'Border', aura: 'Aura', play: 'Entrance', attack: 'Attack', emote: 'Emoji', theme: 'UI theme', back: 'Card back', sound: 'Sound' };
/** The chest shakes this long, then its lid goes, then the reel starts. */
const SHAKE = 900;
const LID = 500;
const SIZE = 210;

const tierOfItem = (item: StoreItem) => STORE_TIERS.find((t) => t.id === item.rarity)!;

/** A still of an item for a reel tile. */
function thumb(item: StoreItem): HTMLElement {
  const view = preview(item, 108, 124);
  if (item.category === 'attack') view.frame?.(0, 700);
  else view.frame?.(0, 1300);
  return view.element;
}

const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] => {
  const el = document.createElement(tag);
  el.className = className;
  if (text) el.textContent = text;
  return el;
};

/** Opens a chest the player holds: it is taken from their profile, which says what was in it. */
async function held(chest: Chest): Promise<Pull | null> {
  const { pull } = await act({ k: 'openChest', chest: chest.id });
  return pull ? { item: itemById(pull.item)!, duplicate: pull.duplicate } : null;
}

/** `from` is where the chest was on screen. With `once` there is no "open another". */
export function openOverlay(chest: Chest, from: Box, onClosed: () => void, { once = false, draw = held }: { once?: boolean; draw?: (chest: Chest) => Promise<Pull | null> } = {}): Opening {
  // The Motion setting decides, as everywhere: anything but Full shows what was won without the show.
  const calm = motionLevel() !== 'full';
  const before = document.activeElement as HTMLElement | null;

  const root = make('div', 'cr-ov');
  root.tabIndex = -1;
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', chest.name);
  const title = make('h2', 'cr-title', chest.name);
  const canvas = make('canvas', 'cr-chest');
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = canvas.height = SIZE * ratio;
  canvas.style.width = canvas.style.height = `${SIZE}px`;
  const stage = make('div', 'cr-stage');
  const result = make('div', 'cr-won');
  const hint = make('div', 'cr-hint', 'Click or press Space to skip');
  root.append(title, canvas, stage, result, hint);
  document.body.append(root);
  root.focus();
  // It rises from the tile that was clicked.
  if (!calm) canvas.animate([{ transform: `translate(${from.x + from.width / 2 - window.innerWidth / 2}px, ${from.y + from.height / 2 - window.innerHeight * 0.3}px) scale(${Math.max(0.3, from.width / SIZE)})` }, { transform: 'none' }], { duration: 450, easing: 'cubic-bezier(.2,.8,.3,1)' });

  const ctx = canvas.getContext('2d')!;
  let pull: Pull;
  let strip: Reel;
  let view: Preview | null = null;
  let equip: HTMLButtonElement | null = null;
  let t = 0;
  let shown = false;
  let opened = false;
  let closed = false;
  /** False until the pull is known; nothing moves before. */
  let ready = false;

  function begin(): void {
    ready = false;
    void draw(chest).then((next) => {
      if (closed) return;
      if (!next) return close();
      pull = next;
      spin();
      ready = true;
    });
  }

  function spin(): void {
    const tiles = Array.from({ length: LENGTH }, (_, i) => {
      const item = i === LAND ? pull.item : roll(chest);
      return { name: item.name, color: tierOfItem(item).color, picture: thumb(item) };
    });
    strip = reel(tiles);
    stage.replaceChildren(strip.element);
    result.replaceChildren();
    view = null;
    equip = null;
    t = calm ? SHAKE : 0;
    shown = opened = false;
    hint.hidden = false;
  }

  function reveal(): void {
    shown = true;
    hint.hidden = true;
    const { item, duplicate } = pull;
    const tier = tierOfItem(item);
    root.style.setProperty('--tier', tier.color);
    view = preview(item);
    const rarity = make('b', 'cr-rarity', `${tier.label} ${CATEGORY[item.category]}`);
    const name = make('h3', '', item.name);
    const note = make('small', '', duplicate ? 'You already had this one.' : 'New! It is yours.');
    const actions = make('div', 'cr-actions');
    const button = (label: string, run: () => void): HTMLButtonElement => {
      const b = make('button', 'st-btn', label);
      b.type = 'button';
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        run();
      });
      actions.append(b);
      return b;
    };
    // Card items are not equipped: they are put on a card in the deck editor.
    if (!isCardKind(item.category)) equip = button(isEquipped(item.id) ? 'Take off' : 'Equip', () => void toggle(item.id));
    if (!once) button('Open another', begin);
    button('Close', close);
    result.replaceChildren(view.element, rarity, name, note, actions);
    playSound(item.category === 'sound' ? item.id : item.rarity === 'super-epic-legendary' || item.rarity === 'legendary' ? 'sound-victory' : item.rarity === 'epic' ? 'sound-level-up' : 'sound-coin');
    (actions.firstElementChild as HTMLButtonElement).focus();
  }

  const skip = (): void => {
    if (ready && !shown) t = Number.MAX_SAFE_INTEGER;
  };
  const keys = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
    } else if (!shown && (e.key === ' ' || e.key === 'Enter')) {
      e.preventDefault();
      skip();
    }
  };
  root.addEventListener('click', skip);
  root.addEventListener('keydown', keys);
  const stopWallet = onWallet(() => {
    if (equip) equip.textContent = isEquipped(pull.item.id) ? 'Take off' : 'Equip';
  });

  function close(): void {
    if (closed) return;
    closed = true;
    stopWallet();
    root.remove();
    before?.focus();
    onClosed();
  }

  begin();

  return {
    frame(now, dt) {
      if (closed || !ready) return;
      t += dt;
      const lid = Math.min(1, Math.max(0, (t - SHAKE) / LID));
      if (lid > 0 && !opened) {
        opened = true;
        playSound('sound-level-up');
      }
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, SIZE, SIZE);
      drawChest(ctx, chest, { x: 0, y: 0, width: SIZE, height: SIZE }, { t: now, charge: lid > 0 ? 1 : Math.min(1, t / SHAKE), open: lid });
      stage.classList.toggle('on', lid > 0);
      if (strip.at(t - SHAKE - LID) && !shown) reveal();
      view?.frame?.(now, dt);
    },
    close,
  };
}
