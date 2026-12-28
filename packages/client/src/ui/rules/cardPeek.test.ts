// The picture beside the pointer in a pop-up: where it goes and which cards it knows.
import { describe, expect, it } from 'vitest';
import { peekName, peekPlace } from './cardPeek.js';

const screen = { width: 1000, height: 700 };
const card = { width: 250, height: 350 };

describe('which card a choice shows', () => {
  const known = (n: string): boolean => ['Split Banner', 'Amber Idol'].includes(n);
  const thing = (tagName: string, textContent: string, inBody = true) => ({ tagName, textContent, closest: () => (inBody ? {} : null) }) as unknown as Element;

  it('is the card it names, else the card that asks', () => {
    expect(peekName(thing('BUTTON', 'Amber Idol'), known, 'Split Banner')).toBe('Amber Idol');
    expect(peekName(thing('BUTTON', 'Dawn'), known, 'Split Banner')).toBe('Split Banner');
    expect(peekName(thing('SPAN', 'Making a choice as Split Banner enters', false), known)).toBe('Split Banner');
  });

  it('is none for plain words, buttons outside the question, or a card the player may not know', () => {
    expect(peekName(thing('P', 'Choose one.'), known, 'Split Banner')).toBeNull();
    expect(peekName(thing('BUTTON', 'Undo', false), known, 'Split Banner')).toBeNull();
    expect(peekName(thing('BUTTON', 'Yes'), known, 'a hidden card')).toBeNull();
  });
});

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
