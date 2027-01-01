// Custom playmats: what travels between client and server, and the one check both sides apply to it.
// A mat is a preset id from a fixed list or a base64 data: image, small when it is a still picture and
// larger when it is a moving one (GIF or animated WebP), which cannot be redrawn. Images are accepted only
// when the text matches the data: URL pattern, the bytes start like the declared type, and the
// picture's own header gives it a sane size.

export const PLAYMAT_PRESETS = ['forest', 'ocean', 'ember', 'nebula', 'parchment', 'slate'] as const;
export type PlaymatPreset = (typeof PLAYMAT_PRESETS)[number];
export type PlaymatFit = 'cover' | 'contain';

export type Playmat =
  | { kind: 'preset'; id: PlaymatPreset; fit: PlaymatFit }
  | { kind: 'image'; data: string; fit: PlaymatFit };

export const PLAYMAT_LIMITS = {
  /** Largest still picture (the bytes behind the base64). */
  maxImageBytes: 256 * 1024,
  /** Largest moving picture, which travels as the file it is. */
  maxMovingBytes: 4 * 1024 * 1024,
  /** Largest width or height. Uploads are scaled to 1600; this only stops decompression bombs. */
  maxPixels: 4096,
  /** Largest width or height of a moving picture: it cannot be scaled down, and every frame of it takes memory. */
  maxMovingPixels: 1080,
  /** Largest `playmat` message: the base64 of the largest picture plus its envelope. */
  maxMessageBytes: Math.ceil((4 * 1024 * 1024) / 3) * 4 + 1024,
} as const;

const DATA_URL = /^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$/;

type Size = { width: number; height: number };

const be16 = (b: Uint8Array, at: number): number => (b[at]! << 8) | b[at + 1]!;
const le16 = (b: Uint8Array, at: number): number => b[at]! | (b[at + 1]! << 8);
const le24 = (b: Uint8Array, at: number): number => le16(b, at) | (b[at + 2]! << 16);
const ascii = (b: Uint8Array, at: number, text: string): boolean => [...text].every((c, i) => b[at + i] === c.charCodeAt(0));

function pngSize(b: Uint8Array): Size | null {
  if (b.length < 33 || b[0] !== 0x89 || !ascii(b, 1, 'PNG\r\n\x1a\n') || !ascii(b, 12, 'IHDR')) return null;
  return { width: be16(b, 16) * 0x10000 + be16(b, 18), height: be16(b, 20) * 0x10000 + be16(b, 22) };
}

function jpegSize(b: Uint8Array): Size | null {
  if (b[0] !== 0xff || b[1] !== 0xd8 || b[2] !== 0xff) return null;
  let at = 2;
  while (at + 9 < b.length) {
    if (b[at] !== 0xff) return null;
    const marker = b[at + 1]!;
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    // Start of frame, any coding; C4, C8 and CC are tables and extensions, not frames.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: be16(b, at + 5), width: be16(b, at + 7) };
    }
    if (marker === 0xd9 || marker === 0xda) return null;
    at += 2 + be16(b, at + 2);
  }
  return null;
}

function gifSize(b: Uint8Array): Size | null {
  if (b.length < 13 || !(ascii(b, 0, 'GIF87a') || ascii(b, 0, 'GIF89a'))) return null;
  return { width: le16(b, 6), height: le16(b, 8) };
}

/** Whether a file starting with these bytes is a moving picture: a GIF, or a WebP that says it is animated. */
export function isMovingPicture(b: Uint8Array): boolean {
  if (ascii(b, 0, 'GIF87a') || ascii(b, 0, 'GIF89a')) return true;
  return ascii(b, 0, 'RIFF') && ascii(b, 8, 'WEBPVP8X') && (b[20]! & 2) !== 0;
}

/** The same question about a data: URL that passed isPlaymatImage. */
export function isMovingImage(data: string): boolean {
  const start = data.indexOf(',') + 1;
  return isMovingPicture(Uint8Array.from(atob(data.slice(start, start + 32)), (c) => c.charCodeAt(0)));
}

function webpSize(b: Uint8Array): Size | null {
  if (b.length < 30 || !ascii(b, 0, 'RIFF') || !ascii(b, 8, 'WEBP')) return null;
  if (ascii(b, 12, 'VP8 ')) return { width: le16(b, 26) & 0x3fff, height: le16(b, 28) & 0x3fff };
  if (ascii(b, 12, 'VP8L') && b[20] === 0x2f) {
    const bits = (le24(b, 21) | (b[24]! << 24)) >>> 0;
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (ascii(b, 12, 'VP8X')) return { width: le24(b, 24) + 1, height: le24(b, 27) + 1 };
  return null;
}

/** Whether this is a data: URL that may be shown as a playmat. */
export function isPlaymatImage(data: unknown): data is string {
  if (typeof data !== 'string' || data.length > PLAYMAT_LIMITS.maxMessageBytes) return false;
  const match = DATA_URL.exec(data);
  if (!match) return false;
  const [, type, base64] = match as unknown as [string, 'png' | 'jpeg' | 'webp' | 'gif', string];
  if (base64.length % 4 !== 0) return false;
  const length = (base64.length / 4) * 3 - (base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0);
  const moving = isMovingImage(data);
  if (length > (moving ? PLAYMAT_LIMITS.maxMovingBytes : PLAYMAT_LIMITS.maxImageBytes)) return false;
  // Every size is near the start, but a JPEG's can follow long notes; only a still one may be read whole.
  const binary = atob(type === 'jpeg' ? base64 : base64.slice(0, 64));
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  const size = { png: pngSize, jpeg: jpegSize, webp: webpSize, gif: gifSize }[type](bytes);
  const fits = (n: number): boolean => n >= 1 && n <= (moving ? PLAYMAT_LIMITS.maxMovingPixels : PLAYMAT_LIMITS.maxPixels);
  return size !== null && fits(size.width) && fits(size.height);
}

/** The mat in `value` rebuilt from its checked fields only, or null when it is not an acceptable mat. */
export function parsePlaymat(value: unknown): Playmat | null {
  if (typeof value !== 'object' || value === null) return null;
  const m = value as Record<string, unknown>;
  const fit = m.fit;
  if (fit !== 'cover' && fit !== 'contain') return null;
  if (m.kind === 'preset') {
    const id = PLAYMAT_PRESETS.find((p) => p === m.id);
    return id ? { kind: 'preset', id, fit } : null;
  }
  if (m.kind === 'image' && isPlaymatImage(m.data)) return { kind: 'image', data: m.data, fit };
  return null;
}
