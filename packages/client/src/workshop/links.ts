// Cards name each other in <related> and <reverse-related> (a card and its tokens, or its other
// face). When a card is renamed those names follow it, in every set.
import { renameReferences } from './mentions.js';
import { cardBlocks, replaceBlock } from './setFile.js';
import type { Workshop } from './store.js';
import { escapeXml as escape, unescapeXml as unescape } from './xmlText.js';


/** The file with every link to `from` naming `to`, and the cards that were touched. */
export function relinkXml(file: string, from: string, to: string, others: readonly string[] = []): { xml: string; cards: string[] } {
  const known = [...others, ...cardBlocks(file).map((b) => b.name)];
  let xml = file;
  const cards: string[] = [];
  cardBlocks(file).forEach((block, i) => {
    const next = renameReferences(block.xml, from, to, known).replace(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|(<(related|reverse-related)(?:\s[^>]*)?>)([^<]*)(<\/\2>)/g, (whole, open: string | undefined, _tag, name: string, close: string) =>
      // A comment or CDATA is matched only to be stepped over.
      open !== undefined && unescape(name).trim() === from.trim() ? `${open}${escape(to)}${close}` : whole);
    if (next === block.xml) return;
    xml = replaceBlock(xml, i, next);
    cards.push(block.name);
  });
  return { xml, cards };
}

/**
 * The same across sets, saved into the workshop's copies; returns the cards that were touched. The
 * rename is written down first and struck off set by set, so one that fails is finished later.
 */
export async function relinkSets(workshop: Workshop, files: readonly string[], from: string, to: string, onScreen = ''): Promise<string[]> {
  if (files.length > 0) await workshop.saveRenames([...(await workshop.renames()), { from, to, files: [...files] }]);
  return finishRenames(workshop, onScreen);
}

/** `onScreen` is left for later: the screen holds its own copy, which would be saved over the rename. */
export async function finishRenames(workshop: Workshop, onScreen = ''): Promise<string[]> {
  const touched: string[] = [];
  const pending = await workshop.renames();
  if (pending.length === 0) return touched;
  const listed = await workshop.sets();
  const sets = listed.filter((s) => s.editable).map((s) => s.file);
  const names: string[] = [];
  for (const file of sets) names.push(...cardBlocks((await workshop.open(file)).doc.xml).map((b) => b.name));
  for (const rename of pending) {
    for (const file of [...rename.files]) {
      if (file === onScreen) continue;
      // A set that is there and cannot be read is tried again; one that is gone has nothing left to rename.
      if (!sets.includes(file) && listed.some((s) => s.file === file)) continue;
      if (sets.includes(file)) {
        const { doc } = await workshop.open(file);
        const { xml, cards } = relinkXml(doc.xml, rename.from, rename.to, names);
        if (cards.length > 0) {
          await workshop.save({ ...doc, xml });
          touched.push(...cards);
        }
      }
      rename.files.splice(rename.files.indexOf(file), 1);
      await workshop.saveRenames(pending.filter((r) => r.files.length > 0));
    }
  }
  return touched;
}
