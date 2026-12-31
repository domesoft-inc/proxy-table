// Reads docs/PATCH-NOTES.md, the one place the notes are written, into what the "What's new" window
// shows. Only the Markdown those notes use: headings, lists (one inside another), bold and code.
import { compareVersions } from '@proxytable/shared';

export interface VersionNotes {
  version: string;
  lines: string[];
}

/** The heading of what is not released yet. */
const NEXT = /^\[?next version\b/i;

/**
 * The notes of each version up to `current`, newest first. What stands under "Next version" is
 * `current`'s own when that has no heading yet: a release need not touch the notes. Otherwise it
 * is about a version still to come, and left out.
 */
export function readNotes(text: string, current: string): VersionNotes[] {
  const found: { title: string; lines: string[] }[] = [];
  for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const title = /^## +(.+?) *$/.exec(line)?.[1];
    if (title !== undefined) found.push({ title, lines: [] });
    // What comes before the first version is about the file itself.
    else found.at(-1)?.lines.push(line);
  }
  const versionOf = (title: string): string | null => /^\[?(?:version )?v?(\d+(?:\.\d+)+)\b/i.exec(title)?.[1] ?? null;
  const released = found.some((f) => versionOf(f.title) === current);
  return found
    .flatMap(({ title, lines }) => {
      const version = NEXT.test(title) && !released ? current : versionOf(title);
      return version !== null && compareVersions(version, current) <= 0 && lines.some((l) => l.trim() !== '') ? [{ version, lines }] : [];
    })
    .sort((a, b) => compareVersions(b.version, a.version));
}

/** What is new for a player who last used `from`; null: some version before these notes, so only the newest are news. */
export function newsSince(notes: readonly VersionNotes[], from: string | null, current: string): VersionNotes[] {
  return notes.filter((n) => (from === null ? n.version === current : compareVersions(n.version, from) > 0));
}

/** Tells one version's notes from another's, whatever number they go by. */
export function markOf({ lines }: VersionNotes): string {
  let hash = 5381;
  for (const c of lines.map((l) => l.trim()).filter((l) => l !== '').join('\n')) hash = (hash * 33 + c.codePointAt(0)!) % 4294967296;
  return hash.toString(36);
}

export type Block = { k: 'heading' | 'text'; text: string } | { k: 'list'; items: Item[] };
export interface Item {
  text: string;
  items: Item[];
}

/** The lines of one version as headings, paragraphs and lists. A line that starts nothing new goes on with the one before it. */
export function blocksOf(lines: readonly string[]): Block[] {
  const out: Block[] = [];
  /** What the next plain line is part of; null after an empty line. */
  let going: { text: string } | null = null;
  for (const line of lines) {
    const words = line.trim();
    if (words === '') {
      going = null;
      continue;
    }
    const heading = /^#{3,} +(.+)$/.exec(words)?.[1];
    const point = /^( *)[-*] +(.+)$/.exec(line);
    if (heading !== undefined) {
      out.push({ k: 'heading', text: heading });
      going = null;
    } else if (point) {
      const item: Item = { text: point[2]!.trim(), items: [] };
      let last = out.at(-1);
      if (last?.k !== 'list') out.push((last = { k: 'list', items: [] }));
      const above = point[1]!.length >= 2 ? last.items.at(-1) : undefined;
      (above?.items ?? last.items).push(item);
      going = item;
    } else if (going) going.text += ' ' + words;
    else {
      const text: Block = { k: 'text', text: words };
      out.push(text);
      going = text;
    }
  }
  return out;
}

/** A line's pieces: plain, **bold** or `code`. */
export function piecesOf(text: string): { k: 'plain' | 'bold' | 'code'; text: string }[] {
  return text
    .split(/(\*\*[^*]+\*\*|`[^`]+`)/)
    .filter((part) => part !== '')
    .map((part) => (/^\*\*[^*]+\*\*$/.test(part) ? { k: 'bold', text: part.slice(2, -2) } : /^`[^`]+`$/.test(part) ? { k: 'code', text: part.slice(1, -1) } : { k: 'plain', text: part }));
}
