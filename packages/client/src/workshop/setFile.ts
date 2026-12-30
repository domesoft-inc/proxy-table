// A set file edited as text, one <card> block at a time, so that everything not being edited stays
// byte for byte as it was.
import { parseCardDatabase, validateXml } from '@proxytable/shared';
import { unescapeXml } from './xmlText.js';

export interface Block {
  start: number;
  end: number;
  xml: string;
  name: string;
}

/** Comments overwritten with spaces: the same length, so positions still fit the file. */
const uncommented = (file: string): string => file.replace(/<!--[\s\S]*?-->/g, (c) => ' '.repeat(c.length));
/** Reading a name means parsing the block, and every change reads every name again: they are remembered. */
const names = new Map<string, string>();
function nameOf(block: string): string {
  let name = names.get(block);
  if (name === undefined) {
    name = parseCardDatabase(`<cockatrice_carddatabase version="4"><cards>${block}</cards></cockatrice_carddatabase>`)[0]?.name ?? '';
    names.set(block, name);
  }
  return name;
}

export function cardBlocks(file: string): Block[] {
  return [...uncommented(file).matchAll(/<card>[\s\S]*?<\/card>/g)].map((m) => {
    const start = m.index;
    const end = start + m[0].length;
    const xml = file.slice(start, end);
    return { start, end, xml, name: nameOf(xml) };
  });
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
    at = uncommented(file).lastIndexOf('</cards>');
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
  if (!text.startsWith('<card>') || !text.endsWith('</card>')) return 'It has to start with <card> and end with </card>.';
  if ((uncommented(text).match(/<card>/g) ?? []).length !== 1) return 'Only one card can be edited at a time.';
  if (/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/.test(uncommented(text))) return 'Write & as &amp;.';
  const broken = validateXml(text);
  if (broken) return broken;
  return nameOf(text).trim() === '' ? 'The card needs a name.' : null;
}
