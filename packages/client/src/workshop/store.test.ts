import { describe, expect, it } from 'vitest';
import { memoryDisk } from '../desktop/disk.js';
import { md5 } from '../desktop/md5.js';
import { cardList, changed, deleteCard, editCard, undoCard } from './doc.js';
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
    expect(await workshop.offerUpload()).toEqual({ files: ['Test.xml'], held: [] });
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

  it('writes only what a save changed, and the original again when that is new or gone', async () => {
    const { library, work, workshop } = disks();
    const written: string[] = [];
    const write = work.write;
    work.write = (path, data) => {
      written.push(path);
      return write(path, data);
    };
    const saves = async (doc: Parameters<typeof workshop.save>[0]): Promise<string[]> => {
      written.length = 0;
      await workshop.save(doc);
      return written.map((path) => path.split('/')[0]!);
    };
    const { doc } = await workshop.open('Test.xml');
    const first = editCard(doc, 0, card('Gamma Elk'));
    expect(await saves(first)).toEqual(['state', 'base', 'upload']);
    const second = editCard(first, 0, card('Delta Yak'));
    expect(await saves(second)).toEqual(['state', 'upload']);
    expect(text(work.files.get('base/Test.xml'))).toBe(SYNCED);
    expect(await createWorkshop(library, work).open('Test.xml')).toEqual({ doc: second, incoming: 'none' });

    await work.remove('base/Test.xml');
    expect(await saves(first)).toEqual(['state', 'base', 'upload']);
    const other = setFile(card('Alpha Ox'), card('Beta Imp'), card('Zed Elk'));
    await library.write('customsets/Test.xml', bytes(other));
    written.length = 0;
    await workshop.keep(first);
    expect(written).toContain('base/Test.xml');
    expect(text(work.files.get('base/Test.xml'))).toBe(other);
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
        for (let i = 0; i < 20; i++) await Promise.resolve();
      }
      await write(path, data);
    };
    const last = editCard(doc, 0, card('Second'));
    await Promise.all([workshop.save(editCard(doc, 0, card('First'))), workshop.save(last)]);
    expect(text(work.files.get(COPY))).toBe(last.xml);
  });

  it('does not offer an upload that has already arrived, or one that would undo another change', async () => {
    const { library, work, workshop } = disks();
    const saved = await edit(workshop, 'Gamma Elk');
    await library.write('customsets/Test.xml', bytes(saved.xml));
    expect(await workshop.offerUpload()).toEqual({ files: [], held: [] });
    expect(work.files.size).toBe(0);
    await edit(workshop, 'Delta Yak');
    await library.write('customsets/Test.xml', bytes(setFile(card('Zed Elk'))));
    expect(await workshop.offerUpload()).toEqual({ files: [], held: ['Test.xml'] });
  });

  it('remembers an upload that was undone before it came back', async () => {
    const { library, workshop } = disks();
    const first = await edit(workshop, 'Gamma Elk');
    await workshop.offerUpload();
    await workshop.save(undoCard(first, cardList(first)[0]!));
    expect((await workshop.open('Test.xml')).incoming).toBe('none');
    await library.write('customsets/Test.xml', bytes(first.xml));
    const { doc, incoming } = await workshop.open('Test.xml');
    expect(incoming).toBe('none');
    expect(doc.xml).toBe(SYNCED);
    expect(changed(doc)).toBe(true);
  });

  it('works out which card is which again after a save that was cut short', async () => {
    const { work, workshop } = disks();
    await edit(workshop, 'Gamma Elk');
    const { doc } = await workshop.open('Test.xml');
    // The copy was written, the record beside it was not.
    await work.write(COPY, bytes(deleteCard(doc, 0).xml));
    expect((await workshop.open('Test.xml')).doc.origins).toEqual([1]);
  });

  it('keeps the edits of a deleted card across a restart', async () => {
    const { library, work, workshop } = disks();
    const saved = await edit(workshop, 'Gamma Elk');
    await workshop.save(deleteCard(saved, 0));
    const { doc } = await createWorkshop(library, work).open('Test.xml');
    expect(undoCard(doc, cardList(doc)[0]!).xml).toBe(saved.xml);
  });

  it('will not edit a file that is not UTF-8', async () => {
    const { library, workshop } = disks();
    await library.write('customsets/Test.xml', new Uint8Array([0x3c, 0xff, 0x3e]));
    expect(await workshop.sets()).toEqual([{ file: 'Test.xml', changed: false, editable: false }]);
    await expect(workshop.open('Test.xml')).rejects.toThrow(/UTF-8/);
  });
});

