// Cards name each other in <related> and <reverse-related> (a card and its tokens, or its other
// face). When a card is renamed those names follow it, in every set.
import { renameReferences } from './mentions.js';
import { cardBlocks, replaceBlock } from './setFile.js';
import type { Workshop } from './store.js';

const escape = (text: string): string => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const unescape = (text: string): string =>
  text.replace(/&(lt|gt|quot|apos|amp);/g, (_, name: string) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' })[name]!);

/** The file with every link to `from` naming `to`, and the cards that were touched. */
export function relinkXml(file: string, from: string, to: string, others: readonly string[] = []): { xml: string; cards: string[] } {
  const known = [...others, ...cardBlocks(file).map((b) => b.name)];
  let xml = file;
  const cards: string[] = [];
  cardBlocks(file).forEach((block, i) => {
    const next = renameReferences(block.xml, from, to, known).replace(/(<(related|reverse-related)(?:\s[^>]*)?>)([^<]*)(<\/\2>)/g, (whole, open: string, _tag, name: string, close: string) =>
      unescape(name).trim() === from.trim() ? `${open}${escape(to)}${close}` : whole);
    if (next === block.xml) return;
    xml = replaceBlock(xml, i, next);
    cards.push(block.name);
  });
  return { xml, cards };
}

/** The same across sets, saved into the workshop's copies; returns the cards that were touched. */
export async function relinkSets(workshop: Workshop, files: readonly string[], from: string, to: string): Promise<string[]> {
  const touched: string[] = [];
  for (const file of files) {
    const { doc } = await workshop.open(file);
    const { xml, cards } = relinkXml(doc.xml, from, to);
    if (cards.length === 0) continue;
    await workshop.save({ ...doc, xml });
    touched.push(...cards);
  }
  return touched;
}
