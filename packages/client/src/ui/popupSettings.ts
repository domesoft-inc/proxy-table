// How see-through the game's pop-ups are (the questions of a rules game and the menu of ways to play
// a card). Kept on this machine; rules.css reads --popup-alpha.
import { getPref, onPref, setPref } from '../prefs.js';
import { h, setText } from './dom.js';
import { registerSettingsSection } from './settingsDialog.js';

export const POPUP_OPACITY = 'popup.opacity';
/** Never so faint that the question cannot be read. */
const MIN = 40;
const DEFAULT = 94;

export function popupOpacity(): number {
  const n = getPref<unknown>(POPUP_OPACITY, DEFAULT);
  return typeof n === 'number' && Number.isFinite(n) ? Math.min(100, Math.max(MIN, n)) : DEFAULT;
}

const apply = (): void => {
  if (typeof document !== 'undefined') document.documentElement?.style?.setProperty?.('--popup-alpha', popupOpacity() + '%');
};
apply();
onPref(POPUP_OPACITY, apply);

registerSettingsSection({
  id: 'popups',
  title: 'Pop-ups',
  group: 'board',
  order: 35,
  render(body) {
    const shown = h('span.muted', null, popupOpacity() + '%');
    const slider = h('input', { type: 'range', min: String(MIN), max: '100', step: '1', value: String(popupOpacity()) });
    slider.addEventListener('input', () => {
      setPref(POPUP_OPACITY, Number(slider.value));
      setText(shown, popupOpacity() + '%');
    });
    body.append(h('label.check', null, 'Pop-up opacity', slider, shown));
  },
});
