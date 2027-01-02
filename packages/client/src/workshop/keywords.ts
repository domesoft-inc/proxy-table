// The keywords a card maker can look up: first those the group invented, read from the sets as they
// are in the workshop, then the dictionary of the game's own. It brings the dictionary with it, so the
// workshop fetches it when the list is opened.
import { parseCardDatabase, type Card } from '@proxytable/shared';
import { learnKeywords } from '@proxytable/rules';
import dictionary from '../keywordHelp/dictionary.json';
import { invented, KeywordFinder } from '../keywordHelp/match.js';
import { chooseText, fill, plainText, type Dictionary, type HelpEntry } from '../keywordHelp/param.js';

export interface Listed {
  name: string;
  text: string;
  /** The group's own: how many cards have or mention it, and in which sets. */
  own?: { cards: number; sets: string[] };
}

const { entries } = dictionary as unknown as Dictionary;
const known = new KeywordFinder(entries);
const escaped = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const byName = (a: Listed, b: Listed): number => (a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1);
const general = (e: HelpEntry): string => fill(chooseText(e.texts, undefined, {}), {});

/** The card's text without what is in brackets, and without its own name where that is not a keyword line ("Gloomstep, haste"). */
const spoken = (c: Card): string => {
  const text = plainText(c.text).replace(/ ?\([^()]*\)/g, '');
  return c.name === '' ? text : text.replace(new RegExp(`(?<![A-Za-z'-])${escaped(plainText(c.name))}(?![A-Za-z-])`, 'g'), (name, at: number) => {
    const alone = /(?:^|\n|, )$/.test(text.slice(0, at)) && /^(?:[,\n—:]| \{| \d|$)/.test(text.slice(at + name.length));
    return alone ? name : '~';
  });
};

/** Every keyword, the group's own first. `sets`: the set files as text, each with its name. */
export function keywordList(sets: readonly { set: string; xml: string }[]): Listed[] {
  const read = sets.map(({ set, xml }) => ({ set, cards: parseCardDatabase(xml) }));
  const all: Card[] = read.flatMap((s) => s.cards);
  // As the card says it where that can be had; the engine also learns words explained in mid-sentence.
  const own = new Map(invented(all, known).map((e) => [e.name.toLowerCase(), { name: e.name, text: general(e) }]));
  for (const [name, def] of Object.entries(learnKeywords(all))) {
    if (!own.has(name) && !known.has(name)) own.set(name, { name: capital(name), text: capital(def.replaceAll('~', 'this card')) });
  }
  for (const e of entries) if (e.group) own.set(e.name.toLowerCase(), { name: e.name, text: general(e) });

  const texts = read.map(({ set, cards }) => ({ set, texts: cards.map(spoken) }));
  const uses = (name: string): NonNullable<Listed['own']> => {
    const word = new RegExp(`(?<![A-Za-z'-])${escaped(name)}(?![A-Za-z'-])`, 'i');
    const found = texts.map((s) => ({ set: s.set, cards: s.texts.filter((t) => word.test(t)).length })).filter((s) => s.cards > 0);
    return { cards: found.reduce((sum, s) => sum + s.cards, 0), sets: found.map((s) => s.set) };
  };
  return [
    ...[...own.values()].map((k) => ({ ...k, own: uses(k.name) })).sort(byName),
    ...entries.filter((e) => !e.group).map((e) => ({ name: e.name, text: general(e) })).sort(byName),
  ];
}

/** Those that match what was typed: names that start with it, other names with it, then explanations; the group's own first in each. */
export function searchKeywords(list: readonly Listed[], typed: string): Listed[] {
  const wanted = typed.trim().toLowerCase();
  if (wanted === '') return [...list];
  const starting: Listed[] = [];
  const named: Listed[] = [];
  const explained: Listed[] = [];
  for (const k of list) {
    const at = k.name.toLowerCase().indexOf(wanted);
    if (at === 0) starting.push(k);
    else if (at > 0) named.push(k);
    else if (k.text.toLowerCase().includes(wanted)) explained.push(k);
  }
  return [...starting, ...named, ...explained];
}
