// What a deck can answer, what it can do on other turns, and what rewards it for what. Read from
// rules text with simple patterns, so these are estimates. Pure.
import type { IndexCard } from '../../data/cardIndex.js';
import { manaValueOf } from './castOdds.js';
import { CURVE_TOP, keywordsOf, rolesOf, type Group, type ReportRow } from './deckReport.js';
import { frontType } from './deckReport.js';

export const ANSWER_KINDS = ['Creatures', 'Artifacts', 'Enchantments', 'Planeswalkers'] as const;
export type AnswerKind = (typeof ANSWER_KINDS)[number];

const add = (group: Group, name: string, count: number): void => void group.set(name, (group.get(name) ?? 0) + count);

/** The kinds named by the words after "target": "artifact or enchantment", "nonland permanent". */
function kindsNamed(words: string): AnswerKind[] {
  if (/\bpermanents?\b/.test(words)) return ANSWER_KINDS.filter((k) => !words.includes('non' + k.toLowerCase().slice(0, -1)));
  return ANSWER_KINDS.filter((k) => new RegExp('(?<!non)\\b' + k.toLowerCase().slice(0, -1) + 's?\\b').test(words));
}

export function answersOf(card: Pick<IndexCard, 'text'>): AnswerKind[] {
  const text = card.text.toLowerCase();
  const found = new Set<AnswerKind>();
  const note = (kinds: readonly AnswerKind[]): void => kinds.forEach((k) => found.add(k));
  // Up to the end of the phrase, past the commas of a list of types ("artifact, creature, or enchantment"); a card in a graveyard is not a permanent.
  for (const m of text.matchAll(/\b(?:destroy|exile) (?:up to \w+ |any number of )?(?:other |another )?(?:target|all|each) ((?:(?:artifact|creature|enchantment|planeswalker|land|battle), (?=(?:(?:artifact|creature|enchantment|planeswalker|land|battle), )*(?:and\/)?or ))*(?:(?:and\/)?or )?[^.,;]*)/g)) {
    if (!/\bcards?\b|\bgraveyard/.test(m[1] as string)) note(kindsNamed((m[1] as string).split(/ (?:you|that|with|unless|until|an opponent) /)[0] as string));
  }
  for (const m of text.matchAll(/\bcounter target ((?:(?:artifact|creature|enchantment|planeswalker|land|battle), (?=(?:(?:artifact|creature|enchantment|planeswalker|land|battle), )*(?:and\/)?or ))*(?:(?:and\/)?or )?[^.,;]*?)spells?\b/g)) {
    const words = (m[1] as string).trim();
    if (words === '') note(ANSWER_KINDS);
    else {
      const not = [...words.matchAll(/\bnon-?(\w+)/g)].map((x) => x[1] as string);
      const rest = words.replace(/\bnon-?\w+,?/g, '').trim();
      // Only exclusions ("nonland"): everything else. A named type as well: just that.
      if (not.includes('permanent')) note([]);
      else if (not.length > 0 && rest === '') note(ANSWER_KINDS.filter((k) => !not.includes(k.toLowerCase().slice(0, -1))));
      else note(kindsNamed(words));
    }
  }
  if (/deals? [^.]*\bdamage (?:to|divided[^.]*among)[^.]*\bany\b[^.]*targets?/.test(text)) note(['Creatures', 'Planeswalkers']);
  for (const m of text.matchAll(/damage (?:equal to [^.]*? )?to (?:up to \w+ )?(?:target|each) ([^.,;]*)/g)) note(kindsNamed(m[1] as string));
  if (/\bcreatures? (?:[\w ]+ )?gets? [+-]\w+\/-[1-9x]/.test(text)) note(['Creatures']);
  return ANSWER_KINDS.filter((k) => found.has(k));
}

export function answerGroups(rows: readonly ReportRow[]): Map<AnswerKind, Group> {
  const out = new Map<AnswerKind, Group>(ANSWER_KINDS.map((k) => [k, new Map()]));
  for (const { card, count } of rows) {
    if (!card || count < 1) continue;
    for (const kind of answersOf(card)) add(out.get(kind)!, card.name, count);
  }
  return out;
}

/** Instants and cards with flash, by mana value 0..CURVE_TOP. */
export function instantSpeed(rows: readonly ReportRow[]): Group[] {
  const columns: Group[] = Array.from({ length: CURVE_TOP + 1 }, () => new Map());
  for (const { card, count } of rows) {
    if (!card || count < 1 || !(/\bInstant\b/.test(frontType(card.typeLine)) || keywordsOf(card).includes('Flash'))) continue;
    add(columns[Math.min(CURVE_TOP, manaValueOf(card))]!, card.name, count);
  }
  return columns;
}

