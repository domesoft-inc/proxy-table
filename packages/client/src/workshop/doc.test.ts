import { describe, expect, it } from 'vitest';
import { addCard, cardList, changed, deleteCard, editCard, freshDoc, rebase, undoCard } from './doc.js';
import { card, setFile } from './testKit.js';

const BASE = setFile(card('Alpha Ox'), card('Beta Imp'), card('Alpha Ox', { text: 'Flying' }));
const doc = freshDoc('Test.xml', BASE);
const states = (d: ReturnType<typeof freshDoc>): string[] => cardList(d).map((e) => `${e.name}:${e.state}`);

describe('one set being edited', () => {
  it('editing one of two same-named cards marks only that one', () => {
    const d = editCard(doc, 2, card('Alpha Ox', { text: 'Reach' }));
    expect(states(d)).toEqual(['Alpha Ox:same', 'Beta Imp:same', 'Alpha Ox:changed']);
    expect(changed(d)).toBe(true);
    expect(changed(editCard(d, 2, card('Alpha Ox', { text: 'Flying' })))).toBe(false);
  });

  it('undo gives back the base bytes, after an edit or a delete', () => {
    for (const i of [0, 1, 2]) {
      const edited = editCard(doc, i, card('New Name'));
      expect(undoCard(edited, cardList(edited)[i]!).xml).toBe(BASE);
      const deleted = deleteCard(doc, i);
      expect(states(deleted)[i]).toMatch(/:deleted$/);
      expect(undoCard(deleted, cardList(deleted)[i]!).xml).toBe(BASE);
    }
  });

  it("an added card is 'new' and undo removes it", () => {
    const d = addCard(doc, card('Delta Yak'));
    expect(states(d)[3]).toBe('Delta Yak:new');
    expect(undoCard(d, cardList(d)[3]!).xml).toBe(BASE);
  });

  it('two deletes come back one at a time', () => {
    const d = deleteCard(deleteCard(doc, 0), 0);
    const one = undoCard(d, cardList(d)[1]!);
    expect(states(one)).toEqual(['Alpha Ox:deleted', 'Beta Imp:same', 'Alpha Ox:same']);
    expect(undoCard(one, cardList(one)[0]!).xml).toBe(BASE);
  });

  it('brings a deleted card back with the edits it had, and the next undo drops them', () => {
    const edited = editCard(doc, 1, card('Beta Imp', { text: 'LONG WORK' }));
    const deleted = deleteCard(edited, 1);
    const back = undoCard(deleted, cardList(deleted)[1]!);
    expect(back.xml).toBe(edited.xml);
    expect(undoCard(back, cardList(back)[1]!).xml).toBe(BASE);
  });

  it('follows a renamed card into the uploaded file', () => {
    const renamed = editCard(doc, 0, card('Renamed'));
    const later = editCard(renamed, 1, card('Beta Imp', { text: 'Menace' }));
    expect(states(rebase(later, renamed.xml))).toEqual(['Renamed:same', 'Beta Imp:changed', 'Alpha Ox:same']);
  });

  it('refuses a change that would not leave the same number of cards', () => {
    expect(() => editCard(doc, 0, '<card\n<name>Broken</name></card>')).toThrow();
    expect(() => editCard(doc, 0, card('A') + card('B'))).toThrow();
  });

  it('rebases onto a newer file', () => {
    const edited = editCard(doc, 1, card('Beta Imp', { text: 'Menace' }));
    const newer = setFile(card('Zed Elk'), card('Alpha Ox'), card('Beta Imp'), card('Alpha Ox', { text: 'Flying' }));
    const d = rebase(edited, newer);
    expect(states(d)).toEqual(['Zed Elk:deleted', 'Alpha Ox:same', 'Beta Imp:changed', 'Alpha Ox:same']);
    expect(d.xml).toBe(edited.xml);
  });
});