describe('a record of version 0.1.21 or older, which did not list a card with an attribute', () => {
  const STATE = 'state/Test.xml.json';
  const ODD = card('Zed Elk').replace('<card>', '<card id="1">');
  const BASE = setFile(card('Alpha Ox'), ODD, card('Beta Imp'), card('Gamma Elk'));
  const sum = (xml: string): string => md5(bytes(xml));
  /** The folders as that version left them. */
  const left = (xml: string, state: object, base = BASE) => {
    const library = memoryDisk({ 'customsets/Test.xml': bytes(base) });
    const work = memoryDisk({ [COPY]: bytes(xml), 'base/Test.xml': bytes(base), [STATE]: bytes(JSON.stringify({ offered: [], copy: sum(xml), from: sum(base), ...state })) });
    return { library, work, workshop: createWorkshop(library, work) };
  };
  const edited = card('Gamma Elk', { text: 'Edited' });
  // Beta Imp renamed, Gamma Elk edited and then deleted.
  const COPIED = setFile(card('Alpha Ox'), ODD, card('Delta Yak'));
  const OLD = { origins: [0, 1], deleted: { 2: edited } };
  const NOW = { file: 'Test.xml', xml: COPIED, base: BASE, origins: [0, 1, 2], deleted: { 3: edited } };

  it('is carried over: which card came from which, and the edits of a deleted one', async () => {
    const { library, work, workshop } = left(COPIED, OLD);
    const opened = await workshop.open('Test.xml');
    expect(opened).toEqual({ doc: NOW, incoming: 'none' });
    expect(cardList(opened.doc).map((e) => [e.name, e.state])).toEqual([['Alpha Ox', 'same'], ['Zed Elk', 'same'], ['Delta Yak', 'changed'], ['Gamma Elk', 'deleted']]);
    expect(undoCard(opened.doc, cardList(opened.doc)[3]!).xml).toContain('Edited');
    // Saved now, it is a record of today and is not carried over twice.
    const next = editCard(opened.doc, 0, card('Alpha Ox', { text: 'Reach' }));
    await workshop.save(next);
    expect(await createWorkshop(library, work).open('Test.xml')).toEqual({ doc: next, incoming: 'none' });
    expect([...work.files.keys()].some((path) => path.endsWith('.damaged'))).toBe(false);
  });

  it('is carried over when only the original has such a card, or only the copy', async () => {
    const plain = setFile(card('Alpha Ox'), card('Delta Yak'));
    const { workshop } = left(plain, OLD);
    const { doc } = await workshop.open('Test.xml');
    expect([doc.origins, doc.deleted]).toEqual([[0, 2], { 3: edited }]);

    const base = setFile(card('Alpha Ox'), card('Beta Imp'), card('Gamma Elk'));
    const other = await left(COPIED, OLD, base).workshop.open('Test.xml');
    expect([other.doc.origins, other.doc.deleted, other.damaged]).toEqual([[0, null, 1], { 2: edited }, undefined]);
  });

  it('keeps a card it calls new so, though the original has an unlisted one of that name', async () => {
    const mine = card('Zed Elk', { text: 'Mine' });
    const base = setFile(card('Alpha Ox'), ODD);
    for (const block of [mine, card('Zed Elk')]) {
      const { doc, damaged } = await left(setFile(card('Alpha Ox'), block), { origins: [0, null] }, base).workshop.open('Test.xml');
      expect([doc.origins, damaged]).toEqual([[0, null], undefined]);
      const added = cardList(doc).find((e) => e.state === 'new')!;
      expect(undoCard(doc, added).xml).not.toContain('Zed Elk');
    }
    // Beside the unlisted card itself, each keeps its own place.
    const both = await left(setFile(card('Alpha Ox'), mine, ODD), { origins: [0, null] }, base).workshop.open('Test.xml');
    expect(both.doc.origins).toEqual([0, null, 1]);
    // An unlisted card whose text differs from the original's is still known by its name.
    const other = await left(setFile(card('Alpha Ox'), ODD.replace('Vigilance', 'Reach')), { origins: [0] }, base).workshop.open('Test.xml');
    expect(other.doc.origins).toEqual([0, 1]);
  });

  it('is carried over from the save before the last, whichever version made the last', async () => {
    const { origins, deleted } = OLD;
    const cut = left(COPIED, { origins: [9], copy: 'never written', previous: { origins, deleted, copy: sum(COPIED), from: sum(BASE) } });
    expect(await cut.workshop.open('Test.xml')).toEqual({ doc: NOW, incoming: 'none' });

    const { library, work } = left(COPIED, OLD);
    const failing = createWorkshop(library, { ...work, write: (path, data) => (path === COPY ? Promise.reject(new Error('full')) : work.write(path, data)) });
    const { doc } = await failing.open('Test.xml');
    await expect(failing.save(deleteCard(doc, 0))).rejects.toThrow('full');
    expect(await createWorkshop(library, work).open('Test.xml')).toEqual({ doc: NOW, incoming: 'none' });
  });

  it('is carried over before the set is measured against its arrived upload', async () => {
    const { library, workshop } = left(COPIED, { ...OLD, offered: [sum(setFile(card('Alpha Ox'), ODD, card('Delta Yak'), edited))] });
    const arrived = setFile(card('Alpha Ox'), ODD, card('Delta Yak'), edited);
    await library.write('customsets/Test.xml', bytes(arrived));
    const { doc, incoming } = await workshop.open('Test.xml');
    expect([doc.base, doc.origins, doc.deleted, incoming]).toEqual([arrived, [0, 1, 2], { 3: edited }, 'none']);
  });

  it('means what it always did in a set without such a card', async () => {
    const base = setFile(card('Alpha Ox'), card('Beta Imp'), card('Gamma Elk'));
    // One of them new, under a name the original has too.
    const xml = setFile(card('Alpha Ox'), card('Delta Yak'), card('Beta Imp', { text: 'New' }));
    const { workshop } = left(xml, { origins: [0, 1, null], deleted: { 2: edited } }, base);
    expect(await workshop.open('Test.xml')).toEqual({ doc: { file: 'Test.xml', xml, base, origins: [0, 1, null], deleted: { 2: edited } }, incoming: 'none' });
  });

  it('is kept aside and said, where it does not fit the files', async () => {
    for (const state of [{ ...OLD, origins: [0] }, { ...OLD, origins: [0, 7] }, { ...OLD, deleted: { 7: edited } }]) {
      const { work, workshop } = left(COPIED, state);
      const record = work.files.get(STATE);
      const { doc, damaged } = await workshop.open('Test.xml');
      expect([doc.xml, doc.origins, damaged]).toEqual([COPIED, [0, 1, null], true]);
      expect(work.files.get(`${STATE}.damaged`)).toEqual(record);
    }
  });
});

