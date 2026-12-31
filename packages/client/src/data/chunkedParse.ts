import { parseCardDatabase, type Card } from '@proxytable/shared';

export interface ChunkedParseOptions {
  /** Cards per slice handed to the XML parser. Default 2000. */
  chunkSize?: number;
  /** Called after each slice with the share of the file read so far (0..1), and finally with 1. */
  onProgress?: (fraction: number) => void;
}

const CARDS_OPEN = /<cards(?:\s[^>]*)?>/;

/**
 * Parses a Cockatrice card database like `parseCardDatabase`, but a slice of cards at a time.
 * The 60 MB `cards.xml` then never exists as one huge parse tree (lower peak memory) and the
 * caller can show progress. Slices end at `</card>` (comments are skipped, so tokens.xml's
 * commented-out template is fine). Anything unexpected falls back to the whole-file parse.
 */
export function parseCardDatabaseChunked(xml: string, options: ChunkedParseOptions = {}): Card[] {
  const chunkSize = Math.max(1, Math.floor(options.chunkSize ?? 2000));
  const report = options.onProgress;

  const open = CARDS_OPEN.exec(xml);
  if (!open || open[0].endsWith('/>')) {
    report?.(1);
    return parseCardDatabase(xml);
  }

  const bodyStart = open.index + open[0].length;
  const bodyEnd = Math.max(bodyStart + 1, xml.lastIndexOf('</cards>'));
  const cards: Card[] = [];

  try {
    let chunkStart = bodyStart;
    let pos = bodyStart;
    let inChunk = 0;
    // Just past the last whole card: `pos` may be further on, past a comment after the end of the list.
    let cardEnd = bodyStart;

    const flush = (): void => {
      const slice = xml.slice(chunkStart, cardEnd);
      for (const card of parseCardDatabase(`<cockatrice_carddatabase><cards>${slice}</cards></cockatrice_carddatabase>`)) {
        cards.push(card);
      }
      chunkStart = cardEnd;
      inChunk = 0;
      report?.(Math.min(1, (cardEnd - bodyStart) / (bodyEnd - bodyStart)));
    };

    // The next comment at or after `pos`, or -1 for none. Looked up only when it is passed, never per
    // card: searching on from every card to the end of a 60 MB file with no comments would be quadratic.
    let nextComment = xml.indexOf('<!--', pos);

    for (;;) {
      const close = xml.indexOf('</card>', pos);
      if (close < 0) break;
      if (nextComment >= 0 && nextComment < close) {
        const commentEnd = xml.indexOf('-->', nextComment + 4);
        if (commentEnd < 0) break;
        pos = commentEnd + 3;
        nextComment = xml.indexOf('<!--', pos);
        continue;
      }
      pos = close + '</card>'.length;
      cardEnd = pos;
      inChunk++;
      if (inChunk >= chunkSize) flush();
    }
    if (inChunk > 0) flush();
  } catch {
    report?.(1);
    return parseCardDatabase(xml);
  }

  report?.(1);
  return cards;
}
