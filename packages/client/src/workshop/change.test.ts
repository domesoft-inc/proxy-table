import { describe, expect, it } from 'vitest';
import { applyChange } from './change.js';
import { freshDoc } from './doc.js';
import { card, setFile } from './testKit.js';

const doc = freshDoc('Test.xml', setFile(card('Alpha Ox')));

describe('one field changed', () => {
  it('gives the new set', () => {
    const result = applyChange(doc, 0, 'name', 'Renamed', 'Test');
    expect(result).toMatchObject({ problem: null });
    expect(result.doc.xml).toContain('<name>Renamed</name>');
  });

  it('refuses to empty the name, and changes nothing', () => {
    const result = applyChange(doc, 0, 'name', '  ', 'Test');
    expect(result.problem).toEqual(expect.any(String));
    expect(result.doc).toBe(doc);
  });

  it('is the same set when nothing differs', () => {
    expect(applyChange(doc, 0, 'name', 'Alpha Ox', 'Test').doc).toBe(doc);
  });
});
