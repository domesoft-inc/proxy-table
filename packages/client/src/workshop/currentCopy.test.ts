import { describe, expect, it } from 'vitest';
import { memoryDisk } from '../desktop/disk.js';
import { copyCurrent } from './currentCopy.js';

const bytes = (s: string): Uint8Array => new TextEncoder().encode(s);
const text = (b: Uint8Array): string => new TextDecoder().decode(b);
const library = () => memoryDisk({ 'customsets/Alpha.xml': bytes('alpha'), 'customsets/Beta.xml': bytes('beta'), 'customsets/notes.txt': bytes('no'), 'cards.xml': bytes('stock') });

describe('copying the current XMLs', () => {
  it('copies the set files, and only those, into Current XMLs', async () => {
    const copies = memoryDisk();
    expect(await copyCurrent(library(), copies)).toEqual({ folder: 'Current XMLs', files: ['Alpha.xml', 'Beta.xml'] });
    expect([...copies.files.keys()]).toEqual(['Current XMLs/Alpha.xml', 'Current XMLs/Beta.xml']);
    expect(text(copies.files.get('Current XMLs/Alpha.xml')!)).toBe('alpha');
  });

  it('never writes over an earlier copy', async () => {
    const copies = memoryDisk({ 'current xmls/Alpha.xml': bytes('my edit'), 'Current XMLs (2)/Alpha.xml': bytes('more') });
    expect((await copyCurrent(library(), copies)).folder).toBe('Current XMLs (3)');
    expect(text(copies.files.get('current xmls/Alpha.xml')!)).toBe('my edit');
    expect(text(copies.files.get('Current XMLs (2)/Alpha.xml')!)).toBe('more');
  });

  it('says so when there are no set files', async () => {
    await expect(copyCurrent(memoryDisk(), memoryDisk())).rejects.toThrow('no set files');
  });
});
