// J.A.R.V.I.S. builds his own Commander deck from the cards the host's library has: a legendary
// creature the dice are fond of, cards that go with it, and a land base that casts them. Only cards
// the engine carries out entirely by itself are used, so he never has to do without half of one.
//
// How good a card is, he can only guess. What people print again and again they mostly like, so the
// number of printings counts for most of it, with the card's words and body for the rest. Pure: the
// same cards and dice give the same deck. Real cards are named only in BANNED and in the basics.
import type { Card } from '@proxytable/shared';
import { isAutomatic } from '../effects.js';
import { compileCard, manualTexts } from '../text/compile.js';
import { KNOWN_SUBTYPES } from '../text/grammar/vocab.js';
import { parseTypeLine } from '../typeLine.js';
import { counters, damageIn, endsGame, gainIn, isTrick, ramps, sweeps } from './words.js';

export interface Brew {
  commander: Card;
  /** 99 cards; basic lands repeat. */
  cards: Card[];
  /** What it is about, in a few words; '' when it is simply good cards. */
  theme: string;
}

export interface BrewOptions {
  /** Uniform [0, 1). */
  dice(): number;
  /** Commanders he has led with lately, by name: not these again. */
  avoid?: readonly string[];
}

const BASICS: Record<string, string> = { W: 'Plains', U: 'Island', B: 'Swamp', R: 'Mountain', G: 'Forest' };
const DECK = 99;
const LANDS = 37;
/** How many of each job, in the order they are chosen; creatures by mana value are capped in CURVE. */
const JOBS = [['ramp', 10], ['draw', 8], ['removal', 9], ['sweep', 2], ['creature', 27], ['other', 6]] as const;
type Job = (typeof JOBS)[number][0] | 'land';
const CURVE = [0, 3, 7, 7, 6, 4, 3];

/** Not allowed in Commander, or no fun to meet in a practice game. */
const BANNED = new Set([
  'Ancestral Recall', 'Balance', 'Biorhythm', 'Black Lotus', 'Channel', 'Chaos Orb', 'Dockside Extortionist', 'Emrakul, the Aeons Torn', 'Erayo, Soratami Ascendant',
  'Falling Star', 'Fastbond', 'Flash', 'Golos, Tireless Pilgrim', 'Griselbrand', 'Hullbreacher', 'Iona, Shield of Emeria', 'Jeweled Lotus', 'Karakas', 'Leovold, Emissary of Trest',
  'Library of Alexandria', 'Limited Resources', 'Lutri, the Spellchaser', 'Mana Crypt', 'Mox Emerald', 'Mox Jet', 'Mox Pearl', 'Mox Ruby', 'Mox Sapphire', 'Nadu, Winged Wisdom', 'Paradox Engine',
  'Primeval Titan', 'Prophet of Kruphix', 'Recurring Nightmare', 'Rofellos, Llanowar Emissary', 'Shahrazad', 'Sundering Titan', 'Sylvan Primordial', 'Time Vault', 'Time Walk',
  'Tinker', 'Tolarian Academy', "Trade Secrets", 'Upheaval', "Yawgmoth's Bargain", 'Armageddon', 'Ravages of War', 'Jokulhaups', 'Obliterate', 'Decree of Annihilation', 'Stasis', 'Winter Orb', 'Static Orb',
]);
/** Joke sets, and the printings of digital-only cards. */
const JOKES = /^(?:UGL|UNH|UST|UND|UNF|SUNF|CMB\d|MB2|HHO|H17|HTR\d*|PUST|PCEL|O?UNK|PUNK|PUNH|ULST|PMOA|PVAN|PSDG|PAST|PH\d\d|PHTR|HBG|Y[A-Z0-9]{3})$/i;
const ODD = /\b(?:Conspiracy|Plane|Phenomenon|Scheme|Vanguard|Dungeon|Stickers|Attraction|Contraption|Token|Emblem|Hero|Card|Battle)\b/;

const THEMES: readonly [name: string, wants: RegExp, gives: RegExp][] = [
  ['+1/+1 counters', /\+1\/\+1 counter/, /\+1\/\+1 counter|proliferate/],
  ['tokens', /token/, /create[^.]*token|creatures you control get \+/],
  ['the graveyard', /graveyard/, /graveyard|\bmills?\b|dies/],
  ['artifacts', /artifact|equipment/, /artifact|equip/],
  ['enchantments', /enchantment|\baura/, /enchantment|enchant /],
  ['spells', /instant or sorcery|noncreature spell|instant and sorcery/, /instant or sorcery|noncreature spell|instant and sorcery/],
  ['gaining life', /gain(?:s|ed)? (?:\w+ )?life/, /gains? \w+ life|lifelink/],
  ['sacrifice', /sacrifice|\bdies\b/, /sacrifice (?:a|an|another)|when [^.]*dies/],
  ['lands', /landfall|land(?:s)? (?:enters|you control)/, /landfall|land enters|onto the battlefield|additional land/],
  ['attacking', /attacks|combat damage to (?:a|an) (?:player|opponent)/, /attacks|haste|flying|trample|can't be blocked|menace/],
];

const plainText = (c: Card): string => (c.text ?? '').toLowerCase().replace(/\([^)]*\)/g, '');
const typeOf = (c: Card): string => c.typeLine ?? '';
const isLandCard = (c: Card): boolean => /\bLand\b/.test(typeOf(c));
const isCreature = (c: Card): boolean => /\bCreature\b/.test(typeOf(c));
const body = (c: Card): number => {
  const m = /^(\d+)\/(\d+)$/.exec(c.pt ?? '');
  return m ? Number(m[1]) + 0.6 * Number(m[2]) : 0;
};
/** 0 for a card printed once, about 6 for a staple. */
const liked = (c: Card): number => Math.min(6.5, Math.log2(Math.max(1, c.printings.length)));

