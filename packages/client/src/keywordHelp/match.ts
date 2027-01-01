// Which keywords a card has, and what each means on this card: found in its rules text by the
// dictionary's names, with the cost or number the card gives them. Also the keywords a group invents
// and explains in reminder text on its own cards. Pure: no DOM, so the deck editor can use it too.
import { chooseText, fill, isMana, kindOf, plainText, readParam, toTemplate, type HelpEntry, type HelpText, type Param } from './param.js';

export interface CardText {
  name: string;
  text: string;
  typeLine: string;
}

export interface Help {
  /** The keyword as the panel names it: "Ward {2}". */
  title: string;
  text: string;
}

/** What a permanent has now in a rules game, its own and what effects gave it. */
export interface Given {
  /** The rules engine's ids for its keywords ("firstStrike"). */
  ids: readonly string[];
  /** Its abilities as text, which have the cost or number ("Ward {2}"). */
  texts: readonly string[];
  /** What the permanent is now, for "this creature" or "this artifact". */
  typeLine: string;
}

interface Found {
  entry: HelpEntry;
  param: Param;
  /** As the card writes it, without its cost. */
  written: string;
  /** The reminder text right behind it on the card. */
  reminder?: string;
  /** The keyword is the card's own, not one it gives to something or speaks of. */
  own: boolean;
}

