import { describe, expect, it, vi } from 'vitest';
import { createImageStore } from '../data/imageResolver.js';
import { fakeDir } from '../testing/fakeFs.js';
import { dirHandle, memoryDisk, type Disk } from './disk.js';
import { shellPictures, type PictureShell } from './shellPictures.js';

const ART = 'pics/CUSTOM/Thicket/Sol Ring.jpg';

/** A shell that copies every picture, unless `faults` says otherwise. */
function shell(faults: { prepare?: (path: string) => void; loads?: (url: string) => void } = {}) {
  return {
    prepare: vi.fn<PictureShell['prepare']>(async (_folder, path) => {
      faults.prepare?.(path);
      return { full: `${path}-672`, table: `${path}-336` };
    }),
    address: (name: string) => `http://cardpic.localhost/${encodeURIComponent(name)}`,
    loads: vi.fn(async (url: string) => faults.loads?.(url)),
  };
}
const at = (path: string, width: number) => `http://cardpic.localhost/${encodeURIComponent(`${path}-${width}`)}`;
const no = (why: string) => () => {
  throw new Error(why);
};

/** The app's card folder with two pictures in it, counting how often one is read. */
function app(picture: PictureShell | null) {
  const disk = memoryDisk({ [ART]: new Uint8Array([1]), 'pics/CUSTOM/Thicket/Tidy Card.png': new Uint8Array([2]) });
  const read = vi.fn(disk.read);
  const library: Disk = { ...disk, read, ...(picture && { copies: shellPictures(null, async () => picture) }) };
  const created: Blob[] = [];
  const revoked: string[] = [];
  const store = createImageStore({
    root: dirHandle(library),
    shrink: async () => ({ full: new Blob(['full']), table: new Blob(['table']) }),
    createObjectUrl: (blob) => `blob:test/${created.push(blob) - 1}`,
    revokeObjectUrl: (url) => void revoked.push(url),
  });
  const ask = (name: string, size: 'full' | 'table') => store.customArt([name], ['Thicket'], size);
  return { ask, read, created, revoked, store };
}

describe('card pictures in the desktop app', () => {
  it("are shown from the shell's address of the size asked for, and the file is never read", async () => {
    const picture = shell();
    const { ask, read, created, revoked, store } = app(picture);
    expect(await ask('Sol Ring', 'table')).toBe(at(ART, 336));
    expect(await ask('Sol Ring', 'full')).toBe(at(ART, 672));
    expect(picture.prepare.mock.calls).toEqual([[null, ART]]);
    expect(read).not.toHaveBeenCalled();
    store.dispose();
    expect([created, revoked]).toEqual([[], []]);
  });

  it('are made in the page when the shell cannot, for that picture only', async () => {
    const { ask, read } = app(shell({ prepare: (path) => path.endsWith('.png') && no('damaged')() }));
    expect(await ask('Tidy Card', 'table')).toBe('blob:test/1');
    expect(await ask('Tidy Card', 'full')).toBe('blob:test/0');
    expect(read).toHaveBeenCalledTimes(1);
    expect(await ask('Sol Ring', 'table')).toBe(at(ART, 336));
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('are made in the page when the window cannot load from the address', async () => {
    const { ask } = app(shell({ loads: no('refused') }));
    expect(await ask('Sol Ring', 'table')).toBe('blob:test/1');
  });

  it('are made in the page when there is no such shell, as in a browser', async () => {
    const { ask, read } = app(null);
    expect(await ask('Sol Ring', 'table')).toBe('blob:test/1');
    expect(read).toHaveBeenCalledTimes(1);
    for await (const [, entry] of fakeDir({ 'a.jpg': 'x' }).entries()) expect(entry).not.toHaveProperty('copies');
  });
});

describe('asking the shell', () => {
  it('names the folder the player chose', async () => {
    const picture = shell();
    await shellPictures('D:\\Cards', async () => picture)(ART);
    expect(picture.prepare).toHaveBeenCalledWith('D:\\Cards', ART);
  });

  it('tries an address until one has loaded, and then no more', async () => {
    let bad = 1;
    const picture = shell({ loads: () => bad-- > 0 && no('refused')() });
    const copies = shellPictures(null, async () => picture);
    await expect(copies('a')).rejects.toThrow('refused');
    await copies('b');
    await copies('c');
    expect(picture.loads).toHaveBeenCalledTimes(2);
  });

  it('stops after three pictures that would not load', async () => {
    const picture = shell({ loads: no('refused') });
    const copies = shellPictures(null, async () => picture);
    for (let n = 0; n < 5; n++) await expect(copies(`${n}`)).rejects.toThrow();
    expect(picture.prepare).toHaveBeenCalledTimes(3);
  });
});
