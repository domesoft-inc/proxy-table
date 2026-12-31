import { describe, expect, it } from 'vitest';
import { createShrink, SHOWN_WIDTH, SHRINK_ABOVE_BYTES, TABLE_WIDTH } from './shrinkImage.js';

const blob = (bytes: number): Blob => new Blob([new Uint8Array(bytes)]);

/** A decoder that says every file is `width` wide, and an encoder that gives ten bytes a pixel of width. */
function drawing(width: number, options: { encoded?: number; fail?: boolean } = {}) {
  const log = { widths: [] as number[], open: 0, most: 0, now: 0 };
  const bitmap = (w: number) => {
    log.open++;
    return { width: w, height: w * 1.4, close: () => void log.open-- };
  };
  return {
    log,
    async bitmap() {
      log.most = Math.max(log.most, ++log.now);
      await new Promise((r) => setTimeout(r, 0));
      log.now--;
      if (options.fail) throw new Error('not a picture');
      return bitmap(width);
    },
    async resize(_from: unknown, w: number) {
      log.widths.push(w);
      return bitmap(w);
    },
    encode: async (from: { width: number }) => blob(options.encoded ?? from.width * 10),
  };
}

describe('the pictures shown for a card file', () => {
  it('are a screen-size copy and a table-size copy of a wide one, and every bitmap is let go', async () => {
    const d = drawing(1500);
    const shown = await createShrink(d)!(blob(SHRINK_ABOVE_BYTES + 1));
    expect([shown.full.size, shown.table.size]).toEqual([SHOWN_WIDTH * 10, TABLE_WIDTH * 10]);
    expect(d.log.open).toBe(0);
  });

  it('go by how wide the picture is, not by how small its file is', async () => {
    const small = blob(90_000);
    const shown = await createShrink(drawing(1500))!(small);
    expect(shown.full).not.toBe(small);
    // Even where the copy is a larger file: the browser holds the pixels, not the file.
    const tiny = blob(100);
    expect((await createShrink(drawing(1500))!(tiny)).full).not.toBe(tiny);
  });

  it('is the file itself to read by when it is no wider than the screen needs, with a smaller copy for the table', async () => {
    const d = drawing(488);
    const file = blob(90_000);
    const shown = await createShrink(d)!(file);
    expect(shown.full).toBe(file);
    expect(d.log.widths).toEqual([TABLE_WIDTH]);
    const little = await createShrink(drawing(TABLE_WIDTH))!(file);
    expect(little).toEqual({ full: file, table: file });
  });

  it('is written again when the file is heavy, if that makes it smaller', async () => {
    const heavy = blob(SHRINK_ABOVE_BYTES * 2);
    expect((await createShrink(drawing(600))!(heavy)).full.size).toBe(6000);
    expect((await createShrink(drawing(600, { encoded: SHRINK_ABOVE_BYTES * 3 }))!(heavy)).full).toBe(heavy);
  });

  it('is the file itself when it is not a picture', async () => {
    const file = blob(SHRINK_ABOVE_BYTES * 2);
    expect(await createShrink(drawing(1500, { fail: true }))!(file)).toEqual({ full: file, table: file });
  });

  it('works on a few at a time, and every one is answered', async () => {
    const d = drawing(1500);
    const shrink = createShrink(d)!;
    const shown = await Promise.all(Array.from({ length: 20 }, () => shrink(blob(10))));
    expect(shown.every((s) => s.table.size === TABLE_WIDTH * 10)).toBe(true);
    expect(d.log.most).toBeLessThanOrEqual(3);
  });

  it('is not offered where the browser cannot draw pictures', () => {
    expect(createShrink(null)).toBeNull();
  });
});
