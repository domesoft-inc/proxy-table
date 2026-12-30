import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { zipText } from './zip.js';

/** A zip as other programs write one: local headers, then the central directory. */
function zip(files: [string, string, boolean][]): Blob {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let at = 0;
  for (const [name, text, pack] of files) {
    const raw = Buffer.from(text);
    const data = pack ? deflateRawSync(raw) : raw;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(pack ? 8 : 0, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(pack ? 8 : 0, 10);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(at, 42);
    parts.push(local, Buffer.from(name), data);
    central.push(entry, Buffer.from(name));
    at += 30 + name.length + data.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(at, 16);
  return new Blob([new Uint8Array(Buffer.concat([...parts, dir, end]))]);
}

describe('a file out of a zip', () => {
  it('is read, packed or not', async () => {
    const file = zip([['blobs/0', 'art', false], ['manifest.json', '{"a":"é é é é é é"}', true]]);
    expect(await zipText(file, 'manifest.json')).toBe('{"a":"é é é é é é"}');
    expect(await zipText(file, 'blobs/0')).toBe('art');
  });

  it('says what is wrong with a file that is no such thing', async () => {
    await expect(zipText(new Blob(['Rar!\x1a\x07 and more']), 'manifest.json')).rejects.toThrow('RAR');
    await expect(zipText(new Blob(['hello']), 'manifest.json')).rejects.toThrow('not a zip');
    await expect(zipText(zip([['other', 'x', false]]), 'manifest.json')).rejects.toThrow('manifest.json');
  });
});
