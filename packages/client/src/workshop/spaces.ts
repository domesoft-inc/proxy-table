// Cockatrice card files tell tokens of one name apart by spaces at its end: "Ox", "Ox ", "Ox  ".
// The game reads them all as "Ox" and picks the one that fits the token made.
const MOST = 30;

export const spaceCount = (name: string): number => name.length - name.trimEnd().length;
export const withSpaces = (name: string, n: number): string => name.trimEnd() + ' '.repeat(Math.max(0, Math.min(MOST, Math.floor(n) || 0)));
