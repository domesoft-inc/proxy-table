// The keyword dictionary's shape, and how a keyword's cost, number or quality is read off a card and
// put into its explanation. The script that writes the dictionary (scripts/build-keyword-help.mjs)
// uses the same functions the other way round, to find what in a printed sentence is the card's own.
// Pure: no DOM, no Node.

/** What a card gives its keyword: "Crew 3", "Ward—Pay 2 life", "Suspend 3—{U}", "Protection from white". */
export interface Param {
  /** A number, or X. */
  n?: string;
  /** Mana ("{1}{U}") or words ("Discard a card"). */
  cost?: string;
  /** What it is from, for, with or onto, without an article: "white", "artifacts", "creature". */
  what?: string;
}

export interface HelpText {
  /** With <n>, <n:word>, <n:times>, <n:red>, <cost>, <cost:lower>, <cost:does>, <what>, <what:one>, <what:a>, <what:head> to fill in. */
  text: string;
  /** Only for cards of these kinds (kindOf); absent: any. */
  kinds?: string[];
  /** Only when the number is 1 ("one"), the cost is not mana ("words"), or the quality is no colour ("other"); absent: any. */
  param?: 'one' | 'words' | 'other' | 'what';
  /** This wording is ours, though the entry's general one is printed on cards. */
  source?: 'ours';
}

export interface HelpEntry {
  name: string;
  kind: 'ability' | 'action' | 'term';
  /** Comprehensive Rules number. */
  cr?: string;
  /** Printed on cards by Wizards of the Coast, or a line of ours where no card explains it. */
  source: 'card' | 'ours';
  takes?: ('n' | 'cost' | 'what')[];
  /** How card text writes it, as a regular expression; absent: its name. */
  find?: string;
  /** Matched with its capitals ("Food", not "food"). */
  exact?: true;
  /** Also an ordinary word ("reach", "escape"): inside a sentence it counts only as something had or gained. */
  word?: true;
  /** Forms no ordinary sentence uses, found anywhere in one: "phases out", "cycle a card". For an entry that is a `word`. */
  said?: string;
  /** Named in the panel as the card writes it ("Goblincycling", "Fox offering"). */
  asPrinted?: true;
  /** Cards explain it each in their own way: the reminder text on the card itself goes first. */
  varies?: true;
  /** The group's own keyword, not the game's. */
  group?: true;
  /** The general one first. */
  texts: HelpText[];
}

export interface Dictionary {
  about: string;
  entries: HelpEntry[];
}

/** Plain quotes and dashes, whatever the card file writes. */
export const plainText = (s: string): string =>
  s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s*[–—]\s*|\s+--?\s+/g, '—').replace(/−/g, '-').replace(/[ \t\u00a0]+/g, ' ');

const KINDS = ['creature', 'vehicle', 'equipment', 'aura', 'land', 'planeswalker', 'instant', 'sorcery', 'artifact', 'enchantment'];

/** The one kind a card counts as when its reminder text says "this creature", "this Vehicle", "this spell". */
export function kindOf(typeLine: string): string {
  const words = typeLine.toLowerCase().split(/[^a-z]+/);
  const kind = KINDS.find((k) => words.includes(k)) ?? 'other';
  return kind === 'instant' || kind === 'sorcery' ? 'spell' : kind;
}