export interface Theme {
  name: string;
  /** Cards that reward it. */
  payoffs: Group;
  /** Cards that supply it. */
  support: Group;
}

interface Test {
  name: string;
  pays: (text: string) => boolean;
  supplies: (card: IndexCard, text: string) => boolean;
}

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function tribe(name: string): Test {
  const one = escape(name.toLowerCase());
  const many = name === 'Elf' ? 'elves' : name === 'Dwarf' ? 'dwarves' : name === 'Wolf' ? 'wolves' : one + 's?';
  const word = '(?:' + one + '|' + many + ')';
  const pays = new RegExp('\\b(?:other|each|another|target|whenever an?|for each|number of) (?:[\\w-]+ )?' + word + '\\b|\\b' + word + ' (?:you control|spells?|creatures? you control|cards?)\\b');
  const makes = new RegExp('\\bcreates?\\b[^.]*\\b' + word + '\\b[^.]*\\btokens?\\b');
  return {
    name,
    pays: (text) => pays.test(text.replace(/\bcreates?\b[^.]*/g, '')),
    supplies: (card, text) => (/\bCreature\b/.test(frontType(card.typeLine)) && (card.typeLine.split(' // ')[0] ?? '').split(' ').includes(name)) || makes.test(text),
  };
}

const OTHER: Test[] = [
  { name: '+1/+1 counters', pays: (t) => /(?:with|has|have) (?:an? )?\+1\/\+1 counters?|for each \+1\/\+1 counter|counters? (?:are|is) (?:put|placed)|\bproliferate\b/.test(t), supplies: (_, t) => /\bputs? [^.]*\+1\/\+1 counters? on|enters [^.]*with [^.]*\+1\/\+1 counters?/.test(t) },
  { name: 'Tokens', pays: (t) => /\btokens you control\b|for each [^.]*\btoken|number of [^.]*\btokens|whenever [^.]*\btokens? [^.]*enters/.test(t), supplies: (card) => rolesOf(card).includes('Tokens') },
  { name: 'Gaining life', pays: (t) => /whenever you gain life|if you(?:'ve)? gained life|life you (?:have )?gained/.test(t), supplies: (card) => rolesOf(card).includes('Life gain') },
  { name: 'Artifacts', pays: (t) => /\bartifacts you control\b|for each artifact|whenever an? (?:[\w-]+ )?artifact|number of artifacts/.test(t), supplies: (card) => /\bArtifact\b/.test(frontType(card.typeLine)) },
  { name: 'Enchantments', pays: (t) => /\benchantments you control\b|for each enchantment|whenever an? (?:[\w-]+ )?enchantment|number of enchantments/.test(t), supplies: (card) => /\bEnchantment\b/.test(frontType(card.typeLine)) },
];

/** Every theme something in the deck rewards: the deck's creature types first, then the rest. */
export function payoffsOf(rows: readonly ReportRow[]): Theme[] {
  const live = rows.flatMap((r) => (r.card && r.count > 0 ? [{ card: r.card, count: r.count }] : []));
  const tribes = new Set<string>();
  for (const { card } of live) {
    // Types that only the tokens a card makes have: the capitalised words before "creature token".
    for (const made of card.text.matchAll(/\bcreates?\b[^.]*?\bcreature tokens?\b/gi)) {
      const named = /((?:[A-Z][a-z'-]+ )+)(?:(?:artifact|enchantment) )?creature tokens?$/.exec(made[0])?.[1] ?? '';
      for (const t of named.split(' ').filter((w) => w !== '' && !/^(?:Creates?|Legendary)$/.test(w))) tribes.add(t);
    }
    if (!/\bCreature\b/.test(frontType(card.typeLine))) continue;
    const types = (card.typeLine.split(' // ')[0] ?? '').split(/\s[\u{2014}-]\s/u)[1] ?? '';
    for (const t of types.split(' ').filter(Boolean)) tribes.add(t);
  }
  return [...[...tribes].sort().map(tribe), ...OTHER].flatMap((test) => {
    const theme: Theme = { name: test.name, payoffs: new Map(), support: new Map() };
    for (const { card, count } of live) {
      // A card's own name may hold the word being looked for.
      const text = card.text.split(card.name).join('this').toLowerCase();
      if (test.pays(text)) add(theme.payoffs, card.name, count);
      if (test.supplies(card, text)) add(theme.support, card.name, count);
    }
    return theme.payoffs.size > 0 ? [theme] : [];
  });
}
