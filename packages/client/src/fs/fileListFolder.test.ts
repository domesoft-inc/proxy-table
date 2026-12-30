import { describe, expect, it } from 'vitest';
import { loadIndex } from '../data/cardIndex.js';
import { createMemoryStore } from '../data/kvStore.js';
import { cardsXml, codXml, recordingParser } from '../testing/fakeFs.js';
import { findDirectory, findFile, listDirectory, NotCockatriceFolderError, resolveCockatriceRoot } from './cockatriceFolder.js';
import { dirFromFileList } from './fileListFolder.js';

/** A File as `<input webkitdirectory>` gives it: with the path from the picked folder down. */
function picked(path: string, content = ''): File {
  const file = new File([content], path.slice(path.lastIndexOf('/') + 1), { lastModified: 1_000 });
  Object.defineProperty(file, 'webkitRelativePath', { value: path });
  return file;
}

describe('dirFromFileList', () => {
  const files = [
    picked('Cockatrice/cards.xml', 'real'),
    picked('Cockatrice/customsets/Thicket.xml', 'thicket'),
    picked('Cockatrice/pics/CUSTOM/Cinder/Cinder/Art.png', 'png'),
    picked('Cockatrice/pics/CUSTOM/Thicket/A.jpg', 'a'),
    picked('Cockatrice/decks/My Deck.cod', 'deck'),
  ];

  it('rebuilds the folder tree under the picked folder, listing the same way twice', async () => {
    const root = dirFromFileList(files);
    expect(root.name).toBe('Cockatrice');
    for (let pass = 0; pass < 2; pass++) {
      const top = await listDirectory(root);
      expect([...top.keys()].sort()).toEqual(['cards.xml', 'customsets', 'decks', 'pics']);
      expect(top.get('cards.xml')?.kind).toBe('file');
      expect(top.get('pics')?.kind).toBe('directory');
    }
  });

  it('hands back the very files that were picked', async () => {
    const art = await findFile(dirFromFileList(files), 'pics', 'custom', 'cinder', 'Cinder', 'art.PNG');
    expect(art?.name).toBe('Art.png');
    expect(await art!.getFile()).toBe(files[2]);
  });

  it('works whether the data folder or the outer Cockatrice folder was picked', async () => {
    expect((await resolveCockatriceRoot(dirFromFileList(files))).name).toBe('Cockatrice');
    const outer = dirFromFileList([picked('Local/Cockatrice/cards.xml'), picked('Local/Other/x.txt')]);
    expect((await resolveCockatriceRoot(outer)).name).toBe('Cockatrice');
    await expect(resolveCockatriceRoot(dirFromFileList([picked('Photos/x.jpg')]))).rejects.toBeInstanceOf(NotCockatriceFolderError);
  });

  it('loads an index and a deck through the normal loader', async () => {
    const root = dirFromFileList([
      picked('Cockatrice/cards.xml', cardsXml([{ name: 'Real Card', sets: [['RC', '1']] }])),
      picked('Cockatrice/tokens.xml', cardsXml([{ name: 'Bird', token: true }])),
      picked('Cockatrice/customsets/Thicket.xml', cardsXml([{ name: 'Home Brew', sets: [['Thicket', '2']] }])),
      picked('Cockatrice/pics/CUSTOM/Thicket/Home Brew.jpg', 'jpg'),
      picked('Cockatrice/decks/My Deck.cod', codXml('My Deck', [['Home Brew', 2, 'Thicket', '2']])),
    ]);
    const index = await loadIndex(root, () => {}, { store: createMemoryStore(), parser: recordingParser(), remote: null, createObjectUrl: () => 'blob:art' });
    expect(index.warnings).toEqual([]);
    expect([...index.byName.keys()].sort()).toEqual(['Bird', 'Home Brew', 'Real Card']);
    expect(await index.listDecks()).toEqual([{ file: 'My Deck.cod', name: 'My Deck' }]);
    expect((await index.loadDeck('My Deck.cod')).entries[0]?.count).toBe(2);
    expect(await index.images.customArt(['Home Brew'], ['Thicket'])).toBe('blob:art');
  });

  it('says so when nothing was picked, and ignores files that come without a folder path', async () => {
    expect(() => dirFromFileList([])).toThrow(/no files/i);
    const root = dirFromFileList([picked('Cockatrice/cards.xml'), new File([''], 'loose.txt')]);
    expect([...(await listDirectory(root)).keys()]).toEqual(['cards.xml']);
  });

  it('takes a list-like object such as a real FileList', async () => {
    const list: ArrayLike<File> = Object.assign(Object.fromEntries(files.entries()), { length: files.length });
    expect((await listDirectory(dirFromFileList(list))).size).toBe(4);
  });

  it('stays quick for a large picture folder', async () => {
    const many = Array.from(
      { length: 100_000 },
      (_, i) => ({ name: `c${i}.jpg`, webkitRelativePath: `Cockatrice/pics/downloadedPics/SET/c${i}.jpg` }) as unknown as File,
    );
    const began = performance.now();
    const pics = (await findDirectory(dirFromFileList(many), 'pics', 'downloadedPics', 'SET'))!;
    expect((await listDirectory(pics)).size).toBe(100_000);
    expect(performance.now() - began).toBeLessThan(5000);
  });
});
