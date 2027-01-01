// The Inventory screen: everything bought in the store or won from chests. Card items are shown with
// the cards wearing them (they are put on a card in the deck editor); themes and card backs are
// equipped here; emojis and sounds are placed on their wheels. It reads the player's own profile and
// needs no server.
import { CARD_KINDS, SLOTS, draftsWaiting, isCardKind, isWheelKind, usersOf, type WheelKind } from '@proxytable/shared';
import './store.css';
import './inventory.css';
import './content/emotes.css';
import { TIERS } from '../cosmetics/rarity.js';
import { act, profile, profileState } from '../progress/profile.js';
import { rewards } from '../progress/ui.js';
import { playSound } from './audio.js';
import { CATEGORIES, ITEMS } from './catalog.js';
import { EMOTES } from './content/emotes.js';
import { preview, type Preview } from './preview.js';
import type { Category, StoreItem } from './types.js';
import { copies, equipped, isEquipped, onWallet, owns, toggle } from './wallet.js';
import { WHEEL_LABEL, ring, slotFace, usableKey } from './wheel.js';

export interface InventoryOptions {
  onClose: () => void;
  onShop: () => void;
  /** Absent where there is no deck editor to go to. */
  onDeckEditor?: () => void;
}

const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] => {
  const el = document.createElement(tag);
  el.className = className;
  if (text) el.textContent = text;
  return el;
};
const button = (className: string, text: string, onClick: () => void): HTMLButtonElement => {
  const el = make('button', className, text);
  el.type = 'button';
  el.addEventListener('click', onClick);
  return el;
};

