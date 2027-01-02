// The Wheel of Fortune's featured item: its card in the side panel, and the screen for winning it.
import { TIERS, type ItemEntry, type Profile, type Rarity } from '@proxytable/shared';
import { button, make } from '../progress/ui.js';
import { itemById } from '../store/catalog.js';
import { preview } from '../store/preview.js';

/** The item's look, moving if it is one that moves, for as long as it is on the page. */
export function prizeArt(id: string, width: number, height: number): HTMLElement {
  const box = make('div', 'cs-prize-art');
  const item = itemById(id);
  if (!item) return box;
  const view = preview(item, width, height);
  box.append(view.element);
  if (view.frame) {
    let was = Date.now();
    const timer = setInterval(() => {
      const now = Date.now();
      // In milliseconds, as everywhere a preview is drawn; no more than 50, as in the store.
      if (box.isConnected) view.frame!(now, Math.min(50, now - was));
      // Taken off the page after having been on it.
      else if (was !== 0 && now - was > 1000) clearInterval(timer);
      if (box.isConnected) was = now;
    }, 40);
  }
  return box;
}

/** The item's name, and its rarity's name and colour. */
function told(id: string): { name: string; rarity: string; color: string } {
  const item = itemById(id);
  const tier = TIERS.find((t) => t.id === item?.rarity)!;
  return { name: item?.name ?? id, rarity: tier.label, color: tier.color };
}

export const clock = (ms: number): string => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((v) => String(v).padStart(2, '0')).join(':');
};

export function prizeCard(
  odds: Record<Rarity, number>,
  rules: {
    canWin: (p: Profile, item: ItemEntry, now: number) => boolean;
    won: (p: Profile, now: number) => boolean;
    item: (now: number) => ItemEntry;
    ends: (now: number) => number;
  },
  mine: () => Profile,
  /** While the wheel turns the card stays as it was, or it would give the ending away. */
  turning: () => boolean,
): { element: HTMLElement; draw(): void } {
  const element = make('div', 'cs-prize');
  const left = make('span');
  let drawn = '';
  const draw = (): void => {
    const now = Date.now();
    const item = rules.item(now);
    const gone = !turning() && rules.won(mine(), now);
    left.textContent = `${gone ? 'Next prize' : 'Changes'} in ${clock(rules.ends(now) - now)}`;
    if (turning() && drawn) return;
    const open = rules.canWin(mine(), item, now);
    if (drawn === `${item.id} ${open} ${gone}`) return;
    drawn = `${item.id} ${open} ${gone}`;
    if (gone) {
      element.setAttribute('style', '--tier: #6b6480');
      element.replaceChildren(make('span', 'cs-prize-kicker', 'FEATURED PRIZE'), make('b', 'cs-prize-name', 'Won!'), left);
      return;
    }
    const { name, rarity, color } = told(item.id);
    element.setAttribute('style', `--tier: ${color}`);
    element.replaceChildren(
      make('span', 'cs-prize-kicker', 'FEATURED PRIZE'), prizeArt(item.id, 190, 190), make('b', 'cs-prize-name', name),
      make('span', '', `${rarity} · ${open ? `1 spin in ${odds[item.rarity]} wins it` : 'Yours already'}`), left,
    );
  };
  draw();
  // Put on the page at once by whoever asked: off it a second later, it is gone.
  const timer = setInterval(() => {
    if (!element.isConnected) return clearInterval(timer);
    draw();
  }, 1000);
  return { element, draw };
}

/** Over everything, until claimed. */
export function showPrize(root: HTMLElement, id: string): void {
  const { name, rarity, color } = told(id);
  const over = make('div', 'cs-win');
  over.setAttribute('role', 'dialog');
  over.setAttribute('aria-label', `You won ${name}`);
  over.setAttribute('style', `--tier: ${color}`);
  const bits = Array.from({ length: 90 }, (_, i) => {
    const bit = make('i', 'cs-win-bit');
    bit.setAttribute('style', `left: ${(i * 37) % 100}%; background: ${['#ffd75e', color, '#fff', '#ff4fc3', '#4dfff0'][i % 5]}; animation-delay: -${((i * 53) % 320) / 100}s`);
    return bit;
  });
  const card = make('div', 'cs-win-card');
  const claim = button('cs-spin', 'Claim it', () => over.remove());
  card.append(make('h2', '', 'JACKPOT!'), prizeArt(id, 260, 260), make('b', 'cs-prize-name', name), make('span', '', `${rarity} · now in your Inventory`), claim);
  over.append(make('div', 'cs-win-rays'), ...bits, card);
  root.append(over);
  claim.focus();
}