/** Whether the engine does everything on it unaided. */
export function playsItself(card: Card, back?: Card): boolean {
  try {
    const read = compileCard(card, null, back ? { back } : {});
    return parseTypeLine(card.typeLine, card.mainType).types.length > 0 && read.faces.every((f) => f.abilities.every((a) => a.conf !== 'none' && manualTexts(a).length === 0 && isAutomatic(a)));
  } catch {
    return false;
  }
}

function jobOf(c: Card): Job {
  if (isLandCard(c)) return 'land';
  const text = plainText(c);
  if (ramps(text) && c.cmc <= 3 && !/whenever an opponent/.test(text)) return 'ramp';
  if (isCreature(c)) return 'creature';
  if (sweeps(text)) return 'sweep';
  if (damageIn(text) !== null && /target/.test(text)) return 'removal';
  if (/draws? (?:\w+ )?cards?/.test(text) && !/(?:opponent|each player|target player) draws/.test(text)) return 'draw';
  return 'other';
}

/** Cards that need a cleverer pilot than he is, or that help everybody. */
const awkward = (c: Card, text: string): boolean =>
  counters(text) || /gets -x\/-x|enters with x/.test(text) || isTrick(text) || endsGame(text) || /each player (?:draws|may|puts)|can't be cast|skip your|\bante\b|as an additional cost|discard your hand|at the beginning of your upkeep, (?:sacrifice|pay|unless)|cumulative upkeep|echo|defender/.test(text)
  || (/\bAura\b/.test(typeOf(c)) && !/can't|loses all/.test(text)) || (isCreature(c) && body(c) < 0.5 * c.cmc && gainIn(text) < 2)
  || (/\b(?:Instant|Sorcery)\b/.test(typeOf(c)) && gainIn(text) < 1 && damageIn(text) === null && !sweeps(text));

/** The creature types and themes a commander's own words ask for. */
function tasteOf(commander: Card): { theme: string; fits(c: Card, text: string): number } {
  const text = plainText(commander);
  const kinds = KNOWN_SUBTYPES.filter((k) => k.length > 2 && typeOf(commander).includes(k) && new RegExp('\\b' + k + '\\b').test(typeOf(commander)) && new RegExp('\\b' + k.toLowerCase() + '(?:s|es)?\\b').test(text));
  const themes = THEMES.filter(([, wants]) => wants.test(text));
  return {
    theme: [...kinds.slice(0, 2).map((k) => k + 's'), ...themes.slice(0, 2).map(([name]) => name)].slice(0, 2).join(' and '),
    fits(c, words) {
      let n = kinds.some((k) => new RegExp('\\b' + k + '\\b').test(typeOf(c)) || words.includes(k.toLowerCase())) ? 2.6 : 0;
      for (const [, , gives] of themes) if (gives.test(words)) n += 1.3;
      return Math.min(4, n);
    },
  };
}

/** Picks one of `from`, each as likely as its weight. */
function draw<T>(from: readonly T[], weight: (x: T) => number, dice: () => number): T | undefined {
  const total = from.reduce((n, x) => n + weight(x), 0);
  let at = dice() * total;
  for (const x of from) if ((at -= weight(x)) < 0) return x;
  return from.at(-1);
}

/** A deck from these cards, or null when they do not hold one (a very small library). */
export function brew(library: Iterable<Card>, o: BrewOptions): Brew | null {
  const byName = new Map<string, Card>();
  for (const c of library) if (!byName.has(c.name)) byName.set(c.name, c);
  const backs = new Set<string>();
  for (const c of byName.values()) for (const r of c.related) if (r.attach === 'transform') backs.add(r.name);
  const usable = (c: Card): boolean =>
    !c.isToken && c.side === 'front' && !backs.has(c.name) && !BANNED.has(c.name) && !c.name.startsWith('A-') && !ODD.test(typeOf(c)) && !/\bBasic\b/.test(typeOf(c))
    && c.printings.length > 0 && !c.printings.every((p) => JOKES.test(p.set));
  const pool = [...byName.values()].filter(usable);
  const reads = new Map<string, boolean>();
  const reliable = (c: Card): boolean => {
    let ok = reads.get(c.name);
    if (ok === undefined) {
      const back = c.related.find((r) => r.attach === 'transform');
      reads.set(c.name, (ok = playsItself(c, back ? byName.get(back.name) : undefined)));
    }
    return ok;
  };

  const leaders = pool.filter((c) => /^Legendary\b.*\bCreature\b/.test(typeOf(c)) && c.cmc >= 2 && c.cmc <= 6 && c.colorIdentity.length >= 1 && c.colorIdentity.length <= 3
    && c.colorIdentity.every((x) => byName.has(BASICS[x] ?? '')) && body(c) >= 2 && !(o.avoid ?? []).includes(c.name));
  // Up to a dozen tries: a commander whose colors cannot fill a deck is passed over.
  for (let tries = 0; tries < 12 && leaders.length > 0; tries++) {
    const commander = draw(leaders, (c) => Math.max(0.1, liked(c) + 0.7 * gainIn(plainText(c)) + (THEMES.some(([, wants]) => wants.test(plainText(c))) ? 1.5 : 0)) ** 2, o.dice)!;
    leaders.splice(leaders.indexOf(commander), 1);
    if (!reliable(commander)) { tries -= 0.8; continue; }
    const cards = fill(commander, pool, byName, reliable, o.dice);
    if (cards) return { commander, cards, theme: tasteOf(commander).theme };
  }
  return null;
}

function fill(commander: Card, pool: readonly Card[], byName: ReadonlyMap<string, Card>, reliable: (c: Card) => boolean, dice: () => number): Card[] | null {
  const colors = commander.colorIdentity;
  const taste = tasteOf(commander);
  const jobs: Record<Job, { card: Card; score: number }[]> = { ramp: [], draw: [], removal: [], sweep: [], creature: [], other: [], land: [] };
  for (const card of pool) {
    if (card === commander || card.name === commander.name || !card.colorIdentity.every((x) => colors.includes(x))) continue;
    const text = plainText(card);
    const job = jobOf(card);
    if (job === 'land') {
      if (/destroy target|colorless mana/.test(text)) continue;
      const made = colors.filter((x) => text.includes('{' + x.toLowerCase() + '}')).length;
      const any = /any color|commander's color identity|basic land/.test(text);
      if (colors.length > 1 ? made >= 2 || any : false) jobs.land.push({ card, score: liked(card) + (any ? 1 : 0) + (/enters tapped/.test(text) ? 0 : 0.6) + dice() });
      continue;
    }
    if (awkward(card, text) || card.cmc > 8 || (card.cmc === 0 && !isCreature(card))) continue;
    let score = 1.15 * liked(card) + taste.fits(card, text) + 0.45 * Math.min(6, gainIn(text)) + 2 * dice() - 0.25 * Math.max(0, card.cmc - 4);
    if (isCreature(card)) score += 0.5 * (body(card) - 1.5 * card.cmc) + (/flying|trample|haste|vigilance|lifelink|deathtouch|ward/.test(text) ? 0.8 : 0);
    if (job === 'removal') score -= 0.3 * card.cmc;
    jobs[job].push({ card, score });
  }
  for (const list of Object.values(jobs)) list.sort((a, b) => b.score - a.score);

  const deck: Card[] = [];
  const taken = new Set<string>();
  const curve: number[] = [];
  const take = (list: { card: Card }[], n: number, may: (c: Card) => boolean = () => true): number => {
    for (const { card } of list) {
      if (n <= 0) break;
      if (taken.has(card.name) || !may(card) || !reliable(card)) continue;
      taken.add(card.name);
      deck.push(card);
      n--;
    }
    return n;
  };
  for (const [job, n] of JOBS) {
    take(jobs[job], n, job !== 'creature' ? undefined : (c) => {
      const slot = Math.min(6, Math.max(1, Math.round(c.cmc)));
      if ((curve[slot] ?? 0) >= CURVE[slot]!) return false;
      if (reliable(c)) curve[slot] = (curve[slot] ?? 0) + 1;
      return true;
    });
  }
  const spells = DECK - LANDS;
  if (deck.length < spells) take(Object.values(jobs).slice(0, 6).flat().sort((a, b) => b.score - a.score), spells - deck.length);
  if (deck.length < spells) return null;

  const special = { 1: 0, 2: 10, 3: 14 }[colors.length] ?? 0;
  const short = take(jobs.land, special);
  const basics = LANDS - (special - short);
  // Basics in proportion to the mana symbols the deck has to pay.
  const need = colors.map((x) => 1 + [commander, ...deck].reduce((n, c) => n + (c.manaCost ?? '').split(x).length - 1, 0));
  const total = need.reduce((a, b) => a + b, 0);
  const counts = need.map((n) => Math.floor((basics * n) / total));
  for (let i = 0; counts.reduce((a, b) => a + b, 0) < basics; i = (i + 1) % counts.length) counts[i]!++;
  colors.forEach((x, i) => { for (let n = 0; n < counts[i]!; n++) deck.push(byName.get(BASICS[x]!)!); });
  return deck;
}
