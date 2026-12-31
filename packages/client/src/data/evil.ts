// The evil score: how annoying a card, and a deck of them, is to sit across from. For fun; it never
// stops a deck from being played. Read from rules text with simple patterns, as the deck editor's
// roles are (ui/deckEditor/deckReport.ts), so it is an estimate, and it works for homemade cards that
// nobody has voted on. Pure: no DOM.
import type { Card } from '@proxytable/shared';

/** What makes a card annoying, in the order the group minds it. */
export const EVILS = ['Long turns', 'Misery', 'Denial', 'Resets', 'Stalling', 'Fair play', 'Reputation'] as const;
export type Evil = (typeof EVILS)[number];

export interface EvilReason {
  why: string;
  kind: Evil;
  /** What it adds before the reasons are put together. */
  points: number;
}

export interface CardEvil {
  /** 0 to 10, exact; `shown` is the whole number a player sees. */
  value: number;
  shown: number;
  /** The worst first. */
  reasons: EvilReason[];
}

interface Rule {
  why: string;
  kind: Evil;
  points: number;
  /** Tested on one sentence at a time, in lower case and without reminder text. */
  test: RegExp;
  /** A sentence that reads alike and is no harm to anyone else. */
  not?: RegExp;
  /** Worse when it can happen again and again. */
  again?: boolean;
  /** Said in other words by these rules too: only the first of them that fits a sentence counts. */
  group?: string;
}

/** Everyone, or the others: never "you" alone, whose drawbacks are no evil. */
const THEM = "(?:each|every|all|target|an|that|your|the chosen|defending) (?:other )?(?:opponents?|players?)|(?:your )?opponents|players|they";
const MANY = '(?:two|three|four|five|six|seven|x|that many|half)';
const THINGS = '(?:nonland |nontoken |other |attacking |tapped |untapped |colored |artifact |nonartifact |noncreature )*(?:creatures?|permanents?|artifacts?|enchantments?|planeswalkers?|nonlands?)';

const TUTOR = 'Searches for any card';

