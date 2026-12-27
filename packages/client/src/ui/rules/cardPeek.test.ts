// The picture beside the pointer in a pop-up: where it goes and which cards it knows.
import { describe, expect, it } from 'vitest';
import { peekPlace } from './cardPeek.js';

const screen = { width: 1000, height: 700 };
const card = { width: 250, height: 350 };

describe('the card beside the pointer', () => {
  it('sits to the right of the pointer, and to the left near the right edge', () => {
    expect(peekPlace({ x: 300, y: 350 }, card, screen)).toEqual({ left: 318, top: 175 });
    expect(peekPlace({ x: 900, y: 350 }, card, screen)).toEqual({ left: 632, top: 175 });
  });

  it('stays on the screen at the top and the bottom', () => {
    expect(peekPlace({ x: 300, y: 10 }, card, screen).top).toBe(0);
    expect(peekPlace({ x: 300, y: 690 }, card, screen).top).toBe(350);
  });
});
