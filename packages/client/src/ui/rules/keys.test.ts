// The keyboard in a rules game: what each key stands for, that a key only presses a control that is
// on the screen (so it sends exactly what the click sends), and that typing is left alone.
import { afterEach, describe, expect, it } from 'vitest';
import { asElement, FakeElement } from '../../testing/fakeDom.js';
import { mountRulesView, obj, prompt, rulesPlayer, seatView } from '../../testing/rulesKit.js';
import { fireOnDocument, useFakeDom } from '../../testing/tableKit.js';
import { loadKeywordHelp, setKeywordPanel } from '../keywordPanel.js';
import { closeMenu } from '../menus.js';
import { closeShortcutSheet, isShortcutSheetOpen, isTyping, shortcutFor, SHORTCUTS } from './keys.js';

useFakeDom();

const STOPS = { own: [], opponents: [], onOpponentStack: true, whenAttacked: true, skipWhenNothingToDo: false, autoCommanderToCommand: false, passUntil: null };
const tables: { close(): void }[] = [];
const open = (...args: Parameters<typeof mountRulesView>) => {
  const t = mountRulesView(...args);
  tables.push(t);
  return t;
};
afterEach(() => {
  closeMenu();
  closeShortcutSheet();
  for (const t of tables.splice(0)) t.close();
});

const table = new FakeElement('div');
/** A key pressed with the pointer over the table (or in `target`); true when the table took it. */
const key = (k: string, extra: Record<string, unknown> = {}): boolean => {
  let taken = false;
  fireOnDocument('keydown', { key: k, target: asElement(table), preventDefault: () => void (taken = true), ...extra });
  return taken;
};
const mine = (extra = {}) => seatView({ players: [rulesPlayer(0, { stops: STOPS }), rulesPlayer(1)], ...extra });

describe('which key is which shortcut', () => {
  it.each([
    [' ', { do: 'primary' }],
    ['Enter', { do: 'primary' }],
    ['Escape', { do: 'back' }],
    ['e', { do: 'endTurn' }],
    ['E', { do: 'endTurn' }],
    ['n', { do: 'untilChange' }],
    ['b', { do: 'attackAll' }],
    ['f', { do: 'flip' }],
    ['z', { do: 'undo' }],
    ['u', { do: 'undo' }],
    ['1', { do: 'option', n: 1 }],
    ['9', { do: 'option', n: 9 }],
    ['?', { do: 'help' }],
    ['0', null],
    ['q', null],
  ])('%j', (k, want) => {
    expect(shortcutFor({ key: k, target: table })).toEqual(want);
  });

  it('is none while typing, with Ctrl, Alt or the command key, or when something else took the key', () => {
    for (const tag of ['input', 'textarea', 'select']) {
      expect(isTyping(new FakeElement(tag))).toBe(true);
      for (const k of [' ', 'Enter', 'e', 'n', 'b', 'f', 'z', 'u', '1', '?', 'Escape']) expect(shortcutFor({ key: k, target: new FakeElement(tag) })).toBeNull();
    }
    expect(isTyping({ tagName: 'DIV', isContentEditable: true })).toBe(true);
    for (const mod of ['ctrlKey', 'altKey', 'metaKey', 'defaultPrevented']) expect(shortcutFor({ key: 'z', target: table, [mod]: true })).toBeNull();
    expect(shortcutFor({ key: 'E', shiftKey: true, target: table })).toBeNull();
    expect(shortcutFor({ key: '?', shiftKey: true, target: table })).toEqual({ do: 'help' });
  });

  it('leaves Space and Enter to a focused button, and does not repeat a pass while a key is held', () => {
    expect(shortcutFor({ key: ' ', target: new FakeElement('button') })).toBeNull();
    expect(shortcutFor({ key: 'Enter', target: new FakeElement('button') })).toBeNull();
    for (const k of [' ', 'Enter', 'e', 'n', 'z']) expect(shortcutFor({ key: k, target: table, repeat: true })).toBeNull();
  });

  it('lists every key on the sheet', () => {
    const listed = SHORTCUTS.map(([keys]) => keys).join(' ');
    for (const k of ['Space', 'Enter', 'Esc', 'E', 'N', 'B', '1 – 9', 'Z', 'U', 'F', '?']) expect(listed).toContain(k);
  });
});

