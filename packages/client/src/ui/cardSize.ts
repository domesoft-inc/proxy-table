// The card size setting: one number, the width of a battlefield card in CSS pixels, kept per browser.
// It is written to `--pt-card-w` on the page; the hand and the hover zoom are sized from the same
// variable, so the three grow and shrink together. With nothing stored the size follows the window.
import { getPref, onPref, setPref } from '../prefs.js';
import { h } from './dom.js';
import { registerSettingsSection } from './settingsDialog.js';

export const CARD_SIZE_PREF = 'cardSize';
export const MIN_CARD_SIZE = 56;
export const MAX_CARD_SIZE = 160;

export function clampCardSize(px: number): number {
  return Math.round(Math.min(MAX_CARD_SIZE, Math.max(MIN_CARD_SIZE, px)));
}

/** The size for a window this tall when the player has chosen none (as theme.css has it). */
export function defaultCardSize(viewportHeight: number): number {
  return Math.round(Math.min(132, Math.max(76, viewportHeight * 0.115)));
}

/** What the player chose, or null for "follow the window". */
export function storedCardSize(): number | null {
  const stored = getPref<number>(CARD_SIZE_PREF, Number.NaN);
  return typeof stored === 'number' && Number.isFinite(stored) ? clampCardSize(stored) : null;
}

/** The width of a battlefield card right now, in pixels. */
export function cardSize(viewportHeight: number = typeof window === 'undefined' ? 768 : window.innerHeight || 768): number {
  return storedCardSize() ?? defaultCardSize(viewportHeight);
}

/** Stores the size (null: follow the window again) and tells everything that listens. */
export function setCardSize(px: number | null): void {
  setPref(CARD_SIZE_PREF, px === null ? undefined : clampCardSize(px));
}

type StyleTarget = { style: { setProperty?(name: string, value: string): void; removeProperty?(name: string): void } };

function pageRoot(): StyleTarget | null {
  return typeof document === 'undefined' ? null : ((document.documentElement as StyleTarget | undefined) ?? null);
}

/** Writes the chosen size to `--pt-card-w` on the element (the page's root), or clears it. */
export function applyCardSize(target: StyleTarget | null = pageRoot()): void {
  if (!target || typeof target.style?.setProperty !== 'function') return;
  const stored = storedCardSize();
  if (stored === null) target.style.removeProperty?.('--pt-card-w');
  else target.style.setProperty('--pt-card-w', `${stored}px`);
}

/** Keeps the page in step with the setting. Returns the function that stops it. */
export function watchCardSize(target?: StyleTarget | null): () => void {
  const apply = (): void => (target === undefined ? applyCardSize() : applyCardSize(target));
  apply();
  return onPref(CARD_SIZE_PREF, apply);
}

/**
 * Calls back when the screen's scale (devicePixelRatio) changes: the window moved to another monitor,
 * or the page was zoomed. A query names one scale, so a new one is made after each change. Returns
 * the function that stops it.
 */
export function watchScreenScale(changed: () => void): () => void {
  let query: MediaQueryList | undefined;
  const stop = (): void => query?.removeEventListener?.('change', onChange);
  const watch = (): void => {
    query = typeof matchMedia === 'function' ? matchMedia(`(resolution: ${globalThis.devicePixelRatio || 1}dppx)`) : undefined;
    query?.addEventListener?.('change', onChange);
  };
  const onChange = (): void => {
    stop();
    watch();
    changed();
  };
  watch();
  return stop;
}

registerSettingsSection({
  id: 'card-size',
  title: 'Card size',
  group: 'board',
  order: 10,
  render(body) {
    const range = h('input.card-size-range', { type: 'range', min: String(MIN_CARD_SIZE), max: String(MAX_CARD_SIZE), step: '2', value: String(cardSize()), ariaLabel: 'Card size' });
    const label = h('span.card-size-value');
    const show = (): void => {
      label.textContent = storedCardSize() === null ? `${cardSize()} px (fits the window)` : `${cardSize()} px`;
    };
    range.addEventListener('input', () => {
      setCardSize(Number(range.value));
      show();
    });
    const reset = h(
      'button.btn.small',
      {
        type: 'button',
        title: 'Let the card size follow the size of the window',
        onclick: () => {
          setCardSize(null);
          range.value = String(cardSize());
          show();
        },
      },
      'Fit the window',
    );
    show();
    body.append(
      h('div.card-size-row', null, h('span', null, 'Smaller'), range, h('span', null, 'Larger'), label, reset),
      h('p.muted', null, 'Sets the size of cards on the table, in your hand and in the enlarged view together. A crowded battlefield still shrinks its cards to fit.'),
    );
  },
});
