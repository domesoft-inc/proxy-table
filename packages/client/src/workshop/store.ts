// The workshop's copy of the sets. The library (the synced card folder) is only read. In the work
// folder (with a second copy of each edited set where the player can reach it): upload/XML's/<file> is the edited copy, base/<file> what it was copied from, and
// state/<file>.json which card came from where, and groups/<file>.json the player's groups.
import type { Disk } from '../desktop/disk.js';
import { md5 } from '../desktop/md5.js';
import { changed, freshDoc, fromFormer, rebase, type SetDoc } from './doc.js';
import { noGroups, type Groups } from './groups.js';
import { cardBlocks } from './setFile.js';

/** What a sync brought since the copy was made. */
export type Incoming = 'none' | 'arrived' | 'conflict';

export interface Opened {
  doc: SetDoc;
  incoming: Incoming;
  damaged?: true;
}

export interface Workshop {
  sets(): Promise<{ file: string; changed: boolean; editable: boolean }[]>;
  /**
   * `damaged`: the record beside the copy could not be read or does not fit it, so which card came from which was worked
   * out again. Said until `shown`, also when the set has been saved since.
   */
  open(file: string): Promise<Opened>;
  /** The player has been told what `open` said of this set. */
  shown(file: string): void;
  /** Calls run one at a time, in order. */
  save(doc: SetDoc): Promise<void>;
  /** Drops the copy and takes the synced file. */
  discard(file: string): Promise<SetDoc>;
  /** A conflict answered "keep mine". */
  keep(doc: SetDoc): Promise<SetDoc>;
  /**
   * Remembers what is to be uploaded, so its arrival is known for your own. `held` are sets whose
   * shared copy changed: uploading those would undo the change.
   */
  offerUpload(): Promise<{ files: string[]; held: string[]; uncopied?: boolean }>;
  /** The player's groups of a set's cards. */
  groups(file: string): Promise<Groups>;
  saveGroups(file: string, groups: Groups): Promise<void>;
  /** Renames that have not reached every set yet, oldest first. */
  renames(): Promise<Rename[]>;
  saveRenames(renames: Rename[]): Promise<void>;
}

export interface Rename {
  from: string;
  to: string;
  /** The sets still to be gone through. */
  files: string[];
}

export const UPLOAD = "upload/XML's";
const OFFERED_KEPT = 20;

/** Which way of listing a file's cards (setFile.ts) the places in a record go by. */
const LISTING = 2;

interface State {
  /** Not there in the records of versions up to 0.1.21. */
  listing?: number;
  origins: (number | null)[];
  deleted?: Record<number, string>;
  offered: string[];
  /** Checksums of the copy and base these origins belong to. */
  copy?: string;
  from?: string;
  /** The save before this one, for a copy this one never reached; `base` where it has changed since. */
  previous?: Pick<State, 'listing' | 'origins' | 'deleted' | 'copy' | 'from'> & { base?: string };
}

// Whether a record's entries are what is read from them. A file can be sound JSON and still not be.
const isText = (x: unknown): x is string => typeof x === 'string';
const texts = (x: unknown): boolean => Array.isArray(x) && x.every(isText);
const textMap = (x: unknown): boolean => typeof x === 'object' && x !== null && !Array.isArray(x) && Object.values(x).every(isText);
const missingOr = (x: unknown, fits: (x: unknown) => boolean): boolean => x === undefined || fits(x);
const isSaved = (s: Partial<NonNullable<State['previous']>>): boolean =>
  Array.isArray(s.origins) && s.origins.every((o: unknown) => o === null || (Number.isInteger(o) && (o as number) >= 0))
  && missingOr(s.deleted, textMap) && missingOr(s.copy, isText) && missingOr(s.from, isText) && missingOr(s.base, isText);
