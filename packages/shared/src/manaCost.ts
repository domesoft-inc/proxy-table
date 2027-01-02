// Mana cost parser. Pure string logic, browser-safe (no Node APIs).
//
// Cockatrice stores a card's cost as a bare string ("1WU"), a braced one
// ("{B/R}{B/R}"), or a mix of the two in one string ("1WU{U/B}", "8U",
// "1{P}{P}{P}{P}{P}"). Every notation reads to the same CostSymbol list.

export type Color = 'W' | 'U' | 'B' | 'R' | 'G';

export type CostSymbol =
  | { kind: 'generic'; n: number; /** In a cost that mana of any type may pay (CR 609.4b): how many of them were not generic. */ typed?: number; /** The least mana the whole cost takes, whatever is paid with life (the rules engine's leastMana.ts). */ least?: number }
  | { kind: 'color'; c: Color }
  | { kind: 'colorless' }
  /** A hybrid symbol: pay any one option. A number is the generic option of `{2/W}`. */
  | { kind: 'hybrid'; options: (Color | 'C' | number)[] }
  /**
   * Pay one mana or 2 life. Bare `{P}` has no `c` and no `options`: one mana of any color (a guess
   * about what a bare P means that nobody has confirmed). `{W/P}` carries its color.
   * `options` is a Phyrexian hybrid: `{G/W/P}` is G or W or 2 life, `{2/P}` is two mana or 2 life,
   * `{C/P}` is colorless mana or 2 life.
   */
  /** byRule: no Phyrexian symbol of the cost, but one that a rule in force lets be paid with life all the same. */
  | { kind: 'phyrexian'; c?: Color; options?: (Color | 'C' | number)[]; byRule?: true }
  | { kind: 'snow' }
  | { kind: 'x' };

const COLORS: ReadonlySet<string> = new Set(['W', 'U', 'B', 'R', 'G']);

function isColor(s: string): s is Color {
  return COLORS.has(s);
}

function isDigit(code: number): boolean {
  return code >= 48 && code <= 57; // '0'..'9'
}

function isDigits(s: string): boolean {
  if (s === '') return false;
  for (let i = 0; i < s.length; i++) {
    if (!isDigit(s.charCodeAt(i))) return false;
  }
  return true;
}

/** A run of ASCII digits as a whole number; null when it is too large to be exact. */
function toNumber(digits: string): number | null {
  const n = Number(digits);
  return Number.isSafeInteger(n) ? n : null;
}

/** A symbol written with one letter. Reads the same bare (`C`) or braced (`{C}`). */
function letterSymbol(letter: string): CostSymbol | null {
  if (isColor(letter)) return { kind: 'color', c: letter };
  switch (letter) {
    case 'C':
      return { kind: 'colorless' };
    case 'S':
      return { kind: 'snow' };
    case 'X':
      return { kind: 'x' };
    case 'P':
      return { kind: 'phyrexian' };
    default:
      return null;
  }
}

/** The text between a pair of braces: `W`, `12`, `X`, `P`, `W/P`, `B/R`, `2/W`, `G/W/P`. */
function bracedSymbol(body: string): CostSymbol | null {
  if (isDigits(body)) {
    const n = toNumber(body);
    return n === null ? null : { kind: 'generic', n };
  }
  if (!body.includes('/')) return letterSymbol(body);

  const all = body.split('/');
  const phyrexian = all.filter((part) => part === 'P').length;
  if (phyrexian > 1) return null;
  const parts = all.filter((part) => part !== 'P');
  if (phyrexian === 1 && parts.length === 0) return null;

  const options: (Color | 'C' | number)[] = [];
  for (const part of parts) {
    if (isColor(part) || part === 'C') {
      options.push(part);
    } else if (isDigits(part)) {
      const n = toNumber(part);
      if (n === null) return null;
      options.push(n);
    } else {
      return null;
    }
  }
  if (phyrexian === 1) {
    const only = options[0];
    return options.length === 1 && only !== undefined && typeof only === 'string' && isColor(only)
      ? { kind: 'phyrexian', c: only }
      : { kind: 'phyrexian', options };
  }
  if (options.length < 2) return null;
  return { kind: 'hybrid', options };
}

/**
 * Parses a mana cost into its symbols, left to right. Braced groups `{...}` and bare
 * characters may be mixed freely; a run of digits is one generic amount ("10" is 10).
 * An empty cost, a bare "0" and "{0}" are all the empty list.
 *
 * Returns null when any token is unrecognized (the caller shows "check manually").
 * Never throws.
 */
export function parseManaCost(raw: string): CostSymbol[] | null {
  const text = raw.trim();
  const symbols: CostSymbol[] = [];
  let i = 0;

  while (i < text.length) {
    const code = text.charCodeAt(i);
    let symbol: CostSymbol | null;

    if (text[i] === '{') {
      const close = text.indexOf('}', i + 1);
      if (close === -1) return null;
      symbol = bracedSymbol(text.slice(i + 1, close));
      i = close + 1;
    } else {
      // A bare symbol: a run of digits or one letter. Followed by "/" it starts a hybrid written
      // without braces ("C/PC/P", "2/W", "G/W/P"): every "/x" after it belongs to the same symbol.
      const bareToken = (from: number): string => {
        if (from >= text.length) return '';
        let end = from + 1;
        if (isDigit(text.charCodeAt(from))) while (end < text.length && isDigit(text.charCodeAt(end))) end++;
        return text.slice(from, end);
      };
      const first = bareToken(i);
      const tokens = [first];
      let end = i + first.length;
      while (text[end] === '/') {
        const next = bareToken(end + 1);
        if (next === '' || next === '/') return null;
        tokens.push(next);
        end += 1 + next.length;
      }
      if (tokens.length > 1) {
        symbol = bracedSymbol(tokens.join('/'));
      } else if (isDigit(code)) {
        const n = toNumber(first);
        symbol = n === null ? null : { kind: 'generic', n };
      } else {
        symbol = letterSymbol(first);
      }
      i = end;
    }

    if (symbol === null) return null;
    // Zero generic mana costs nothing: "{0}" is the empty cost, not a symbol.
    if (symbol.kind === 'generic' && symbol.n === 0) continue;
    symbols.push(symbol);
  }

  return symbols;
}
