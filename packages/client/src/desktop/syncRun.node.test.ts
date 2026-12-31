import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { listDirectory, type DirHandleLike, type FileHandleLike } from '../fs/cockatriceFolder.js';
import { downloadUrl, planSync, removesTooMuch, type Manifest } from './cardSync.js';
import { dirHandle, memoryDisk } from './disk.js';
import { migrateFrom } from './migrate.js';
import { applyPlan, readState, STATE_FILE, writeState } from './syncRun.js';

const bytes = (s: string): Uint8Array => new TextEncoder().encode(s);
const sum = (b: Uint8Array): string => createHash('md5').update(b).digest('hex');
const ID = (n: number): string => `file-id-${String(n).padStart(4, '0')}`;

const REMOTE = { 'Alpha.xml': bytes('<set>Alpha</set>'), 'Ash Wolf.png': bytes('picture of a wolf'), "Brine's Edge.jpg": bytes('picture of a coast') };
const manifest = (): Manifest => ({
  version: 1,
  sets: {
    Alpha: {
      xml: { name: 'Alpha.xml', id: ID(1), md5: sum(REMOTE['Alpha.xml']), size: REMOTE['Alpha.xml'].length },
      cards: [
        { name: 'Ash Wolf.png', id: ID(2), md5: sum(REMOTE['Ash Wolf.png']), size: REMOTE['Ash Wolf.png'].length },
        { name: "Brine's Edge.jpg", id: ID(3), md5: sum(REMOTE["Brine's Edge.jpg"]), size: REMOTE["Brine's Edge.jpg"].length },
      ],
    },
  },
});
/** The shared folder as a download function, counting what is asked for. */
function drive(content: Record<string, Uint8Array> = { [ID(1)]: REMOTE['Alpha.xml'], [ID(2)]: REMOTE['Ash Wolf.png'], [ID(3)]: REMOTE["Brine's Edge.jpg"] }) {
  const asked: string[] = [];
  return {
    asked,
    fetch: async (url: string): Promise<Uint8Array> => {
      const id = Object.keys(content).find((k) => url === downloadUrl(k));
      asked.push(id ?? url);
      if (!id) throw new Error('the download answered 404');
      return content[id]!;
    },
  };
}

