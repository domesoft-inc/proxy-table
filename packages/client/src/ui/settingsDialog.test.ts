// The Settings window: three tabs in plain words, each with its own sections, reachable by keyboard,
// and the settings it changes are remembered.
import { afterEach, describe, expect, it } from 'vitest';
import { getPref, setPref } from '../prefs.js';
import { asFake, FakeElement } from '../testing/fakeDom.js';
import { useFakeDom } from '../testing/tableKit.js';
import { CARD_SIZE_PREF } from './cardSize.js';
import { MOTION_PREF } from './motion.js';
import { RAIL_PREF } from './rail.js';
import { closeSettings, isSettingsOpen, openSettings, sectionsIn } from './settingsDialog.js';
import './table.js'; // registers every section, as the app does

const dialog = (): FakeElement => (asFake(document.body as unknown as Element).childNodes.at(-1) as FakeElement);
const tab = (label: string): FakeElement => dialog().find(`tab ${label}`, (e) => e.className.startsWith('settings-tab') && e.textContent === label);
const panel = (group: string): FakeElement => dialog().find(`panel ${group}`, (e) => e.className === 'settings-body' && e.dataset.group === group);
const sectionIds = (group: string): string[] => panel(group).elements().filter((e) => e.className === 'settings-section').map((e) => e.dataset.section!);

describe('the Settings window', () => {
  useFakeDom();
  afterEach(() => {
    closeSettings();
    for (const key of [MOTION_PREF, RAIL_PREF, CARD_SIZE_PREF]) setPref(key, undefined);
  });

  it('groups the settings into Gameplay, Board, and Display and Sound', () => {
    expect(sectionsIn('gameplay').map((s) => s.id)).toEqual(['rules-stops', 'grouping', 'watchers']);
    expect(sectionsIn('board').map((s) => s.id)).toEqual(['card-size', 'hover-zoom', 'motion', 'layout', 'popups', 'playmat']);
    expect(sectionsIn('display').map((s) => s.id)).toEqual(['fullscreen', 'boxOpacity', 'booth', 'audio', 'cardEffects', 'bigPlays']);
    openSettings('board');
    expect(sectionIds('board')).toEqual(['card-size', 'hover-zoom', 'motion', 'layout', 'popups', 'playmat']);
    expect(sectionIds('display')).toEqual(['fullscreen', 'boxOpacity', 'booth', 'audio', 'cardEffects', 'bigPlays']);
  });

  it('shows one tab at a time, moves between them with the arrow keys and reopens on the last one', () => {
    openSettings('board');
    expect(tab('Board').getAttribute('aria-selected')).toBe('true');
    expect(panel('board').hidden).toBe(false);
    expect(panel('gameplay').hidden).toBe(true);
    const list = dialog().find('tab list', (e) => e.className === 'settings-tabs');
    expect(list.getAttribute('role')).toBe('tablist');
    list.dispatch('keydown', { key: 'ArrowRight' });
    expect(panel('display').hidden).toBe(false);
    expect(tab('Display and Sound').tabIndex).toBe(0);
    expect(tab('Board').tabIndex).toBe(-1);
    list.dispatch('keydown', { key: 'ArrowRight' });
    expect(panel('profile').hidden).toBe(false);
    list.dispatch('keydown', { key: 'ArrowRight' });
    expect(panel('gameplay').hidden).toBe(false); // wraps around
    tab('Display and Sound').click();
    closeSettings();
    expect(isSettingsOpen()).toBe(false);
    openSettings();
    expect(panel('display').hidden).toBe(false);
  });

  it('lists its tabs down the side, so up and down move between them too', () => {
    openSettings('board');
    const list = dialog().find('tab list', (e) => e.className === 'settings-tabs');
    expect(list.getAttribute('aria-orientation')).toBe('vertical');
    list.dispatch('keydown', { key: 'ArrowDown' });
    expect(panel('display').hidden).toBe(false);
    list.dispatch('keydown', { key: 'ArrowUp' });
    expect(panel('board').hidden).toBe(false);
  });

  it('colours its frame for the tab shown', () => {
    openSettings('board');
    const frame = dialog().find('frame', (e) => e.className === 'settings-panel');
    expect(frame.dataset.tab).toBe('board');
    tab('Profile').click();
    expect(frame.dataset.tab).toBe('profile');
  });

  it('keeps the button press volume with the other volumes', () => {
    openSettings('display');
    const sound = panel('display').find('sound', (e) => e.className === 'settings-section' && e.dataset.section === 'audio');
    const rows = sound.elements().filter((e) => e.className === 'audio-volume').map((e) => (e.childNodes[0] as FakeElement).textContent);
    expect(rows.at(-1)).toBe('Button press');
    expect(rows).toContain('Music');
  });

  it('remembers the animation level chosen in the Board tab', () => {
    openSettings('board');
    const off = panel('board').find('Off', (e) => e.tagName === 'input' && e.value === 'off');
    off.checked = true;
    off.dispatch('change');
    expect(getPref(MOTION_PREF, '')).toBe('off');
    closeSettings();
    openSettings('board');
    expect(panel('board').find('Off', (e) => e.tagName === 'input' && e.value === 'off').checked).toBe(true);
  });

  it('folds the side panel from the Board tab, and remembers it', () => {
    openSettings('board');
    const box = panel('board').find('fold box', (e) => e.tagName === 'input' && e.type === 'checkbox' && (e.parentNode as FakeElement).textContent.startsWith('Fold the side panel'));
    box.checked = true;
    box.dispatch('change');
    expect(getPref<{ collapsed?: boolean }>(RAIL_PREF, {}).collapsed).toBe(true);
  });

  it('says plainly when a tab has nothing for this table', () => {
    openSettings('gameplay');
    expect(panel('gameplay').textContent).toContain('Only while you play a rules game.');
  });
});
