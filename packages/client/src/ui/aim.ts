// Where the mouse is, in terms of the table (shared Aim): read from the element under a player's
// pointer, and found again on a watcher's screen, which is laid out differently. The table marks
// its places with data-aim; anything outside them (the side panel, menus, the windows that show a
// library) has no aim.
import type { Aim, AimZone } from '@proxytable/shared';

export interface Place {
  x: number;
  y: number;
  /** What it is over, to light up. */
  el: HTMLElement;
}

const has = (el: HTMLElement, cls: string): boolean => el.classList.contains(cls);
const to3 = (n: number): number => Math.round(Math.min(1, Math.max(0, n)) * 1000) / 1000;

/** The element and everything it sits in, nearest first. */
function chainOf(target: Element | null): HTMLElement[] {
  const chain: HTMLElement[] = [];
  for (let at = target as HTMLElement | null; at?.dataset !== undefined; at = at.parentNode as HTMLElement | null) chain.push(at);
  return chain;
}

/**
 * What matches in `el`, in the order of the page. The browser looks: every pointer message asks this
 * for each player, and reading the whole table element by element took milliseconds each time.
 */
const found = (el: HTMLElement, selector: string): HTMLElement[] => Array.from(el.querySelectorAll<HTMLElement>(selector));

export function aimAt(target: Element | null, clientX: number, clientY: number): Aim | null {
  const chain = chainOf(target);
  const zone = chain.find((el) => el.dataset.aim !== undefined);
  if (!zone) return null;
  const area = chain.find((el) => has(el, 'seat-area'));
  const seat = Number((area ?? chain.find((el) => el.dataset.me !== undefined))?.dataset[area ? 'seat' : 'me']);
  if (!Number.isInteger(seat) || seat < 0) return null;
  const card = chain.find((el) => el.dataset.iid !== undefined);
  const slot = chain.find((el) => has(el, 'hand-slot'));
  const over = card ?? zone;
  const r = over.getBoundingClientRect();
  if (!(r.width > 0 && r.height > 0)) return null;
  const x = to3((clientX - r.left) / r.width);
  let y = to3((clientY - r.top) / r.height);
  // Open battlefield is measured from the edge facing the others: the top of your own, the bottom of theirs.
  if (!card && zone.dataset.aim === 'battlefield' && area && !has(area, 'me')) y = to3(1 - y);
  const index = slot?.parentNode ? Array.from(slot.parentNode.childNodes).indexOf(slot) : -1;
  return {
    seat,
    zone: zone.dataset.aim as AimZone,
    ...(index >= 0 ? { index } : {}),
    ...(card ? { iid: card.dataset.iid! } : {}),
    x,
    y,
  };
}

/** The seats drawn across the table from a side that is drawn as one's own (none over the whole table). */
export function seatsAcross(root: HTMLElement): ReadonlySet<number> {
  // Over the whole table the bottom seat is still in the page, hidden: the table says so with 'watching'.
  if ([root, ...found(root, '[data-aim]')].some((el) => el.dataset.aim === 'table' && has(el, 'watching'))) return new Set();
  const areas = found(root, '.seat-area');
  if (!areas.some((el) => has(el, 'me'))) return new Set();
  return new Set(areas.filter((el) => !has(el, 'me') && el.dataset.seat !== undefined).map((el) => Number(el.dataset.seat)));
}

export function placeOf(root: HTMLElement, aim: Aim): Place | null {
  const table = found(root, '[data-aim]').find((el) => el.dataset.aim === 'table') ?? root;
  const shown = (el: HTMLElement): boolean => el.getBoundingClientRect().width > 0;
  const on = (el: HTMLElement, x = aim.x, y = aim.y): Place => {
    const r = el.getBoundingClientRect();
    return { x: r.left + x * r.width, y: r.top + y * r.height, el };
  };
  if (aim.iid !== undefined) {
    const card = found(table, '[data-iid]').find((el) => el.dataset.iid === aim.iid && shown(el));
    if (card) return on(card);
  }
  if (aim.zone === 'table' || aim.zone === 'stack') {
    const zone = [table, ...found(table, '[data-aim]')].find((el) => el.dataset.aim === aim.zone && shown(el));
    return zone ? on(zone) : null;
  }
  const area = found(table, '.seat-area').find((el) => el.dataset.seat === String(aim.seat) && shown(el));
  if (!area) return null;
  if (aim.zone === 'hand' && aim.index !== undefined) {
    // A hand a watcher may not see is a row of card backs.
    const slots = found(area, '.hand-slot, .opp-hand-slot').filter(shown);
    const slot = slots[Math.min(aim.index, slots.length - 1)];
    if (slot) return on(slot);
  }
  const zones = found(area, '[data-aim]');
  const zone = zones.find((el) => el.dataset.aim === aim.zone && shown(el));
  if (zone) return on(zone, aim.x, aim.zone === 'battlefield' && !has(area, 'me') ? 1 - aim.y : aim.y);
  return on(zones.find((el) => el.dataset.aim === 'plate' && shown(el)) ?? area);
}