describe('applyPlan', () => {
  it('a first run fetches everything into the Cockatrice layout and records it', async () => {
    const disk = memoryDisk();
    const state = await readState(disk);
    const seen: number[] = [];
    const result = await applyPlan(planSync(manifest(), state), state, { disk, fetch: drive().fetch }, (p) => seen.push(p.done));
    expect(result).toEqual({ downloaded: 3, removed: 0, failed: [] });
    expect([...disk.files.keys()].sort()).toEqual(['customsets/Alpha.xml', 'pics/CUSTOM/Alpha/Ash Wolf.png', "pics/CUSTOM/Alpha/Brine's Edge.jpg", STATE_FILE]);
    expect(disk.files.get('pics/CUSTOM/Alpha/Ash Wolf.png')).toEqual(REMOTE['Ash Wolf.png']);
    expect(seen.sort()).toEqual([1, 2, 3]);
    // The next start has nothing to do, and asks the folder for nothing.
    const again = planSync(manifest(), await readState(disk));
    expect(again).toMatchObject({ download: [], remove: [], unchanged: 3 });
  });

  it('later fetches only the changed picture and removes the one that is gone, leaving the player\'s own files alone', async () => {
    const disk = memoryDisk({ 'decks/Mine.cod': bytes('deck'), 'pics/CUSTOM/Alpha/My own scan.png': bytes('not from the folder') });
    const first = await readState(disk);
    await applyPlan(planSync(manifest(), first), first, { disk, fetch: drive().fetch });
    const next = manifest();
    const repainted = bytes('a better picture of a wolf');
    next.sets.Alpha!.cards[0] = { name: 'Ash Wolf.png', id: ID(9), md5: sum(repainted), size: repainted.length };
    next.sets.Alpha!.cards.pop();
    const d = drive({ [ID(9)]: repainted });
    const state = await readState(disk);
    const result = await applyPlan(planSync(next, state), state, { disk, fetch: d.fetch });
    expect(result).toEqual({ downloaded: 1, removed: 1, failed: [] });
    expect(d.asked).toEqual([ID(9)]);
    expect(disk.files.get('pics/CUSTOM/Alpha/Ash Wolf.png')).toEqual(repainted);
    expect(disk.files.has("pics/CUSTOM/Alpha/Brine's Edge.jpg")).toBe(false);
    expect(disk.files.has('decks/Mine.cod')).toBe(true);
    expect(disk.files.has('pics/CUSTOM/Alpha/My own scan.png')).toBe(true);
  });

  it('removes nothing by an empty list until the player agrees, and never a file of their own', async () => {
    const disk = memoryDisk({ 'pics/CUSTOM/Alpha/My own scan.png': bytes('not from the folder') });
    const state = await readState(disk);
    await applyPlan(planSync(manifest(), state), state, { disk, fetch: drive().fetch });
    const plan = planSync({ version: 1, sets: {} }, state);
    expect(plan.remove).toHaveLength(3);
    const had = [...disk.files.keys()];
    // Agreeing to lose some, or as many others, is not agreeing to this.
    for (const agreed of [undefined, [], plan.remove.slice(1), [...plan.remove.slice(1), 'customsets/Beta.xml']]) {
      expect((await applyPlan(plan, state, { disk, ...(agreed && { agreed }) })).removed).toBe(0);
      expect([...disk.files.keys()]).toEqual(had);
      expect(Object.keys(await readState(disk))).toHaveLength(3);
    }
    expect((await applyPlan(plan, state, { disk, agreed: plan.remove })).removed).toBe(3);
    expect([...disk.files.keys()].sort()).toEqual(['pics/CUSTOM/Alpha/My own scan.png', STATE_FILE]);
  });

  it('never removes later, without a yes, what was held back once', async () => {
    const gone = Array.from({ length: 12 }, (_, n) => `pics/CUSTOM/Alpha/Old ${n + 10}.png`);
    const disk = memoryDisk(Object.fromEntries(gone.map((path) => [path, bytes('old')])));
    await writeState(disk, Object.fromEntries(gone.map((path) => [path, { md5: sum(bytes('old')) }])));
    const old = (paths: string[], text = 'old') => paths.map((path) => ({ name: path.split('/').pop()!, id: ID(text === 'old' ? 8 : 9), md5: sum(bytes(text)), size: text.length }));
    const fresh = Array.from({ length: 40 }, (_, n) => ({ ...manifest().sets.Alpha!.cards[0]!, name: `New ${n}.png` }));
    const d = drive({ [ID(1)]: REMOTE['Alpha.xml'], [ID(2)]: REMOTE['Ash Wolf.png'], [ID(8)]: bytes('old'), [ID(9)]: bytes('new') });
    const run = async (cards: Manifest['sets'][string]['cards'], agreed: string[] = []) => {
      const state = await readState(disk);
      const list: Manifest = { version: 1, sets: { Alpha: { ...manifest().sets.Alpha!, cards } } };
      return (await applyPlan(planSync(list, state), state, { disk, fetch: d.fetch, agreed })).removed;
    };
    const there = () => gone.filter((path) => disk.files.has(path)).length;
    // Held back; and so many files came that twelve are no longer too many.
    await run(fresh);
    expect(removesTooMuch(12, Object.keys(await readState(disk)).length)).toBe(false);
    // By the same list, one that takes fewer, and one after they were all listed again, one of them with other content.
    for (const cards of [fresh, [...fresh, ...old(gone.slice(2))], [...fresh, ...old(gone.slice(1)), ...old(gone.slice(0, 1), 'new')], [...fresh, ...old(gone.slice(1))]]) {
      expect([await run(cards), there()]).toEqual([0, 12]);
    }
    expect([await run(fresh, gone.slice(2)), there()]).toEqual([0, 12]);
    expect([await run(fresh, gone), there()]).toEqual([12, 0]);
    // Files never held back are ordinary upkeep still.
    expect(await run(fresh.slice(1))).toBe(1);
  });

  it('removes nothing a record names outside the places of the layout', async () => {
    const outside = ['../profile.json', 'decks/Mine.cod', 'customsets/../decks/Mine.cod', 'pics/CUSTOM/../x.png', 'pics/CUSTOM/Alpha/deep/x.png', 'customsets/a.txt', 'Cards.xml', STATE_FILE];
    const inside = ['cards.xml', 'customsets/Alpha.xml', 'pics/CUSTOM/Alpha/Ash Wolf.png'];
    const all = [...outside, ...inside];
    const disk = memoryDisk(Object.fromEntries(all.map((path) => [path, bytes('x')])));
    await writeState(disk, Object.fromEntries(all.map((path) => [path, { md5: sum(bytes('x')) }])));
    expect(Object.keys(await readState(disk)).sort()).toEqual(inside);
  });

  it('keeps nothing whose content is not what the folder lists, tries twice, and says which failed', async () => {
    const disk = memoryDisk();
    const state = await readState(disk);
    const d = drive({ [ID(1)]: REMOTE['Alpha.xml'], [ID(2)]: bytes('<html>Sign in to continue</html>') });
    const result = await applyPlan(planSync(manifest(), state), state, { disk, fetch: d.fetch });
    expect(result.downloaded).toBe(1);
    expect(result.failed.sort()).toEqual(["pics/CUSTOM/Alpha/Brine's Edge.jpg: the download answered 404", 'pics/CUSTOM/Alpha/Ash Wolf.png: what arrived is not the file the folder lists'].sort());
    expect(d.asked.filter((id) => id === ID(2))).toHaveLength(2);
    expect(disk.files.has('pics/CUSTOM/Alpha/Ash Wolf.png')).toBe(false);
    // What failed is asked for again next time.
    expect(planSync(manifest(), await readState(disk)).download.map((x) => x.path)).toEqual(['pics/CUSTOM/Alpha/Ash Wolf.png', "pics/CUSTOM/Alpha/Brine's Edge.jpg"]);
  });

  it('a file deleted by hand is fetched again, and a broken record starts over', async () => {
    const disk = memoryDisk();
    const state = await readState(disk);
    await applyPlan(planSync(manifest(), state), state, { disk, fetch: drive().fetch });
    disk.files.delete('pics/CUSTOM/Alpha/Ash Wolf.png');
    expect(planSync(manifest(), await readState(disk)).download.map((x) => x.path)).toEqual(['pics/CUSTOM/Alpha/Ash Wolf.png']);
    disk.files.set(STATE_FILE, bytes('{ not json'));
    expect(await readState(disk)).toEqual({});
  });
});

