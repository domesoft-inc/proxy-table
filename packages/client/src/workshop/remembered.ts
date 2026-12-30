/**
 * Remembers what was worked out from a text. Every pause in typing makes a new text of a card, so it
 * is emptied when it holds `most` of them.
 */
export function remembered<T>(most = 3000): (text: string, work: () => T) => T {
  const known = new Map<string, T>();
  return (text, work) => {
    if (known.has(text)) return known.get(text)!;
    const made = work();
    if (known.size >= most) known.clear();
    known.set(text, made);
    return made;
  };
}
