// One press of Escape closes one thing: of several open at the table, the one opened last.
import { afterEach, describe, expect, it } from 'vitest';
import { DEMO_SEAT } from '../demo/demoGame.js';
import { asFake, type FakeElement } from '../testing/fakeDom.js';
import { mountRulesView, obj, prompt, seatView } from '../testing/rulesKit.js';
import { mountTable } from '../testing/mountKit.js';
import { fireOnDocument, useFakeDom } from '../testing/tableKit.js';
import { askConfirm, closeConfirm, isConfirmOpen } from './confirm.js';
import { closeMenu, isMenuOpen, openMenu } from './menus.js';
import { isFixPanelOpen, openFixPanel } from './rules/fixPanel.js';
import { closeSettings, isSettingsOpen, openSettings } from './settingsDialog.js';

useFakeDom();

const tables: { close(): void }[] = [];
const kept = <T extends { close(): void }>(t: T): T => (tables.push(t), t);
afterEach(() => {
  closeMenu();
  closeSettings();
  closeConfirm();
  for (const t of tables.splice(0)) t.close();
});

/** One press, which handlers can take as they can in a browser. */
const escape = (): void => {
  const event = { key: 'Escape', defaultPrevented: false, target: document.body, preventDefault: () => void (event.defaultPrevented = true) };
  fireOnDocument('keydown', event);
};
const body = (): FakeElement => asFake(document.body);
const attaching = (): boolean => body().elements().some((el) => el.className === 'attach-note');
const wheelOpen = (): boolean => body().elements().some((el) => el.className === 'wh-overlay');

/** The free table, with "Attach to…" chosen on one of the viewer's permanents. */
function attachTable() {
  const t = kept(mountTable());
  const startAttach = (): void => {
    const iid = t.me().zones.battlefield[0]!.iid;
    t.root.find('own permanent', (el) => el.dataset.iid === iid && el.classList.contains('card')).dispatch('contextmenu', { clientX: 1, clientY: 1 });
    body().button('Attach to…').click();
  };
  return { ...t, startAttach };
}

