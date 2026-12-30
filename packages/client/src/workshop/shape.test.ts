import { describe, expect, it } from 'vitest';
import { shapeText } from './shape.js';

describe('how rules text is set out on the card', () => {
  it('gives a saga its chapters', () => {
    expect(shapeText('(As this Saga enters, add a lore counter.)\nI, II — Draw a card.\nIII — You win.', 'Enchantment — Saga')).toEqual([
      { kind: 'line', text: '(As this Saga enters, add a lore counter.)' },
      { kind: 'chapter', numbers: ['I', 'II'], text: 'Draw a card.' },
      { kind: 'chapter', numbers: ['III'], text: 'You win.' },
    ]);
  });

  it('gives a class its levels', () => {
    expect(shapeText('Trample\n{1}{G}: Level 2\nDraw a card.\n3G: Level 3\nYou win.', 'Enchantment — Class')).toEqual([
      { kind: 'line', text: 'Trample' },
      { kind: 'level', cost: '{1}{G}', level: '2', lines: ['Draw a card.'] },
      { kind: 'level', cost: '3G', level: '3', lines: ['You win.'] },
    ]);
  });

  it('gives a leveler its tiers', () => {
    expect(shapeText('Level up {1}\nLEVEL 2-6\n4/4\nFlying\nLEVEL 7+\n8/8', 'Creature — Kor')).toEqual([
      { kind: 'line', text: 'Level up {1}' },
      { kind: 'tier', range: '2-6', pt: '4/4', lines: ['Flying'] },
      { kind: 'tier', range: '7+', pt: '8/8', lines: [] },
    ]);
  });

  it('leaves other cards as lines, whatever they look like', () => {
    expect(shapeText('I — am.\n\n---\nDraw.', 'Instant')).toEqual([{ kind: 'line', text: 'I — am.' }, { kind: 'break' }, { kind: 'line', text: 'Draw.' }]);
  });
});
