// Whether the player can see the app, for what moves without end on the cards. Another window in
// front does not hide it: a game is often watched on a second screen. Shown as the class `pt-hidden`
// on <body>, which ui/fx/fx.css reads, while the page is not drawn at all.

/** In front, behind another window (it may still be seen), or hidden: minimised or covered. */
export type Sight = 'front' | 'behind' | 'hidden';

let front = true;
const page = typeof document === 'undefined' ? null : document;

export function sight(): Sight {
  if (page?.hidden === true) return 'hidden';
  return front ? 'front' : 'behind';
}

type Listener = (now: Sight, before: Sight) => void;
const listeners = new Set<Listener>();
export function onSight(fn: Listener): void {
  listeners.add(fn);
}

let known: Sight = sight();
function look(): void {
  const now = sight();
  if (now === known) return;
  const before = known;
  known = now;
  page?.body?.classList?.toggle('pt-hidden', now === 'hidden');
  for (const fn of listeners) fn(now, before);
}

page?.addEventListener?.('visibilitychange', look);
if (typeof window !== 'undefined') {
  window.addEventListener?.('blur', () => {
    front = false;
    look();
  });
  window.addEventListener?.('focus', () => {
    front = true;
    look();
  });
}