describe('Escape with two things open', () => {
  it('closes the fix window, then the pile it was opened over', () => {
    const t = kept(mountRulesView(seatView()));
    t.root.byTitle("Look at Bob's graveyard").click();
    openFixPanel(t.controller);
    const pile = t.root.find('pile', (el) => el.classList.contains('pile-viewer'));
    escape();
    expect([isFixPanelOpen(), pile.hidden]).toEqual([false, false]);
    escape();
    expect(pile.hidden).toBe(true);
  });

  it('closes a pile opened after the fix window first', () => {
    const t = kept(mountRulesView(seatView()));
    openFixPanel(t.controller);
    t.root.byTitle("Look at Bob's graveyard").click();
    const pile = t.root.find('pile', (el) => el.classList.contains('pile-viewer'));
    escape();
    expect([isFixPanelOpen(), pile.hidden]).toEqual([true, true]);
    escape();
    expect(isFixPanelOpen()).toBe(false);
  });

  it('counts a pile as opened last when another pile is looked at', () => {
    const t = kept(mountTable());
    t.root.byTitle("Look at Birch's graveyard").click();
    t.root.button('Token…').click();
    t.root.byTitle("Look at Birch's exile").click();
    escape();
    expect([t.panel('pile-viewer').hidden, t.panel('token-picker').hidden]).toEqual([true, false]);
  });

  it('counts the token picker as opened last when Token… is chosen again', () => {
    const t = kept(mountTable());
    t.root.button('Token…').click();
    t.root.byTitle("Look at Birch's graveyard").click();
    t.root.button('Token…').click();
    escape();
    expect([t.panel('token-picker').hidden, t.panel('pile-viewer').hidden]).toEqual([true, false]);
  });

  it('gives up "Attach to…", then closes the pile', () => {
    const t = attachTable();
    t.root.byTitle("Look at Birch's graveyard").click();
    t.startAttach();
    escape();
    expect([attaching(), t.panel('pile-viewer').hidden]).toEqual([false, false]);
    escape();
    expect(t.panel('pile-viewer').hidden).toBe(true);
  });

  it('closes only a menu that lies over them', () => {
    const t = attachTable();
    t.startAttach();
    openMenu(1, 1, [{ label: 'Anything', action: () => {} }]);
    escape();
    expect([isMenuOpen(), attaching()]).toEqual([false, true]);
    escape();
    expect(attaching()).toBe(false);
  });

  it('closes the emote wheel opened over a pile, and leaves the pile for the next press', () => {
    const t = kept(mountTable());
    t.root.byTitle("Look at Birch's graveyard").click();
    t.root.button('😀').click();
    expect(wheelOpen()).toBe(true);
    escape();
    expect([wheelOpen(), t.panel('pile-viewer').hidden]).toEqual([false, false]);
    escape();
    expect(t.panel('pile-viewer').hidden).toBe(true);
  });

  it('does not open the emote wheel over Settings or a question: one press closes that, and nothing is left open', () => {
    kept(mountTable());
    const hold = (): void => fireOnDocument('keydown', { key: 'v', target: document.body });
    openSettings();
    hold();
    expect(wheelOpen()).toBe(false);
    escape();
    expect([isSettingsOpen(), wheelOpen()]).toEqual([false, false]);
    askConfirm('Sure?', 'Yes', () => {});
    hold();
    expect(wheelOpen()).toBe(false);
    escape();
    expect([isConfirmOpen(), wheelOpen()]).toEqual([false, false]);
    // With nothing over the table the key opens it, and Escape closes it.
    hold();
    expect(wheelOpen()).toBe(true);
    escape();
    expect(wheelOpen()).toBe(false);
  });

  it('closes the emote wheel in a rules game, and leaves the blocker being assigned for the next press', () => {
    const battlefield = [obj('a1', 'Dawn Recruit'), obj('b1', 'Grave Whisperer', { owner: 1 })];
    const t = kept(mountRulesView(seatView({ battlefield, myActions: [], myPrompt: prompt({ k: 'blockers', options: [{ id: 'a1', canBlock: ['b1'], maxBlocks: 1 }] }, { k: 'blockers', blocks: [] }) })));
    t.card('a1').click({ clientX: 1, clientY: 1 });
    t.root.button('😀').click();
    expect([wheelOpen(), t.controller.draft!.activeBlocker]).toEqual([true, 'a1']);
    escape();
    expect([wheelOpen(), t.controller.draft!.activeBlocker]).toEqual([false, 'a1']);
    escape();
    expect(t.controller.draft!.activeBlocker).toBeNull();
  });

  it('keeps a library look open until the server has ended it', () => {
    const t = kept(mountTable());
    t.root.byTitle("Look at Birch's graveyard").click();
    t.happen(DEMO_SEAT, { t: 'look', n: 3 });
    escape();
    expect(t.sent).toEqual([{ t: 'closeLook' }]);
    expect(t.panel('pile-viewer').hidden).toBe(false);
    t.echo();
    expect(t.panel('look-panel').hidden).toBe(true);
    escape();
    expect(t.panel('pile-viewer').hidden).toBe(true);
  });
});

describe('leaving the table', () => {
  it('gives up an unfinished "Attach to…": the note goes, and the next table\'s first click is an ordinary one', () => {
    const t = attachTable();
    t.startAttach();
    expect(attaching()).toBe(true);
    t.close();
    expect(attaching()).toBe(false);
    const next = kept(mountTable());
    const other = next.me().zones.battlefield.at(-1);
    next.root.find('own permanent', (el) => el.dataset.iid === other!.iid && el.classList.contains('card')).click();
    expect(next.sent.map((m) => m.t)).toEqual(['tap']);
  });
});
