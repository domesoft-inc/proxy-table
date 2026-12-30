// Rules text set out the way a saga, a class or a leveler prints it. Only for the drawing: the text
// itself is not changed.
import { parseCost } from './cost.js';

export type Shaped =
  | { kind: 'line'; text: string }
  | { kind: 'break' }
  | { kind: 'chapter'; numbers: string[]; text: string }
  | { kind: 'level'; cost: string; level: string; lines: string[] }
  | { kind: 'tier'; range: string; pt: string; lines: string[] };

const CHAPTER = /^([IVX]+(?:\s*,\s*[IVX]+)*)\s*[—–-]\s+(.*)$/;
const LEVEL = /^([^:\s]+)\s*:\s*Level\s+(\d+)$/i;
const TIER = /^LEVEL\s+(\d+(?:\s*-\s*\d+|\+)?)$/i;

export function shapeText(text: string, typeLine: string): Shaped[] {
  const saga = /\bsaga\b/i.test(typeLine);
  const classy = /\bclass\b/i.test(typeLine);
  const out: Shaped[] = [];
  /** The level or tier the next lines belong to. */
  let open: Extract<Shaped, { kind: 'level' | 'tier' }> | null = null;
  for (const line of text.split('\n').map((l) => l.trim()).filter((l) => l !== '')) {
    const chapter = saga ? CHAPTER.exec(line) : null;
    const header = classy ? LEVEL.exec(line) : null;
    const level = header && parseCost(header[1]!) ? header : null;
    const tier = TIER.exec(line);
    if (line === '---') {
      open = null;
      out.push({ kind: 'break' });
    } else if (chapter) out.push({ kind: 'chapter', numbers: chapter[1]!.split(/\s*,\s*/), text: chapter[2]! });
    else if (level) out.push((open = { kind: 'level', cost: level[1]!, level: level[2]!, lines: [] }));
    else if (tier) out.push((open = { kind: 'tier', range: tier[1]!, pt: '', lines: [] }));
    else if (open?.kind === 'tier' && open.pt === '' && /^[\d*+]+\/[\d*+]+$/.test(line)) open.pt = line;
    else if (open) open.lines.push(line);
    else out.push({ kind: 'line', text: line });
  }
  return out;
}