const isState = (s: Partial<State>): boolean => isSaved(s) && texts(s.offered) && missingOr(s.previous, (p) => p !== null && isSaved(p as Partial<State>));
const isGroups = (g: Partial<Groups>): boolean => texts(g.names) && textMap(g.of);
const isRenames = (all: unknown): boolean => Array.isArray(all) && all.every((r: Partial<Rename> | null) => r !== null && isText(r.from) && isText(r.to) && texts(r.files));
/** Whether a doc's origins are places in its files: one for each card, and none past the original's last. */
const inPlace = (doc: SetDoc): boolean => {
  const base = cardBlocks(doc.base).length;
  return doc.origins.length === cardBlocks(doc.xml).length && doc.origins.every((o) => o === null || o < base);
};

const encode = (text: string): Uint8Array => new TextEncoder().encode(text);
// Without ignoreBOM the mark at the start of a set file would be lost on saving.
const decode = (bytes: Uint8Array): string => new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);

export function createWorkshop(library: Disk, work: Disk, copies?: Disk): Workshop {
  /** Whether it was written. A failure never stops a save: the work folder has the edit. */
  const copyOut = async (file: string, xml: string): Promise<boolean> => copies === undefined || copies.write(file, encode(xml)).then(() => true, () => false);
  const files = async (disk: Disk, dir: string): Promise<string[]> => (await disk.list(dir)).filter((e) => !e.dir && /\.xml$/i.test(e.name)).map((e) => e.name);
  const read = async (disk: Disk, path: string): Promise<string | null> => {
    const at = path.lastIndexOf('/');
    if (!(await disk.list(path.slice(0, at))).some((e) => e.name === path.slice(at + 1))) return null;
    const { bytes } = await disk.read(path);
    try {
      return decode(bytes);
    } catch {
      throw new Error(`${path.slice(at + 1)} is not a UTF-8 text file, so it cannot be edited here.`);
    }
  };
  /** Sets whose record was damaged, until the player has been told. */
  const untold = new Set<string>();
  /** Records that are to be kept aside before they are written over, and could not be yet. */
  const unkept = new Map<string, Uint8Array>();
  const keepAside = async (path: string, bytes: Uint8Array): Promise<void> => {
    unkept.set(path, bytes);
    await work.write(`${path}.damaged`, bytes);
    unkept.delete(path);
  };
  /** Before a record is written over or removed: fails while a damaged one there has no copy. */
  const ensureKept = async (path: string): Promise<void> => {
    const old = unkept.get(path);
    if (!old) return;
    await keepAside(path, old).catch((error: unknown) => {
      throw new Error(`A damaged file could not be kept aside, so it was left as it is (${error instanceof Error ? error.message : String(error)}).`);
    });
  };
  /** Every record is written through here. */
  const writeRecord = async (path: string, record: unknown): Promise<void> => {
    await ensureKept(path);
    await work.write(path, encode(JSON.stringify(record)));
  };
  /**
   * One of the workshop's own records; null when there is none. One cut short or otherwise not what
   * it should be is `damaged`, and kept aside. A file that cannot be read just now is neither, and fails.
   */
  const readRecord = async <T>(path: string, fits: (found: Partial<T>) => boolean): Promise<T | 'damaged' | null> => {
    const at = path.lastIndexOf('/');
    if (!(await work.list(path.slice(0, at))).some((e) => e.name === path.slice(at + 1))) return null;
    const { bytes } = await work.read(path);
    try {
      const found = JSON.parse(decode(bytes)) as T | null;
      if (found !== null && fits(found)) return found;
    } catch {
      // Damaged, as below.
    }
    // One that cannot be kept yet still opens; ensureKept() then tries again.
    await keepAside(path, bytes).catch(() => {});
    return 'damaged';
  };
  const readState = async (file: string): Promise<State> => {
    const found = await readRecord<State>(`state/${file}.json`, isState);
    // Without origins, open() works them out from the files.
    if (found === 'damaged') {
      untold.add(file);
      return { origins: [], offered: [] };
    }
    return found ?? { origins: [], offered: [] };
  };
  /** `thrownAway`: by the player, who wants none of it back. */
  const drop = async (file: string, thrownAway = false): Promise<void> => {
    if (!thrownAway) await ensureKept(`state/${file}.json`);
    // The copy first: without it the other two are never read.
    for (const path of [`${UPLOAD}/${file}`, `base/${file}`, `state/${file}.json`]) await work.remove(path);
    unkept.delete(`state/${file}.json`);
  };

  let queue: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(job: () => Promise<T>): Promise<T> => {
    const result = queue.then(job, job);
    queue = result.catch(() => {});
    return result;
  };

  const write = async (doc: SetDoc): Promise<void> => {
    const before = await readState(doc.file);
    const { offered } = before;
    /** Whether Documents holds this set; null when that cannot be told. */
    const second = copies ? await copies.list('').then((l) => l.some((e) => e.name === doc.file), () => null) : false;
    const copied = changed(doc) || offered.length > 0 || second !== false ? await copyOut(doc.file, doc.xml) : true;
    // Something already offered for upload may still arrive, so undoing it has to be remembered.
    if (!changed(doc) && offered.length === 0) {
      if (!copied) throw new Error('The copy in Documents could not be reset. Close the file and try again.');
      return drop(doc.file);
    }
    const state: State = { listing: LISTING, origins: doc.origins, deleted: doc.deleted, offered, copy: md5(encode(doc.xml)), from: md5(encode(doc.base)) };
    const held = await read(work, `${UPLOAD}/${doc.file}`);
    const heldBase = await read(work, `base/${doc.file}`);
    // What is on disk now, in case the copy below is never written.
    const last = held === null ? undefined : before.copy === md5(encode(held)) ? before : before.previous;
    // A save kept from before has its own base, which the file may no longer hold.
    const lastBase = last === before ? heldBase : before.previous?.base ?? heldBase;
    if (last) state.previous = { listing: last.listing, origins: last.origins, deleted: last.deleted, copy: last.copy, from: last.from, ...(lastBase !== null && (lastBase !== doc.base || lastBase !== heldBase) ? { base: lastBase } : {}) };
    await writeRecord(`state/${doc.file}.json`, state);
    // It changes only when the shared file does, and a save comes with every pause in typing.
    if (heldBase !== doc.base) await work.write(`base/${doc.file}`, encode(doc.base));
    await work.write(`${UPLOAD}/${doc.file}`, encode(doc.xml));
  };

  const synced = async (file: string): Promise<string> => {
    const xml = await read(library, `customsets/${file}`);
    if (xml === null) throw new Error(`${file} is no longer in the card folder.`);
    return xml;
  };

  const open = async (file: string): Promise<Opened> => {
    const copy = await read(work, `${UPLOAD}/${file}`);
    // Read when there is something to say, which a copy dropped since does not change.
    const damaged = (): { damaged?: true } => (untold.has(file) ? { damaged: true } : {});
    if (copy === null) return { doc: freshDoc(file, await synced(file)), incoming: 'none', ...damaged() };
    const theirs = await read(library, `customsets/${file}`);
    const state = await readState(file);
    let base = (await read(work, `base/${file}`)) ?? theirs ?? copy;
    const sum = md5(encode(copy));
    // The last save did not get as far as the copy: the one before it is what the copy belongs to.
    const before = state.copy !== sum || state.from !== md5(encode(base)) ? state.previous : undefined;
    const kept = before?.copy === sum ? before : state;
    if (before?.copy === sum) base = before.base ?? base;
    // Unless it is an upload that was undone and has not come back yet.
    if (copy === theirs && !(base === theirs && state.offered.length > 0)) {
      // While its damaged record cannot be kept, the copy stays for a later time; it is the shared file already.
      if (await ensureKept(`state/${file}.json`).then(() => true, () => false)) await drop(file);
      return { doc: freshDoc(file, copy), incoming: 'arrived', ...damaged() };
    }
    let doc: SetDoc = { file, xml: copy, base, origins: kept.origins, ...(kept.deleted ? { deleted: kept.deleted } : {}) };
    const rebuilt = (): SetDoc => rebase({ file, xml: copy, base, origins: [] }, base);
    if (kept.copy !== sum || kept.from !== md5(encode(base))) doc = rebuilt();
    else {
      const placed = kept.listing !== LISTING ? fromFormer(doc) : inPlace(doc) ? doc : null;
      if (!placed) {
        // As good as damaged: kept, and said.
        const path = `state/${file}.json`;
        await keepAside(path, (await work.read(path)).bytes).catch(() => {});
        untold.add(file);
      }
      doc = placed ?? rebuilt();
    }
    if (theirs === null || theirs === doc.base) return { doc, incoming: 'none', ...damaged() };
    if (state.offered.includes(md5(encode(theirs)))) {
      const next = rebase(doc, theirs);
      await write(next);
      return { doc: next, incoming: 'none', ...damaged() };
    }
    return { doc, incoming: 'conflict', ...damaged() };
  };

  return {
    async sets() {
      const mine = new Set(await files(work, UPLOAD));
      const names = [...new Set([...(await files(library, 'customsets')), ...mine])].sort((a, b) => a.localeCompare(b));
      return Promise.all(names.map(async (file) => {
        const editable = await read(library, `customsets/${file}`).then(() => true, () => false);
        // Opening it drops a copy whose upload has arrived.
        if (mine.has(file)) await inTurn(() => open(file)).catch(() => {});
        const copy = await read(work, `${UPLOAD}/${file}`).catch(() => '');
        const changedHere = copy !== null && copy !== (await read(library, `customsets/${file}`).catch(() => null));
        return { file, changed: changedHere, editable };
      }));
    },
    open: (file) => inTurn(() => open(file)),
    shown: (file) => void untold.delete(file),
    groups: (file) => inTurn(async () => {
      const found = await readRecord<Groups>(`groups/${file}.json`, isGroups);
      return found === null || found === 'damaged' ? noGroups() : found;
    }),
    saveGroups: (file, groups) => inTurn(() => writeRecord(`groups/${file}.json`, groups)),
    save: (doc) => inTurn(() => write(doc)),
    renames: () => inTurn(async () => {
      const found = await readRecord<Rename[]>('renames/pending.json', isRenames);
      return found === null || found === 'damaged' ? [] : found;
    }),
    saveRenames: (renames) => inTurn(() => writeRecord('renames/pending.json', renames)),
    discard: (file) => inTurn(async () => {
      const xml = await synced(file);
      // First, or the second copy would keep what was thrown away with nothing left to mend it.
      if (copies && (await copies.list('')).some((e) => e.name === file) && !(await copyOut(file, xml))) throw new Error('The copy in Documents could not be reset, so nothing was discarded. Close the file and try again.');
      await drop(file, true);
      untold.delete(file);
      return freshDoc(file, xml);
    }),
    keep: (doc) => inTurn(async () => {
      const next = rebase(doc, await synced(doc.file));
      await write(next);
      return next;
    }),
    offerUpload: () => inTurn(async () => {
      const offer: { files: string[]; held: string[]; uncopied?: boolean } = { files: [], held: [] };
      for (const file of (await files(work, UPLOAD)).sort((a, b) => a.localeCompare(b))) {
        const { incoming } = await open(file);
        if (incoming === 'conflict') offer.held.push(file);
        if (incoming !== 'none' || (await read(work, `${UPLOAD}/${file}`)) === null) continue;
        const state = await readState(file);
        const sum = md5((await work.read(`${UPLOAD}/${file}`)).bytes);
        state.offered = [...state.offered.filter((s) => s !== sum), sum].slice(-OFFERED_KEPT);
        await writeRecord(`state/${file}.json`, state);
        offer.files.push(file);
        if (!(await copyOut(file, (await read(work, `${UPLOAD}/${file}`))!))) offer.uncopied = true;
      }
      return offer;
    }),
  };
}
