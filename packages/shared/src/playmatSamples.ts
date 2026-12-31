// For tests only: data: URLs with real picture headers (and padding where the pixels would be).

function url(type: string, header: number[], total: number): string {
  const bytes = new Uint8Array(Math.max(total, header.length));
  bytes.set(header);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return `data:image/${type};base64,${btoa(binary)}`;
}

const be32 = (n: number): number[] => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const text = (s: string): number[] => [...s].map((c) => c.charCodeAt(0));
const le24 = (n: number): number[] => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255];

export function pngUrl(width: number, height: number, total = 64): string {
  return url('png', [0x89, ...text('PNG\r\n\x1a\n'), ...be32(13), ...text('IHDR'), ...be32(width), ...be32(height), 8, 6, 0, 0, 0, 0, 0, 0, 0], total);
}

export function jpegUrl(width: number, height: number, total = 64): string {
  const app0 = [0xff, 0xe0, 0, 4, 0, 0];
  const frame = [0xff, 0xc0, 0, 11, 8, height >> 8, height & 255, width >> 8, width & 255, 1, 1, 0x11, 0];
  return url('jpeg', [0xff, 0xd8, ...app0, ...frame], total);
}

export function webpUrl(width: number, height: number, total = 64): string {
  return url('webp', [...text('RIFF'), 0, 0, 0, 0, ...text('WEBPVP8X'), 10, 0, 0, 0, 0, 0, 0, 0, ...le24(width - 1), ...le24(height - 1)], total);
}

export function gifUrl(width: number, height: number, total = 64): string {
  return url('gif', [...text('GIF89a'), width & 255, width >> 8, height & 255, height >> 8, 0, 0, 0], total);
}

/** A WebP whose header says it is animated. */
export function animatedWebpUrl(width: number, height: number, total = 64): string {
  return url('webp', [...text('RIFF'), 0, 0, 0, 0, ...text('WEBPVP8X'), 10, 0, 0, 0, 2, 0, 0, 0, ...le24(width - 1), ...le24(height - 1)], total);
}
