// English words to the sounds the booth's voice model reads (docs/BOOTH.md): a British dictionary first
// (misaki's, downloaded with the voices), then the endings English puts on a word, then two words
// written as one, and for a name nobody has a dictionary for, what its letters usually say. Pure.

/** word -> its sounds, or its sounds by part of speech. */
export type Dictionary = Readonly<Record<string, string | Readonly<Record<string, string | null>> | null>>;

/** The little words, as they are said in the middle of a sentence. */
const SMALL: Readonly<Record<string, string>> = {
  a: 'ɐ', an: 'ən', and: 'ənd', to: 'tə', of: 'əv', for: 'fə', from: 'fɹəm', the: 'ðə', is: 'ɪz', at: 'ət', was: 'wəz', as: 'əz', but: 'bət',
};
/** Words the dictionary lacks or says as another word. */
const OWN: Readonly<Record<string, string>> = {
  fucked: 'fˈʌkt', fucking: 'fˈʌkɪŋ', "fuck's": 'fˈʌks', fuck: 'fˈʌk', shit: 'ʃˈɪt', hm: 'hˈəm', piñata: 'pɪnjˈɑːtə', "that'll": 'ðˈatᵊl', ah: 'ˈɑː', ladies: 'lˈAdiz', planeswalker: 'plˈAnzwˌɔːkə',
};
/** Letters to sounds, the longest first. */
const LETTERS: readonly (readonly [string, string])[] = [
  ['tion', 'ʃᵊn'], ['ius', 'iəs'], ['mj', 'mj'], ['ce', 'sɛ'], ['ci', 'sɪ'], ['cy', 'si'], ['ough', 'Q'], ['igh', 'I'], ['sch', 'ʃ'], ['tch', 'ʧ'], ['dge', 'ʤ'], ['ck', 'k'], ['ch', 'ʧ'], ['sh', 'ʃ'], ['th', 'θ'], ['ph', 'f'], ['gh', 'ɡ'], ['ng', 'ŋ'], ['qu', 'kw'], ['wh', 'w'],
  ['ae', 'A'], ['ee', 'iː'], ['ea', 'iː'], ['oo', 'uː'], ['ou', 'W'], ['ow', 'W'], ['oi', 'Y'], ['oy', 'Y'], ['ai', 'A'], ['ay', 'A'], ['ei', 'A'], ['ey', 'A'], ['au', 'ɔː'], ['aw', 'ɔː'], ['ie', 'iː'],
  ['ar', 'ɑː'], ['er', 'ə'], ['ir', 'ɜː'], ['ur', 'ɜː'], ['or', 'ɔː'],
  ['a', 'a'], ['b', 'b'], ['c', 'k'], ['d', 'd'], ['e', 'ɛ'], ['f', 'f'], ['g', 'ɡ'], ['h', 'h'], ['i', 'ɪ'], ['j', 'ʤ'], ['k', 'k'], ['l', 'l'], ['m', 'm'], ['n', 'n'], ['o', 'ɒ'], ['p', 'p'], ['r', 'ɹ'], ['s', 's'], ['t', 't'],
  ['u', 'ʌ'], ['v', 'v'], ['w', 'w'], ['x', 'ks'], ['y', 'i'], ['z', 'z'],
];
/** The same vowels, long. */
const LONG: Readonly<Record<string, string>> = { a: 'A', e: 'iː', i: 'I', o: 'Q', u: 'uː', y: 'I' };
const VOWEL = /[aɛɪɒʌiuɑɔɜAIOQWYə]/;

