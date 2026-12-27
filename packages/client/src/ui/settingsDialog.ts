// The Settings window. Features register a section in one of four tabs (Gameplay, Board, Display
// and Sound, Profile), listed down the side; the window draws each tab's sections in order, each in a
// card, and takes the tab's colour. Arrow keys move between the tabs.
import './settingsDialog.css';
import { h } from './dom.js';

export type SettingsGroup = 'gameplay' | 'board' | 'display' | 'profile';

export const SETTINGS_GROUPS: readonly { id: SettingsGroup; label: string; empty: string }[] = [
  { id: 'gameplay', label: 'Gameplay', empty: 'The manual table has no gameplay options: it never stops or corrects a play.' },
  { id: 'board', label: 'Board', empty: 'Nothing to set here yet.' },
  { id: 'display', label: 'Display and Sound', empty: 'Nothing to set here yet.' },
  { id: 'profile', label: 'Profile', empty: 'Nothing to set here yet.' },
];

export interface SettingsSection {
  id: string;
  title: string;
  /** The tab it is shown in. Default: Gameplay. */
  group?: SettingsGroup;
  /** Lower comes first. */
  order: number;
  /** Fill `body`. The returned function, if any, runs when the window closes. */
  render(body: HTMLElement): void | (() => void);
}

const sections = new Map<string, SettingsSection>();
let close: (() => void) | null = null;
/** The tab the window opened on last, so it opens there again. */
let lastGroup: SettingsGroup = 'board';

export function registerSettingsSection(section: SettingsSection): void {
  sections.set(section.id, section);
}

export function isSettingsOpen(): boolean {
  return close !== null;
}

export function closeSettings(): void {
  close?.();
}

/** The sections of one tab, in order. */
export function sectionsIn(group: SettingsGroup): SettingsSection[] {
  return [...sections.values()].filter((s) => (s.group ?? 'gameplay') === group).sort((a, b) => a.order - b.order);
}

export function openSettings(group: SettingsGroup = lastGroup): void {
  closeSettings();
  const cleanups: (() => void)[] = [];
  const tabs = new Map<SettingsGroup, HTMLButtonElement>();
  const panels = new Map<SettingsGroup, HTMLElement>();
  const frame = h('div.settings-panel', { role: 'dialog', ariaLabel: 'Settings', ariaModal: 'true' });
  const select = (id: SettingsGroup, focus = false): void => {
    lastGroup = id;
    for (const { id: other } of SETTINGS_GROUPS) {
      const on = other === id;
      const tab = tabs.get(other)!;
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
      tab.classList.toggle('current', on);
      panels.get(other)!.hidden = !on;
    }
    frame.dataset.tab = id;
    if (focus) tabs.get(id)!.focus();
  };
  for (const { id, label, empty } of SETTINGS_GROUPS) {
    const tab = h('button.settings-tab', { type: 'button', id: `settings-tab-${id}`, onclick: () => select(id) }, label);
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', `settings-panel-${id}`);
    tabs.set(id, tab);
    const panel = h('div.settings-body', { id: `settings-panel-${id}`, dataset: { group: id } });
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', `settings-tab-${id}`);
    panels.set(id, panel);
    const list = sectionsIn(id);
    for (const section of list) {
      const content = h('div.settings-content');
      panel.append(h('section.settings-section', { dataset: { section: section.id } }, h('h3', null, section.title), content));
      const cleanup = section.render(content);
      if (cleanup) cleanups.push(cleanup);
    }
    if (list.length === 0) panel.append(h('p.muted.settings-empty', null, empty));
  }
  const tablist = h('div.settings-tabs', null, ...tabs.values());
  tablist.setAttribute('role', 'tablist');
  tablist.setAttribute('aria-label', 'Settings');
  tablist.addEventListener('keydown', (e: KeyboardEvent) => {
    const ids = SETTINGS_GROUPS.map((g) => g.id);
    const at = ids.indexOf(lastGroup);
    const forward = e.key === 'ArrowDown' || e.key === 'ArrowRight';
    const back = e.key === 'ArrowUp' || e.key === 'ArrowLeft';
    const next = forward ? ids[(at + 1) % ids.length] : back ? ids[(at + ids.length - 1) % ids.length] : e.key === 'Home' ? ids[0] : e.key === 'End' ? ids.at(-1) : undefined;
    if (!next) return;
    e.preventDefault();
    select(next, true);
  });
  tablist.setAttribute('aria-orientation', 'vertical');
  const shut = h('button.btn.settings-close', { type: 'button', title: 'Close', ariaLabel: 'Close settings', onclick: () => closeSettings() }, '✕');
  frame.append(h('div.settings-head', null, h('h2', null, 'Settings'), shut), h('div.settings-main', null, tablist, h('div.settings-tray', null, ...panels.values())));
  const backdrop = h('div.settings-backdrop', null, frame);
  backdrop.addEventListener('mousedown', (e) => {
    if (e.target === backdrop) closeSettings();
  });
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') closeSettings();
  };
  document.addEventListener('keydown', onKey);
  document.body.append(backdrop);
  select(group);
  const opener = typeof document.activeElement === 'object' ? (document.activeElement as HTMLElement | null) : null;
  shut.focus();
  close = () => {
    close = null;
    document.removeEventListener('keydown', onKey);
    for (const c of cleanups) c();
    backdrop.remove();
    // Back to where the player was, usually the Settings button.
    if (opener && typeof opener.focus === 'function' && opener.isConnected) opener.focus();
  };
}

export function settingsButton(): HTMLButtonElement {
  return h('button.btn.ghost.small.settings-open', { type: 'button', title: 'Settings', ariaLabel: 'Settings', onclick: () => openSettings() }, '⚙ Settings');
}