describe('a damaged file beside the copy', () => {
  const STATE = 'state/Test.xml.json';
  const CUT = '{"origins":';

  it('does not lock the player out of the edited set, and is said until it was shown and saved', async () => {
    // Cut short, not what it should be, and not even text.
    for (const broken of [bytes(CUT), bytes('null'), bytes('{}'), new Uint8Array(40), new Uint8Array([0xff, 0xfe])]) {
      const { library, work, workshop } = disks();
      const saved = await edit(workshop, 'Gamma Elk');
      await work.write(STATE, broken);
      const again = createWorkshop(library, work);
      expect(await again.sets()).toEqual([{ file: 'Test.xml', changed: true, editable: true }]);
      const { doc, incoming, damaged } = await again.open('Test.xml');
      expect([doc.xml, doc.base, incoming, damaged]).toEqual([saved.xml, SYNCED, 'none', true]);
      expect(cardList(doc).filter((e) => e.index !== null).map((e) => e.name)).toEqual(['Gamma Elk', 'Beta Imp']);
      expect(text(work.files.get(COPY))).toBe(saved.xml);
      expect(work.files.get(`${STATE}.damaged`)).toEqual(broken);
      const next = editCard(doc, 1, card('Delta Yak'));
      again.shown('Test.xml');
      expect((await again.open('Test.xml')).damaged).toBe(true);
      await again.save(next);
      // Saved in the background, it has still to be said.
      expect(await again.open('Test.xml')).toEqual({ doc: next, incoming: 'none', damaged: true });
      again.shown('Test.xml');
      expect(await again.open('Test.xml')).toEqual({ doc: next, incoming: 'none' });
    }
  });

  it('is also one whose entries are not what is read from them', async () => {
    for (const wrong of [
      { origins: [] }, { origins: [0] }, { origins: [0, 1, 1] }, { origins: [0, 2] }, { origins: [0, '1'] }, { origins: [0, -1] }, { origins: [0, 0.5] }, { origins: [0, {}] },
      { deleted: 'x' }, { deleted: [] }, { deleted: null }, { deleted: { 0: null } }, { offered: [null] }, { offered: [1] }, { copy: 1 }, { from: null },
      { previous: null }, { previous: {} }, { previous: { origins: [null, 'x'] } }, { previous: { origins: [0, 1], deleted: { 0: 1 } } }, { previous: { origins: [0, 1], base: 1 } },
    ]) {
      const { library, work, workshop } = disks();
      const saved = await edit(workshop, 'Gamma Elk');
      const broken = bytes(JSON.stringify({ ...JSON.parse(text(work.files.get(STATE))!), ...wrong }));
      await work.write(STATE, broken);
      const again = createWorkshop(library, work);
      const { doc, damaged } = await again.open('Test.xml');
      expect([doc.xml, doc.base, damaged], JSON.stringify(wrong)).toEqual([saved.xml, SYNCED, true]);
      expect(work.files.get(`${STATE}.damaged`)).toEqual(broken);
      const next = editCard(doc, 1, card('Delta Yak'));
      await again.save(next);
      expect((await again.open('Test.xml')).doc).toEqual(next);
    }
  });

  it('is not a record that a released version wrote', async () => {
    const lib = disks().library;
    const xml = setFile(card('Alpha Ox'), card('New Eel'));
    const [copy, from] = [md5(bytes(xml)), md5(bytes(SYNCED))];
    const gone = card('Beta Imp', { text: 'Edited' });
    const doc = { file: 'Test.xml', xml, base: SYNCED, origins: [0, null], deleted: { 1: gone } };
    const full = { origins: [0, null], deleted: { 1: gone }, offered: ['a', 'b'], copy, from };
    const { offered: _, ...last } = full;
    for (const [state, origins] of [
      [full, doc.origins],
      [{ ...full, previous: { origins: [0, 1], copy: 'c', from } }, doc.origins],
      // A save that did not reach the copy.
      [{ origins: [0], offered: [], copy: 'never written', from, previous: { ...last, base: SYNCED } }, doc.origins],
      // Files to upload with no record there; its cards are worked out, as they were then.
      [{ origins: [], offered: ['a'] }, [0, null]],
    ] as const) {
      const work = memoryDisk({ [COPY]: bytes(xml), 'base/Test.xml': bytes(SYNCED), [STATE]: bytes(JSON.stringify(state)) });
      const opened = await createWorkshop(lib, work).open('Test.xml');
      expect(opened.damaged).toBeUndefined();
      expect(opened.doc.origins).toEqual(origins);
      if (state.origins.length > 0) expect(opened.doc).toEqual(doc);
      expect(work.files.has(`${STATE}.damaged`)).toBe(false);
    }
    const { work, workshop } = disks();
    for (const groups of [{ names: [], of: {} }, { names: ['Frogs', 'Empty'], of: { 'alpha ox': 'Frogs', 'soldier ': 'Frogs' } }]) {
      await work.write('groups/Test.xml.json', bytes(JSON.stringify(groups)));
      expect(await workshop.groups('Test.xml')).toEqual(groups);
    }
    for (const renames of [[], [{ from: 'A', to: 'B', files: ['Test.xml', 'Other.xml'] }, { from: 'B', to: 'C', files: [] }]]) {
      await work.write('renames/pending.json', bytes(JSON.stringify(renames)));
      expect(await workshop.renames()).toEqual(renames);
    }
    expect([...work.files.keys()].some((path) => path.endsWith('.damaged'))).toBe(false);
  });

  it('is still said when its upload has arrived, but not after the player threw the edits away', async () => {
    const { library, work, workshop } = disks();
    const saved = await edit(workshop, 'Gamma Elk');
    await work.write(STATE, bytes(CUT));
    await library.write('customsets/Test.xml', bytes(saved.xml));
    // Listing the sets is what drops the copy.
    await workshop.sets();
    expect(work.files.has(COPY)).toBe(false);
    expect((await workshop.open('Test.xml')).damaged).toBe(true);
    workshop.shown('Test.xml');
    expect(await workshop.open('Test.xml')).toEqual({ doc: expect.objectContaining({ xml: saved.xml }), incoming: 'none' });

    await edit(workshop, 'Delta Yak');
    await work.write(STATE, bytes(CUT));
    expect((await workshop.open('Test.xml')).damaged).toBe(true);
    await workshop.discard('Test.xml');
    expect((await workshop.open('Test.xml')).damaged).toBeUndefined();
  });

  it('does not stop Files to upload', async () => {
    const { work, workshop } = disks();
    const saved = await edit(workshop, 'Gamma Elk');
    await work.write(STATE, bytes(CUT));
    expect(await workshop.offerUpload()).toEqual({ files: ['Test.xml'], held: [] });
    expect((await workshop.open('Test.xml')).doc.xml).toBe(saved.xml);
  });

  it('is not what a file that cannot be read just now is taken for', async () => {
    const { library, work, workshop } = disks();
    await edit(workshop, 'Gamma Elk');
    const before = new Map(work.files);
    const locked = createWorkshop(library, { ...work, read: (path) => (path === STATE ? Promise.reject(new Error('in use')) : work.read(path)) });
    await expect(locked.open('Test.xml')).rejects.toThrow('in use');
    expect(work.files).toEqual(before);
  });

  it('is not written over until it has been kept aside', async () => {
    const { library, work, workshop } = disks();
    const saved = await edit(workshop, 'Gamma Elk');
    await work.write('groups/Test.xml.json', bytes('{"na'));
    await work.write('renames/pending.json', bytes('[{'));
    await work.write(STATE, bytes(CUT));
    let full = true;
    const again = createWorkshop(library, { ...work, write: (path, data) => (full && path.endsWith('.damaged') ? Promise.reject(new Error('full')) : work.write(path, data)) });
    // It opens all the same.
    const { doc, damaged } = await again.open('Test.xml');
    expect([doc.xml, damaged]).toEqual([saved.xml, true]);
    await again.groups('Test.xml');
    await again.renames();
    const before = new Map(work.files);
    const next = editCard(doc, 1, card('Delta Yak'));
    for (const save of [() => again.save(next), () => again.offerUpload(), () => again.saveGroups('Test.xml', { names: [], of: {} }), () => again.saveRenames([])]) await expect(save()).rejects.toThrow('kept aside');
    expect(work.files).toEqual(before);

    full = false;
    await again.save(next);
    await again.saveGroups('Test.xml', { names: ['Frogs'], of: {} });
    expect(text(work.files.get(`${STATE}.damaged`))).toBe(CUT);
    expect(text(work.files.get('groups/Test.xml.json.damaged'))).toBe('{"na');
    expect((await again.open('Test.xml')).doc.xml).toBe(next.xml);
    // A sound record needs no copy, whatever stops one from being made.
    full = true;
    await again.save(doc);
    expect((await again.open('Test.xml')).doc.xml).toBe(doc.xml);
  });

  it('is not removed on its own either until it has been kept aside', async () => {
    const failing = async () => {
      const all = disks();
      const saved = await edit(all.workshop, 'Gamma Elk');
      await all.work.write(STATE, bytes(CUT));
      const disk = { full: true };
      const workshop = createWorkshop(all.library, { ...all.work, write: (path, data) => (disk.full && path.endsWith('.damaged') ? Promise.reject(new Error('full')) : all.work.write(path, data)) });
      return { ...all, saved, disk, workshop, before: new Map(all.work.files) };
    };
    const kept = (work: ReturnType<typeof memoryDisk>) => [[...work.files.keys()], text(work.files.get(`${STATE}.damaged`))];
    const only = [[`${STATE}.damaged`], CUT];

    // Edited back to what it was.
    const back = await failing();
    const { doc } = await back.workshop.open('Test.xml');
    const same = editCard(doc, 0, card('Alpha Ox'));
    await expect(back.workshop.save(same)).rejects.toThrow('kept aside');
    expect(back.work.files).toEqual(back.before);
    back.disk.full = false;
    await back.workshop.save(same);
    expect(kept(back.work)).toEqual(only);

    // Its upload has arrived: the set opens, and another set can still be uploaded.
    const arrived = await failing();
    await arrived.library.write('customsets/Test.xml', bytes(arrived.saved.xml));
    await arrived.library.write('customsets/Other.xml', bytes(SYNCED));
    const other = await arrived.workshop.open('Other.xml');
    await arrived.workshop.save(editCard(other.doc, 0, card('Delta Yak')));
    const opened = await arrived.workshop.open('Test.xml');
    expect([opened.doc.xml, opened.incoming]).toEqual([arrived.saved.xml, 'arrived']);
    expect(await arrived.workshop.offerUpload()).toEqual({ files: ['Other.xml'], held: [] });
    for (const [path, data] of arrived.before) expect(arrived.work.files.get(path), path).toEqual(data);
    arrived.disk.full = false;
    await arrived.workshop.open('Test.xml');
    expect([COPY, STATE].some((path) => arrived.work.files.has(path))).toBe(false);
    expect(text(arrived.work.files.get(`${STATE}.damaged`))).toBe(CUT);

    // Thrown away by the player: gone, whatever could be kept.
    const thrown = await failing();
    await thrown.workshop.open('Test.xml');
    expect((await thrown.workshop.discard('Test.xml')).xml).toBe(SYNCED);
    expect(thrown.work.files.size).toBe(0);
  });

  it('costs the groups or the waiting renames, not the set', async () => {
    const { work, workshop } = disks();
    const groups = { names: ['Frogs'], of: { 'alpha ox': 'Frogs' } };
    await workshop.saveGroups('Test.xml', groups);
    expect(await workshop.groups('Test.xml')).toEqual(groups);
    await workshop.saveRenames([{ from: 'A', to: 'B', files: ['Test.xml'] }]);
    expect(await workshop.renames()).toHaveLength(1);
    for (const broken of ['{"names":["Fr', '{}', 'null', '[]', '{"names":[null],"of":{}}', '{"names":["Frogs"],"of":{"alpha ox":1}}', '{"names":[],"of":[]}', '{"names":[],"of":null}']) {
      await work.write('groups/Test.xml.json', bytes(broken));
      expect(await workshop.groups('Test.xml')).toEqual({ names: [], of: {} });
      expect(text(work.files.get('groups/Test.xml.json.damaged'))).toBe(broken);
    }
    for (const broken of ['[{"from', '{}', '[null]', '[{}]', '[{"from":"A","to":"B"}]', '[{"from":"A","to":null,"files":[]}]', '[{"from":"A","to":"B","files":[null]}]']) {
      await work.write('renames/pending.json', bytes(broken));
      expect(await workshop.renames()).toEqual([]);
      expect(text(work.files.get('renames/pending.json.damaged'))).toBe(broken);
    }
  });
});