const MANA = '(?:\\{[^{}]+\\})+';
const WHAT_END = /[.,;:"()]| and | or (?!sorcery)| until | as | unless | instead\b|$/;

/**
 * Reads what follows a keyword's name. `line`: the keyword has the line to itself, so a cost in words
 * runs to its end. Answers with what it read and how much of `rest` that was.
 */
export function readParam(rest: string, takes: HelpEntry['takes'], line: boolean): { param: Param; length: number } {
  const param: Param = {};
  let at = 0;
  const take = (re: RegExp): string | null => {
    const m = re.exec(rest.slice(at));
    if (!m) return null;
    at += m[0].length;
    return m[1]!;
  };
  if (!takes) return { param, length: 0 };
  if (takes.includes('what')) {
    const m = /^ ?(?:(?:from|for|with|onto) )?(?:an? )?(?=[A-Za-z])(?!abilit|costs?\b)/.exec(rest);
    // "Equip {2}" has none, "Equip Knight {2}" one.
    if (m && m[0] !== '') {
      const tail = rest.slice(m[0].length);
      // Where its number or cost begins, if it takes one: "protection from mana value 3 or less" has none.
      const next = new RegExp([...(takes.includes('n') ? [' (?:\\d|X\\b)'] : []), ...(takes.includes('cost') ? [' ?\\{', '—'] : []), '\\.?$'].join('|'));
      const end = Math.min(tail.search(next), line ? tail.length : tail.search(WHAT_END));
      const what = tail.slice(0, end).trim();
      if (what !== '') {
        param.what = what;
        at = m[0].length + end;
      }
    }
  }
  if (takes.includes('n')) {
    const n = take(/^ (\d+|X)(?![\w/+])/);
    if (n !== null) param.n = n;
  }
  if (takes.includes('cost')) {
    // "Escape—{2}{U}, Exile five other cards" and "Boast—{1}: Scry 1" are words that begin with mana;
    // what a prototype's cost is followed by is its size.
    const cost = (line ? take(new RegExp(`^[— ](${MANA})(?:—[\\dX*]+/[\\dX*]+)?\\.?$`)) ?? take(/^—(.+?)\.?$/) : null) ?? take(new RegExp(`^[— ](${MANA})`)) ?? take(/^—([^."]+)/);
    if (cost !== null) param.cost = cost;
  }
  return { param, length: at };
}

const NUMBERS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
const inWords = (n: string): string => NUMBERS[Number(n)] ?? n;
const single = (s: string): string => (/ies$/.test(s) ? s.replace(/ies$/, 'y') : /[^s]s$/.test(s) ? s.slice(0, -1) : s);
const withArticle = (s: string): string => (/^[aeiou]/i.test(s) ? 'an ' : 'a ') + s;
const lower = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1);
const times = (n: string): string => (n === '2' ? 'twice' : `${inWords(n)} times`);
const red = (n: string): string => (/^\d+$/.test(n) && Number(n) <= 10 ? '{R}'.repeat(Number(n)) : `${n} {R}`);
/** "Discard a card" as something a player does: "discards a card". */
const does = (s: string): string => lower(s).replace(/^[a-z]+/, (verb) => (/(?:s|sh|ch|x)$/.test(verb) ? verb + 'es' : verb + 's'));
const head = (s: string): string => s.replace(/ (?:you|an opponent|with|without|that|in)\b.*$/, '');

/** Mana and nothing else. "{2}, Pay 2 life" is words. */
export const isMana = (cost: string): boolean => new RegExp(`^${MANA}$`).test(cost);

/** Every form a placeholder may take, longest first, so that taking out the short ones spoils none. */
function forms(p: Param): [string, string][] {
  const out: [string, string][] = [];
  if (p.cost !== undefined) out.push(['<cost>', p.cost], ...(isMana(p.cost) ? [] : ([['<cost:does>', does(p.cost)], ['<cost:lower>', lower(p.cost)]] as [string, string][])));
  if (p.what !== undefined) out.push(['<what:a>', withArticle(single(p.what))], ['<what>', p.what], ['<what:one>', single(p.what)], ['<what:head>', head(p.what)]);
  if (p.n !== undefined && p.n !== '1') out.push(['<n:times>', times(p.n)], ['<n:red>', red(p.n)]);
  if (p.n !== undefined) out.push(['<n>', p.n], ['<n:word>', inWords(p.n)]);
  return out;
}

/** A printed sentence with the card's own cost, number and quality taken out. */
export function toTemplate(sentence: string, p: Param): string {
  let out = sentence;
  for (const [mark, value] of forms(p)) {
    const re = new RegExp(`(?<![A-Za-z0-9<:])${value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9>])`, 'g');
    out = out.replace(re, mark);
  }
  return out.replace(/\bthat <what>/g, 'that <what:head>');
}

const MISSING: Record<string, string> = { n: 'N', cost: 'the cost', what: 'the named quality' };

/** The sentence for this card. What the card does not say (a card that speaks of "equip costs") is named instead. */
export function fill(text: string, p: Param): string {
  const said = new Map(forms(p).map(([mark, value]) => [mark, value]));
  const whole = p.cost === undefined ? text.replace('additional <cost>', 'additional cost') : text;
  const out = whole.replace(/<(n|cost|what)(?::\w+)?>/g, (mark, which: string) => said.get(mark) ?? said.get(`<${which}>`) ?? MISSING[which]!);
  return out.charAt(0).toUpperCase() + out.slice(1);
}

const COLOR = /^(?:white|blue|black|red|green|colorless|monocolored|multicolored)$/i;
/** The class of parameter a wording may be kept for. */
export const paramKind = (p: Param): HelpText['param'] => (p.cost !== undefined && !isMana(p.cost) ? 'words' : p.n === '1' ? 'one' : undefined);

/** The wording for this kind of card and this parameter; the general one when there is none closer. */
export function chooseText(texts: readonly HelpText[], kind: string | undefined, p: Param): string {
  const asked = [paramKind(p), ...(p.what !== undefined && p.cost !== undefined ? ['what'] : []), ...(p.what !== undefined && COLOR.test(p.what) ? [] : ['other'])];
  let best = texts[0]!;
  let score = -1;
  for (const t of texts) {
    if ((t.param && !asked.includes(t.param)) || (t.kinds && !(kind && t.kinds.includes(kind)))) continue;
    const s = (t.param ? 2 : 0) + (t.kinds ? 1 : 0);
    if (s > score) [best, score] = [t, s];
  }
  return best.text;
}
