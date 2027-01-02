// Word lists the sub-grammars share: card types, supertypes, colours, subtypes and keywords.
import type { Color } from '@proxytable/shared';
import type { Comparison, KeywordId } from '../../ir.js';
import { KEYWORD_IDS } from '../../ir.js';
import { KEYWORDS } from '../../keywords.js';
import type { CardType, Supertype } from '../../state.js';
import type { Token } from '../lexer.js';
import type { P } from './kit.js';
import { alt, lit, map, number, opt, punct, seq, tok, word } from './kit.js';

/** CR 205.2a, the types a Commander game meets. */
export const CARD_TYPES: readonly CardType[] = ['artifact', 'battle', 'creature', 'enchantment', 'instant', 'kindred', 'land', 'planeswalker', 'sorcery'];
/** CR 205.4a. */
export const SUPERTYPES: readonly Supertype[] = ['basic', 'legendary', 'snow', 'world'];
/** Made without a prototype: "constructor" is a word on cards and no color. */
export const COLOR_WORDS: Readonly<Record<string, Color>> = Object.assign(Object.create(null) as Record<string, Color>, { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' } as const);
export const COLOR_NAMES: Readonly<Record<Color, string>> = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green' };

/**
 * Common subtypes (CR 205.3) that sloppy text writes in lower case ("a 2/2 dragon creature
 * token"). Capitalised words in a subtype position are read as subtypes whether listed or not.
 */
export const KNOWN_SUBTYPES: readonly string[] = [
  'Kithkin', 'Advisor', 'Angel', 'Assassin', 'Aura', 'Bat', 'Bear', 'Beast', 'Bird', 'Cat', 'Cleric', 'Construct', 'Demon',
  'Detective', 'Devil', 'Dinosaur', 'Djinn', 'Dog', 'Dragon', 'Drake', 'Druid', 'Dwarf', 'Elemental', 'Elf', 'Equipment',
  'Faerie', 'Fish', 'Fox', 'Fungus', 'Giant', 'Gnome', 'Goat', 'Goblin', 'God', 'Golem', 'Halfling', 'Horror', 'Horse', 'Human',
  'Hydra', 'Illusion', 'Insect', 'Knight', 'Merfolk', 'Minotaur', 'Monk', 'Mouse', 'Mutant', 'Ninja', 'Noble', 'Ogre',
  'Orc', 'Ox', 'Peasant', 'Pegasus', 'Pirate', 'Plant', 'Rabbit', 'Rat', 'Robot', 'Rogue', 'Saproling', 'Scout',
  'Serpent', 'Shaman', 'Shark', 'Skeleton', 'Snake', 'Soldier', 'Sphinx', 'Spider', 'Spirit', 'Squirrel', 'Thopter',
  'Treefolk', 'Troll', 'Turtle', 'Vampire', 'Vehicle', 'Wall', 'Warlock', 'Warrior', 'Wizard', 'Wolf', 'Wurm', 'Zombie',
  'Citizen', 'Food', 'Treasure', 'Clue', 'Blood', 'Gold', 'Map', 'Powerstone', 'Junk', 'Mutagen', 'Forest', 'Island', 'Mountain',
  'Plains', 'Swamp', 'Gate', 'Cave', 'Desert', 'Town', 'Shrine', 'Saga', 'Curse', 'Role', 'Rune', 'Shard',
];
/** The same in lower case. */
export const KNOWN_LOWER = new Set(KNOWN_SUBTYPES.map((s) => s.toLowerCase()));

/** The basic land types (CR 205.3i), and each by its plural. */
export const BASIC_LAND_TYPES: readonly string[] = ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'];
export const BASIC_BY_PLURAL: Readonly<Record<string, string>> = { plains: 'Plains', islands: 'Island', swamps: 'Swamp', mountains: 'Mountain', forests: 'Forest' };

/** Plurals that do not end in a plain s (CR 205.3 subtypes in the plural). */
const IRREGULAR_PLURALS: Readonly<Record<string, string>> = {
  elves: 'elf', dwarves: 'dwarf', wolves: 'wolf', werewolves: 'werewolf', allies: 'ally', fungi: 'fungus', mice: 'mouse', oxen: 'ox',
  sphinxes: 'sphinx', foxes: 'fox', fishes: 'fish', zombies: 'zombie', faeries: 'faerie', djinn: 'djinn',
  merfolk: 'merfolk', pegasi: 'pegasus', thieves: 'thief', leeches: 'leech', witches: 'witch', plains: 'plains',
  treefolk: 'treefolk', octopi: 'octopus', cyclopes: 'cyclops', homunculi: 'homunculus', mercenaries: 'mercenary',
  sorceries: 'sorcery', abilities: 'ability', gates: 'gate', cartouches: 'cartouche',
  // Singulars that end in s: without these "Cyclops" would lose its s.
  cyclops: 'cyclops', aurochs: 'aurochs', rhinoceros: 'rhinoceros', thalakos: 'thalakos', astartes: 'astartes', custodes: 'custodes',
  spacecraft: 'spacecraft', nixilis: 'nixilis', bolas: 'bolas', xenagos: 'xenagos', vronos: 'vronos',
};

/** The singular of a word, or the word itself; plural is true when it was one. */
export function singular(w: string): { w: string; plural: boolean } {
  const lower = w.toLowerCase();
  const irr = IRREGULAR_PLURALS[lower];
  if (irr !== undefined) return { w: irr, plural: irr !== lower };
  // A word in -us is a singular (Fungus, Pegasus, Octopus, Homunculus, Locus), never the plural of one in -u.
  // (Nor "Urza's", CR 205.3i.)
  if (/(?:us|'s)$/.test(lower)) return { w: lower, plural: false };
  // Heroes, Phoenixes, Walruses; Armies. (Those that keep an e, as Oozes and Zombies, are below or in the list.)
  if (/(?:[a-z]o|x|ch|sh|ss|[a-z]us)es$/.test(lower) && lower.length > 5) return { w: lower.slice(0, -2), plural: true };
  if (/[a-z][^aeiou]ies$/.test(lower)) return { w: lower.slice(0, -3) + 'y', plural: true };
  if (/[^s]s$/.test(lower) && lower.length > 3) return { w: lower.slice(0, -1), plural: true };
  return { w: lower, plural: false };
}

export function titleCase(w: string): string {
  return w.toLowerCase().replace(/(^|-)([a-z])/g, (_m, lead: string, ch: string) => lead + ch.toUpperCase());
}

/** With its first letter a capital, the rest as it is. */
export const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** The numbers a sentence spells out. */
export const NUMBER_NAMES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
export const numberName = (n: number): string => NUMBER_NAMES[n] ?? String(n);

/**
 * Words that are never a subtype even when capitalised at the start of a sentence: the rules
 * vocabulary the grammars read.
 */
export const RULES_WORDS: ReadonlySet<string> = new Set([
  'a', 'an', 'the', 'and', 'or', 'of', 'to', 'from', 'on', 'in', 'into', 'onto', 'with', 'without', 'for', 'each', 'all',
  'any', 'another', 'other', 'target', 'you', 'your', 'they', 'their', 'it', 'its', 'that', 'this', 'those', 'these',
  'creature', 'creatures', 'artifact', 'artifacts', 'enchantment', 'enchantments', 'land', 'lands', 'planeswalker',
  'planeswalkers', 'instant', 'instants', 'sorcery', 'sorceries', 'permanent', 'permanents', 'spell', 'spells', 'card',
  'cards', 'token', 'tokens', 'player', 'players', 'opponent', 'opponents', 'control', 'controls', 'get', 'gets', 'have',
  'has', 'gain', 'gains', 'when', 'whenever', 'at', 'if', 'until', 'up', 'as', 'long', 'equipped', 'enchanted', 'attacking',
  'blocking', 'tapped', 'untapped', 'nontoken', 'legendary', 'basic', 'snow', 'white', 'blue', 'black', 'red', 'green',
  'colorless', 'draw', 'create', 'destroy', 'exile', 'return', 'put', 'sacrifice', 'discard', 'deal', 'deals', 'add',
  'tap', 'untap', 'counter', 'counters', 'choose', 'may', 'then', 'also', 'is', 'are', 'be', 'can', "can't", 'battle',
  'battles', 'kindred', 'equipment', 'aura', 'auras', 'vehicle', 'vehicles', 'other', 'nonland', 'noncreature',
  'non', 'one', 'two', 'three', 'four', 'five', 'x', 'more', 'less', 'power', 'toughness', 'mana', 'life', 'damage',
  'commander', 'ward', 'equip', 'enchant', 'crew', 'protection', 'partner', 'flying', 'haste', 'vigilance', 'trample',
  'reach', 'menace', 'deathtouch', 'lifelink', 'indestructible', 'defender', 'hexproof', 'shroud', 'flash', 'prowess',
  'first', 'double', 'strike', 'undying', 'persist', 'cascade', 'there', 'where', 'equal', 'number', 'turn', 'end',
  'fear', 'intimidate', 'skulk', 'shadow', 'horsemanship', 'infect', 'wither', 'devoid', 'exalted', 'toxic', 'cycling', 'flashback', 'changeling',
  'cloak', 'meld', 'riot', 'melee', 'rampage', 'renown', 'renowned', 'harness', 'harnessed', 'vanishing', 'syphon', 'convoke', 'improvise', 'delve', 'evoke', 'encore', 'embalm', 'eternalize', 'gravestorm', 'demonstrate', 'echo', 'monstrosity', 'monstrous', 'adapt', 'populate', 'discover', 'gift', 'ahead', 'squad', 'replicate', 'kicker', 'kicked', 'connive', 'connives', 'detain', 'myriad', 'mobilize', 'hideaway',
  'mentor', 'evolve', 'fabricate', 'forestwalk', 'islandwalk', 'swampwalk', 'mountainwalk', 'plainswalk',
  'rebound', 'paradigm', 'retrace', 'phasing', 'multikicker', 'phase', 'phases', 'sunburst', 'compleated', 'mayhem', 'aftermath', 'unearth', 'exploit', 'exploits', 'ninjutsu', 'harmonize', 'impending', 'escalate', 'tribute', 'haunt', 'haunts', 'haunting', 'devour', 'dredge', 'flanking', 'station',
  'ripple', 'blitz', 'foretell', 'foretold', 'plot', 'plotted', 'madness', 'miracle', 'entwine', 'disturb', 'prowl', 'surge', 'freerunning', 'sneak', 'emerge', 'saddle', 'saddled', 'saddles', 'suspect', 'suspected', 'warped', 'jump-start', 'casualty', 'splice', 'onto', 'conspire', 'champion', 'unlock', 'bolster', 'prototype', 'daybound', 'nightbound', 'dethrone', 'ingest', 'provoke', 'backup', 'monarch', 'annihilator', 'afflict', 'bushido', 'training', 'decayed', 'morph', 'megamorph', 'disguise', 'turned',
  'overload', 'cleave', 'awaken', 'buyback', 'firebending', 'soulbond',
]);

/**
 * A word in a subtype position: capitalised and not rules vocabulary, a known subtype in any
 * case, or one of the card's own subtypes. Gives the singular in title case.
 */
export function subtypeWord(ownSubtypes: readonly string[]): P<{ subtype: string; plural: boolean }> {
  let made = SUBTYPE_WORDS.get(ownSubtypes);
  // A list a caller keeps and adds to is read again: its reader knew only the words of the day it was made.
  if (!made || made.n !== ownSubtypes.length) SUBTYPE_WORDS.set(ownSubtypes, made = { n: ownSubtypes.length, read: subtypeWordOf(ownSubtypes) });
  return made.read;
}
/** The same with the card's own subtypes, for a grammar that is made once. */
export const subtype: P<{ subtype: string; plural: boolean }> = (t, i, c) => {
  // The one creature type of two words (CR 205.3m).
  const [time, lord] = [t[i], t[i + 1]];
  if (time?.k === 'word' && time.w === 'time' && lord?.k === 'word' && /^lords?$/.test(lord.w)) return { v: { subtype: 'Time Lord', plural: lord.w === 'lords' }, i: i + 2 };
  return subtypeWord(c.ownSubtypes)(t, i, c);
};
/** One reader for each list: the list holds every subtype of the card pool, and the grammars ask for its reader at every noun. */
const SUBTYPE_WORDS = new WeakMap<readonly string[], { n: number; read: P<{ subtype: string; plural: boolean }> }>();
function subtypeWordOf(ownSubtypes: readonly string[]): P<{ subtype: string; plural: boolean }> {
  const own = new Set(ownSubtypes.map((s) => s.toLowerCase()));
  return tok((tk: Token) => {
    if (tk.k !== 'word' || tk.n !== undefined) return null;
    const { w, plural } = singular(tk.w);
    // Equipment, Aura and Vehicle are rules words and subtypes both (CR 205.3g, 205.3h).
    if (w === 'equipment' || w === 'aura' || w === 'vehicle') return { subtype: titleCase(w), plural };
    if (RULES_WORDS.has(tk.w) || RULES_WORDS.has(w)) return null;
    // A mark and a state, no subtypes (CR 701.54b, 708.2): read as one, nothing would ever have it.
    if (w === 'ring-bearer' || w === 'face-down') return null;
    // Five creature types together, and none of its own (CR 700.12): filter.ts reads it.
    if (w === 'outlaw') return null;
    // "Non-Human" says what a thing is not (filter.ts): never a subtype of that name.
    if (/^non-/.test(w)) return null;
    if (CARD_TYPES.includes(w as CardType) || (SUPERTYPES as readonly string[]).includes(w)) return null;
    const capital = /^[A-Z]/.test(tk.raw);
    if (!capital && !KNOWN_LOWER.has(w) && !own.has(w)) return null;
    return { subtype: titleCase(w), plural };
  });
}

export const ORDINAL_WORDS: readonly string[] = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth', 'thirteenth', 'fourteenth', 'fifteenth', 'sixteenth', 'seventeenth', 'eighteenth', 'nineteenth', 'twentieth'];
/** "first" to "twentieth", as a number. */
export const anyOrdinal: P<number> = map(word(...ORDINAL_WORDS), (w) => ORDINAL_WORDS.indexOf(w) + 1);
/** "first" to "fifth" alone: what the rules that count within a turn take. */
export const ordinalToFifth: P<number> = alt(map(word('first'), () => 1), map(word('second'), () => 2), map(word('third'), () => 3), map(word('fourth'), () => 4), map(word('fifth'), () => 5));

/** Keyword names by their words, longest first: "first strike" before "first". */
const KEYWORD_PHRASES: readonly [string[], KeywordId][] = KEYWORD_IDS
  .map((id): [string[], KeywordId] => [KEYWORDS[id].name.toLowerCase().replace('!', '').split(' '), id])
  .sort((a, b) => b[0].length - a[0].length);

/** A keyword by name ("first strike"), in any case, with no parameter. */
export const keywordName: P<KeywordId> = (t, i) => {
  for (const [words, id] of KEYWORD_PHRASES) {
    if (words.every((w, k) => { const tk = t[i + k]; return tk?.k === 'word' && tk.w === w; })) return { v: id, i: i + words.length };
  }
  return null;
};

/** Keywords that take no parameter and can be granted ("gains flying"). */
export const PLAIN_KEYWORDS: ReadonlySet<KeywordId> = new Set<KeywordId>([
  'flying', 'reach', 'haste', 'vigilance', 'firstStrike', 'doubleStrike', 'deathtouch', 'lifelink', 'trample', 'menace',
  'defender', 'indestructible', 'hexproof', 'shroud', 'flash', 'prowess', 'undying', 'persist', 'cascade',
  'fear', 'intimidate', 'skulk', 'shadow', 'horsemanship', 'infect', 'wither', 'devoid', 'exalted', 'changeling',
  'phasing', 'riot', 'melee', 'storm', 'syphon', 'myriad', 'mentor', 'evolve', 'forestwalk', 'islandwalk', 'swampwalk', 'mountainwalk', 'plainswalk', 'nonbasicLandwalk', 'artifactLandwalk', 'legendaryLandwalk', 'snowLandwalk',
  'battleCry', 'training', 'decayed', 'ingest', 'provoke', 'exploit',
  'compleated', 'soulbond', 'station', 'convoke', 'umbraArmor', 'forMirrodin', 'startEngines', 'daybound', 'nightbound',
]);

/** "white", "blue", "black", "red" or "green" (CR 105.1). */
export const colorWord: P<Color> = tok((tk) => (tk.k === 'word' ? COLOR_WORDS[tk.w] ?? null : null));

/** "in addition to its other types": what is said is had as well (CR 205.1b). */
export const besidesTypes = alt(lit('in addition to (its|their) other types'), lit('in addition to (its|their) other creature types'));

/** Every landwalk there is (CR 702.14a). */
export const LANDWALKS: readonly KeywordId[] = ['forestwalk', 'islandwalk', 'swampwalk', 'mountainwalk', 'plainswalk', 'nonbasicLandwalk', 'artifactLandwalk', 'legendaryLandwalk', 'snowLandwalk', 'landwalkOf'];

// Phrases said in many kinds of sentence.
export const thisTurn = lit('this turn');
export const youHave = alt(lit("you've"), lit('you have'), word('you'));
/** The lexer gives "and/or" as three tokens. */
export const andOr = seq(word('and'), punct('/'), word('or'));
/** "without paying its mana cost", of one or of several. */
export const unpaid = lit('without paying (its|their) mana (cost|costs)');
/** "twice", "three times". */
export const timesSaid = alt(map(word('twice'), () => 2), map(seq(number, word('times')), ([n]) => n));
/** What a number of an object is called (CR 208, 202.3). */
export const statWord: P<'power' | 'toughness' | 'manaValue'> = alt(map(word('power'), () => 'power' as const), map(word('toughness'), () => 'toughness' as const), map(lit('mana value'), () => 'manaValue' as const));
/** "or greater", "or less", after a number. */
export const orBeyond: P<Comparison> = alt(map(alt(lit('or greater'), lit('or more')), () => '>=' as const), map(alt(lit('or less'), lit('or fewer')), () => '<=' as const));
/** "combat" or "noncombat" before "damage": true, false, or undefined when neither is said (CR 510.2). */
export const combatOnly: P<boolean | undefined> = map(opt(word('combat', 'noncombat')), (w) => (w === undefined ? undefined : w === 'combat'));
/** The same as the field of a replacement's event. */
export const combatMatch: P<{ combat?: boolean }> = map(opt(word('combat', 'noncombat')), (w) => (w === undefined ? {} : { combat: w === 'combat' }));