/** Fills `root` with the inventory. Returns a function that takes it out. */
export function openInventory(root: HTMLElement, { onClose, onShop, onDeckEditor }: InventoryOptions): () => void {
  const owned = (category: Category): StoreItem[] => ITEMS.filter((i) => i.category === category && owns(i.id));
  const waiting = (): number => profile().chests.length + draftsWaiting(profile());
  let category: Category | 'chests' = waiting() ? 'chests' : (CARD_KINDS.find((c) => owned(c).length) ?? 'emote');
  /** The wheel position being filled. */
  let at = 0;
  let message = '';
  let closed = false;

  const page = make('div', 'st inv');
  const head = make('header', 'st-head');
  const tabs = make('nav', 'st-tabs');
  const list = make('div', 'st-list');
  const main = make('div', 'st-main');
  main.append(list);
  page.append(head, tabs, main);
  root.append(page);

  // Pictures are made only for tiles near the screen, as in the store.
  const views = new Map<Element, Preview>();
  const watcher = new IntersectionObserver((entries) => {
    for (const e of entries) {
      const tile = e.target as HTMLElement;
      if (e.isIntersecting && !views.has(tile)) {
        const view = preview(ITEMS.find((i) => i.id === tile.dataset.item)!);
        views.set(tile, view);
        tile.firstElementChild!.replaceWith(view.element);
      } else if (!e.isIntersecting && views.delete(tile)) tile.firstElementChild!.replaceWith(make('div', 'st-stage st-empty'));
    }
  }, { root: list, rootMargin: '200px' });

  function tile(item: StoreItem, ...extra: HTMLElement[]): HTMLElement {
    const tier = TIERS.find((t) => t.id === item.rarity)!;
    const el = make('div', `st-tile ${item.rarity}`);
    el.dataset.item = item.id;
    el.style.setProperty('--tier', tier.color);
    const label = make('span', 'st-label');
    label.append(make('b', '', item.name), make('small', '', tier.label), ...extra);
    el.append(make('div', 'st-stage st-empty'), label);
    watcher.observe(el);
    return el;
  }

  /** One line for each copy: the card it is on, or free. */
  function copyLines(item: StoreItem): HTMLElement[] {
    const users = usersOf(profile(), item.id);
    return Array.from({ length: copies(item.id) }, (_, i) => {
      const card = users[i];
      const line = make('span', 'inv-copy');
      if (card === undefined) line.append(make('em', 'inv-free', 'Free'));
      else {
        line.append(
          make('em', '', `On ${card}`),
          button('st-btn', 'Take off', () => void act({ k: 'wear', card, kind: item.category as (typeof CARD_KINDS)[number], item: null })),
        );
      }
      return line;
    });
  }

  function keyBox(kind: WheelKind, slot: number | 'open', value: string): HTMLInputElement {
    const input = make('input', 'st-search inv-key');
    input.maxLength = 1;
    input.value = value.toUpperCase();
    input.placeholder = '–';
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Tab' || e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      const clear = (e.key === 'Backspace' || e.key === 'Delete') && slot !== 'open';
      const why = clear ? null : usableKey(profile().keys, kind, slot, e.key);
      message = why ?? '';
      if (why) render();
      else void act({ k: 'key', kind, at: slot, key: clear ? '' : e.key });
    });
    return input;
  }

  function wheelEditor(kind: WheelKind): HTMLElement {
    const slots = profile().equipped[kind] ?? [];
    const keys = profile().keys[kind];
    const wheel = ring(SLOTS[kind], (i) => {
      const slot = button(i === at ? 'on' : '', '', () => {
        at = i;
        render();
      });
      slot.title = `Position ${i + 1}`;
      if (slots[i]) slot.append(slotFace(slots[i]!));
      else slot.append(make('span', '', 'Empty'));
      if (keys.slots[i]) slot.append(make('span', 'wh-key', keys.slots[i]));
      return slot;
    });
    const openKey = make('label', 'inv-field', `Key that opens the ${WHEEL_LABEL[kind].toLowerCase()} wheel `);
    openKey.append(keyBox(kind, 'open', keys.open));
    const slotKey = make('label', 'inv-field', `Key for position ${at + 1} `);
    slotKey.append(keyBox(kind, at, keys.slots[at] ?? ''));
    const side = make('div', 'inv-side');
    const empty = button('st-btn', `Empty position ${at + 1}`, () => void act({ k: 'slot', kind, at, item: null }));
    empty.disabled = !slots[at];
    side.append(
      make('p', 'st-note', 'Pick a position, then click something below to put it there. Keys fire without opening the wheel.'),
      openKey,
      slotKey,
      empty,
      make('span', 'st-message', message),
    );
    const box = make('div', 'inv-wheel');
    box.append(wheel, side);
    return box;
  }

  function content(): HTMLElement[] {
    if (category === 'chests') return [rewards()];
    const items = owned(category);
    const grid = make('div', 'st-grid');
    const out: HTMLElement[] = [];
    if (isCardKind(category)) {
      const note = make('p', 'st-note', 'These go on cards: open the deck editor, pick a card and use its Cosmetics tab. It then wears it in every deck. ');
      if (onDeckEditor) note.append(button('st-btn', 'Open the deck editor', () => (close(), onDeckEditor())));
      out.push(note);
      grid.append(...items.map((item) => tile(item, ...copyLines(item))));
    } else if (isWheelKind(category)) {
      const kind = category;
      out.push(wheelEditor(kind));
      grid.append(
        ...items.map((item) => {
          const el = tile(item, make('em', '', equipped(kind).includes(item.id) ? 'On the wheel' : ''));
          el.addEventListener('click', () => {
            playSound(kind === 'sound' ? item.id : EMOTES.find((e) => e.id === item.id)!.sound);
            void act({ k: 'slot', kind, at, item: item.id });
          });
          el.classList.toggle('equipped', isEquipped(item.id));
          return el;
        }),
      );
    } else {
      grid.append(
        ...items.map((item) => {
          const el = tile(item, button('st-btn', isEquipped(item.id) ? 'Take off' : 'Equip', () => void toggle(item.id)));
          el.classList.toggle('equipped', isEquipped(item.id));
          return el;
        }),
      );
    }
    if (!items.length) grid.append(make('p', 'st-note', 'Nothing of this kind yet. Buy one in the shop or win one from a chest.'));
    out.push(grid);
    return out;
  }

  function render(): void {
    const chests = waiting();
    const count = profile().owned.length;
    head.replaceChildren(
      button('st-btn', '← Back', () => close()),
      make('h1', '', 'Inventory'),
      make('span', 'st-count', `${count.toLocaleString('en-US')} items${chests ? ` · ${chests} chest${chests > 1 ? 's' : ''} waiting` : ''}`),
      make('span', 'st-message', profileState().problem ?? ''),
      make('span', 'st-gap'),
      button('st-btn primary', 'Shop', () => (close(), onShop())),
    );
    tabs.replaceChildren(
      button(category === 'chests' ? 'st-tab on' : 'st-tab', `Chests ${waiting()}`, () => {
        category = 'chests';
        list.scrollTop = 0;
        render();
      }),
      ...CATEGORIES.map((c) =>
        button(c.id === category ? 'st-tab on' : 'st-tab', `${c.label} ${owned(c.id).length}`, () => {
          category = c.id;
          at = 0;
          message = '';
          list.scrollTop = 0;
          render();
        }),
      ),
    );
    const scroll = list.scrollTop;
    watcher.disconnect();
    views.clear();
    list.replaceChildren(...content());
    list.scrollTop = scroll;
  }

  const unwatch = onWallet(render);

  let last = performance.now();
  function tick(now: number): void {
    if (closed) return;
    const dt = Math.min(50, now - last);
    last = now;
    for (const view of views.values()) view.frame?.(now, dt);
    requestAnimationFrame(tick);
  }

  function close(): void {
    if (closed) return;
    closed = true;
    unwatch();
    watcher.disconnect();
    page.remove();
    onClose();
  }

  render();
  requestAnimationFrame(tick);
  return close;
}