describe('keys at the rules table', () => {
  it('Space and Enter press the big button', () => {
    const t = open(mine());
    expect(key(' ')).toBe(true);
    expect(key('Enter')).toBe(true);
    expect(t.sent).toEqual([
      { t: 'rules', action: { t: 'pass' }, v: 5 },
      { t: 'rules', action: { t: 'pass' }, v: 5 },
    ]);
    // ...which answers a question with what its label says.
    const q = open(seatView({ myPrompt: prompt({ k: 'yesNo', text: 'Draw?' }, { k: 'yesNo', yes: true }), myActions: [] }));
    key(' ');
    expect(q.sent).toEqual([{ t: 'rules', action: { t: 'answer', prompt: 'p1', answer: { k: 'yesNo', yes: true } }, v: 5 }]);
  });

  it('Space does not answer whether to play a card for free; Yes and No do', () => {
    const t = open(seatView({ myActions: [], myPrompt: prompt({ k: 'yesNo', text: 'Play that card without paying its mana cost?', pick: true }, { k: 'yesNo', yes: false }) }));
    const big = t.root.find('the big button', (el) => el.classList.contains('r-primary'));
    expect([big.textContent, big.disabled, t.root.button('No').className.includes('dflt')]).toEqual(['Choose Yes or No', true, false]);
    expect([key(' '), key('Enter')]).toEqual([false, false]);
    expect(t.sent).toEqual([]);
    key('1');
    expect(t.sent).toEqual([{ t: 'rules', action: { t: 'answer', prompt: 'p1', answer: { k: 'yesNo', yes: true } }, v: 5 }]);
  });

  it('does nothing while typing in a box, for any key', () => {
    const t = open(mine({ myPrompt: prompt({ k: 'yesNo', text: 'Draw?' }, { k: 'yesNo', yes: true }), myActions: [{ action: { t: 'cancel' }, obj: null, label: 'Cancel' }] }));
    const box = asElement(new FakeElement('input'));
    for (const k of [' ', 'Enter', 'Escape', 'e', 'n', 'b', 'f', 'z', 'u', '1', '2', '?']) expect(key(k, { target: box })).toBe(false);
    expect(t.sent).toEqual([]);
    expect(isShortcutSheetOpen()).toBe(false);
  });

  it('does nothing when the game is not waiting on this player', () => {
    const t = open(seatView({ turn: { number: 3, active: 1, step: 'main1', priority: 1 }, waiting: [{ seat: 1, what: 'has priority' }], myActions: [] }));
    for (const k of [' ', 'Enter', 'b', 'z', '1', 'Escape']) expect(key(k)).toBe(false);
    expect(t.sent).toEqual([]);
  });

  it('E passes to the end of the turn: the same message as the button', () => {
    const t = open(mine());
    expect(key('e')).toBe(true);
    const byKey = [...t.sent];
    expect(byKey).toEqual([{ t: 'rules', action: { t: 'setStops', stops: { ...STOPS, passUntil: { k: 'endOfTurn', turn: 3 } } }, v: 5 }]);
    const other = open(mine());
    other.root.button('Pass to end of turn').click();
    expect(other.sent).toEqual(byKey);
  });

  it('N passes until something happens, and N again stops passing', () => {
    const t = open(mine());
    key('n');
    expect(t.sent.at(-1)).toEqual({ t: 'rules', action: { t: 'setStops', stops: { ...STOPS, passUntil: { k: 'change', sinceSeq: 0 } } }, v: 5 });
    const passing = { ...STOPS, passUntil: { k: 'change' as const, sinceSeq: 0 } };
    t.arrive({ t: 'rulesView', view: seatView({ v: 6, players: [rulesPlayer(0, { stops: passing }), rulesPlayer(1)], myActions: [] }), v: 6 });
    key('n');
    expect(t.sent.at(-1)).toEqual({ t: 'rules', action: { t: 'setStops', stops: { ...STOPS, passUntil: null } }, v: 6 });
  });

  it('B attacks with everything, only while choosing attackers; Space then sends the attackers answer', () => {
    const battlefield = [obj('a1', 'Dawn Recruit'), obj('a2', 'Dawn Recruit', { counters: { '+1/+1': 1 } })];
    const quiet = open(mine({ battlefield }));
    expect(key('b')).toBe(false);
    expect(quiet.sent).toEqual([]);
    const t = open(seatView({ battlefield, myActions: [], myPrompt: prompt({ k: 'attackers', options: [{ id: 'a1', targets: [{ player: 1 }] }, { id: 'a2', targets: [{ player: 1 }] }], must: [] }, { k: 'attackers', attacks: [] }) }));
    expect(t.primary().textContent).toBe('No attacks');
    expect(key('b')).toBe(true);
    expect(t.sent).toEqual([]);
    expect(t.primary().textContent).toBe('Attack with 2');
    key(' ');
    expect(t.sent).toEqual([
      { t: 'rules', action: { t: 'answer', prompt: 'p1', answer: { k: 'attackers', attacks: [{ id: 'a1', target: { player: 1 } }, { id: 'a2', target: { player: 1 } }] } }, v: 5 },
    ]);
  });

  it('a number key picks that option of the question', () => {
    const t = open(seatView({ myActions: [], myPrompt: prompt({ k: 'yesNo', text: 'Draw?' }, { k: 'yesNo', yes: false }) }));
    expect(key('3')).toBe(false);
    expect(key('1')).toBe(true);
    expect(t.sent).toEqual([{ t: 'rules', action: { t: 'answer', prompt: 'p1', answer: { k: 'yesNo', yes: true } }, v: 5 }]);
    const m = open(seatView({ myActions: [], myPrompt: prompt({ k: 'mulligan', handSize: 7, free: true }, { k: 'mulligan', keep: true }) }));
    key('2');
    expect(m.sent).toEqual([{ t: 'rules', action: { t: 'answer', prompt: 'p1', answer: { k: 'mulligan', keep: false } }, v: 5 }]);
    // In a pick-several question the number ticks the option; the big button sends.
    const modes = open(seatView({ myActions: [], myPrompt: prompt({ k: 'modes', min: 1, max: 1, texts: ['Draw a card.', 'Gain 3 life.'] }, { k: 'modes', modes: [0] }) }));
    key('2');
    expect(modes.sent).toEqual([]);
    key(' ');
    expect(modes.sent).toEqual([{ t: 'rules', action: { t: 'answer', prompt: 'p1', answer: { k: 'modes', modes: [1] } }, v: 5 }]);
  });

  it('Z and U press Undo, only while Undo is offered', () => {
    const t = open(mine());
    expect(key('z')).toBe(false);
    expect(t.sent).toEqual([]);
    t.controller.act({ t: 'fix', op: { op: 'life', seat: 0, set: 39 } });
    t.arrive({ t: 'rulesView', view: mine({ v: 6 }), v: 6 });
    expect(key('z')).toBe(true);
    expect(t.sent.at(-1)).toEqual({ t: 'undo' });
    t.controller.act({ t: 'fix', op: { op: 'life', seat: 0, set: 38 } });
    t.arrive({ t: 'rulesView', view: mine({ v: 7 }), v: 7 });
    const before = t.sent.length;
    expect(key('u')).toBe(true);
    expect(t.sent.slice(before)).toEqual([{ t: 'undo' }]);
  });

  it('Esc backs out of one thing at a time: the refusal first, then the spell being cast', () => {
    const casting = mine({ myPrompt: prompt({ k: 'x', max: 3 }, { k: 'x', x: 0 }), myActions: [{ action: { t: 'cancel' }, obj: null, label: 'Cancel' }] });
    const t = open(casting);
    t.controller.act({ t: 'pass' });
    t.arrive({ t: 'rulesRefused', reason: 'Not now.', v: 5 });
    const pill = (): FakeElement => t.root.find('refusal', (el) => el.className.includes('r-refusal'));
    expect(pill().hidden).toBe(false);
    const before = t.sent.length;
    expect(key('Escape')).toBe(true);
    t.draw();
    expect(pill().hidden).toBe(true);
    expect(t.sent.length).toBe(before);
    expect(key('Escape')).toBe(true);
    expect(t.sent.at(-1)).toEqual({ t: 'rules', action: { t: 'cancel' }, v: 5 });
    // With nothing to back out of, Esc is not the table's.
    t.close();
    const idle = open(mine());
    expect(key('Escape')).toBe(false);
    expect(idle.sent).toEqual([]);
  });

  it('Esc unpicks the blocker being assigned before anything else', () => {
    const battlefield = [obj('a1', 'Dawn Recruit'), obj('b1', 'Grave Whisperer', { owner: 1 })];
    const t = open(seatView({ battlefield, myActions: [], myPrompt: prompt({ k: 'blockers', options: [{ id: 'a1', canBlock: ['b1'], maxBlocks: 1 }] }, { k: 'blockers', blocks: [] }) }));
    t.card('a1').click({ clientX: 1, clientY: 1 });
    expect(t.controller.draft!.activeBlocker).toBe('a1');
    expect(key('Escape')).toBe(true);
    expect(t.controller.draft!.activeBlocker).toBeNull();
    expect(t.sent).toEqual([]);
  });

  it('? opens the list of keys, and Esc or ? closes it; other keys wait meanwhile', () => {
    const t = open(mine());
    expect(key('?', { shiftKey: true })).toBe(true);
    expect(isShortcutSheetOpen()).toBe(true);
    key(' ');
    expect(t.sent).toEqual([]);
    expect(key('Escape')).toBe(true);
    expect(isShortcutSheetOpen()).toBe(false);
  });

  it('F never sends anything', () => {
    const t = open(mine({ battlefield: [obj('a1', 'Dawn Recruit')] }));
    key('f');
    expect(t.sent).toEqual([]);
  });

  it('F explains the other face, until the explanations are turned off in Settings', async () => {
    await loadKeywordHelp();
    const t = open(mine({ battlefield: [obj('a1', 'Hollow Moon Stalker')] }));
    Object.assign(document, { documentElement: { clientWidth: 1366, clientHeight: 768 } });
    const small = Object.assign(t.card('a1'), { closest: () => t.card('a1'), getBoundingClientRect: () => ({ left: 300, top: 300, width: 100, height: 140 }) });
    const over = t.root.elements().find((el) => el.classList.contains('pt-root'))!;
    over.dispatch('pointerover', { target: small });
    const boxes = (): FakeElement[] => (document.body as unknown as FakeElement).elements().filter((el) => el.classList.contains('of-flip'));
    key('f');
    expect(boxes()).toHaveLength(1);
    setKeywordPanel(false);
    expect(boxes()).toEqual([]);
    setKeywordPanel(true);
  });

  it('writes each key on its button, outside the label', () => {
    const t = open(mine());
    expect(t.primary().dataset.key).toBe('Space');
    expect(t.root.button('Pass to end of turn').dataset.key).toBe('E');
    expect(t.root.button('Pass until something happens').dataset.key).toBe('N');
    expect(t.root.button('Undo').dataset.key).toBe('Z');
    expect(t.root.button('Cancel').dataset.key).toBe('Esc');
  });
});

it('leaves a ticked box only the Space bar: the other keys go on working after a click on it', () => {
  const box = Object.assign(new FakeElement('input'), { type: 'checkbox' });
  expect(shortcutFor({ key: '1', target: box })).toEqual({ do: 'option', n: 1 });
  expect(shortcutFor({ key: 'Enter', target: box })).toEqual({ do: 'primary' });
  expect(shortcutFor({ key: ' ', target: box })).toBeNull();
});