const RULES: readonly Rule[] = [
  // ---- long turns ----
  { why: 'Takes extra turns', kind: 'Long turns', points: 7, test: /\bextra turns?\b/, not: /can't take extra|would (?:begin|take) an extra|lose the game/, again: true },
  { why: 'Extra combats', kind: 'Long turns', points: 3, test: /\badditional combat phase/, again: true },
  { why: 'Storm', kind: 'Long turns', points: 4, test: /^storm$|\bha(?:s|ve) storm\b/ },
  { why: 'Untaps on every turn', kind: 'Long turns', points: 3.5, test: /\buntap (?:all|each)\b[^.]*\bduring each other player's untap step/ },
  { why: 'Casts for free', kind: 'Long turns', points: 1.5, test: /\bcast\b[^.]*\bwithout paying (?:its|their) mana costs?\b/, again: true },
  { why: TUTOR, kind: 'Long turns', points: 1.5, test: /\bsearch(?:es)? your library for (?:a|two|three|up to \w+) cards?\b(?! named)/, again: true },

  // ---- misery ----
  { why: 'Empties hands', kind: 'Misery', points: 6, test: new RegExp(`(?:${THEM})\\b[^.]*\\bdiscards? (?:their hands?|all)`), again: true, group: 'discard' },
  { why: 'Makes everyone discard', kind: 'Misery', points: 4, test: /\b(?:each|every) (?:other )?(?:opponent|player) discards?\b/, again: true, group: 'discard' },
  { why: 'Makes a player discard', kind: 'Misery', points: 2, test: new RegExp(`(?:target|that) (?:opponent|player) discards?\\b`), again: true, group: 'discard' },
  { why: 'Annihilator', kind: 'Misery', points: 6, test: /\bannihilator \d/ },
  { why: 'Makes everyone sacrifice', kind: 'Misery', points: 4, test: new RegExp('\\b(?:each|every) (?:other )?(?:opponent|player) sacrifices?\\b'), not: /sacrifices? [^.]*\blands?\b/, again: true, group: 'sacrifice' },
  { why: 'Makes a player sacrifice', kind: 'Misery', points: 2, test: /\b(?:target|that|defending) (?:opponent|player) sacrifices?\b/, again: true, group: 'sacrifice' },
  { why: 'Steals for a turn', kind: 'Misery', points: 2, test: /\bgains? control of\b[^.]*until end of turn/, again: true, group: 'steal' },
  { why: 'Steals what others have', kind: 'Misery', points: 5, test: /\b(?:you )?(?:gain|exchange) control of\b|\byou control (?:enchanted|target|that) (?:creature|permanent|artifact|land|player|opponent)\b|\byou control your opponents\b|\bopponent\b[^.]*\bonto the battlefield under your control\b/, not: /\byou own\b|as long as you control|if you control/, again: true, group: 'steal' },
  { why: "Plays other players' cards", kind: 'Misery', points: 3, test: /\byou may (?:play|cast)\b[^.]*(?:opponent|that player|you don't own|their (?:hand|library|graveyard))/, again: true },
  { why: 'Exiles whole libraries or hands', kind: 'Misery', points: 5, test: /\b(?:opponents?|players?) exiles? (?:all|their (?:hand|library)|half|the top half)|\bexile (?:all cards from )?(?:target|each) (?:player|opponent)'s (?:hand|library)/, not: /graveyard/ },
  { why: 'Mills', kind: 'Misery', points: 1.5, test: /\b(?:each|target|that) (?:opponent|player)s? mills?\b/, again: true },
  { why: 'Poison', kind: 'Misery', points: 3.5, test: /\binfect\b|\btoxic \d|\bgets? [^.]*\bpoison counters?\b/, not: /can't|or more poison/ },
  { why: 'Profits from what others do', kind: 'Misery', points: 3, test: /\bwhenever (?:an opponent|another player|a player other than you) (?:draws|casts|searches|taps|discards|sacrifices)\b/ },
  { why: 'Hurts everyone again and again', kind: 'Misery', points: 1.5, test: /^(?:whenever|at the beginning)[^.]*\b(?:each opponent loses|damage to each opponent|that player loses|damage to that player)\b/ },

  // ---- denial ----
  { why: 'Destroys all lands', kind: 'Denial', points: 9, test: /\b(?:destroy|exile|return) (?:all|each|every)(?: nonbasic)? lands?\b(?! cards?)|\b(?:destroy|exile) all (?:nontoken )?permanents\b(?! (?:except|with|that|target))|\bsacrifices (?:all|(?:three|four|five|six|x|half)) (?:of )?(?:the )?lands?\b|\bplayer chooses\b[^.]*\blands?\b[^.]*\bsacrifices the rest\b/, not: /\byou control\b|\bfrom your\b|graveyard/, group: 'land' },
  { why: 'Destroys every land of a type', kind: 'Denial', points: 5.5, test: /\bdestroy all (?:plains|islands|swamps|mountains|forests)\b/, group: 'land' },
  { why: 'Mixes up the whole table', kind: 'Resets', points: 6, test: /\beach player (?:shuffles all permanents|gains control of each)|\bplayer chooses\b[^.]*\bsacrifices the rest\b/ },
  { why: 'Turns lands off', kind: 'Denial', points: 6, test: /\bnonbasic lands are\b|\blands? (?:your opponents control|don't|can't)\b[^.]*(?:untap|tapped|lose|have)/, not: /\byou control\b/, group: 'land' },
  { why: 'Makes others lose lands', kind: 'Denial', points: 5, test: /\b(?:each|that|target|every) (?:other )?(?:opponent|player) (?:sacrifices?|returns?) [^.]*\blands?\b/, not: /nonland|graveyard/, again: true, group: 'land' },
  { why: 'Destroys lands', kind: 'Denial', points: 3, test: /\b(?:destroy|exile|gain control of) (?:up to \w+ )?target (?:nonbasic )?land\b(?! card)/, again: true, group: 'land' },
  { why: 'Stops others casting', kind: 'Denial', points: 6, test: new RegExp(`(?:${THEM})\\b[^.]*\\bcan't (?:cast|play)\\b|\\bspells? can't be cast\\b`), not: /\bthis turn\b|during combat|can't cast this|"[^"]*you can't/, group: 'cast' },
  { why: 'Stops others casting for a turn', kind: 'Denial', points: 3, test: new RegExp(`(?:${THEM})\\b[^.]*\\bcan't (?:cast|play)\\b`), group: 'cast' },
  { why: 'Makes spells cost more', kind: 'Denial', points: 4, test: /\bspells?\b[^.]*\bcosts? \{?\w+\}? more\b/, not: /^(?:this spell|equip|spells? you cast)|this spell|for each target|\btargets? this|\byou cast cost/ },
  { why: 'Taxes what others do', kind: 'Denial', points: 4, test: /\bunless (?:that player|they|that opponent) pays?\b|\bthat player may pay\b|^(?:all|each) [^.]*\bha(?:s|ve) "at the beginning of your upkeep\b[^"]*\bunless you pay\b/, not: /^counter|attack|deals|loses|\bcounter (?:that|target|it)\b/ },
  { why: 'Turns abilities off', kind: 'Denial', points: 4, test: /\bactivated abilities\b[^.]*\bcan't be activated\b|\blose all abilities\b/, not: /until end of turn|enchanted|target|chosen name|\bits activated|\bit loses/ },
  { why: 'Stops things triggering', kind: 'Denial', points: 3.5, test: /\bdon't cause abilities\b[^.]*\bto trigger\b/ },
  { why: 'Limits drawing or searching', kind: 'Denial', points: 4.5, test: new RegExp(`(?:${THEM})\\b[^.]*\\bcan't (?:draw|search)\\b|\\bmaximum hand size is reduced\\b`), not: /\bthis turn\b/ },
  { why: 'Stops life gain', kind: 'Denial', points: 1.5, test: new RegExp(`(?:${THEM})\\b[^.]*\\bcan't gain life\\b`), not: /\bthis turn\b/ },
  { why: 'Counters spells again and again', kind: 'Denial', points: 4, test: /^(?:whenever|[^.]*:)[^.]*\bcounter (?:that|target|it)\b/, not: /becomes the target|sacrifice this/, group: 'counter' },

  // ---- resets ----
  { why: 'Destroys everything', kind: 'Resets', points: 4, test: new RegExp(`\\b(?:destroy|exile) (?:all|each|every) (?:other )?${THINGS}`), not: /\bgraveyards?\b|\btokens? you\b|\byou control\b|tokens? created/, again: true, group: 'wipe' },
  { why: "Returns everyone's things", kind: 'Resets', points: 4, test: new RegExp(`\\breturn (?:all|each) ${THINGS}[^.]*\\bhands?\\b`), not: /graveyard|you control to your/, again: true, group: 'wipe' },
  { why: 'Damage to every creature', kind: 'Resets', points: 2.5, test: /\bdamage to each (?:other )?creature\b|\b(?:all|each) (?:other )?creatures? gets? -/, not: /you don't control/, again: true, group: 'wipe' },
  { why: 'Hits everyone else at once', kind: 'Resets', points: 3.5, test: /^overload\b/, group: 'wipe' },
  { why: "Shrinks everyone else's creatures", kind: 'Resets', points: 3.5, test: /\bcreatures (?:your opponents|you don't) control (?:get -|have base|lose)/, not: /until end of turn/, group: 'wipe' },
  { why: 'Wins or loses on the spot', kind: 'Resets', points: 3, test: /\byou win the game\b|\b(?:player|opponent)s? loses? the game\b/, not: /can't|don't/ },

  // ---- stalling ----
  { why: 'Nobody untaps', kind: 'Stalling', points: 9, test: /\bplayers skip their untap steps?\b/, group: 'skip' },
  { why: 'Skips turns', kind: 'Stalling', points: 6, test: new RegExp(`(?:${THEM})\\b[^.]*\\bskips? (?:their|his or her|that|the)\\b`), not: /^you|would begin/, group: 'skip' },
  { why: 'Keeps everything tapped', kind: 'Stalling', points: 6, test: /\b(?:permanents|creatures|artifacts|lands|plains|islands|swamps|mountains|forests)\b[^.]*\b(?:don't|can't) untap during their controllers?'|\bcan't untap more than\b/, not: /^(?:target|enchanted|those|that|up to)|you control/ },
  { why: 'Keeps something tapped', kind: 'Stalling', points: 1.5, test: /\b(?:doesn't|don't) untap during (?:its|their) controllers?'/, not: /^this|your next/ },
  { why: 'Others enter tapped', kind: 'Stalling', points: 3, test: /\b(?:your opponents control|players? controls?|opponents'?|artifacts|creatures|lands)\b[^.]*\benters? (?:the battlefield )?tapped\b/, not: /^this|tokens?|you control|under your control/ },
  { why: "Others can't attack", kind: 'Stalling', points: 3, test: /\bcreatures?\b[^.]*\bcan't attack\b/, not: /^(?:this|enchanted|target|up to|that|it)\b|you control can't|defender/ },
  { why: "Can't be hurt", kind: 'Stalling', points: 2.5, test: /\bprevent all damage that would be dealt to you\b|\byou gain protection from everything\b|\byour life total can't change\b/ },
  { why: 'No combat damage', kind: 'Stalling', points: 1.5, test: /\bprevent all combat damage\b/, again: true },

  // ---- fair play: what any deck does, worth a little ----
  { why: 'Counters a spell', kind: 'Fair play', points: 1.5, test: /\bcounter target\b/, group: 'counter' },
  { why: 'Removes a card', kind: 'Fair play', points: 1, test: /\b(?:destroy|exile) (?:up to \w+ )?(?:another |other )?target (?!cards?|land)|\breturn (?:up to \w+ )?target\b[^.]*\bto its owner's hand\b/, not: /target [^.]*(?:you control\b|graveyard|card)/, again: true },
];

/** A permanent's triggered or activated ability, which goes on; not one that happens once as it arrives. */
const REPEATS = /^(?:whenever|at the beginning)|^(?!.*sacrifice this)[^."]*(?:\{[^}]+\}|\[?\+\d+\]?|\[0\])[^."]*:/;

/** The text as separate sentences, each knowing whether what it does can happen again and again. */
function sentences(card: Pick<Card, 'text' | 'typeLine' | 'name'>): { text: string; again: boolean }[] {
  const permanent = !/\b(?:instant|sorcery)\b/i.test(card.typeLine.split(' // ')[0] ?? '');
  const own = card.name.toLowerCase().split(' // ').flatMap((name) => [name, name.split(',')[0]!]);
  let text = card.text.toLowerCase().replaceAll('’', "'").replace(/\([^)]*\)/g, '');
  // A card that names itself says "this": "Grim Warden can't attack" is its own drawback.
  for (const name of own) if (name.length > 3) text = text.replaceAll(name, 'this');
  return text.split('\n').flatMap((whole) => {
    // Without the bullet of a choice, or an ability's own name: "Landfall — Whenever…".
    const line = whole.trim().replace(/^• */, '').replace(/^[^—."]{1,40} — /, '');
    const again = permanent && REPEATS.test(line);
    return line.split(/(?<=[.!])\s+/).map((part) => ({ text: part.trim(), again })).filter((s) => s.text !== '');
  });
}

const MOST = 10;
/** How a real card's salt, voted by players from 0 to 4 and in practice up to about 3, is read as evil. */
const SALTIEST = 3;
const OURS = 0.7;

/**
 * What a real card's score becomes once players have voted on it: mostly what we read in its text,
 * and never less. Only scripts/build-evil.mjs asks; its answers are what the app ships.
 */
export const withVotes = (text: number, salt: number): number => Math.max(text, text * OURS + Math.min(MOST, (salt / SALTIEST) * MOST) * (1 - OURS));

/**
 * How evil one card is. The worst thing it does counts in full and each further one half as much as
 * the one before, so that a wall of text is not evil by its length. `known`: the score a real card
 * was given beforehand (evilList.ts), for cards that are worse than their text lets on.
 */
export function cardEvil(card: Pick<Card, 'text' | 'typeLine' | 'name'>, known = 0): CardEvil {
  const found = new Map<string, EvilReason>();
  for (const { text, again } of sentences(card)) {
    const grouped = new Set<string>();
    for (const rule of RULES) {
      if (rule.group && grouped.has(rule.group)) continue;
      if (!rule.test.test(text) || rule.not?.test(text)) continue;
      if (rule.group) grouped.add(rule.group);
      const twice = again && rule.again === true;
      const points = twice ? rule.points * 1.4 : rule.points;
      const why = twice ? rule.why + ', again and again' : rule.why;
      // One reason for each kind of thing, however many sentences say it.
      const key = rule.group ?? rule.why;
      if ((found.get(key)?.points ?? 0) < points) found.set(key, { why, kind: rule.kind, points });
    }
  }
  const reasons = [...found.values()].sort((a, b) => b.points - a.points);
  const text = Math.min(MOST, reasons.reduce((sum, r, i) => sum + r.points / 2 ** i, 0));
  const value = Math.min(MOST, Math.max(text, known));
  if (value > text) reasons.push({ why: 'Players everywhere groan at it', kind: 'Reputation', points: value - text });
  return { value, shown: Math.round(value), reasons };
}

export interface EvilRow {
  card: Pick<Card, 'text' | 'typeLine' | 'name'> | undefined;
  count: number;
  commander?: boolean;
}

export interface DeckEvil {
  /** 0 to 100, never quite 100. */
  score: number;
  title: string;
  /** The cards that count, the worst first. */
  worst: { name: string; count: number; commander: boolean; evil: CardEvil; weight: number }[];
}

/** From which score on a deck is called what. */
export const TITLES: readonly (readonly [from: number, title: string])[] = [
  [0, 'Pure of Heart'],
  [10, 'Slightly Tainted'],
  [30, 'Wicked Little Thing'],
  [50, 'Corrupted Menace'],
  [70, 'Abyssal Party Pooper'],
  [90, 'Evil Incarnate, Banned from Game Night'],
];
export const titleOf = (score: number): string => TITLES.filter(([from]) => score >= from).at(-1)![1];

const CARD_TITLES = ['Harmless', 'Cheeky', 'Cheeky', 'Mischievous', 'Mischievous', 'Wicked', 'Wicked', 'Vile', 'Vile', 'Abyssal', 'Evil Incarnate'] as const;
/** What a card is called, by its whole-number score. */
export const titleOfCard = (shown: number): string => CARD_TITLES[Math.max(0, Math.min(10, shown))]!;

/** The score as it is shown, everywhere the same: "63.42". */
export const evilText = (score: number): string => score.toFixed(2);

/** How much of a card's evil it takes to matter: one nasty card outweighs many that are a little so. */
const BITE = 1.6;
/** The weight at which a deck is 63 of 100. */
const HALFWAY = 260;
/** A commander is always at hand. */
const COMMANDER = 2.5;

/**
 * How evil a deck is: its cards' evil added up, each further bit moving the score less, so that no
 * number of evil cards quite reaches 100. An average would hide five horrible cards among ninety
 * harmless ones, and a plain sum would stop telling the worst decks apart.
 */
export function deckEvil(rows: readonly EvilRow[], evilOf: (card: NonNullable<EvilRow['card']>) => CardEvil = cardEvil): DeckEvil {
  const worst: DeckEvil['worst'] = [];
  let tutors = 0;
  for (const { card, count, commander = false } of rows) {
    if (!card || count < 1) continue;
    const evil = evilOf(card);
    if (evil.value === 0) continue;
    if (evil.reasons.some((r) => r.why.startsWith(TUTOR))) tutors += count;
    worst.push({ name: card.name, count, commander, evil, weight: evil.value ** BITE * count * (commander ? COMMANDER : 1) });
  }
  worst.sort((a, b) => b.weight - a.weight || a.name.localeCompare(b.name, 'en'));
  // Every search for any card brings the worst ones to hand sooner.
  const total = worst.reduce((sum, w) => sum + w.weight, 0) * (1 + Math.min(10, tutors) * 0.03);
  const score = 100 * (1 - Math.exp(-total / HALFWAY));
  return { score, title: titleOf(score), worst };
}
