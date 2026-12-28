// Random ids. Web Crypto, so that a room can also run inside the page (client/src/offline): these
// calls work in Node and in a browser over plain http alike.
const bytes = (n: number): Uint8Array => crypto.getRandomValues(new Uint8Array(n));

/** A UUID, version 4. */
export function randomUUID(): string {
  const b = bytes(16);
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const hex = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Uniform in [0, n). */
export function randomInt(n: number): number {
  const limit = 2 ** 32 - (2 ** 32 % n);
  for (;;) {
    const x = new DataView(bytes(4).buffer).getUint32(0);
    if (x < limit) return x % n;
  }
}
