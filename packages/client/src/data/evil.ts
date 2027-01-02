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
  /** 0 to 10, in hundredths. */
  value: number;
  /** The worst first. */
  reasons: EvilReason[];
}

/** What the scorer reads of a card. Without a mana value, or with none, the cost says nothing. */
export type Scored = Pick<Card, 'text' | 'typeLine' | 'name'> & { cmc?: number };

interface Rule {
  why: string;
  kind: Evil;
  /** For the plain case; details() then tells similar cards apart. */
  points: number;
  /** Tested on one sentence at a time, in lower case and without reminder text. */
  test: RegExp;
  /** A sentence that reads alike and is no harm to anyone else. */
  not?: RegExp;
  /** How many times worse it is when it can happen again and again; without it, no worse. */
  again?: number;
  /** Said in other words by these rules too: only the first of them that fits a sentence counts. */
  group?: string;
  /** Worse for two cards than for one. */
  counts?: true;
  /** Meant to stay: milder when it is over soon, or when it stops only some things. */
  stays?: true;
}

/** Everyone, or the others: never "you" alone, whose drawbacks are no evil. */
const THEM = "(?:each|every|all|target|an|that|your|the chosen|defending) (?:other )?(?:opponents?|players?)|(?:your )?opponents|players|they";
const THINGS = '(?:non(?:black|white|blue|red|green|basic|human|legendary) |monocolored |multicolored |colorless |nonland |nontoken |other |attacking |tapped |untapped |colored |artifact |nonartifact |noncreature )*(?:creatures?|permanents?|artifacts?|enchantments?|planeswalkers?|nonlands?)';

const TUTOR = 'Searches for any card';

/** Overload, on a card that does something to what others have (sentences() marks it). */
const OVERLOAD = /^overload\b(?!.*your own)/;

