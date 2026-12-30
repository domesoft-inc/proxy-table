// A set file edited as text, one <card> block at a time, so that everything not being edited stays
// byte for byte as it was.
import { parseCardDatabase, validateXml } from '@proxytable/shared';
import { remembered } from './remembered.js';
import { unescapeXml } from './xmlText.js';

export interface Block {
  start: number;
  end: number;
  xml: string;
  name: string;
}

/** Comments and CDATA overwritten with spaces, as a tag in them is text: the same length, so positions still fit the file. */
export const tagsOnly = (file: string): string => file.replace(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>/g, (c) => ' '.repeat(c.length));
/** Reading a name means parsing the block, and every change reads every name again: they are remembered. */
const names = remembered<string>();
const nameOf = (block: string): string =>
  names(block, () => parseCardDatabase(`<cockatrice_carddatabase version="4"><cards>${block}</cards></cockatrice_carddatabase>`)[0]?.name ?? '');

/** A card's opening tag; a hand-written one may say more than `<card>`. */
export const CARD_OPEN = /<card(?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*\s*>/;
const CARD_TAG = new RegExp(`${CARD_OPEN.source}|</card>`, 'g');

/** The closed cards of a file. One that is not closed is left out, and does not take the next with it. */
export function cardBlocks(file: string): Block[] {
  const blocks: Block[] = [];
  let start = -1;
  for (const tag of tagsOnly(file).matchAll(CARD_TAG)) {
    if (tag[0] !== '</card>') {
      start = tag.index;
      continue;
    }
    if (start < 0) continue;
    const end = tag.index + tag[0].length;
    const xml = file.slice(start, end);
    blocks.push({ start, end, xml, name: nameOf(xml) });
    start = -1;
  }
  return blocks;
}

/**
 * Where the cards that versions up to 0.1.21 listed are in `cardBlocks`: they knew only `<card>` as
 * an opening tag, and took a tag in CDATA for a real one. Null when one of theirs is none of these.
 */
export function formerPlaces(file: string): number[] | null {
  const blocks = cardBlocks(file);
  const listed = file.replace(/<!--[\s\S]*?-->/g, (c) => ' '.repeat(c.length)).matchAll(/<card>[\s\S]*?<\/card>/g);
  const places = [...listed].map((m) => blocks.findIndex((b) => b.start === m.index || b.end === m.index + m[0].length));
  return places.includes(-1) || new Set(places).size < places.length ? null : places;
}

/** What to say when the game reads other cards from a file than the ones listed here; null when it does not. */
export function misread(file: string): string | null {
  const listed = cardBlocks(file).map((b) => b.name).filter((name) => name.trim() !== '');
  let read: string[] = [];
  try {
    read = parseCardDatabase(file).map((c) => c.name);
  } catch {
    // Read as nothing.
  }
  if (listed.length === read.length && listed.every((name, i) => name === read[i])) return null;
  const why = validateXml(file);
  return `A card in this file is not written properly, so cards may be missing here and in the game. The file has to be mended in a text editor.${why === null ? '' : ` ${why}`}`;
}

export function setCode(file: string): string | undefined {
  return unescapeXml(/<sets>\s*<set>[\s\S]*?<name>([^<]*)<\/name>/.exec(file.replace(/<!--[\s\S]*?-->/g, ''))?.[1] ?? '').trim() || undefined;
}

const eolOf = (file: string): string => (file.includes('\r\n') ? '\r\n' : '\n');
const lineStart = (file: string, at: number): number => file.lastIndexOf('\n', at - 1) + 1;

function blockAt(file: string, index: number): Block {
  const block = cardBlocks(file)[index];
  if (!block) throw new Error(`There is no card ${index} in this set file.`);
  return block;
}

export function replaceBlock(file: string, index: number, block: string): string {
  const { start, end } = blockAt(file, index);
  return file.slice(0, start) + block + file.slice(end);
}

/** Takes the card's whole line or lines, when nothing else shares them. */
export function removeBlock(file: string, index: number): string {
  let { start, end } = blockAt(file, index);
  const line = lineStart(file, start);
  const next = /^[ \t]*\r?\n/.exec(file.slice(end));
  if (file.slice(line, start).trim() === '' && next) {
    start = line;
    end += next[0].length;
  }
  return file.slice(0, start) + file.slice(end);
}

/** Puts a block on its own line before card `before`; the card count appends it. */
export function insertBlock(file: string, before: number, block: string): string {
  const blocks = cardBlocks(file);
  const eol = eolOf(file);
  const before0 = blocks[0] ? file.slice(lineStart(file, blocks[0].start), blocks[0].start) : null;
  const indent = before0 !== null && before0.trim() === '' ? before0 : '    ';
  let at = blocks[before]?.start;
  if (at === undefined) {
    at = tagsOnly(file).lastIndexOf('</cards>');
    if (at < 0) throw new Error('This set file has no list of cards.');
  }
  const line = lineStart(file, at);
  const ownLine = file.slice(line, at).trim() === '';
  const where = ownLine ? line : at;
  return `${file.slice(0, where)}${ownLine ? '' : eol}${indent}${block}${eol}${file.slice(where)}`;
}

/** Why a block typed by hand may not go into a set file; null when it may. */
export function checkBlock(block: string): string | null {
  const text = block.trim();
  if (tagsOnly(text).search(CARD_OPEN) !== 0 || !text.endsWith('</card>')) return 'It has to start with <card> and end with </card>.';
  if ((tagsOnly(text).match(/<card(?=[\s/>])/g) ?? []).length !== 1) return 'Only one card can be edited at a time.';
  if (/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/.test(tagsOnly(text))) return 'Write & as &amp;.';
  const broken = validateXml(text);
  if (broken) return broken;
  return nameOf(text).trim() === '' ? 'The card needs a name.' : null;
}
