/** One printing of a card in a Cockatrice database: a `<set>` element on a `<card>`. */
export interface Printing {
  set: string;
  /** Collector number, kept as written (may carry leading zeros). Empty when the file has none. */
  num: string;
  rarity?: string;
}

/** A card as read from a Cockatrice card database (v4 XML). */
export interface Card {
  name: string;
  text: string;
  typeLine: string;
  mainType: string;
  /** Raw `<manacost>` string: bare (`1WU`), braced (`{B/R}{B/R}`) or mixed. Parsed in the mana module. */
  manaCost: string;
  cmc: number;
  /** Single letters, e.g. `['W', 'U']`. */
  colors: string[];
  colorIdentity: string[];
  pt?: string;
  loyalty?: string;
  layout: string;
  side: 'front' | 'back';
  isToken: boolean;
  /** `<related>` links: transform back faces (`attach: 'transform'`), token makers, and so on. */
  related: { name: string; attach?: string }[];
  /** A token's `<reverse-related>` links: the cards that make it. */
  madeBy?: string[];
  printings: Printing[];
}
