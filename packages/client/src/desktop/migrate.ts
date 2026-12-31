// "I already have these cards": takes what the shared folder wants from a Cockatrice folder on this
// computer instead of downloading it. A picture is recognised by its content, not its name, so a
// card renamed in the shared folder is still found. Decks, and the stock card and token lists, are
// copied too when the app has none of that name yet. The Cockatrice folder is only read.
import { findDirectory, listDirectory, resolveCockatriceRoot, type DirHandleLike, type FileHandleLike } from '../fs/cockatriceFolder.js';
import { planSync, safeName, type Manifest } from './cardSync.js';
import type { Disk } from './disk.js';
import { md5 } from './md5.js';
import { landed, writeState, type SyncState } from './syncRun.js';

export interface MigrateResult {
  /** Pictures and set files the shared folder lists that were found here. */
  matched: number;
  /** Decks and card lists copied. */
  copied: string[];
}

async function filesIn(dir: DirHandleLike | null): Promise<FileHandleLike[]> {
  if (!dir) return [];
  return [...(await listDirectory(dir)).values()].filter((entry): entry is FileHandleLike => entry.kind === 'file');
}

export async function migrateFrom(
  picked: DirHandleLike,
  manifest: Manifest,
  state: SyncState,
  disk: Disk,
  onProgress: (done: number, total: number) => void = () => {},
): Promise<MigrateResult> {
  const source = await resolveCockatriceRoot(picked);
  const result: MigrateResult = { matched: 0, copied: [] };
  // What is still wanted, by checksum; and the sizes, so a file that cannot match is never read.
  const wanted = new Map<string, string[]>();
  const sizes = new Set<number>();
  for (const item of planSync(manifest, state).download) {
    wanted.set(item.md5, [...(wanted.get(item.md5) ?? []), item.path]);
    sizes.add(item.size);
  }
  const candidates: FileHandleLike[] = [...(await filesIn(source)).filter((f) => /^(cards|tokens)\.xml$/i.test(f.name)), ...(await filesIn(await findDirectory(source, 'customsets')))];
  const custom = await findDirectory(source, 'pics', 'CUSTOM');
  if (custom) {
    for (const entry of (await listDirectory(custom)).values()) if (entry.kind === 'directory') candidates.push(...(await filesIn(entry)));
  }
  let done = 0;
  for (const handle of candidates) {
    onProgress(done++, candidates.length);
    if (wanted.size === 0) break;
    const file = await handle.getFile();
    if (!sizes.has(file.size)) continue;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const paths = wanted.get(md5(bytes));
    if (!paths) continue;
    for (const path of paths) {
      await disk.write(path, bytes);
      landed(state, path, md5(bytes));
      result.matched++;
    }
    wanted.delete(md5(bytes));
  }
  onProgress(candidates.length, candidates.length);
  if (result.matched > 0) await writeState(disk, state);

  // Decks and the stock lists: the player's own, never replaced once the app has them.
  const copy = async (handle: FileHandleLike, to: string): Promise<void> => {
    await disk.write(to, new Uint8Array(await (await handle.getFile()).arrayBuffer()));
    result.copied.push(to);
  };
  const here = async (dir: string): Promise<Set<string>> => new Set((await disk.list(dir)).map((e) => e.name.toLowerCase()));
  const decks = await here('decks');
  for (const deck of await filesIn(await findDirectory(source, 'decks'))) {
    if (/\.cod$/i.test(deck.name) && safeName(deck.name) && !decks.has(deck.name.toLowerCase())) await copy(deck, `decks/${deck.name}`);
  }
  const top = await here('');
  for (const list of await filesIn(source)) {
    const name = list.name.toLowerCase();
    if ((name === 'cards.xml' || name === 'tokens.xml') && !top.has(name)) await copy(list, name);
  }
  return result;
}
