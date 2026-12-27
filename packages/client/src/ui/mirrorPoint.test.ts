// The player's side and the watcher's side must number a window's choices alike.
import { describe, expect, it } from 'vitest';
import { choicesIn } from './mirror.js';

/** A button as choicesIn reads one; `window` is the nearest window it sits in. */
const button = (window: unknown, hidden = false): unknown => ({
  closest: (selector: string) => (selector === '[hidden]' ? (hidden ? {} : null) : window),
  parentElement: { closest: () => null },
});

describe('a window\'s choices', () => {
  it('leave out hidden ones, and those of a pop-up inside it, which is described on its own', () => {
    const buttons: unknown[] = [];
    const panel = { querySelectorAll: () => buttons } as unknown as Element;
    const popUp = {};
    const own = button(panel);
    buttons.push(button(popUp), button(panel, true), own, button(popUp));
    expect(choicesIn(panel)).toEqual([own]);
  });
});
