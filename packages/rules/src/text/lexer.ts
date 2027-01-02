// The lexer of the card-text compiler (docs/RULES-ENGINE.md section 3.2, step 3).
//
// It reads one normalised ability (see normalize.ts: "~" already stands for the card's own name,
// dashes and quotes are plain) into tokens. Every token keeps its offsets in that text, so a part
// the grammar cannot read is handed on verbatim.
//
// Kinds:
//  - word: lower case in w, as written in raw; number words carry n ("two" is 2).
//  - num: digits, optionally signed ("+1" for a loyalty cost, CR 606.4); sign is '' when unsigned.
//  - sym: a braced symbol, its body in upper case: "T", "Q", "2", "G", "W/U", "X" (CR 107).
//  - pt: a power/toughness pair or change: "+1/+1", "-2/-0", "2/2", "X/X" (CR 208, 613.4c).
//  - self: "~", the card's own name (CR 201.5).
//  - quote: a quoted ability or name, its inner text in text (CR 113.1a granted abilities).
//  - punct: , . : ; — • / and anything else on its own.

export type Token =
  | { k: 'word'; w: string; raw: string; n?: number; from: number; to: number }
  | { k: 'num'; n: number; sign: '' | '+' | '-'; from: number; to: number }
  | { k: 'sym'; s: string; from: number; to: number }
  | { k: 'pt'; p: string; t: string; from: number; to: number }
  | { k: 'self'; from: number; to: number }
  | { k: 'quote'; text: string; from: number; to: number }
  | { k: 'punct'; p: string; from: number; to: number };

const UNITS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const TENS: readonly (readonly [string, number])[] = [['twenty', 20], ['thirty', 30], ['forty', 40], ['fifty', 50], ['sixty', 60], ['seventy', 70], ['eighty', 80], ['ninety', 90]];

/** Number words up to ninety-nine, as card text writes them. */
export const NUMBER_WORDS: Readonly<Record<string, number>> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19,
  ...Object.fromEntries(TENS.flatMap(([word, n]) => [[word, n], ...UNITS.map((unit, i) => [word + '-' + unit, n + i + 1])])),
};

const PT = /^[+-]?(?:\d+|X|\*)\/[+-]?(?:\d+|X|\*)(?![\w])/i;
const WORD = /^[A-Za-z][A-Za-z']*(?:-[A-Za-z][A-Za-z']*)*/;
const NUM = /^\d+/;

/** Splits one normalised ability into tokens. Never throws; unknown characters become punct. */
export function lex(text: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  const atBoundary = (): boolean => i === 0 || /[\s(:,;—]/.test(text.charAt(i - 1));
  while (i < text.length) {
    const ch = text.charAt(i);
    const rest = text.slice(i);
    if (/\s/.test(ch)) { i++; continue; }
    if (ch === '{') {
      const close = text.indexOf('}', i + 1);
      const end = close < 0 ? text.length : close + 1;
      out.push({ k: 'sym', s: text.slice(i + 1, close < 0 ? text.length : close).trim().toUpperCase(), from: i, to: end });
      i = end;
      continue;
    }
    if (ch === '"') {
      const close = text.indexOf('"', i + 1);
      const end = close < 0 ? text.length : close + 1;
      out.push({ k: 'quote', text: text.slice(i + 1, close < 0 ? text.length : close).trim(), from: i, to: end });
      i = end;
      continue;
    }
    if (ch === '~') {
      out.push({ k: 'self', from: i, to: i + 1 });
      i++;
      if (/^'s\b/i.test(text.slice(i))) { out.push({ k: 'word', w: "'s", raw: "'s", from: i, to: i + 2 }); i += 2; }
      else if (/^'(?=\s|$)/.test(text.slice(i))) { out.push({ k: 'word', w: "'s", raw: "'", from: i, to: i + 1 }); i += 1; }
      continue;
    }
    const pt = PT.exec(rest);
    if (pt && (atBoundary() || /^[+-]/.test(pt[0]))) {
      const [p, t] = pt[0].toUpperCase().split('/') as [string, string];
      out.push({ k: 'pt', p, t, from: i, to: i + pt[0].length });
      i += pt[0].length;
      continue;
    }
    if ((ch === '+' || ch === '-') && /\d/.test(text.charAt(i + 1)) && atBoundary()) {
      const m = NUM.exec(text.slice(i + 1)) as RegExpExecArray;
      out.push({ k: 'num', n: Number(m[0]), sign: ch, from: i, to: i + 1 + m[0].length });
      i += 1 + m[0].length;
      continue;
    }
    const num = NUM.exec(rest);
    if (num) {
      out.push({ k: 'num', n: Number(num[0]), sign: '', from: i, to: i + num[0].length });
      i += num[0].length;
      continue;
    }
    const word = WORD.exec(rest);
    if (word) {
      const raw = word[0];
      const w = raw.toLowerCase();
      const n = NUMBER_WORDS[w];
      out.push(n === undefined ? { k: 'word', w, raw, from: i, to: i + raw.length } : { k: 'word', w, raw, n, from: i, to: i + raw.length });
      i += raw.length;
      continue;
    }
    out.push({ k: 'punct', p: ch, from: i, to: i + 1 });
    i++;
  }
  return out;
}

/** The text a run of tokens was read from, verbatim. */
export function sliceText(text: string, toks: readonly Token[], from: number, to: number): string {
  const first = toks[from];
  const last = toks[to - 1];
  if (!first || !last || to <= from) return '';
  return text.slice(first.from, last.to).trim();
}
