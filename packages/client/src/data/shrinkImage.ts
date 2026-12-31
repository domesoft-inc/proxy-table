// Card pictures made for printing are thousands of pixels wide; a screen shows a card a few hundred
// pixels wide. A browser keeps every picture it has shown decoded at the picture's own size, four bytes
// a pixel however small the file or the card on the table, and lets go of them late: a 1500 x 2100
// picture is 12 MB. So a wide picture is drawn once at screen size, by the browser's own decoder and
// off the page's thread, and once more at the size of a card on the table, and those copies are what
// is shown. The file on disk is never changed.

/** Wide enough to stay sharp in the zoomed view; the stock pictures shown beside these are 488 wide. */
export const SHOWN_WIDTH = 672;
/** For a card on the table, which is at most 180 wide: a quarter of the memory of the zoomed view's. */
export const TABLE_WIDTH = 336;
/** A larger file that is not too wide is written again, if that makes it smaller. */
export const SHRINK_ABOVE_BYTES = 350 * 1024;
const AT_ONCE = 3;

/** `table`: for a card on the table; `full`: for reading it, in the zoomed view. */
export type PictureSize = 'full' | 'table';
/** The pictures to show for a file. Both may be the same one. */
export type Shown = Readonly<Record<PictureSize, Blob>>;
export type Shrink = (file: Blob) => Promise<Shown>;

interface Bitmap {
  width: number;
  height: number;
  close?: () => void;
}
interface Drawing {
  /** The picture at its own size. */
  bitmap(file: Blob): Promise<Bitmap>;
  resize(bitmap: Bitmap, width: number): Promise<Bitmap>;
  encode(bitmap: Bitmap): Promise<Blob>;
}

/** The browser's own picture decoder and encoder; null where there is none (tests, very old browsers). */
function browserDrawing(): Drawing | null {
  if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas !== 'function') return null;
  return {
    bitmap: (file) => createImageBitmap(file),
    resize: (bitmap, width) => createImageBitmap(bitmap as ImageBitmap, { resizeWidth: width, resizeQuality: 'high' }),
    async encode(bitmap) {
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext('2d');
      if (!context) throw new Error('no canvas');
      context.drawImage(bitmap as ImageBitmap, 0, 0);
      // WebP keeps see-through corners, which JPEG would paint black.
      return canvas.convertToBlob({ type: 'image/webp', quality: 0.88 });
    },
  };
}

/**
 * Makes the function that gives the pictures to show for a file: copies no wider than each use of it
 * needs, or the file itself where it is no wider than that or cannot be read as a picture. A few are
 * worked on at a time, the rest wait their turn. Null when the browser cannot do it.
 */
export function createShrink(drawing: Drawing | null = browserDrawing()): Shrink | null {
  if (!drawing) return null;
  let running = 0;
  const queue: (() => void)[] = [];
  const turn = async (): Promise<void> => {
    if (running >= AT_ONCE) await new Promise<void>((go) => queue.push(go));
    running++;
  };
  const done = (): void => {
    running--;
    queue.shift()?.();
  };
  /** A copy this wide. */
  const copy = async (bitmap: Bitmap, width: number): Promise<Blob> => {
    const small = await drawing.resize(bitmap, width);
    try {
      return await drawing.encode(small);
    } finally {
      small.close?.();
    }
  };
  return async (file) => {
    await turn();
    try {
      const bitmap = await drawing.bitmap(file);
      try {
        let full = file;
        if (bitmap.width > SHOWN_WIDTH) full = await copy(bitmap, SHOWN_WIDTH);
        else if (file.size > SHRINK_ABOVE_BYTES) {
          const again = await drawing.encode(bitmap);
          if (again.size > 0 && again.size < file.size) full = again;
        }
        return { full, table: bitmap.width > TABLE_WIDTH ? await copy(bitmap, TABLE_WIDTH) : full };
      } finally {
        bitmap.close?.();
      }
    } catch {
      return { full: file, table: file };
    } finally {
      done();
    }
  };
}