/** What the letters of an unknown name usually say. */
export function spelled(word: string): string {
  let w = word.toLowerCase().normalize('NFD').replace(/[^a-z]/g, '');
  // Yargle: a y that opens a word is no vowel, and the e of -le is not said.
  w = w.replace(/([^aeiouy])le$/, '$1ᵊl');
  const opening = /^y[aeiou]/.test(w) ? 'j' : '';
  if (opening) w = w.slice(1);
  if (/[cg]e$/.test(w)) w = w.replace(/ce$/, 's').replace(/ge$/, 'j');
  // One consonant and an e at the end make the vowel before them long (Tyler, Drake, Rone); that e is silent.
  const long = /^(.*?)([aeiouy])([bcdfgklmnpstvz])e(r|s|n)?$/.exec(w);
  let tail = '';
  if (long && !/[aeiou]$/.test(long[1]!)) {
    const [, before, vowel, consonant, end] = long;
    w = before!;
    tail = LONG[vowel!]! + (LETTERS.find(([l]) => l === consonant)?.[1] ?? '') + (end === 'r' ? 'ə' : end === 'n' ? 'ᵊn' : end === 's' ? 'z' : '');
  } else if (w.length > 3 && w.endsWith('e') && !/[aeiou]/.test(w.at(-2)!)) w = w.slice(0, -1);
  let out = '';
  for (let i = 0; i < w.length; ) {
    const [letters, sound] = LETTERS.find(([l]) => w.startsWith(l, i)) ?? [w[i]!, w[i] === 'ᵊ' ? 'ᵊ' : ''];
    out += sound;
    i += letters.length;
    // The r is heard when a vowel follows it: Mara, but not Mark.
    if (/^[aeiou]r$/.test(letters) && /^[aeiouy]/.test(w.slice(i))) out += 'ɹ';
  }
  out = opening + out + tail;
  const first = VOWEL.exec(out);
  return first ? out.slice(0, first.index) + 'ˈ' + out.slice(first.index) : out;
}

const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const TENS = 'x x twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
export function numberWords(n: number): string {
  if (n < 20) return ONES[n]!;
  if (n < 100) return TENS[Math.floor(n / 10)]! + (n % 10 ? ' ' + ONES[n % 10]! : '');
  if (n < 1000) return ONES[Math.floor(n / 100)]! + ' hundred' + (n % 100 ? ' and ' + numberWords(n % 100) : '');
  return String(n).split('').map((d) => ONES[Number(d)]!).join(' ');
}

export class Speller {
  constructor(private readonly books: readonly Dictionary[]) {}

  private look(word: string): string | null {
    for (const book of this.books) {
      const found = Object.hasOwn(book, word) ? book[word] : undefined;
      if (typeof found === 'string') return found;
      if (found) {
        const any = found.DEFAULT ?? Object.values(found).find((s) => typeof s === 'string');
        if (any) return any;
      }
    }
    return null;
  }

  /** As it is written, small, or with a capital: the names in the books have one. */
  private find(word: string): string | null {
    const low = word.toLowerCase();
    return this.look(word) ?? this.look(low) ?? this.look(low.charAt(0).toUpperCase() + low.slice(1));
  }

  private ending(low: string): string | null {
    for (const end of ["'s", "s'", 'es', 's', 'ed', 'ing']) {
      if (!low.endsWith(end) || low.length - end.length < 3) continue;
      const stem = low.slice(0, -end.length);
      const said = this.find(stem) ?? this.find(stem + 'e');
      if (said === null) continue;
      const last = said.at(-1)!;
      if (end === 'ing') return said + 'ɪŋ';
      if (end === 'ed') return said + ('td'.includes(last) ? 'ɪd' : 'pkfsʃʧθ'.includes(last) ? 't' : 'd');
      return said + ('szʃʒʧʤ'.includes(last) ? 'ɪz' : 'ptkfθ'.includes(last) ? 's' : 'z');
    }
    return null;
  }

  private joined(low: string): string | null {
    for (let i = 3; i <= low.length - 3; i++) {
      const a = this.look(low.slice(0, i)), b = this.look(low.slice(i));
      if (a && b) return a + b.replaceAll('ˈ', 'ˌ');
    }
    return null;
  }

  word(word: string): string {
    const low = word.toLowerCase();
    return OWN[low] ?? SMALL[low] ?? this.find(word) ?? this.ending(low) ?? this.joined(low) ?? spelled(word);
  }

  /** A whole line, with its stops. */
  say(text: string): string {
    const plain = text.replace(/\d+/g, (n) => numberWords(Number(n))).replaceAll('\u2019', "'").replaceAll('-', ' ');
    let out = '';
    for (const [piece] of plain.matchAll(/[\p{L}']+|[.,!?;:…—]|\s+/gu)) out += /^\s/.test(piece) ? ' ' : /[\p{L}']/u.test(piece) ? this.word(piece) : piece;
    return out.replace(/ðə(?= ˈ?[aɛɪɒʌiuɑɔɜAIOWYəæɐ])/g, 'ði');
  }
}
