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
  /** 0 to 10, shown with two decimals; `shown` is the step its title goes by. */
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
  /** How many times worse it is when it can happen again and again; without it, no worse. */
  again?: number;
  /** Said in other words by these rules too: only the first of them that fits a sentence counts. */
  group?: string;
}

/** Everyone, or the others: never "you" alone, whose drawbacks are no evil. */
const THEM = "(?:each|every|all|target|an|that|your|the chosen|defending) (?:other )?(?:opponents?|players?)|(?:your )?opponents|players|they";
const THINGS = '(?:non(?:black|white|blue|red|green|basic|human|legendary) |monocolored |multicolored |colorless |nonland |nontoken |other |attacking |tapped |untapped |colored |artifact |nonartifact |noncreature )*(?:creatures?|permanents?|artifacts?|enchantments?|planeswalkers?|nonlands?)';

const TUTOR = 'Searches for any card';

/** Overload, on a card that does something to what others have (sentences() marks it). */
const OVERLOAD = /^overload\b(?!.*your own)/;

const RULES: readonly Rule[] = [
  // ---- long turns ----
  { why: 'Takes extra turns', kind: 'Long turns', points: 7, test: /\bextra turns?\b|\btakes? another turn\b/, not: /can't take extra|would (?:begin|take) an extra|lose the game/, again: 1.4 },
  { why: 'Extra combats', kind: 'Long turns', points: 3, test: /\badditional combat phase/, again: 1.4 },
  { why: 'Storm', kind: 'Long turns', points: 4, test: /^(?:[a-z ]+, )*storm$|\bha(?:s|ve) storm\b/ },
  { why: 'Untaps on every turn', kind: 'Long turns', points: 3.5, test: /\buntap (?:all|each)\b[^.]*\bduring each other player's untap step/ },
  { why: 'Casts for free', kind: 'Long turns', points: 1.5, test: /\bcast\b[^.]*\bwithout paying (?:its|their) mana costs?\b/, again: 1.4 },
  { why: TUTOR, kind: 'Long turns', points: 1.5, test: /\bsearch(?:es)? your library for (?:a|two|three|up to \w+) cards?\b(?! named| with the same name|[^.]*\bexile (?:them|those))/, again: 1.4 },

  // ---- misery ----
  { why: 'Empties hands', kind: 'Misery', points: 6, test: new RegExp(`(?:${THEM})\\b[^.]*\\bdiscards? (?:their hands?|all the cards in their hands?|all cards in their hands?)`), again: 1.2, group: 'discard' },
  { why: 'Makes everyone discard', kind: 'Misery', points: 4, test: /\b(?:each|every) (?:other )?(?:opponent|player) discards?\b/, again: 1.4, group: 'discard' },
  { why: 'Makes a player discard', kind: 'Misery', points: 2, test: new RegExp(`(?:target|that) (?:opponent|player) discards?\\b|\\beach (?:player|opponent)[^.]*\\bdiscards all\\b`), again: 1.4, group: 'discard' },
  { why: 'Annihilator', kind: 'Misery', points: 6, test: /\bannihilator (?:\d|x\b)/ },
  { why: 'Makes everyone sacrifice', kind: 'Misery', points: 4, test: new RegExp('\\b(?:each|every) (?:other )?(?:opponent|player) sacrifices?\\b'), not: /sacrifices? [^.]*\blands?\b/, again: 1.4, group: 'sacrifice' },
  { why: 'Makes a player sacrifice', kind: 'Misery', points: 2, test: /\b(?:target|that|defending) (?:opponent|player) sacrifices?\b/, again: 1.4, group: 'sacrifice' },
  { why: 'Steals for a turn', kind: 'Misery', points: 2, test: /\bgains? control of\b[^.]*until end of turn/, again: 1.4, group: 'steal' },
  { why: 'Steals what others have', kind: 'Misery', points: 5, test: /\b(?:you )?(?:gain|exchange) control of\b|\byou control (?:enchanted|target|that) (?:creature|permanent|artifact|land|player|opponent)\b|\byou control your opponents\b|\bopponent\b[^.]*\bonto the battlefield under your control\b/, not: /\b(?:opponent|player|they) (?:may )?gains? control of (?:this|it)\b|\byou own\b|as long as you control|if you control/, again: 1.2, group: 'steal' },
  { why: "Plays other players' cards", kind: 'Misery', points: 3, test: /\byou may (?:play|cast)\b[^.]*(?:opponent|that player|you don't own|their (?:hand|library|graveyard))/, again: 1.4 },
  { why: 'Exiles whole libraries or hands', kind: 'Misery', points: 5, test: /\b(?:opponents?|players?) exiles? (?:all|their (?:hand|library)|half|the top half)|\bexile (?:all cards from )?(?:target|each) (?:player|opponent)'s (?:hand|library)/, not: /graveyard/ },
  { why: 'Mills', kind: 'Misery', points: 1.5, test: /\b(?:each|target|that) (?:opponent|player)s? mills?\b/, again: 1.4 },
  { why: 'Poison', kind: 'Misery', points: 3.5, test: /\binfect\b|\btoxic (?:[2-9]|\d\d)|\bgets? [^.]*\bpoison counters?\b/, not: /can't|or more poison/, group: 'poison' },
  { why: 'A little poison', kind: 'Misery', points: 2, test: /\btoxic 1\b/, group: 'poison' },
  { why: 'Profits from what others do', kind: 'Misery', points: 3, test: /\bwhenever (?:an opponent|another player|a player other than you) (?:draws|casts|searches|taps|discards|sacrifices)\b/ },
  { why: 'Hurts everyone again and again', kind: 'Misery', points: 1.5, test: /^(?:whenever|at the beginning)[^.]*\b(?:each opponent loses|damage to each opponent|damage to that player)\b/, group: 'drain' },
  { why: 'Drains a player again and again', kind: 'Misery', points: 2, test: /^(?:whenever|at the beginning)[^.]*\b(?:(?:target|that) (?:opponent|player)|its controller) loses\b/, group: 'drain' },
  { why: 'Forces creatures to attack', kind: 'Misery', points: 2, test: /\b(?:is|are) goaded\b|\bgoad (?:it|them|that|target|each|all|up to)\b|\b(?:enchanted creature|creatures your opponents control)\b[^.]*\battacks? each (?:combat|turn)\b/, again: 1.3 },

  // ---- denial ----
  { why: 'Destroys all lands', kind: 'Denial', points: 9, test: /\b(?:destroy|exile|return) (?:all|each|every)(?: nonbasic)? lands?\b(?! cards?)|\b(?:destroy|exile) all (?:nontoken )?permanents\b(?! (?:except|with|that|target|named))|\b(?:destroy|exile) all (?!nonland)[^.]*\band (?:all )?lands\b(?! cards?)|\breturn all permanents to their owners?'s? hands?|\bdestroy all (?:of )?(?:target|each) (?:opponent|player)'s lands\b|\bsacrifices (?:all|(?:three|four|five|six|x|half)) (?:of )?(?:the )?lands?\b|\bplayer chooses\b[^.]*\blands?\b[^.]*\bsacrifices the rest\b/, not: /except[^.]*\blands?\b|\byou control\b|\bfrom your\b|graveyard/, group: 'land' },
  { why: 'Destroys every land of a type', kind: 'Denial', points: 5.5, test: /\bdestroy all (?:plains|islands|swamps|mountains|forests)\b/, not: /you control/, group: 'land' },
  { why: 'Mixes up the whole table', kind: 'Resets', points: 6, test: /\beach player (?:shuffles all permanents|gains control of each)|\bplayer chooses\b[^.]*\bsacrifices the rest\b/ },
  { why: 'Turns lands off', kind: 'Denial', points: 6, test: /\bnonbasic lands are\b|\blands? (?:your opponents control|don't|can't)\b[^.]*(?:untap|lose|have)/, not: /\bdon't untap during|\byou control\b/, group: 'land' },
  { why: 'Makes others lose lands', kind: 'Denial', points: 5, test: /(?:\b(?:each|that|target|every) (?:other )?(?:opponent|player)|\bits controller) (?:sacrifices?|returns?) [^.]*\blands?\b/, not: /nonland|graveyard/, again: 1.4, group: 'land' },
  { why: 'Destroys lands', kind: 'Denial', points: 3, test: /\b(?:destroy|exile|gain control of) (?:up to )?(?:\w+ )?target (?:nonbasic )?lands?\b(?! card)/, again: 1.4, group: 'land' },
  { why: 'Stops others casting', kind: 'Denial', points: 6, test: new RegExp(`(?:${THEM})\\b[^.]*\\bcan't (?:cast|play)\\b|\\bspells?\\b[^.]*\\bcan't be cast\\b|\\bcan (?:only )?cast (?:only one spell|one spell each|spells only)\\b|\\benchanted (?:player|opponent) can't cast\\b`), not: /\bthis turn\b|during combat|can't cast this|"[^"]*you can't/, group: 'cast' },
  { why: 'Stops others casting for a turn', kind: 'Denial', points: 3, test: new RegExp(`(?:${THEM})\\b[^.]*\\bcan't (?:cast|play)\\b`), group: 'cast' },
  { why: 'Makes spells cost more', kind: 'Denial', points: 4, test: /\bspells?\b[^.]*\bcosts? (?:\{?\w+\}? more|an additional \{)/, not: /^(?:this spell|equip|spells? you cast)|this spell|for each target|\btargets? this|\byou cast cost/ },
  { why: 'Taxes what others do', kind: 'Denial', points: 4, test: /\bunless (?:that player|they|that opponent) pays?\b|\bthat player may pay\b|^(?:all|each) [^.]*\bha(?:s|ve) "at the beginning of your upkeep\b[^"]*\bunless you pay\b/, not: /^counter|attack|deals|loses|\bcounter (?:that|target|it)\b/ },
  { why: 'Turns abilities off', kind: 'Denial', points: 4, test: /\bactivated abilities\b[^.]*\bcan't be activated\b|\blose all abilities\b/, not: /until end of turn|enchanted|target|chosen name|\bits activated|\bit loses/ },
  { why: 'Stops things triggering', kind: 'Denial', points: 3.5, test: /\bdon't cause abilities\b[^.]*\bto trigger\b/ },
  { why: 'Limits drawing or searching', kind: 'Denial', points: 4.5, test: new RegExp(`(?:${THEM})\\b[^.]*\\bcan't (?:draw|search)\\b|\\bopponents?(?:'s?)? maximum hand size is reduced\\b|\\bopponent would draw\\b[^.]*\\b(?:you draw|instead)\\b`), not: /\bthis turn\b/ },
  { why: 'Stops life gain', kind: 'Denial', points: 1.5, test: new RegExp(`(?:${THEM})\\b[^.]*\\bcan't gain life\\b`), not: /\bthis turn\b/ },
  { why: 'Counters spells again and again', kind: 'Denial', points: 4, test: /^(?:whenever|[^.]*:)[^.]*\bcounter (?:that|target|it)\b/, not: /becomes the target|sacrifice this/, group: 'counter' },

  // ---- resets ----
  { why: 'Destroys everything', kind: 'Resets', points: 4, test: new RegExp(`\\b(?:destroy|exile) (?:all|each|every) (?:other )?${THINGS}|\\bdestroy all (?:humans|tokens)\\b|\\bput all creatures on the bottom\\b`), not: /\bnamed\b|with the most votes|\bgraveyards?\b|\btokens? you\b|\byou control\b|tokens? created/, again: 1.4, group: 'wipe' },
  { why: "Returns everyone's things", kind: 'Resets', points: 4, test: new RegExp(`\\breturn (?:all|each) ${THINGS}[^.]*\\bhands?\\b`), not: /graveyard|you control to your/, again: 1.4, group: 'wipe' },
  { why: 'Damage to every creature', kind: 'Resets', points: 2.5, test: /\bdamage to each (?:other )?creature\b|\b(?:all|each) (?:other )?creatures? gets? -/, not: /you don't control/, again: 1.4, group: 'wipe' },
  { why: 'Hits everyone else at once', kind: 'Resets', points: 3.5, test: OVERLOAD, group: 'wipe' },
  { why: "Shrinks everyone else's creatures", kind: 'Resets', points: 3.5, test: /\bcreatures (?:your opponents|you don't) control (?:get -\d+\/-[1-9x]|have base|lose all)/, not: /until end of turn/, group: 'wipe' },
  { why: 'Wins or loses on the spot', kind: 'Resets', points: 3, test: /\byou win the game\b|\b(?:player|opponent)s? loses? the game\b/, not: /can't|don't/ },

  // ---- stalling ----
  { why: 'Nobody untaps', kind: 'Stalling', points: 9, test: /\bplayers skip their untap steps?\b/, group: 'skip' },
  { why: 'Skips turns', kind: 'Stalling', points: 6, test: new RegExp(`(?:${THEM})\\b[^.]*\\bskips? (?:their|his or her|that|the)\\b`), not: /^you|would begin/, group: 'skip' },
  { why: 'Keeps everything tapped', kind: 'Stalling', points: 6, test: /\b(?:permanents|creatures|artifacts|lands|plains|islands|swamps|mountains|forests)\b[^.]*\b(?:don't|can't) untap during their controllers?'|\bcan't untap more than\b/, not: /^(?:target|enchanted|those|that|up to)|you control/, group: 'untap' },
  { why: 'Keeps something tapped', kind: 'Stalling', points: 1.5, test: /\b(?:doesn't|don't) untap during (?:its|their) controllers?'/, not: /^this|your next/, group: 'untap' },
  { why: 'Others enter tapped', kind: 'Stalling', points: 3, test: /\b(?:your opponents control|players? controls?|opponents'?|artifacts|creatures|lands|permanents)\b[^.]*\benters? (?:the battlefield )?tapped\b/, not: /^this|tokens?|you control|under your control/ },
  { why: "Others can't attack you", kind: 'Stalling', points: 4, test: /\bcreatures?\b[^.]*\bcan't attack you\b/, not: /^(?:this|enchanted|target|up to|that|it)\b|defender/, group: 'attack' },
  { why: 'Locks a creature down', kind: 'Denial', points: 3, test: /\benchanted (?:creature|permanent|artifact|planeswalker)\b[^.]*(?:\bcan't attack\b(?! you\b| planeswalkers)|\bloses all (?:other )?abilities\b|\bactivated abilities can't be activated\b)/, not: /until end of turn/, group: 'attack' },
  { why: "Keeps a creature off its player", kind: 'Stalling', points: 1.5, test: /\benchanted creature\b[^.]*\bcan't attack (?:you|planeswalkers you)\b/, group: 'attack' },
  { why: "Others can't attack", kind: 'Stalling', points: 3, test: /\bcreatures?\b[^.]*\bcan't attack\b/, not: /^(?:this|enchanted|target|up to|that|it)\b|you control can't|defender/, group: 'attack' },
  { why: 'Turns attackers aside', kind: 'Stalling', points: 2.5, test: /\bprevent all combat damage that would be dealt to and dealt by\b/, again: 1.2 },
  { why: "Can't be hurt", kind: 'Stalling', points: 2.5, test: /\bprevent all damage that would be dealt to you\b|\byou gain protection from everything\b|\byour life total can't change\b|\ball damage that would be dealt to you is dealt to\b/ },
  { why: 'No combat damage', kind: 'Stalling', points: 1.5, test: /\bprevent all combat damage (?:that would be dealt (?:to you )?)?this turn(?! by)/, again: 1.4 },

  // ---- fair play: what any deck does, worth a little ----
  { why: 'Draws card after card', kind: 'Fair play', points: 2, test: /^whenever (?:you cast an? (?:enchantment|aura)\b|(?:this [a-z]+ or another |an )?enchantment (?:you control )?enters)[^.]*\bdraw/ },
  { why: 'Counters a spell', kind: 'Fair play', points: 1.5, test: /\bcounter target\b/, group: 'counter' },
  { why: 'Removes a card', kind: 'Fair play', points: 1, test: /\b(?:destroy|exile) (?:up to \w+ )?(?:another |other )?target (?!cards?|land)|\breturn (?:up to \w+ )?target\b[^.]*\bto its owner's hand\b/, not: /target [^.]*(?:you control\b|graveyard|card)/, again: 1.4 },
];

/** A permanent's triggered or activated ability, which goes on; not one that happens once as it arrives. */
const REPEATS = /^(?:whenever|at the beginning)|^(?!.*sacrifice this)[^."]*(?:\{[^}]+\}|\[?\+\d+\]?|\[0\])[^."]*:/;

/** No card says so much, and no sentence of one: an endless text must not hold up the page. */
const LONGEST = { text: 8000, sentence: 1000 };

/** The text as separate sentences, each knowing whether what it does can happen again and again. */
function sentences(card: Pick<Card, 'text' | 'typeLine' | 'name'>): { text: string; again: boolean }[] {
  const permanent = !/\b(?:instant|sorcery)\b/i.test(card.typeLine.split(' // ')[0] ?? '');
  const own = card.name.toLowerCase().split(' // ').flatMap((name) => [name, name.split(',')[0]!]);
  let text = card.text.slice(0, LONGEST.text).toLowerCase().replaceAll('’', "'").replace(/\([^)]*\)/g, '')
    .replace(/\bcannot\b/g, "can't").replace(/\bnon-(?=[a-z])/g, 'non').replace(/\bhis or her\b/g, 'their').replace(/\bbury\b/g, 'destroy')
    // "Your opponents discard" is "each opponent discards".
    .replace(/\b(?:all |your )?opponents (?:each )?(discard|sacrifice|exile|mill)\b/g, 'each opponent $1s')
    .replace(/\b(?:all )?players (?:each )?(discard|sacrifice|exile|mill)\b/g, 'each player $1s');
  // A card that names itself says "this": "Grim Warden can't attack" is its own drawback.
  for (const name of own) if (name.length > 3) text = text.replaceAll(name, 'this');
  // Overloading a spell that helps its own side harms nobody.
  if (/\btarget [^.]*\byou control\b/.test(text)) text = text.replace(/^overload\b/gm, 'overload your own');
  return text.split('\n').flatMap((whole) => {
    // Without the bullet of a choice, or an ability's own name: "Landfall — Whenever…".
    const line = whole.trim().replace(/^• */, '').replace(/^[^—."]{1,40} — /, '');
    const again = permanent && REPEATS.test(line) && !/\bsacrifice this\b/.test(line);
    return line.split(/(?<=[.!])\s+/).map((part) => ({ text: part.trim().slice(0, LONGEST.sentence), again })).filter((s) => s.text !== '');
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
  // Every deck has them, whatever some voters think of Islands.
  if (/\bbasic\b/i.test(card.typeLine)) return { value: 0, shown: 0, reasons: [] };
  const found = new Map<string, EvilReason>();
  for (const { text, again } of sentences(card)) {
    const grouped = new Set<string>();
    for (const rule of RULES) {
      if (rule.group && grouped.has(rule.group)) continue;
      if (!rule.test.test(text) || rule.not?.test(text)) continue;
      if (rule.group) grouped.add(rule.group);
      const twice = again && rule.again !== undefined;
      const points = twice ? rule.points * rule.again! : rule.points;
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
  [3, 'Touched by Shadow'],
  [10, 'Tainted Soul'],
  [20, 'Whisperer of Curses'],
  [30, 'Bearer of the Hex'],
  [40, 'Reaper of Hope'],
  [50, 'Corrupted Tyrant'],
  [60, 'Dread Sovereign'],
  [70, 'Abyssal Warlord'],
  [78, 'Lich of the Endless Night'],
  [85, 'Evil Incarnate'],
];
export const titleOf = (score: number): string => TITLES.filter(([from]) => score >= from).at(-1)![1];

const CARD_TITLES = ['Harmless', 'Tainted', 'Shadowed', 'Cursed', 'Corrupted', 'Wicked', 'Sinister', 'Vile', 'Dreadful', 'Abyssal', 'Evil Incarnate'] as const;
/** What a card is called, by its whole-number score. */
export const titleOfCard = (shown: number): string => CARD_TITLES[Math.max(0, Math.min(10, shown))]!;

/** The score as it is shown, everywhere the same: "63.42". */
export const evilText = (score: number): string => score.toFixed(2);
/** The title and the score together, as a player sees them: "Vile · 7.25 Evil Score". */
export const evilLabel = (title: string, score: number): string => `${title} · ${evilText(score)} Evil Score`;

/** How much of a card's evil it takes to matter: one nasty card outweighs many that are a little so. */
const BITE = 1.6;
/** The weight at which a deck is 63 of 100. */
const HALFWAY = 260;
/** How much worse each further card that locks or denies makes it, past the first few: a prison is more than its bars. */
const PILE = { free: 4, each: 0.015, most: 10 };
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
  let locks = 0;
  for (const { card, count, commander = false } of rows) {
    if (!card || count < 1) continue;
    const evil = evilOf(card);
    if (evil.value === 0) continue;
    if (evil.reasons.some((r) => r.why.startsWith(TUTOR))) tutors += count;
    if (evil.reasons.some((r) => r.kind === 'Denial' || r.kind === 'Stalling')) locks += count;
    worst.push({ name: card.name, count, commander, evil, weight: evil.value ** BITE * count * (commander ? COMMANDER : 1) });
  }
  worst.sort((a, b) => b.weight - a.weight || a.name.localeCompare(b.name, 'en'));
  // Every search for any card brings the worst ones to hand sooner.
  const total = worst.reduce((sum, w) => sum + w.weight, 0) * (1 + Math.min(10, tutors) * 0.03) * (1 + Math.max(0, Math.min(PILE.most, locks - PILE.free)) * PILE.each);
  const score = 100 * (1 - Math.exp(-total / HALFWAY));
  return { score, title: titleOf(score), worst };
}