// The order the points keep: nobody untaps, no lands, taxes, no casting, an extra turn, a board wipe, a
// search for any card, a counterspell. One player or the whole table is the same misery.
const RULES: readonly Rule[] = [
  // ---- long turns ----
  { why: 'Takes extra turns', kind: 'Long turns', points: 6.5, test: /\bextra turns?\b|\btakes? another turn\b/, not: /can't take extra|would (?:begin|take) an extra|lose the game|opponent takes/, again: 1.15 },
  { why: 'Extra combats', kind: 'Long turns', points: 2.5, test: /\badditional combat phase/, again: 1.3 },
  { why: 'Storm', kind: 'Long turns', points: 3.5, test: /^(?:[a-z ]+, )*storm$|\bha(?:s|ve) storm\b/ },
  { why: 'Untaps on every turn', kind: 'Long turns', points: 3.5, test: /\buntap (?:all|each)\b[^.]*\bduring each other player's untap step/ },
  { why: 'Casts for free', kind: 'Long turns', points: 1.5, test: /\bcast\b[^.]*\bwithout paying (?:its|their) mana costs?\b/, again: 1.4 },
  { why: TUTOR, kind: 'Long turns', points: 2.5, test: /\bsearch(?:es)? your library for (?:a|two|three|up to \w+) cards?\b(?! named| with the same name|[^.]*\bexile (?:them|those))/, again: 1.3, counts: true },

  // ---- misery ----
  { why: 'Plays your turn for you', kind: 'Misery', points: 7, test: /\byou control (?:enchanted|target|that) (?:player|opponent)\b|\byou control your opponents\b/, group: 'steal' },
  { why: 'Replaces hands', kind: 'Misery', points: 3, test: new RegExp(`(?:${THEM})\\b[^.]*\\bdiscards? (?:their hands?|all (?:the )?cards in their hands?), then draws?\\b`), again: 1.2, group: 'discard' },
  { why: 'Empties hands', kind: 'Misery', points: 5.5, test: new RegExp(`(?:${THEM})\\b[^.]*\\bdiscards? (?:their hands?|all the cards in their hands?|all cards in their hands?)`), again: 1.2, group: 'discard' },
  { why: 'Makes others discard', kind: 'Misery', points: 2.8, test: /\b(?:(?:each|every|target|that) (?:other )?(?:opponent|player)|its controller) discards?\b|\beach (?:player|opponent)[^.]*\bdiscards all\b/, not: /would draw/, again: 1.4, group: 'discard', counts: true },
  { why: 'Annihilator', kind: 'Misery', points: 5.5, test: /\bannihilator (?:\d|x\b)/, counts: true },
  { why: 'Wears everyone down, turn after turn', kind: 'Misery', points: 6, test: /^at the beginning of (?:each|every) (?:other )?(?:player's|opponent's|end step|upkeep)[^.]*\bsacrifices?\b/, not: /\blands?\b|\byou (?:may )?sacrifice|\bsacrifice (?:this|it)\b|\bunless\b/, group: 'sacrifice' },
  { why: 'Makes others sacrifice', kind: 'Misery', points: 3.2, test: /\b(?:each|every|target|that|defending) (?:other )?(?:opponent|player) sacrifices?\b/, not: /sacrifices? [^.]*\blands?\b/, again: 1.4, group: 'sacrifice', counts: true },
  { why: 'Steals for a turn', kind: 'Misery', points: 2, test: /\bgains? control of\b[^.]*until end of turn/, again: 1.4, group: 'steal' },
  { why: 'Takes from graveyards', kind: 'Misery', points: 2, test: /\bopponent(?:'s|s')? graveyard\b[^.]*\bonto the battlefield under your control\b/, again: 1.4, group: 'steal' },
  { why: 'Steals what others have', kind: 'Misery', points: 4.5, test: /\b(?:you )?(?:gain|exchange) control of\b|\byou control (?:enchanted|target|that) (?:creature|permanent|artifact|land)\b|\bopponent\b[^.]*\bonto the battlefield under your control\b/, not: /\b(?:opponent|player|they) (?:may )?gains? control of (?:this|it)\b|\byou own\b|as long as you control|if you (?:gain )?control|control of target (?:spell|artifact|creature|permanent)?[^.]*you control and target[^.]*you control$/, again: 1.2, group: 'steal', counts: true },
  { why: "Plays other players' cards", kind: 'Misery', points: 3, test: /\byou may (?:play|cast)\b[^.]*(?:opponent|that player|you don't own|their (?:hand|library|graveyard))/, not: /from your hand|\bif an opponent\b/, again: 1.3 },
  { why: 'Exiles whole libraries or hands', kind: 'Misery', points: 5, test: /\b(?:opponents?|players?) exiles? (?:all|their (?:hand|library)|half|the top (?:half|ten|twenty))|\bexile (?:all cards from )?(?:target|each) (?:player|opponent)'s (?:hand|library)/, not: /graveyard/ },
  { why: 'Mills', kind: 'Misery', points: 1.2, test: /\b(?:each|target|that) (?:opponent|player)s? mills?\b/, again: 1.3, counts: true },
  { why: 'Poison', kind: 'Misery', points: 3.5, test: /\binfect\b|\btoxic (?:[2-9]|\d\d)|\bgets? [^.]*\bpoison counters?\b/, not: /can't|or more poison/, group: 'poison' },
  { why: 'A little poison', kind: 'Misery', points: 2, test: /\btoxic 1\b/, group: 'poison' },
  { why: 'Drains again and again', kind: 'Misery', points: 1.8, test: /^(?:whenever|at the beginning)[^.]*(?:\b(?:each|target|that) (?:opponent|player) loses\b|\bits controller loses\b|\bdamage to (?:each opponent|that player)\b)/, not: /loses the game/, group: 'drain' },
  { why: 'Forces creatures to attack', kind: 'Misery', points: 1.8, test: /\b(?:is|are) goaded\b|\bgoad (?:it|them|that|target|each|all|up to)\b|\b(?:enchanted creature|creatures your opponents control)\b[^.]*\battacks? each (?:combat|turn)\b/, again: 1.3 },

  // ---- denial ----
  { why: 'Destroys all lands', kind: 'Denial', points: 9.2, test: /\b(?:destroy|exile|return) (?:all|each|every)(?: nonbasic)? lands?\b(?! cards?)|\b(?:destroy|exile) all (?:nontoken )?permanents\b(?! (?:except|with|that|target|named|of))|\b(?:destroy|exile) all (?!nonland)[^.]*\band (?:all )?lands\b(?! cards?)|\breturn all permanents to their owners?'s? hands?|\bdestroy all (?:of )?(?:target|each) (?:opponent|player)'s lands\b|\bsacrifices (?:all|four|five|six|x|half) (?:of )?(?:the )?lands?\b|\bplayer chooses\b[^.]*\blands?\b[^.]*\bsacrifices the rest\b/, not: /except[^.]*\blands?\b|\byou control\b|\bfrom your\b|graveyard/, group: 'land' },
  { why: 'Destroys every land of a type', kind: 'Denial', points: 6, test: /\bdestroy all (?:plains|islands|swamps|mountains|forests)\b/, not: /you control/, group: 'land' },
  { why: 'Mixes up the whole table', kind: 'Resets', points: 6, test: /\beach player (?:shuffles (?:all permanents|their hand, graveyard, and all permanents)|gains control of each)|\bplayer chooses\b[^.]*\bsacrifices the rest\b/ },
  { why: 'Turns lands off', kind: 'Denial', points: 7.2, test: /\bnonbasic lands are\b|\blands? (?:your opponents control|don't|can't)\b[^.]*(?:untap|lose|have)|\blands? [^.]*tapped for (?:\w+ )*mana, (?:it|they) produces?\b[^.]*\binstead of any other\b/, not: /\bdon't untap during|\byou control\b/, group: 'land' },
  { why: 'Punishes using lands', kind: 'Denial', points: 5.5, test: /\bwhenever (?:a|an opponent|another) ?(?:player |land )?[^.]*\btap(?:s|ped)\b[^.]*\bfor mana\b[^.]*\b(?:destroy|return it|tap all lands|damage to that player|sacrifices?)\b|\bwhenever a land enters, tap all lands\b|\bwho tapped a land\b[^.]*\bsacrifices\b|\bwhenever a creature dies, that creature's controller sacrifices a land\b/, not: /whenever you/, group: 'land' },
  { why: 'Makes others lose lands', kind: 'Denial', points: 5, test: /(?:\b(?:each|that|target|every) (?:other )?(?:opponent|player)|\bits controller) (?:sacrifices?|returns?) [^.]*\blands?\b|\bwould put a land onto the battlefield\b[^.]*\bsacrifices a land\b/, not: /nonland (?:permanent|card)s?(?! they)(?!.*\bland and)|graveyard/, again: 1.3, group: 'land', counts: true },
  { why: 'Destroys lands', kind: 'Denial', points: 3, test: /\b(?:destroy|exile|gain control of) (?:up to )?(?:\w+ )?target (?:nonbasic )?lands?\b(?! card)/, again: 1.4, group: 'land', counts: true },
  { why: 'Stops others casting', kind: 'Denial', points: 7.2, test: new RegExp(`(?:${THEM})\\b[^.]*\\bcan't (?:cast|play)\\b|\\bspells?\\b[^.]*\\bcan't be cast\\b|\\bcan (?:only )?cast (?:only one spell|one spell each|spells only)\\b|\\b(?:enchanted (?:player|opponent)|controller) can't cast\\b`), not: /\bfrom graveyards?\b|can't cast this|"[^"]*you can't|\bthis spell can't/, group: 'cast', stays: true },
  { why: 'Taxes what others do', kind: 'Denial', points: 7.8, test: /^(?:whenever|if) (?:an opponent|a player|another player|a player other than you) [^.]*(?:\bunless (?:that player|they|that opponent) pays?\b|\bthat player may pay\b)|^(?:all|each) [^.]*\bha(?:s|ve) "at the beginning of your upkeep\b[^"]*\bunless you pay\b|^whenever [^.]*\bopponent controls\b[^.]*\bactivates\b[^.]*\bpays\b[^.]*\bor sacrifices\b/, not: /attacks?\b(?! or activates)|deals|\bcounter (?:that|target|it)\b/, group: 'tax', stays: true },
  { why: 'Makes spells cost more', kind: 'Denial', points: 7, test: /\bspells?\b[^.]*\bcosts? (?:\{?\w+\}? more|an additional \{)|\bspell that would cost less than\b/, not: /^(?:this spell|equip|spells? you cast)|this spell|for each target|\bthat (?:targets?|doesn't target)\b|\btargets? (?:this|it)\b|\byou cast cost|doesn't target|\bcast this way\b/, group: 'tax', stays: true },
  { why: 'Profits from what others do', kind: 'Misery', points: 2.8, test: /\bwhenever (?:an opponent|another player|a player other than you) (?:draws|casts|searches|taps|discards|sacrifices)\b/, group: 'tax' },
  { why: 'Makes others pay', kind: 'Misery', points: 1.8, test: /\bunless (?:that player|they|that opponent) pays?\b|\bthat player may pay\b/, not: /^counter|attack|\bcounter (?:that|target|it)\b/, again: 1.4, group: 'tax' },
  { why: 'Turns abilities off', kind: 'Denial', points: 5.5, test: /\bactivated abilities\b[^.]*\bcan't be activated\b|\blose all abilities\b|\bplayer can't activate\b/, not: /enchanted (?!player)|target|chosen name|\bits activated|\bit loses|(?<!enchanted player's )creatures you control lose/, stays: true },
  { why: 'Stops things triggering', kind: 'Denial', points: 4.5, test: /\bdon't cause abilities\b[^.]*\bto trigger\b/ },
  { why: 'Limits drawing or searching', kind: 'Denial', points: 6, test: new RegExp(`(?:${THEM})\\b[^.]*\\bcan't (?:draw|search)\\b|\\bopponent would draw\\b[^.]*\\b(?:you draw|instead)\\b|\\bplayer would draw a card\\b[^.]*\\b(?:discards|skips that draw)\\b`), group: 'draw', stays: true },
  { why: 'Shrinks hands', kind: 'Denial', points: 3, test: /\bopponents?(?:'s?)? maximum hand size is reduced\b/, group: 'draw', counts: true },
  { why: 'Stops life gain', kind: 'Denial', points: 1.5, test: new RegExp(`(?:${THEM})\\b[^.]*\\bcan't gain life\\b`), stays: true },
  { why: 'Counters spells again and again', kind: 'Denial', points: 5, test: /^(?:whenever|[^.]*:)[^.]*\bcounter (?:that|target|it)\b/, not: /becomes the target|sacrifice this/, group: 'counter', stays: true },

  // ---- resets ----
  { why: 'Kills whatever arrives', kind: 'Resets', points: 5, test: /\bwhenever a (?:nontoken )?(?:creature|permanent) enters, destroy it\b/, group: 'wipe' },
  { why: 'Destroys everything', kind: 'Resets', points: 4, test: new RegExp(`\\b(?:destroy|exile) (?:all|each|every) (?:other )?${THINGS}|\\bdestroy all (?:humans|tokens)\\b|\\bput all creatures on the bottom\\b`), not: /\bnamed\b|with the most votes|\bgraveyards?\b|\btokens? you\b|\byou control\b|tokens? created|\bblock(?:ing|ed)\b/, again: 1.4, group: 'wipe', stays: true },
  { why: "Returns everyone's things", kind: 'Resets', points: 4, test: new RegExp(`\\breturn (?:all|each) ${THINGS}[^.]*\\bhands?\\b`), not: /graveyard|you control to your/, again: 1.4, group: 'wipe' },
  { why: "Shrinks everyone else's creatures", kind: 'Resets', points: 5, test: /\bcreatures (?:your opponents|you don't) control (?:get -\d+\/-[1-9x]|have base|lose all)/, group: 'wipe', stays: true },
  { why: 'Damage to every creature', kind: 'Resets', points: 2.5, test: /\bdamage to each (?:other )?creature\b|\b(?:all|each) (?:other )?creatures? gets? -|\beach creature deals damage equal to its power to\b/, not: /you don't control/, again: 1.4, group: 'wipe' },
  { why: 'Hits everyone else at once', kind: 'Resets', points: 4.2, test: OVERLOAD, group: 'wipe' },
  { why: 'Wins or loses on the spot', kind: 'Resets', points: 3, test: /\byou win the game\b|\b(?:player|opponent)s? loses? the game\b/, not: /can't|don't|whenever (?:a|another) player loses/ },

  // ---- stalling ----
  { why: 'Nobody untaps', kind: 'Stalling', points: 9.6, test: /\bplayers skip their untap steps?\b/, group: 'untap' },
  { why: 'Hardly anything untaps', kind: 'Stalling', points: 8.7, test: /\bcan't untap more than\b|\bcan untap only\b/, not: /\byou can\b/, group: 'untap' },
  { why: 'Keeps everything tapped', kind: 'Stalling', points: 8, test: /\b(?:permanents|creatures|artifacts|lands|plains|islands|swamps|mountains|forests)\b[^.]*\b(?:don't|can't) untap during their controllers?'/, not: /^(?:target|enchanted|those|that|up to)|you control|\bnext untap\b|\bcounters? on (?:it|them)\b/, group: 'untap', stays: true },
  { why: 'Taps everyone down', kind: 'Stalling', points: 6.5, test: /^at the beginning of each (?:other )?(?:player|opponent)'s upkeep, that player taps\b/, group: 'untap' },
  { why: 'Skips an untap step', kind: 'Stalling', points: 4.5, test: new RegExp(`(?:${THEM})\\b[^.]*\\bskips? (?:their|that|the) (?:next )?untap steps?\\b|\\b(?:creatures|lands|permanents)\\b[^.]*\\b(?:player|opponents?) controls?\\b[^.]*\\bdon't untap during\\b[^.]*\\bnext\\b`), not: /^you/, group: 'untap' },
  { why: 'Keeps something tapped', kind: 'Stalling', points: 1.2, test: /\b(?:doesn't|don't) untap during (?:its|their) controllers?'|\bput (?:a|an|two|three|x|that many) stun counters? on (?:it|them|that|target|each|up to)\b/, not: /^this|your next/, group: 'untap' },
  { why: 'Skips a step', kind: 'Stalling', points: 2, test: new RegExp(`(?:${THEM})\\b[^.]*\\bskips? (?:their|the) next (?:draw|combat|main)\\b|\\bskip their upkeep steps\\b`), not: /^you/, again: 1.4, group: 'skip' },
  { why: 'Skips turns', kind: 'Stalling', points: 6, test: new RegExp(`(?:${THEM})\\b[^.]*\\bskips? (?:their|that|the)\\b`), not: /^you|would begin|would draw|untap step/, group: 'skip' },
  { why: 'Others enter tapped', kind: 'Stalling', points: 3.2, test: /\b(?:your opponents control|players? controls?|opponents'?|artifacts|creatures|lands|permanents)\b[^.]*\benters? (?:the battlefield )?tapped\b/, not: /^this|tokens?|you control|under your control/, stays: true },
  { why: "Others can't attack you", kind: 'Stalling', points: 4, test: /\bcreatures?\b[^.]*\bcan't attack you\b/, not: /^(?:this|enchanted|target|up to|that|it)\b|defender/, group: 'attack', stays: true },
  { why: 'Locks a creature down', kind: 'Denial', points: 2.2, test: /\benchanted (?:creature|permanent|artifact|planeswalker)\b[^.]*(?:\bcan't attack\b(?! you\b| planeswalkers)|\bloses all (?:other )?abilities\b|\bactivated abilities can't be activated\b)/, not: /until end of turn/, group: 'attack' },
  { why: 'Keeps a creature off its player', kind: 'Stalling', points: 1.3, test: /\benchanted creature\b[^.]*\bcan't attack (?:you|planeswalkers you)\b/, group: 'attack' },
  { why: "Others can't attack", kind: 'Stalling', points: 3.5, test: /\bcreatures?\b[^.]*\bcan't attack\b/, not: /^(?:this|enchanted|that|it)\b|you control[^.]*can't|defender|target/, group: 'attack', stays: true },
  { why: 'Turns attackers aside', kind: 'Stalling', points: 2.5, test: /\bprevent all combat damage that would be dealt to and dealt by\b/, again: 1.2 },
  { why: "Can't be hurt", kind: 'Stalling', points: 3, test: /\bprevent all damage that would be dealt to you\b|\byou gain protection from everything\b|\b(?:your life total|players' life totals) can't change\b|\ball damage that would be dealt to you is dealt to\b/, stays: true },
  { why: 'No combat damage', kind: 'Stalling', points: 1.3, test: /\bprevent all combat damage (?:that would be dealt (?:to you )?)?this turn(?! by)/, again: 1.4 },

  // ---- fair play: what any deck does, worth a little ----
  { why: 'Draws card after card', kind: 'Fair play', points: 1.8, test: /^whenever (?:you cast an? (?:enchantment|aura)\b|(?:this [a-z]+ or another |an )?enchantment (?:you control )?enters)[^.]*\bdraw/ },
  { why: 'Counters a spell', kind: 'Fair play', points: 1.5, test: /\bcounter (?:target|that spell)\b/, group: 'counter' },
  { why: 'Removes a card', kind: 'Fair play', points: 0.75, test: /\b(?:destroy|exile) (?:up to \w+ )?(?:\w+ )?(?:another |other )?target (?!cards?|land)|\breturn (?:up to \w+ )?target\b[^.]*\bto its owner's hand\b|\bdestroy all creatures block|\bdeals? (?:\d+|x) damage to (?:up to \w+ )?(?:any target|target creature)\b/, not: /target [^.]*(?:you control\b|graveyard|card)/, again: 1.4, counts: true },
  { why: 'Makes tokens', kind: 'Fair play', points: 0.4, test: /\bcreates? (?!a (?:\w+ )?(?:treasure|clue|food|blood|map)\b)[^.]*\bcreature tokens?\b/, not: /its controller creates|that player creates/, again: 1.5, counts: true },
];

const NUMBERS: Readonly<Record<string, number>> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, ten: 10, x: 3, all: 4, half: 4 };
/** It is over before it hurts much. */
const BRIEF = /\bthis (?:turn|combat)\b|\buntil (?:end of (?:turn|combat)|the end of turn|your next turn)\b|\bnext turn\b/;
/** It can be played around: only some things are stopped. */
const NARROW = /\bnoncreature\b|\b(?:creature|artifact|enchantment|instant|sorcery|planeswalker|colored|white|blue|black|red|green) (?:\w+ )*?(?:spells?|creatures?|cards?)\b|\bmana value\b|\bwith power\b|\b(?:with|without) flying\b|\b(?:chosen|snow|nongreen|nonbasic|blocking)\b|\bexcept\b|\bduring its controller's\b|\bfrom among\b/;

/** One named card, or a part of the turn: hardly anyone notices. */
const SLIGHT = /\b(?:same|chosen) name\b|\bduring (?:combat|your turn)\b/;
/** The last and dearest ability of a planeswalker, which seldom comes to pass. */
const ULTIMATE = /^\[[−-](?:[6-9]|1\d)\]/;

/** What tells two cards apart that do the same kind of thing: how much of it, how long and to how much. */
function details(rule: Rule, text: string, card: Scored): number {
  let times = 1;
  if (rule.counts) {
    const said = /\b(?:annihilator |mills? |by |discards? |sacrifices? |up to |destroy |exile |creates? |for )(two|three|four|five|six|seven|eight|ten|x|all|half|\d+)\b/.exec(text)?.[1];
    const many = said === undefined ? 1 : (NUMBERS[said] ?? Number(said));
    // Twice as many is a fifth worse, never more than 1.6 times.
    if (many > 1) times *= Math.min(1.6, 1 + 0.2 * Math.log2(many));
  }
  if (ULTIMATE.test(text)) times *= 0.5;
  if (rule.stays && (BRIEF.test(text) || SLIGHT.test(text))) times *= 0.45;
  else if (rule.stays && NARROW.test(text)) times *= 0.85;
  // The sooner it comes down, the longer it hurts: a little, from 1.05 at one mana to 0.94 at eight.
  if (card.cmc) times *= 1 + (4 - Math.min(8, Math.max(1, card.cmc))) * 0.015;
  return times;
}

/** A permanent's triggered or activated ability, which goes on; not one that happens once as it arrives. */
const REPEATS = /^(?:whenever|at the beginning)|^(?!.*sacrifice this)[^."]*(?:\{[^}]+\}|\[?\+\d+\]?|\[0\])[^."]*:/;

/** No card says so much, and no sentence of one: an endless text must not hold up the page. */
const LONGEST = { text: 8000, sentence: 1000 };

/** The text as separate sentences, each knowing whether what it does can happen again and again. */
function sentences(card: Scored): { text: string; again: boolean }[] {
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
    const again = permanent && REPEATS.test(line) && !/\b(?:sacrifice|exile) this\b|\bput this [^.:]*library:/.test(line);
    return line.split(/(?<=[.!])\s+/).map((part) => ({ text: part.trim().slice(0, LONGEST.sentence), again })).filter((s) => s.text !== '');
  });
}

const MOST = 10;
/** Players vote a card's salt from 0 to 4. Most have next to none, which says nothing; about 3 is the worst. */
const SALT = { from: 0.5, worst: 3 };
/** How far the votes move a score towards theirs: gently down, for a card may have few votes because few play it. */
const PULL = { up: 0.35, down: 0.12 };

const hundredths = (value: number): number => Math.round(Math.max(0, Math.min(MOST, value)) * 100) / 100;

/**
 * What a real card's score becomes once players have voted on it: mostly what we read in its text.
 * Only scripts/build-evil.mjs asks; its answers are what the app ships.
 */
export function withVotes(text: number, salt: number): number {
  const theirs = Math.max(0, Math.min(MOST, ((salt - SALT.from) / (SALT.worst - SALT.from)) * MOST));
  return hundredths(text + (theirs - text) * (theirs > text ? PULL.up : PULL.down));
}

/**
 * How evil one card is. The worst thing it does counts in full and each further one half as much as
 * the one before, so that a wall of text is not evil by its length. `known`: the score a real card
 * was given beforehand (evilList.ts), which goes before its text, higher or lower.
 */
export function cardEvil(card: Scored, known?: number): CardEvil {
  // Every deck has them, whatever some voters think of Islands.
  if (/\bbasic\b/i.test(card.typeLine)) return { value: 0, reasons: [] };
  const found = new Map<string, EvilReason>();
  for (const { text, again } of sentences(card)) {
    const grouped = new Set<string>();
    for (const rule of RULES) {
      if (rule.group && grouped.has(rule.group)) continue;
      if (!rule.test.test(text) || rule.not?.test(text)) continue;
      if (rule.group) grouped.add(rule.group);
      const twice = again && rule.again !== undefined;
      const points = rule.points * details(rule, text, card) * (twice ? rule.again! : 1);
      const why = twice ? rule.why + ', again and again' : rule.why;
      // One reason for each kind of thing, however many sentences say it.
      const key = rule.group ?? rule.why;
      if ((found.get(key)?.points ?? 0) < points) found.set(key, { why, kind: rule.kind, points });
    }
  }
  const reasons = [...found.values()].sort((a, b) => b.points - a.points);
  const text = hundredths(reasons.reduce((sum, r, i) => sum + r.points / 2 ** i, 0));
  const value = known === undefined ? text : hundredths(known);
  if (value > text) reasons.push({ why: 'Players everywhere groan at it', kind: 'Reputation', points: value - text });
  return { value, reasons };
}

export interface EvilRow {
  card: Scored | undefined;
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

/** From which score on a card is called what. */
const CARD_TITLES: readonly (readonly [from: number, title: string])[] = [
  [0, 'Harmless'],
  [0.5, 'Tainted'],
  [1.5, 'Shadowed'],
  [2.5, 'Cursed'],
  [3.5, 'Corrupted'],
  [4.5, 'Wicked'],
  [5.5, 'Sinister'],
  [6.5, 'Vile'],
  [7.5, 'Dreadful'],
  [8.5, 'Abyssal'],
  [9.3, 'Evil Incarnate'],
];
export const titleOfCard = (value: number): string => CARD_TITLES.filter(([from]) => value >= from).at(-1)![1];

/** The score as it is shown, everywhere the same: "63.42". */
export const evilText = (score: number): string => score.toFixed(2);
/** The title and the score together, as a player sees them: "Vile · 7.25 Evil Score". */
export const evilLabel = (title: string, score: number): string => `${title} · ${evilText(score)} Evil Score`;

/** How much of a card's evil it takes to matter: one nasty card outweighs many that are a little so. */
const BITE = 2;
/** The weight at which a deck is 63 of 100. */
const HALFWAY = 600;
/** How much worse each further card that locks or denies makes it, past the first few: a prison is more than its bars. */
const PILE = { free: 4, each: 0.015, most: 10 };
/** From how many points on something counts as a lock: one creature held down is not a prison. */
const LOCK = 3.5;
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
    if (evil.reasons.some((r) => (r.kind === 'Denial' || r.kind === 'Stalling') && r.points >= LOCK)) locks += count;
    worst.push({ name: card.name, count, commander, evil, weight: evil.value ** BITE * count * (commander ? COMMANDER : 1) });
  }
  worst.sort((a, b) => b.weight - a.weight || a.name.localeCompare(b.name, 'en'));
  // Every search for any card brings the worst ones to hand sooner.
  const total = worst.reduce((sum, w) => sum + w.weight, 0) * (1 + Math.min(10, tutors) * 0.03) * (1 + Math.max(0, Math.min(PILE.most, locks - PILE.free)) * PILE.each);
  const score = 100 * (1 - Math.exp(-total / HALFWAY));
  return { score, title: titleOf(score), worst };
}
