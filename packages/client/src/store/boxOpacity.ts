// How solid the boxes are under a worn UI theme, which lets the theme's scene show through them.
// Kept on this machine. Unset: the theme's own.
import { getPref, onPref, setPref } from '../prefs.js';
import { h, setText } from '../ui/dom.js';
import { registerSettingsSection } from '../ui/settingsDialog.js';

export const BOX_OPACITY = 'theme.boxOpacity';
const MIN = 0;
/** What the themes are drawn with, in percent. */
const DEFAULT = 84;

export function boxOpacity(): number | undefined {
  // -1: never set. getPref only gives back a value of the fallback's own type.
  const n = getPref(BOX_OPACITY, -1);
  return Number.isFinite(n) && n >= MIN ? Math.min(100, n) : undefined;
}

export const onBoxOpacity = (listener: () => void): (() => void) => onPref(BOX_OPACITY, listener);

/** A theme's colours with its surfaces as solid as `percent`; the lighter surfaces stay a step above. */
export function boxTokens(tokens: Readonly<Record<string, string>>, percent: number | undefined): Record<string, string> {
  const out = { ...tokens };
  const base = tokens['--pt-surface']?.slice(7);
  if (percent === undefined || !base) return out;
  const chosen = Math.round((percent * 255) / 100);
  for (const name of ['--pt-surface', '--pt-surface-2', '--pt-surface-3']) {
    const color = tokens[name];
    if (!color || color.length !== 9) continue;
    const step = parseInt(color.slice(7), 16) - parseInt(base, 16);
    const alpha = percent >= 100 ? 255 : Math.max(0, Math.min(255, chosen + step));
    out[name] = color.slice(0, 7) + alpha.toString(16).padStart(2, '0');
  }
  return out;
}

registerSettingsSection({
  id: 'boxOpacity',
  title: 'UI theme boxes',
  group: 'display',
  order: 15,
  render(body) {
    const value = (): number => boxOpacity() ?? DEFAULT;
    const shown = h('span.muted', null, value() + '%');
    const slider = h('input', { type: 'range', min: String(MIN), max: '100', step: '1', value: String(value()) });
    slider.addEventListener('input', () => {
      setPref(BOX_OPACITY, Number(slider.value));
      setText(shown, value() + '%');
    });
    body.append(h('label.check', null, 'Box opacity', slider, shown), h('p.muted', null, 'How solid the boxes are while a UI theme is equipped. Lower shows more of the picture behind.'));
  },
});
