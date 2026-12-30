// One file read out of a zip without unpacking the rest: a Card Anvil export is hundreds of
// megabytes of art round a small list of cards.

const u16 = (v: DataView, at: number): number => v.getUint16(at, true);
const u32 = (v: DataView, at: number): number => v.getUint32(at, true);
const view = async (blob: Blob, from: number, to: number): Promise<DataView> => new DataView(await blob.slice(from, to).arrayBuffer());

export async function zipText(file: Blob, wanted: string): Promise<string> {
  const start = await view(file, 0, 4);
  if (start.byteLength === 4 && u32(start, 0) === 0x21726152) throw new Error('This is a RAR file. Card Anvil writes a .zip: choose that one.');
  // The record that ends a zip, at most a comment's length from the end.
  const from = Math.max(0, file.size - 65_557);
  const tail = await view(file, from, file.size);
  let end = tail.byteLength - 22;
  while (end >= 0 && u32(tail, end) !== 0x06054b50) end -= 1;
  if (end < 0) throw new Error('This is not a zip file.');
  const size = u32(tail, end + 12);
  const offset = u32(tail, end + 16);
  if (offset === 0xffffffff) throw new Error('This zip is too large to read.');
  const list = await view(file, offset, offset + size);
  const names = new TextDecoder();
  for (let at = 0; at + 46 <= list.byteLength && u32(list, at) === 0x02014b50; ) {
    const nameLength = u16(list, at + 28);
    const name = names.decode(new Uint8Array(list.buffer, at + 46, nameLength));
    if (name === wanted) {
      const method = u16(list, at + 10);
      const packed = u32(list, at + 20);
      const local = u32(list, at + 42);
      const header = await view(file, local, local + 30);
      const data = local + 30 + u16(header, 26) + u16(header, 28);
      const bytes = file.slice(data, data + packed);
      if (method === 0) return bytes.text();
      if (method !== 8) throw new Error('This zip is packed in a way the workshop cannot read.');
      return new Response(bytes.stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
    }
    at += 46 + nameLength + u16(list, at + 30) + u16(list, at + 32);
  }
  throw new Error(`There is no ${wanted} in this zip, so it is not a Card Anvil export.`);
}
