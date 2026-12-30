// A double-faced card is two <card> blocks, a front and a back, that name each other with
// <related attach="transform">.
import { readFields, writeFields } from './fields.js';
import { cardBlocks, replaceBlock, tagsOnly } from './setFile.js';
import { unescapeXml as unescape } from './xmlText.js';

// A comment is matched too, so that a link inside one is passed over. A link's name may hold one.
// Tempered, so that a comment ends at its first closing mark even when the match is retried.
const COMMENT = '<!--(?:(?!-->)[\\s\\S])*-->';
const LINK = new RegExp(`${COMMENT}|(?:\\r?\\n[ \\t]*)?<related\\s[^>]*attach="transform"[^>]*>((?:${COMMENT}|[^<])*)</related>`, 'g');
const nameIn = (text: string): string => unescape(text.replace(new RegExp(COMMENT, 'g'), ''));
const escape = (text: string): string => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const linksOf = (block: string): string[] => [...block.matchAll(LINK)].flatMap((m) => (m[1] === undefined ? [] : [nameIn(m[1])]));
const same = (a: string, b: string): boolean => a.trim() === b.trim();

/** The names of the other faces of the card at `index`, whichever of the two holds the link. */
export function otherFaces(file: string, index: number): string[] {
  const blocks = cardBlocks(file);
  const me = blocks[index]!;
  const naming = blocks.filter((b, i) => i !== index && linksOf(b.xml).some((n) => same(n, me.name)));
  const names = [...linksOf(me.xml), ...naming.map((b) => b.name)];
  return names.filter((name, i) => names.findIndex((n) => same(n, name)) === i);
}

/** Where the cards `has` picks are, and every other face of theirs. */
export function withFaces(file: string, has: (name: string) => boolean): Set<number> {
  const cards = cardBlocks(file).map((b) => ({ name: b.name.trim(), links: linksOf(b.xml).map((n) => n.trim()), picked: has(b.name) }));
  const names = new Set(cards.filter((c) => c.picked).map((c) => c.name));
  const linked = new Set(cards.filter((c) => c.picked).flatMap((c) => c.links));
  return new Set(cards.flatMap((c, i) => (c.picked || linked.has(c.name) || c.links.some((n) => names.has(n)) ? [i] : [])));
}

function withLink(block: string, name: string): string {
  if (linksOf(block).some((n) => same(n, name))) return block;
  const eol = block.includes('\r\n') ? '\r\n' : '\n';
  const at = tagsOnly(block).search(/(\r?\n[ \t]*)?(<tablerow>|<\/card>)/);
  return `${block.slice(0, at)}${eol}      <related attach="transform">${escape(name)}</related>${block.slice(at)}`;
}

function change(file: string, index: number, code: string, side: 'front' | 'back', layout: string, edit: (block: string) => string): string {
  const block = cardBlocks(file)[index]!.xml;
  const written = writeFields(block, { ...readFields(block, code), side, layout }, code);
  return replaceBlock(file, index, edit(written));
}

export function linkFaces(file: string, front: number, back: number, code: string): string {
  const blocks = cardBlocks(file);
  const layout = readFields(blocks[front]!.xml, code).layout === 'modal_dfc' ? 'modal_dfc' : 'transform';
  const first = change(file, front, code, 'front', layout, (b) => withLink(b, blocks[back]!.name));
  return change(first, back, code, 'back', layout, (b) => withLink(b, blocks[front]!.name));
}

/** Both cards become ordinary one-sided cards again. */
export function unlinkFaces(file: string, index: number, code: string): string {
  const me = cardBlocks(file)[index]!.name;
  const others = otherFaces(file, index);
  const without = (names: string[]) => (block: string): string =>
    block.replace(LINK, (whole, name: string | undefined) => (name !== undefined && names.some((n) => same(n, nameIn(name))) ? '' : whole));
  let out = change(file, index, code, 'front', 'normal', without(others));
  cardBlocks(out).forEach((block, i) => {
    if (i !== index && others.some((n) => same(n, block.name))) out = change(out, i, code, 'front', 'normal', without([me]));
  });
  return out;
}
