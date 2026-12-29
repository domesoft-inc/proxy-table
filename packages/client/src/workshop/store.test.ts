import { describe, expect, it } from 'vitest';
import { memoryDisk } from '../desktop/disk.js';
import { editCard } from './doc.js';
import { createWorkshop } from './store.js';
import { card, setFile } from './testKit.js';

const bytes = (s: string): Uint8Array => new TextEncoder().encode(s);
const text = (b: Uint8Array | undefined): string | undefined => (b ? new TextDecoder('utf-8', { ignoreBOM: true }).decode(b) : undefined);
const SYNCED = setFile(card('Alpha Ox'), card('Beta Imp'));
const COPY = "upload/XML's/Test.xml";

function disks() {
  const library = memoryDisk({ 'customsets/Test.xml': bytes(SYNCED) });
  const work = memoryDisk();
  return { library, work, workshop: createWorkshop(library, work) };
}
const edit = async (w: ReturnType<typeof createWorkshop>, to: string) => {
  const { doc } = await w.open('Test.xml');
  const next = editCard(doc, 0, card(to));
  await w.save(next);
  return next;
};

describe('the workshop copy', () => {
  it('writes nothing until a card changes, and never writes the library', async () => {
    const { library, work, workshop } = disks();
    const before = new Map(library.files);
    await workshop.save((await workshop.open('Test.xml')).doc);
    expect(work.files.size).toBe(0);
    await edit(workshop, 'Gamma Elk');
    await workshop.discard('Test.xml');
    expect(work.files.size).toBe(0);
    expect(library.files).toEqual(before);
  });

  it('keeps a saved edit byte for byte across a restart', async () => {
    const { library, work, workshop } = disks();
    const saved = await edit(workshop, 'Gamma Elk');
    expect(text(work.files.get(COPY))).toBe(saved.xml);
    const again = await createWorkshop(library, work).open('Test.xml');
    expect(again).toEqual({ doc: saved, incoming: 'none' });
    expect((await createWorkshop(library, work).sets())).toEqual([{ file: 'Test.xml', changed: true, editable: true }]);
  });

  it('drops the copy when the upload has arrived', async () => {
    const { library, work, workshop } = disks();
    const saved = await edit(workshop, 'Gamma Elk');
    await library.write('customsets/Test.xml', bytes(saved.xml));
    expect((await workshop.open('Test.xml')).incoming).toBe('arrived');
    expect(work.files.size).toBe(0);
  });

  it('knows an earlier upload of its own, edited since', async () => {
    const { library, workshop } = disks();
    const first = await edit(workshop, 'Gamma Elk');
    expect(await workshop.offerUpload()).toEqual(['Test.xml']);
    const second = await edit(workshop, 'Delta Yak');
    await library.write('customsets/Test.xml', bytes(first.xml));
    const { doc, incoming } = await workshop.open('Test.xml');
    expect(incoming).toBe('none');
    expect(doc.xml).toBe(second.xml);
    expect(doc.base).toBe(first.xml);
  });

  it('reports a change from elsewhere and leaves the copy alone', async () => {
    const { library, work, workshop } = disks();
    const saved = await edit(workshop, 'Gamma Elk');
    const other = setFile(card('Alpha Ox'), card('Beta Imp'), card('Zed Elk'));
    await library.write('customsets/Test.xml', bytes(other));
    const opened = await workshop.open('Test.xml');
    expect(opened.incoming).toBe('conflict');
    expect(text(work.files.get(COPY))).toBe(saved.xml);
    expect((await workshop.keep(opened.doc)).base).toBe(other);
    expect((await workshop.open('Test.xml')).incoming).toBe('none');
  });

  it('removes the copy when a set is edited back to what it was', async () => {
    const { work, workshop } = disks();
    const saved = await edit(workshop, 'Gamma Elk');
    await workshop.save(editCard(saved, 0, card('Alpha Ox')));
    expect(work.files.size).toBe(0);
  });

  it('keeps the second of two saves that were not awaited', async () => {
    const { work, workshop } = disks();
    const { doc } = await workshop.open('Test.xml');
    const write = work.write;
    let slow = true;
    work.write = async (path, data) => {
      if (slow && path === COPY) {
        slow = false;
        for (let i = 0; i < 20; i++) await null;
      }
      await write(path, data);
    };
    const last = editCard(doc, 0, card('Second'));
    await Promise.all([workshop.save(editCard(doc, 0, card('First'))), workshop.save(last)]);
    expect(text(work.files.get(COPY))).toBe(last.xml);
  });

  it('will not edit a file that is not UTF-8', async () => {
    const { library, workshop } = disks();
    await library.write('customsets/Test.xml', new Uint8Array([0x3c, 0xff, 0x3e]));
    expect(await workshop.sets()).toEqual([{ file: 'Test.xml', changed: false, editable: false }]);
    await expect(workshop.open('Test.xml')).rejects.toThrow(/UTF-8/);
  });
});