describe('the second copies, for the player to reach', () => {
  const withCopies = () => {
    const all = disks();
    const copies = memoryDisk();
    return { ...all, copies, workshop: createWorkshop(all.library, all.work, copies) };
  };

  it('follow every save, and go back to the shared file on discard', async () => {
    const { copies, workshop } = withCopies();
    await workshop.open('Test.xml');
    expect(copies.files.size).toBe(0);
    const next = await edit(workshop, 'Gamma Elk');
    expect(text(copies.files.get('Test.xml'))).toBe(next.xml);
    await workshop.discard('Test.xml');
    expect(text(copies.files.get('Test.xml'))).toBe(SYNCED);
  });

  it('are made again by Files to upload, for edits saved before there were any', async () => {
    const { library, work, copies } = withCopies();
    const next = await edit(createWorkshop(library, work), 'Gamma Elk');
    expect(await createWorkshop(library, work, copies).offerUpload()).toEqual({ files: ['Test.xml'], held: [] });
    expect(text(copies.files.get('Test.xml'))).toBe(next.xml);
  });

  it('that cannot be written do not stop a save, and are said', async () => {
    const { library, work } = disks();
    const workshop = createWorkshop(library, work, { ...memoryDisk(), write: () => Promise.reject(new Error('no')) });
    const next = await edit(workshop, 'Gamma Elk');
    expect(text(work.files.get(COPY))).toBe(next.xml);
    expect(await workshop.offerUpload()).toEqual({ files: ['Test.xml'], held: [], uncopied: true });
  });
});
