import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { noteSeen, updated } from '../data/seenVersion.js';
import { setPref } from '../prefs.js';
import { asFake, type FakeElement } from '../testing/fakeDom.js';
import { useFakeDom } from '../testing/tableKit.js';
import { closePatchNotes, openPatchNotes, showNews } from './patchNotes.js';
import { blocksOf, newsSince, piecesOf, readNotes } from './patchNotesText.js';

useFakeDom();

const FILE = `# Patch notes

About this file.

## Next version

### Decks

- **Export** asks where
  to save.
  - Even \`.txt\`.
- Second <b>point</b>.

A last word.

## 0.3.0

- Three.

## 0.2.0

- Two.
`;
const versions = (current: string, file = FILE) => readNotes(file, current).map((n) => n.version);

describe('reading the notes', () => {
  it('takes "Next version" for the version that is running, unless that has a heading of its own', () => {
    expect(versions('0.4.0')).toEqual(['0.4.0', '0.3.0', '0.2.0']);
    // 0.3.0 is out and running: what is under "Next version" is not in it.
    expect(versions('0.3.0')).toEqual(['0.3.0', '0.2.0']);
    expect(versions('0.2.0')).toEqual(['0.2.0']);
  });

  it('reads a file with Windows line ends, and leaves out a version with nothing under it', () => {
    expect(readNotes(FILE.replaceAll('\n', '\r\n'), '0.4.0')).toEqual(readNotes(FILE, '0.4.0'));
    expect(versions('0.4.0', '## Next version\n\n## 0.3.0\n- Three.\n')).toEqual(['0.3.0']);
  });

  it('finds what is new since a version, all of them when some were skipped', () => {
    const notes = readNotes(FILE, '0.4.0');
    expect(newsSince(notes, '0.2.0', '0.4.0').map((n) => n.version)).toEqual(['0.4.0', '0.3.0']);
    expect(newsSince(notes, '0.4.0', '0.4.0')).toEqual([]);
    expect(newsSince(notes, null, '0.4.0').map((n) => n.version)).toEqual(['0.4.0']);
  });

  it('reads headings, lists in lists, lines that go on, bold and code', () => {
    expect(blocksOf(readNotes(FILE, '0.4.0')[0]!.lines)).toEqual([
      { k: 'heading', text: 'Decks' },
      { k: 'list', items: [{ text: '**Export** asks where to save.', items: [{ text: 'Even `.txt`.', items: [] }] }, { text: 'Second <b>point</b>.', items: [] }] },
      { k: 'text', text: 'A last word.' },
    ]);
    expect(piecesOf('**Export** as `.cod`, 2 * 3')).toEqual([{ k: 'bold', text: 'Export' }, { k: 'plain', text: ' as ' }, { k: 'code', text: '.cod' }, { k: 'plain', text: ', 2 * 3' }]);
  });
});

describe('whether the app was updated', () => {
  beforeEach(() => setPref('seen-version', undefined));
  afterEach(() => setPref('seen-version', undefined));

  it('is so once for each newer version, and not for an older one', () => {
    noteSeen('0.3.0');
    expect(updated(true, '0.3.0')).toBeNull();
    expect(updated(true, '0.2.0')).toBeNull();
    expect(updated(true, '0.10.0')).toEqual({ from: '0.3.0' });
    noteSeen('0.10.0');
    expect(updated(true, '0.10.0')).toBeNull();
  });

  it('is so for a player from before this was kept, and not for a new one, who hears of the next', () => {
    expect(updated(true, '0.3.0')).toEqual({ from: null });
    expect(updated(false, '0.3.0')).toBeNull();
    expect(updated(true, '0.3.0')).toBeNull();
    expect(updated(true, '0.4.0')).toEqual({ from: '0.3.0' });
  });
});

describe('the window', () => {
  const body = (): FakeElement => asFake(document.body);
  const panels = (): FakeElement[] => body().elements().filter((el) => el.classList.contains('pn-panel'));
  afterEach(closePatchNotes);

  it('shows what is new since the last version, as text and not as HTML, and closes', () => {
    expect(openPatchNotes('0.3.0', FILE, '0.4.0')).toBe(true);
    const text = panels()[0]!.textContent;
    expect(text).toContain('Proxy Table was updated to 0.4.0');
    expect(text).not.toContain('Version 0.4.0');
    expect(text).toContain('Second <b>point</b>.');
    expect(text).not.toContain('Version 0.3.0');
    expect(text).not.toContain('**');
    panels()[0]!.find('the button', (el) => el.tagName === 'button').click();
    expect(panels()).toEqual([]);
  });

  it('does not open by itself with nothing to tell, and is one window however often it is opened', () => {
    expect(openPatchNotes('0.4.0', FILE, '0.4.0')).toBe(false);
    expect(panels()).toEqual([]);
    openPatchNotes(undefined, FILE, '0.4.0');
    openPatchNotes(undefined, FILE, '0.4.0');
    expect(panels()).toHaveLength(1);
    expect(panels()[0]!.textContent).toContain('Version 0.2.0');
  });

  it('does not tell the same news again after a release that has none of its own', () => {
    setPref('seen-notes', undefined);
    const next = '## Next version\n\n- One.\n';
    expect(showNews('0.3.0', next, '0.4.0')).toBe(true);
    expect(showNews('0.4.0', next, '0.5.0')).toBe(false);
    expect(showNews('0.5.0', '## Next version\n- Two.\n\n## 0.4.0\n- One.\n', '0.6.0')).toBe(true);
    expect(panels()[0]!.textContent).not.toContain('One.');
    setPref('seen-notes', undefined);
  });

  it('says which version the notes are of when they are an older one’s', () => {
    expect(openPatchNotes('0.3.0', '## Next version\n\n## 0.4.0\n- One.\n', '0.5.0')).toBe(true);
    expect(panels()[0]!.textContent).toContain('Version 0.4.0');
  });

  it('has something to show from the real file', () => {
    openPatchNotes();
    expect(panels()[0]!.elements().some((el) => el.tagName === 'li')).toBe(true);
  });
});

describe('after an update', () => {
  it('the home screen shows the news once', async () => {
    const { showNewsAfterUpdate } = await import('../screens.js');
    setPref('seen-version', '0.0.1');
    // In a game by the time they are read: nothing, and then at the next start.
    await showNewsAfterUpdate(() => false);
    expect(asFake(document.body).elements().some((el) => el.classList.contains('pn-panel'))).toBe(false);
    await showNewsAfterUpdate();
    const shown = () => asFake(document.body).elements().filter((el) => el.classList.contains('pn-panel')).length;
    expect(shown()).toBe(1);
    closePatchNotes();
    await showNewsAfterUpdate();
    expect(shown()).toBe(0);
    setPref('seen-version', undefined);
    vi.restoreAllMocks();
  });
});

describe('a release without notes after one that was skipped', () => {
  it('tells of the one that was skipped', () => {
    setPref('seen-notes', undefined);
    expect(showNews('0.3.0', '## 0.4.0\n- One.\n\n## 0.3.0\n- Old.\n', '0.5.0')).toBe(true);
    const shown = asFake(document.body).textContent;
    closePatchNotes();
    expect(shown).toContain('One.');
    expect(shown).not.toContain('Old.');
    setPref('seen-notes', undefined);
  });
});