const escaped = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const squash = (s: string): string => s.toLowerCase().replace(/[^a-z]/g, '');
/** Where a capital begins a sentence, a cost or a part of one ("{T}, Exert this creature:"). */
const sentenceStart = /(?:^|[.:"—•]\s*|, )$/;
/** An ability word or a name before an ability: "Landfall—", "Tower of Glass—". */
const LABEL = /^[A-Z][\w'!]*(?: (?:[A-Z][\w'!]*|of|the|a|an|and|to|in|for|from|with))*—/;
/** What comes before a keyword that is had, gained or lost, from the last such word on: "gains ", "with flying and ", "+1/+1 and has ". */
const HAD = /^.*\b(?:has|have|had|having|gains?|gaining|with|without|loses?|losing|gained)\b([^.:"]*)$/i;

/** The keywords there are counters of (CR 122.1b) among those that are also ordinary words. */
const COUNTERS = new Set(['Reach', 'Shadow', 'Decayed']);
/** Between two keywords of a list: "flying, ", "a reach counter or a ". */
const BETWEEN = /^(?: counters?)?(?:[,;] (?:(?:and|or) )?| and | or )(?:an? )?$/;

/** The words that never are the name of an invented keyword; the rules engine's reader keeps a list like it (text/compile.ts). */
const PLAIN_WORDS = /\b(?:you|your|target|each|draw|add|create|deals?|gains?|loses?|gets?|has|have|the|a|an|of|to|from|when|whenever|at|if|may|can't|cast|tap|untap|destroy|exile|return|put|sacrifice|discard|choose|flip|equipped|enchanted|pay|remove|level)\b/i;
const INVENTED = /^([A-Za-z][A-Za-z'-]*(?: [A-Za-z][A-Za-z'-]*){0,2})((?: (?:\d+|X)|[ —]?(?:\{[^{}]+\})+)?)\s*\((.+)\)\.?$/;
const DEFINED = /^([A-Z][A-Za-z'-]*(?: [A-Za-z][A-Za-z'-]*)?): (\S.*)$/;

export class KeywordFinder {
  private readonly entries: { entry: HelpEntry; start: RegExp; inside: RegExp; said: RegExp | null }[];
  private readonly byId = new Map<string, HelpEntry>();
  constructor(entries: readonly HelpEntry[]) {
    // The longer name first: "hexproof from" before "hexproof", "manifest dread" before "manifest";
    // a pattern for a whole family ("Goblincycling") after everything that has a name.
    const order = [...entries].sort((a, b) => Number(a.asPrinted ?? false) - Number(b.asPrinted ?? false) || b.name.length - a.name.length);
    this.entries = order.map((entry) => {
      const find = entry.find ?? escaped(entry.name);
      const flags = entry.exact ? '' : 'i';
      const name = entry.asPrinted || !entry.find ? find : `${find}|${escaped(entry.name)}`;
      return { entry, start: new RegExp(`^(?:${name})(?![A-Za-z'])`, flags), inside: new RegExp(`(?<![A-Za-z'-])(?:${find})(?![A-Za-z']|-[a-z])`, `${flags}g`), said: entry.said ? new RegExp(`(?<![A-Za-z'-])(?:${entry.said})(?![A-Za-z'])`, 'gi') : null };
    });
    for (const entry of entries) this.byId.set(squash(entry.name), entry);
  }

  has(name: string): boolean {
    return this.byId.has(squash(name)) || this.entries.some(({ entry, start }) => entry.kind === 'ability' && start.exec(name)?.[0].length === name.length);
  }

  /** The keywords a card has, in the order its text has them; then those it was given; then those it only speaks of. */
  find(card: CardText, given?: Given): Help[] {
    const kind = kindOf(card.typeLine);
    const found = this.lines(card).flatMap((line) => this.inLine(line));
    const out: Help[] = [];
    const seen = new Set<string>();
    // Two wards with costs in words have one title, and are two all the same.
    const add = (f: Found, of: string | undefined): void => {
      const help = explain(f, of);
      const key = `${f.entry.asPrinted ? f.written : f.entry.name}|${JSON.stringify(f.param)}`.toLowerCase();
      if (seen.has(key) || out.some((h) => h.title === help.title && h.text === help.text)) return;
      seen.add(key);
      out.push(help);
    };
    // One entry once, unless the card has it with two costs or numbers. Where it is only spoken of
    // ("whenever you pay a kicker cost"), the one with a cost says more;
    // "kicked" on a card with multikicker speaks of that.
    const show = (f: Found): void => {
      const bare = Object.keys(f.param).length === 0;
      const name = f.entry.name.toLowerCase();
      if (bare && !f.own && found.some((g) => (g.entry === f.entry ? g !== f && (g.own || Object.keys(g.param).length > 0) : g.own && g.entry.name.toLowerCase().endsWith(name)))) return;
      add(f, f.own ? kind : undefined);
    };
    for (const f of found) if (f.own) show(f);
    const got = new Set<HelpEntry>();
    for (const id of given?.ids ?? []) {
      const entry = this.byId.get(squash(id));
      if (!entry) continue;
      got.add(entry);
      // The engine names a keyword once, however many costs the permanent has it with.
      const said = given!.texts.flatMap((t) => this.inLine(plainText(t))).filter((f) => f.own && f.entry === entry && Object.keys(f.param).length > 0);
      for (const f of said) add(f, kindOf(given!.typeLine));
      if (said.length === 0 && !found.some((f) => f.own && f.entry === entry)) add({ entry, param: {}, written: entry.name, own: true }, kindOf(given!.typeLine));
    }
    for (const f of found) if (!f.own && !(got.has(f.entry) && Object.keys(f.param).length === 0)) show(f);
    return out;
  }

  private lines(card: CardText): string[] {
    // The card's name may be a keyword or have one in it.
    const names = [card.name, card.name.split(/[,_]| \/\/ /)[0]!].filter((n) => n.length > 2).map(plainText);
    let text = plainText(card.text);
    for (const name of names) text = text.replace(new RegExp(`(?<![A-Za-z])${escaped(name)}(?![A-Za-z])`, 'g'), (whole, at: number) => (this.has(whole) && /(?:^|\n)$/.test(text.slice(0, at)) ? whole : '~'));
    return text.split('\n').map((l) => l.trim()).filter((l) => l !== '');
  }

  private inLine(raw: string): Found[] {
    // "Gloomstep: When this creature dies, ...": the card that explains an invented keyword has it.
    const defined = DEFINED.exec(raw);
    const entry = defined && this.byId.get(squash(defined[1]!));
    // Reminder text is not searched: it explains the keyword before it with other keywords.
    const bare = (s: string): string => s.replace(/\s*\([^()]*(?:\([^()]*\)[^()]*)*\)/g, '');
    if (entry && entry.texts[0]!.text === defined[2]) return [{ entry, param: {}, written: defined[1]!, own: true }, ...this.inSentence(bare(defined[2]!).trim())];
    const line = bare(raw).replace(/^[•*]\s*/, '').trim();
    // "Tower Shield—Equip {4}": a name given to an ability says nothing of it.
    const list = this.list(line) ?? this.list(line.replace(LABEL, ''));
    if (!list) return this.inSentence(line.replace(LABEL, ''));
    const reminder = /\(([^()]*(?:\([^()]*\)[^()]*)*)\)\.?$/.exec(raw)?.[1];
    if (reminder !== undefined && list.found.length === 1) list.found[0]!.reminder = reminder;
    return [...list.found, ...(list.rest === '' ? [] : this.inSentence(list.rest))];
  }

  /** A line of keywords alone ("Flying, haste", "Ward—Pay 2 life", "Boast—{1}: Scry 1"), or null. `rest` is what the last one's dash is followed by. */
  private list(line: string): { found: Found[]; rest: string } | null {
    const found: Found[] = [];
    let rest = line;
    while (rest !== '') {
      const hit = this.first(rest);
      if (hit) {
        const { entry, written } = hit;
        const behind = rest.slice(written.length);
        const to = behind.search(/[,;] ?(?=[A-Za-z])/);
        // One of several: up to the comma. A cost in words has commas of its own, and runs to the end.
        const part = /^(?: (?:\d+|X))?—(?!\{[^,;]*[,;] [a-z])/.test(behind) || to < 0 || entry.name === 'Partner with' ? behind : behind.slice(0, to);
        const { param, length } = readParam(part, entry.takes, true);
        const left = part.slice(length).replace(/^\.$/, '');
        // "Equip {3}. This ability costs {1} less ..." goes on after the keyword.
        const more = left.startsWith('. ');
        // "Kicker {1}{R} and/or {1}{G}": one keyword with two costs, each to be explained (CR 702.33b).
        const second = param.cost !== undefined ? /^ and\/or ((?:\{[^{}]+\})+)\.?$/.exec(left)?.[1] : undefined;
        if (second !== undefined) {
          found.push({ entry, param, written, own: true }, { entry, param: { ...param, cost: second }, written, own: true });
          rest = behind.slice(part.length).replace(/^[,;] ?(?:and )?/, '');
          continue;
        }
        if (left !== '' && !more) return null;
        found.push({ entry, param, written, own: true });
        if (more) return { found, rest: behind.slice(length + 2) };
        // A gift may be a thing with an entry of its own: "gift a Treasure".
        if (entry.name === 'Gift') return { found, rest: param.what ?? '' };
        if (param.cost !== undefined && !isMana(param.cost)) return { found, rest: param.cost };
        rest = behind.slice(part.length).replace(/^[,;] ?(?:and )?/, '');
      } else {
        // Something the dictionary does not know among keywords ("Mobilize X, where X is ..."): only after one it does.
        if (found.length === 0) return null;
        const to = rest.search(/[,;] ?(?=[A-Za-z])/);
        const part = to < 0 ? rest : rest.slice(0, to);
        if (!/^[A-Za-z' -]+(?: \d+)?\.?$/.test(part) && !/^where X/.test(part)) return null;
        if (/^where X/.test(part)) break;
        if (part.split(' ').length > 3) return null;
        rest = to < 0 ? '' : rest.slice(to).replace(/^[,;] ?/, '');
      }
    }
    return found.length > 0 ? { found, rest: '' } : null;
  }

  private first(text: string): { entry: HelpEntry; written: string } | null {
    for (const { entry, start } of this.entries) {
      if (entry.kind !== 'ability') continue;
      const m = start.exec(text);
      if (m) return { entry, written: m[0] };
    }
    return null;
  }

  private inSentence(line: string): Found[] {
    const hits: (Found & { at: number; end: number })[] = [];
    // An ability in quotes is a line of its own: has "Ward {2}".
    for (const m of line.matchAll(/"([^"]+)"/g)) {
      const at = m.index + 1;
      for (const f of this.list(m[1]!)?.found ?? []) hits.push({ ...f, own: false, at, end: at + m[1]!.length });
    }
    const free = (at: number, end: number): boolean => !hits.some((h) => at < h.end && end > h.at);
    const doubtful: typeof hits = [];
    for (const { entry, inside, said } of this.entries) {
      for (const m of said ? line.matchAll(said) : []) {
        const end = m.index + m[0].length;
        if (free(m.index, end)) hits.push({ entry, param: {}, written: m[0], own: false, at: m.index, end });
      }
      for (const m of line.matchAll(inside)) {
        const at = m.index;
        const end = at + m[0].length;
        if (!free(at, end)) continue;
        const before = line.slice(0, at);
        // A capital in the middle of a sentence is a name.
        if (!entry.exact && /^[A-Z]/.test(m[0]) && !sentenceStart.test(before) && !entry.asPrinted) continue;
        if (/^ counters?\b/.test(line.slice(end)) && entry.kind === 'action') continue;
        const { param, length } = readParam(line.slice(end), entry.takes, false);
        const hit = { entry, param, written: m[0], own: false, at, end: end + length };
        (entry.word && !this.isHad(entry, before, line.slice(end)) ? doubtful : hits).push(hit);
      }
    }
    // An ordinary word in a list with a sure keyword is one as well: "flying, trample, or shadow".
    const beside = (d: (typeof hits)[number]): boolean =>
      free(d.at, d.end) && hits.some((h) => h.entry.kind === 'ability' && BETWEEN.test(h.end <= d.at ? line.slice(h.end, d.at) : line.slice(d.end, h.at)));
    for (let i = doubtful.findIndex(beside); i >= 0; i = doubtful.findIndex(beside)) hits.push(...doubtful.splice(i, 1));
    return hits.sort((a, b) => a.at - b.at);
  }

  /** Whether what stands before and after a word that is also ordinary English makes it a keyword: "gains reach", "flying and ward {1}". */
  private isHad(entry: HelpEntry, before: string, after: string): boolean {
    if (/^ counters?\b/.test(after)) return COUNTERS.has(entry.name);
    if (/^ (?:or (?:less|greater))\b/.test(after)) return false;
    // Behind a quoted ability: '... gets +1/+1" and equip {2}'.
    if (/^ \{/.test(after) && entry.takes?.includes('cost')) return true;
    // "ward {2} costs", "equip abilities", "the flash cost".
    if (/^ (?:cost|abilit(?:y|ies))\b/.test(after)) return true;
    const had = HAD.exec(before);
    if (!had) return false;
    return had[1]!.split(/, (?:and |or )?| and | or |^ | $/).every((part) => {
      const word = part.trim();
      return word === '' || word === 'your choice of' || word === 'both' || /^[+-][\dX]+\/[+-][\dX]+$/.test(word) || this.list(word) !== null;
    });
  }
}

function explain(f: Found, kind: string | undefined): Help {
  const { entry, param } = f;
  const text = entry.varies && f.reminder ? f.reminder : fill(chooseText(entry.texts, kind, param), param);
  const name = entry.asPrinted ? f.written.charAt(0).toUpperCase() + f.written.slice(1) : entry.name;
  const from = param.what && /^(?:Protection|Hexproof from)$/.test(entry.name) ? (entry.name === 'Protection' ? ' from ' : ' ') + param.what : param.what && param.cost && entry.name === 'Equip' ? ' ' + param.what : '';
  // A cost in words is in the sentence, or on the card.
  const cost = param.cost !== undefined && isMana(param.cost) ? param.cost : '';
  return { title: name + from + (param.n ? ' ' + param.n : '') + (cost ? (param.n ? '—' : ' ') + cost : ''), text };
}

/**
 * The keywords these cards invent, by the reminder text that explains each: "Gloomstep (When this
 * creature dies, draw a card.)", or "Gloomstep: When ...". The first card that explains one is taken; one
 * that explains it for the number 1 says nothing of other numbers, so another is looked for.
 */
export function invented(cards: Iterable<CardText>, known: KeywordFinder): HelpEntry[] {
  const out = new Map<string, HelpEntry>();
  const onlyOne = new Set<string>();
  for (const card of cards) {
    if (!/[(:]/.test(card.text)) continue;
    for (const raw of plainText(card.text).split('\n')) {
      const line = raw.trim();
      const m = INVENTED.exec(line) ?? DEFINED.exec(line);
      if (!m) continue;
      const name = m[1]!;
      const text = m[3] ?? m[2]!;
      const id = squash(name);
      if (PLAIN_WORDS.test(name) || (out.has(id) && !onlyOne.has(id)) || known.has(name)) continue;
      const behind = m[3] === undefined ? '' : m[2]!;
      const takes: HelpEntry['takes'] = /\{/.test(behind) ? ['cost'] : behind === '' ? undefined : ['n'];
      const { param } = readParam(behind, takes, true);
      const title = name.charAt(0).toUpperCase() + name.slice(1);
      let texts: HelpText[] = [{ text: toTemplate(text, param) }];
      // A 1 is in every "+1/+1", so it cannot be taken out: the sentence is for a 1, and says so elsewhere.
      if (param.n === '1') {
        if (out.has(id)) continue;
        texts = [{ text: `${title} 1: ${text}` }, { text, param: 'one' }];
        onlyOne.add(id);
      } else if (onlyOne.delete(id)) texts.push(out.get(id)!.texts[1]!);
      out.set(id, { name: title, kind: 'ability', source: 'ours', word: true, ...(takes ? { takes } : {}), texts });
    }
  }
  return [...out.values()];
}