describe('migrating from a Cockatrice folder', () => {
  const cockatrice = () =>
    dirHandle(
      memoryDisk({
        'cards.xml': bytes('<stock cards>'),
        'tokens.xml': bytes('<stock tokens>'),
        'customsets/Alpha.xml': REMOTE['Alpha.xml'],
        'customsets/Old.xml': bytes('<set>Old</set>'),
        // Named differently here than in the shared folder: found by content.
        'pics/CUSTOM/Alpha/Ash_Wolf.png': REMOTE['Ash Wolf.png'],
        'pics/CUSTOM/Alpha/Something else.png': bytes('picture of a wolf?'),
        'decks/Wolves.cod': bytes('<deck>wolves</deck>'),
        'decks/notes.txt': bytes('not a deck'),
      }),
    );

  it('takes what the shared folder wants by content, copies decks and card lists, and leaves the rest to download', async () => {
    const disk = memoryDisk({ 'decks/wolves.cod': bytes('<deck>the app already has this one</deck>') });
    const state = await readState(disk);
    const result = await migrateFrom(cockatrice(), manifest(), state, disk);
    expect(result.matched).toBe(2);
    expect(result.copied.sort()).toEqual(['cards.xml', 'tokens.xml']);
    expect(disk.files.get('pics/CUSTOM/Alpha/Ash Wolf.png')).toEqual(REMOTE['Ash Wolf.png']);
    expect(disk.files.has('customsets/Old.xml')).toBe(false);
    expect(new TextDecoder().decode(disk.files.get('decks/wolves.cod'))).toContain('already has');
    const d = drive();
    const after = await readState(disk);
    await applyPlan(planSync(manifest(), after), after, { disk, fetch: d.fetch });
    expect(d.asked).toEqual([ID(3)]);
  });

  it('copies a deck the app does not have, and refuses a folder that is not Cockatrice\'s', async () => {
    const disk = memoryDisk();
    const result = await migrateFrom(cockatrice(), manifest(), {}, disk);
    expect(result.copied).toContain('decks/Wolves.cod');
    expect(disk.files.has('decks/notes.txt')).toBe(false);
    await expect(migrateFrom(dirHandle(memoryDisk({ 'holiday/photo.png': bytes('x') })), manifest(), {}, memoryDisk())).rejects.toThrow(/Cockatrice/);
  });
});

describe('the card folder as the loader sees it', () => {
  it('lists folders and files, and hands out files with their content', async () => {
    const disk = memoryDisk({ 'cards.xml': bytes('<cards>'), 'pics/CUSTOM/Alpha/Ash Wolf.png': bytes('wolf') });
    const top = await listDirectory(dirHandle(disk));
    expect([...top.keys()].sort()).toEqual(['cards.xml', 'pics']);
    expect(await (await (top.get('cards.xml') as FileHandleLike).getFile()).text()).toBe('<cards>');
    const alpha = await listDirectory((await listDirectory((await listDirectory(top.get('pics') as DirHandleLike)).get('CUSTOM') as DirHandleLike)).get('Alpha') as DirHandleLike);
    const file = await (alpha.get('Ash Wolf.png') as FileHandleLike).getFile();
    expect([file.name, file.size, file.lastModified]).toEqual(['Ash Wolf.png', 4, 1]);
    await writeState(disk, {});
    expect([...(await listDirectory(dirHandle(disk))).keys()]).toContain(STATE_FILE);
  });
});
