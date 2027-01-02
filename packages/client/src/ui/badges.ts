// The small labels on a card. What they say is worked out for every card on every change of the table;
// an element is made only for one that says something new.
import { h, setChildren, symbolEl } from './dom.js';

export interface Badge {
  /** Its classes beside `badge`. */
  cls: string;
  title?: string;
  text: string;
  /** Each letter of the text is a color, drawn as its symbol. */
  symbols?: true;
  /** The text shortens a number, and only the title has all of it: it stays while the card is enlarged (hoverZoom.ts). */
  exact?: boolean;
}

export function badgeEl(badge: Badge): HTMLElement {
  return h('span.badge', { class: badge.cls, title: badge.title, dataset: badge.exact ? { exact: '' } : {} }, ...(badge.symbols ? [...badge.text].map(symbolEl) : [badge.text]));
}

const same = (a: Badge, b: Badge): boolean => a.cls === b.cls && a.text === b.text && a.title === b.title;

/** What each holder shows now. */
const shown = new WeakMap<Element, { badge: Badge; el: HTMLElement }[]>();

/** Makes `badges` what the holder shows; those that say the same as before keep their elements. */
export function setBadges(holder: Element, badges: readonly Badge[]): void {
  const old = shown.get(holder) ?? [];
  if (old.length === badges.length && old.every((o, i) => same(o.badge, badges[i]!))) return;
  const left = [...old];
  const next = badges.map((badge) => {
    const at = left.findIndex((o) => same(o.badge, badge));
    return at < 0 ? { badge, el: badgeEl(badge) } : left.splice(at, 1)[0]!;
  });
  shown.set(holder, next);
  setChildren(holder, next.map((n) => n.el));
}
