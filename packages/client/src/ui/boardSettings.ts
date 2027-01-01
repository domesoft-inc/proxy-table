// Settings with no feature of their own: how much the table moves (Board), stacking identical cards
// (Gameplay), and card effects and full screen (Display and Sound). Importing this keeps <body>'s motion class in step with the setting.
import { effectsOn, setEffectsOn } from '../cosmetics/worn.js';
import { isDesktopApp } from '../net/serverAddress.js';
import { h } from './dom.js';
import { isFullScreen, toggleFullScreen } from './fullScreen.js';
import { groupsCards, setGroupsCards } from './grouping.js';
import { MOTION_HINT, MOTION_LABEL, MOTION_LEVELS, motionLevel, setMotionLevel, watchMotion } from './motion.js';
import { registerSettingsSection } from './settingsDialog.js';

watchMotion();

registerSettingsSection({
  id: 'motion',
  title: 'Animations',
  group: 'board',
  order: 25,
  render(body) {
    const hint = h('p.muted');
    const show = (): void => {
      hint.textContent = MOTION_HINT[motionLevel()];
    };
    const choices = MOTION_LEVELS.map((level) => {
      const input = h('input', { type: 'radio', name: 'pt-motion', value: level, checked: motionLevel() === level });
      input.addEventListener('change', () => {
        if (!input.checked) return;
        setMotionLevel(level);
        show();
      });
      return h('label', null, input, MOTION_LABEL[level]);
    });
    const group = h('div.seg', null, ...choices);
    group.setAttribute('role', 'radiogroup');
    group.setAttribute('aria-label', 'Animations');
    show();
    body.append(group, hint);
  },
});

registerSettingsSection({
  id: 'grouping',
  title: 'Identical cards',
  group: 'gameplay',
  order: 10,
  render(body) {
    const input = h('input', { type: 'checkbox', checked: groupsCards() });
    input.addEventListener('change', () => setGroupsCards(input.checked));
    body.append(h('label', null, input, ' Stack identical cards into one pile with a number on it'), h('p.muted', null, 'Only on your screen. A single pile can be split from its right-click menu.'));
  },
});

registerSettingsSection({
  id: 'cardEffects',
  title: 'Card effects',
  group: 'display',
  order: 30,
  render(body) {
    const input = h('input', { type: 'checkbox', checked: effectsOn() });
    input.addEventListener('change', () => setEffectsOn(input.checked));
    body.append(h('label', null, input, ' Show borders, auras, entrances, attacks and the looks of keywords'));
  },
});

/** Whether this browser lets the page go full screen (it does over plain http too). */
export function canFullscreen(): boolean {
  return typeof document !== 'undefined' && document.fullscreenEnabled === true && typeof document.documentElement?.requestFullscreen === 'function';
}

registerSettingsSection({
  id: 'fullscreen',
  title: 'Full screen',
  group: 'display',
  order: 10,
  render(body) {
    const app = isDesktopApp();
    if (!app && !canFullscreen()) {
      body.append(h('p.muted', null, 'This browser does not let the table fill the screen. Its own full-screen key (F11) still works.'));
      return;
    }
    const button = h('button.btn.small', { type: 'button' });
    const show = async (): Promise<void> => {
      button.textContent = (await isFullScreen().catch(() => false)) ? 'Leave full screen' : 'Fill the screen';
    };
    button.addEventListener('click', () => {
      void toggleFullScreen().catch(() => {}).then(show);
    });
    button.textContent = 'Fill the screen';
    document.addEventListener('fullscreenchange', show);
    // The app's own window says nothing but that its size is another.
    window.addEventListener('resize', show);
    void show();
    body.append(h('div.settings-row', null, button), h('p.muted', null, app ? 'F11 does the same, anywhere in the app.' : 'Hides the browser\'s bars and tabs. Press Esc to come back.'));
    return () => {
      document.removeEventListener('fullscreenchange', show);
      window.removeEventListener('resize', show);
    };
  },
});
