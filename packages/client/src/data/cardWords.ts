/** What the cards of one load have in common, each held once. */
export interface CardWords {
  /** The one copy of a text. */
  one(word: string): string;
  /** The one list of these colors. It is shared, so it is frozen. */
  colors(list: readonly string[]): string[];
}

/**
 * A card list arrives with its own copy of every word, and names the same sets, numbers, rarities and
 * types a hundred thousand times over: here equal ones become one, a third of what the list takes in
 * memory.
 */
export function cardWords(): CardWords {
  const words = new Map<string, string>();
  const one = (word: string): string => {
    const known = words.get(word);
    if (known !== undefined) return known;
    words.set(word, word);
    return word;
  };
  const lists = new Map<string, string[]>();
  return {
    one,
    colors(list) {
      const key = list.join();
      let known = lists.get(key);
      if (!known) lists.set(key, (known = Object.freeze(list.map(one)) as string[]));
      return known;
    },
  };
}
