// One field of one card changed, or the reason it may not be.
import { cardBlocks, checkBlock } from './setFile.js';
import { editCard, type SetDoc } from './doc.js';
import { readFields, writeFields, type CardFields } from './fields.js';

export function applyChange<K extends keyof CardFields>(doc: SetDoc, index: number, key: K, value: CardFields[K], code: string): { doc: SetDoc; problem: string | null } {
  const before = cardBlocks(doc.xml)[index]!.xml;
  if (key === 'name' && String(value).trim() === '') return { doc, problem: 'A card needs a name.' };
  const next = writeFields(before, { ...readFields(before, code), [key]: value }, code);
  if (next === before) return { doc, problem: null };
  const problem = checkBlock(next);
  return problem === null ? { doc: editCard(doc, index, next), problem: null } : { doc, problem };
}
