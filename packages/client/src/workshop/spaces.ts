// Cockatrice card files tell tokens of one name apart by spaces at its end: "Ox", "Ox ", "Ox  ".
// The game reads them all as "Ox" and picks the one that fits the token made.
const MOST = 30;

/** The name without them. Tabs and no-break spaces are part of a name. */
export const bareName = (name: string): string => name.replace(/(?<! ) +$/, '');
export const spaceCount = (name: string): number => name.length - bareName(name).length;
/** `had` is how many the name already has: a file may hold more than can be asked for here. */
export const withSpaces = (name: string, n: number, had = spaceCount(name)): string => bareName(name) + ' '.repeat(Math.max(0, Math.min(Math.max(MOST, had), Math.floor(n) || 0)));
