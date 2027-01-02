import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { addNote, FILE, LIMITS, noteProblems, problems, released } from './patch-note.mjs';

const START = '# Patch notes\n\nAbout.\n\n## Next version\n\n### New\n\n- **Frogs:** There are frogs.\n\n## 0.1.0\n\n### Fixed\n\n- **Newts:** They swim again.\n';

describe('the patch notes', () => {
  it('are short and in the one form (node scripts/patch-note.mjs says what is wrong)', () => {
    expect(problems(readFileSync(FILE, 'utf8'))).toEqual([]);
  });

  it('take a note under its heading, in the order of the headings, and leave older versions alone', () => {
    const file = addNote(addNote(START, 'fixed', 'Toads', 'They hop.'), 'important', 'Pond', 'It moved.');
    expect(file).toContain('## Next version\n\n### Important\n\n- **Pond:** It moved.\n\n### New\n\n- **Frogs:** There are frogs.\n\n### Fixed\n\n- **Toads:** They hop.\n\n## 0.1.0\n\n### Fixed\n\n- **Newts:** They swim again.\n');
    expect(addNote(START.replaceAll('\n', '\r\n'), 'new', 'Toads', 'They hop.')).toBe(addNote(START, 'new', 'Toads', 'They hop.').replaceAll('\n', '\r\n'));
  });

  it('replace a note with the same title, also under another heading', () => {
    expect(addNote(START, 'new', 'frogs', 'More frogs.')).toBe(START.replace('**Frogs:** There are frogs.', '**frogs:** More frogs.'));
    expect(addNote(START, 'better', 'Frogs', 'More frogs.')).toBe(START.replace('### New\n\n- **Frogs:** There are frogs.', '### Better\n\n- **Frogs:** More frogs.'));
  });

  it('start a new version after a release', () => {
    const out = released(START, '0.2.0');
    expect(out).toContain('## 0.2.0\n\n### New');
    expect(addNote(out, 'new', 'Toads', 'They hop.')).toContain('About.\n\n## Next version\n\n### New\n\n- **Toads:** They hop.\n\n## 0.2.0\n');
    expect(() => released(START, '0.1.0')).toThrow('already');
    expect(() => released(out, '0.3.0')).toThrow('nothing');
  });

  it('refuse what is too long, too many or in another form', () => {
    expect(noteProblems('Frogs', 'x'.repeat(LIMITS.text) + '.')[0]).toContain('at most');
    for (const [title, text] of [['Frogs', 'No full stop'], ['Frogs', 'Two\nlines.'], ['Frogs', '**Bold** words.'], ['Frogs:', 'Fine.'], ['', 'Fine.']]) expect(noteProblems(title, text)).not.toEqual([]);
    let file = START;
    for (let i = 1; i < LIMITS.perKind; i++) file = addNote(file, 'new', 'Toad ' + i, 'It hops.');
    expect(() => addNote(file, 'new', 'One more', 'It hops.')).toThrow('more than');
    expect(() => addNote(START, 'other', 'Toads', 'They hop.')).toThrow('kinds');
    for (const bad of ['### Frogs\n', '### New\n\n- **Again:** Twice the heading.\n', 'A paragraph.\n']) expect(problems(START.replace('## 0.1.0', bad + '\n## 0.1.0'))).not.toEqual([]);
  });
});
