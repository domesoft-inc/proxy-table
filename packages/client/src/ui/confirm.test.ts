// The in-page yes/no question, and that each action behind one waits for the answer.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEMO_SEAT } from '../demo/demoGame.js';
import { asElement, FakeElement } from '../testing/fakeDom.js';
import { mountTable } from '../testing/mountKit.js';
import { fireOnDocument, useFakeDom } from '../testing/tableKit.js';
import { askConfirm, closeConfirm, isConfirmOpen } from './confirm.js';

useFakeDom(true);
afterEach(() => closeConfirm());

const body = (): FakeElement => document.body as unknown as FakeElement;
const asked = (): string => body().find('question', (el) => el.className === 'pt-confirm-text').textContent;
const answer = (label: string): void => body().find('confirm box', (el) => el.className === 'pt-confirm-backdrop').button(label).click();
const escape = (): void => fireOnDocument('keydown', { key: 'Escape', defaultPrevented: false, target: body() });

describe('askConfirm', () => {
  it('does nothing until yes, then once, and closes', () => {
    const yes = vi.fn();
    askConfirm('Sure?', 'Do it', yes);
    expect(asked()).toBe('Sure?');
    expect(yes).not.toHaveBeenCalled();
    answer('Do it');
    expect(yes).toHaveBeenCalledTimes(1);
    expect(isConfirmOpen()).toBe(false);
    expect(body().childNodes).toHaveLength(0);
  });

  it('is put away without doing anything by Cancel, Escape or a press beside it', () => {
    const yes = vi.fn();
    askConfirm('Sure?', 'Do it', yes);
    answer('Cancel');
    expect(isConfirmOpen()).toBe(false);
    askConfirm('Sure?', 'Do it', yes);
    escape();
    expect(isConfirmOpen()).toBe(false);
    askConfirm('Sure?', 'Do it', yes);
    const backdrop = body().childNodes[0] as FakeElement;
    backdrop.dispatch('mousedown', { target: backdrop });
    expect(isConfirmOpen()).toBe(false);
    expect(yes).not.toHaveBeenCalled();
  });

  it('shows one question at a time: a new one replaces the old', () => {
    const first = vi.fn();
    askConfirm('First?', 'Do it', first);
    askConfirm('Second?', 'Do it', vi.fn());
    expect(body().childNodes).toHaveLength(1);
    expect(asked()).toBe('Second?');
    answer('Do it');
    expect(first).not.toHaveBeenCalled();
  });
});

describe('the table waits for the answer', () => {
  it('Mulligan', () => {
    const t = mountTable();
    t.root.button('Mulligan').click();
    expect(t.sent).toEqual([]);
    answer('Cancel');
    expect(t.sent).toEqual([]);
    t.root.button('Mulligan').click();
    answer('Mulligan');
    expect(t.sent).toEqual([{ t: 'mulligan' }]);
  });

  /** The demo table on another player's turn, that player disconnected. */
  function passingForThem() {
    const t = mountTable({ draw: false });
    const view = t.game.viewFor(DEMO_SEAT);
    const theirs = {
      ...view,
      turn: { ...view.turn!, activeSeat: 1 },
      players: view.players.map((p) => (p.seat === 1 ? { ...p, connected: false } : p)),
    };
    t.draw(theirs);
    return { ...t, theirs };
  }

  it('passing for a disconnected player', () => {
    const t = passingForThem();
    t.root.button('Pass turn').click();
    expect(t.sent).toEqual([]);
    answer('Cancel');
    expect(t.sent).toEqual([]);
    t.root.button('Pass turn').click();
    answer('Pass turn');
    expect(t.sent).toEqual([{ t: 'passTurn' }]);
  });

  it('passes nothing if the turn moved on while the question was open', () => {
    const t = passingForThem();
    t.root.button('Pass turn').click();
    t.draw({ ...t.theirs, turn: { ...t.theirs.turn, activeSeat: DEMO_SEAT, number: t.theirs.turn.number + 1 } });
    answer('Pass turn');
    expect(t.sent).toEqual([]);
  });

  it('takes the question away with the table', () => {
    const t = mountTable();
    t.root.button('Mulligan').click();
    t.close();
    expect(isConfirmOpen()).toBe(false);
    expect(t.sent).toEqual([]);
  });

  it('Escape answers only the question, not also a panel under it', () => {
    const t = mountTable();
    t.root.button('Token…').click();
    t.root.button('Mulligan').click();
    t.escape();
    expect(isConfirmOpen()).toBe(false);
    expect(t.panel('token-picker').hidden).toBe(false);
    t.escape();
    expect(t.panel('token-picker').hidden).toBe(true);
  });
});
