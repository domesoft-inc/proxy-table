// Reads the packed cards the desktop app's shell makes of a card file, straight into the index's own
// cards. The layout is described and written in packages/desktop/src-tauri/src/cards/pack.rs.
import type { Card, Printing } from '@proxytable/shared';
import type { IndexCard } from './cardIndex.js';
import type { CardWords } from './cardWords.js';

/** The layout this reads. Raised together with `PACK_VERSION` in pack.rs. */
const PACK_VERSION = 1;

const HEAD = 20;
const BACK = 1;
const TOKEN = 2;
const PT = 4;
const LOYALTY = 8;
const MADE_BY = 16;
const ODD_CMC = 32;

/**
 * The cards of one packed file, as `cardSharer` makes them of parsed ones. `words` holds what the
 * files of one load have in common. Throws when the bytes are not a whole packed file.
 */
export function unpackCards(buffer: ArrayBuffer, isCustom: boolean, words: CardWords): IndexCard[] {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  if (bytes.length < HEAD || String.fromCharCode(...bytes.subarray(0, 4)) !== 'PTCL' || view.getUint32(4, true) !== PACK_VERSION) {
    throw new Error('Not a packed card list.');
  }
  const textCount = view.getUint32(8, true);
  const textBytes = view.getUint32(12, true);
  const cardCount = view.getUint32(16, true);
  let at = HEAD;

  const varint = (): number => {
    let value = 0;
    for (let scale = 1; ; scale *= 128) {
      const byte = bytes[at++];
      if (byte === undefined || scale > 2 ** 28) throw new Error('A packed card list is cut off.');
      value += (byte & 127) * scale;
      if (byte < 128) return value;
    }
  };

  const float = (): number => {
    at += 8;
    return view.getFloat64(at - 8, true);
  };

  const texts: string[] = [];
  {
    // The lengths come first, then the texts: `at` walks the one while `from` walks the other.
    let from = HEAD;
    for (let left = textCount; left > 0; from++) {
      const byte = bytes[from];
      if (byte === undefined) throw new Error('A packed card list is cut off.');
      if (byte < 128) left--;
    }
    const end = from + textBytes;
    const decoder = new TextDecoder('utf-8', { ignoreBOM: true });
    for (let i = 0; i < textCount; i++) {
      const length = varint();
      if (from + length > end || end > bytes.length) throw new Error('A packed card list is cut off.');
      texts.push(decoder.decode(bytes.subarray(from, from + length)));
      from += length;
    }
    if (from !== end) throw new Error('A packed card list does not add up.');
    at = end;
  }

  const textAt = (place: number): string => {
    const text = texts[place];
    if (text === undefined) throw new Error('A packed card list does not add up.');
    return text;
  };
  const own = (): string => textAt(varint());
  const { one } = words;
  const shared = (): string => one(textAt(varint()));
  const colors = (): string[] => words.colors([...own()]);
  const list = <T>(read: () => T): T[] => {
    const out: T[] = [];
    for (let left = varint(); left > 0; left--) out.push(read());
    return out;
  };

  const related = (): Card['related'][number] => {
    const name = own();
    const attach = varint();
    return attach === 0 ? { name } : { name, attach: one(textAt(attach - 1)) };
  };
  const printing = (): Printing => {
    const set = shared();
    const num = shared();
    const rarity = varint();
    return rarity === 0 ? { set, num } : { set, num, rarity: one(textAt(rarity - 1)) };
  };

  const cards: IndexCard[] = [];
  for (let i = 0; i < cardCount; i++) {
    const flags = bytes[at++] ?? 0;
    // Built in the order `parseCardDatabase` and `cardSharer` build a card: a re-scan compares cards as JSON.
    const card: Partial<IndexCard> = {
      name: own(),
      text: own(),
      typeLine: shared(),
      mainType: shared(),
      manaCost: shared(),
      cmc: flags & ODD_CMC ? float() : varint(),
      colors: colors(),
      colorIdentity: colors(),
      layout: shared(),
      side: flags & BACK ? 'back' : 'front',
      isToken: (flags & TOKEN) !== 0,
      related: list(related),
    };
    if (flags & MADE_BY) card.madeBy = list(own);
    card.printings = list(printing);
    if (flags & PT) card.pt = shared();
    if (flags & LOYALTY) card.loyalty = own();
    card.isCustom = isCustom;
    cards.push(card as IndexCard);
  }
  if (at !== bytes.length) throw new Error('A packed card list does not add up.');
  return cards;
}
