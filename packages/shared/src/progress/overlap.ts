// Which two picks cannot share a parlay because one settles the other: they are about the very same
// number, or one coming in makes the other certain or impossible. Picks that merely go together (many
// spells, and many in one turn) may share one; they pay a little less (wagers.ts, `linked`). Pure.
import { rangesFor } from './markets.js';
import type { Pick } from './wagers.js';

/** From the least to the most a number can be. */
type Span = readonly [least: number, most: number];

/** Yes-or-no bets that are about a number another bet is about: that bet, and what "yes" says of it. */
const YES: Record<string, readonly [figure: string, span: Span]> = {
  dealt50: ['damage', [50, Infinity]], dealt10Turn: ['mostDamageTurn', [10, Infinity]], dealt20Turn: ['mostDamageTurn', [20, Infinity]],
  drew20: ['draws', [20, Infinity]], twentyTokens: ['tokens', [20, Infinity]], gained20: ['lifeGained', [20, Infinity]], neverLostCreature: ['creaturesLost', [0, 0]],
  tenLands: ['mostLands', [10, Infinity]], tenCreatures: ['mostCreatures', [10, Infinity]], fiveSpells: ['mostSpellsTurn', [5, Infinity]],
};
/** Two names of one number. The second player's word for it is the first's, seen from the other side. */
const SAME: Record<string, string> = { exact: 'life', endedAbove: 'life', cmdrTax: 'cmdrCasts' };
const MIRROR: Record<string, string> = { 'vs:taken': 'vs:dealt', 'vs:worstHit': 'vs:bestHit', 'vs:attacksFrom': 'vs:attacksOn', 'vs:targetedYou': 'vs:targetedThem' };

/**
 * Numbers that are never more than another: a share of it, or the most of it at one time. `*` after a
 * name: the whole table's. `foe:` before one: about the player it is done to.
 */
const WITHIN: Record<string, readonly string[]> = {
  'tableDamage*': ['damage'], 'tableSpells*': ['spells'], 'tableDeaths*': ['creaturesLost'], 'boardWipes*': ['ownWipes'],
  damage: ['toPlayers', 'toCreatures', 'toWalkers', 'byFlyers', 'byTokens', 'bySpells', 'combatDamage', 'biggestHit', 'mostDamageTurn', 'mostToOne', 'bestCombat', 'cmdrDamage', 'vs:dealt', 'vs:bestHit'],
  mostDamageTurn: ['biggestHit', 'bestCombat'], combatDamage: ['bestCombat'], toPlayers: ['mostToOne', 'vs:dealt'], mostToOne: ['vs:dealt', 'vs:bestHit'], biggestHit: ['vs:bestHit'],
  cmdrDamage: ['cmdrDamageBest'], 'vs:dealt': ['vs:bestHit'],
  damageTaken: ['biggestHitTaken', 'mostTakenTurn', 'cmdrDamageTaken', 'foe:vs:dealt', 'foe:vs:bestHit'], mostTakenTurn: ['biggestHitTaken'], biggestHitTaken: ['foe:vs:bestHit'],
  lifeLost: ['lifePaid', 'lifeDrained'], lifeGained: ['biggestGain', 'timesGained'], highestLife: ['life'], life: ['lowestLife'],
  attacks: ['mostAttackers', 'differentAttackers', 'attackTurns', 'unblocked', 'blocked', 'walkerAttacks', 'cmdrAttacks', 'vs:attacksOn'],
  timesAttacked: ['mostFaced', 'foe:vs:attacksOn'], creaturesLost: ['attackersLost', 'blockersLost'],
  spells: ['mostSpellsTurn', 'spellsOwnTurn', 'spellsOtherTurns', 'creature', 'instant', 'sorcery', 'artifact', 'enchantment', 'planeswalker', 'white', 'blue', 'black', 'red', 'green', 'colorless', 'multicolor', 'legendary', 'fromGraveyard', 'fromExile', 'countered'],
  triggers: ['mostTriggersTurn'], targetedFoes: ['vs:targetedThem'], targeted: ['foe:vs:targetedThem'],
  draws: ['mostDrawnTurn', 'extraDraws'], largestHand: ['finalHand'], recurred: ['reanimated', 'returnedToHand'], exiled: ['largestExile'],
  lands: ['landStreak', 'extraDrops', 'nonbasics'], mostLands: ['finalLands'],
  tokens: ['treasures', 'copiedTokens', 'mostTokens'], biggestBoard: ['finalBoard', 'mostCreatures'], mostTotalPower: ['finalTotalPower'], counters: ['plusCounters', 'loyaltyCounters', 'otherCounters'],
  thinkingTime: ['slowestDecision'],
};

/** The turn of the first one, which is never when there are none at all. */
const FIRST: Record<string, readonly string[]> = {
  firstCreature: ['creature'], firstInstant: ['instant', 'sorcery'], firstArtifact: ['artifact'], firstEnchantment: ['enchantment'], firstWalker: ['planeswalker'], firstToken: ['tokens'], firstBlock: ['blocks'],
  firstAbility: ['activations'], firstGain: ['lifeGained'], firstDealt: ['damage'], firstTaken: ['damageTaken'], firstLost: ['creaturesLost'], firstAttack: ['attacks'], firstSpell: ['spells'], cmdrFirstCast: ['cmdrCasts'],
};

/** Every bet these tables name (for the test that they all exist). */
export const NAMED: readonly string[] = [
  ...Object.entries(YES).flatMap(([kind, [figure]]) => [kind, figure]), ...Object.entries(SAME).flat(), ...Object.entries(MIRROR).flat(),
  ...[WITHIN, FIRST].flatMap((table) => Object.entries(table).flatMap(([a, b]) => [a, ...b])),
].map((name) => name.replace(/^foe:/, '').replace(/\*$/, ''));

interface Figure {
  /** The number's name. */
  name: string;
  seat: number;
  foe?: number;
  span: Span;
}

const PROBES = [...Array.from({ length: 1201 }, (_, i) => i - 200), 1e9];

/** The number a pick is about, and what the pick says of it. */
function figureIn({ kind, seat, foe, pick }: Pick, life: number, players: number): Figure {
  const yes = YES[kind];
  if (yes) {
    const [least, most] = yes[1];
    const no: Span = most === Infinity ? [0, least - 1] : [most + 1, Infinity];
    return { name: yes[0], seat, span: pick === 0 ? yes[1] : no };
  }
  const name = SAME[kind] ?? MIRROR[kind] ?? kind;
  const [who, whom] = kind in MIRROR ? [foe!, seat] : [seat, foe];
  const at = { name, seat: who, ...(whom === undefined ? {} : { foe: whom }) };
  if (kind === 'exact') return { ...at, span: [pick, pick] };
  if (kind === 'endedAbove') return { ...at, span: pick === 0 ? [life + 1, Infinity] : [-Infinity, life] };
  const range = rangesFor(kind, life, players)[pick];
  const held = PROBES.filter((x) => range?.holds(x));
  const ofLife = ['life', 'lowestLife', 'highestLife'].includes(name);
  const least = held[0] ?? 0;
  return { ...at, span: [least === PROBES[0] ? (ofLife ? -Infinity : 0) : least, held.at(-1) === 1e9 ? Infinity : (held.at(-1) ?? Infinity)] };
}

/** `small` is never more than `big`: whether what is said of one settles what is said of the other. */
function within(small: Span, big: Span): boolean {
  const impossible = small[0] > big[1];
  const smallSure = small[0] <= 0 && small[1] >= big[1];
  const bigSure = big[1] === Infinity && big[0] <= small[0];
  return impossible || smallSure || bigSure;
}

function numbersSettle(a: Pick, b: Pick, life: number, players: number): boolean {
  const [one, two] = [figureIn(a, life, players), figureIn(b, life, players)];
  if (one.name === two.name && one.seat === two.seat && one.foe === two.foe) return true;
  for (const [big, small] of [[one, two], [two, one]] as const) {
    const fits = (WITHIN[big.name] ?? []).includes(small.name) && big.seat === small.seat && (big.foe === undefined || big.foe === small.foe);
    const done = (WITHIN[big.name] ?? []).includes(`foe:${small.name}`) && big.seat === small.foe;
    const all = (WITHIN[`${big.name}*`] ?? []).includes(small.name);
    if ((fits || done || all) && within(small.span, big.span)) return true;
    // `big` is the turn of the first one here, and `small` how many there were.
    if (big.seat === small.seat && (FIRST[big.name] ?? []).includes(small.name)) {
      const never = rangesFor(big.name, life, players)[big === one ? a.pick : b.pick]?.holds(Infinity) ?? false;
      if (never || small.span[1] === 0) return true;
    }
  }
  return false;
}

interface Fate {
  /** The last one standing, or out. */
  stands: boolean;
  /** It says no more than that (not how, nor when). */
  plain: boolean;
  /** Only a life total says so: whoever concedes keeps theirs, so two players can end above 0. */
  byLife: boolean;
}

/** What a pick says of how the game ends for its player. */
function fate({ kind, pick }: Pick, life: number, players: number): Fate | null {
  const is = (stands: boolean, plain = true): Fate => ({ stands, plain, byLife: ['exact', 'endedAbove', 'life', 'lowestLife'].includes(kind) });
  switch (kind) {
    case 'winner': case 'mostlife': return is(true);
    case 'firstOut': return is(false, false);
    case 'outHow': return pick === 0 ? is(true) : is(false, false);
    case 'outTurn': return rangesFor(kind, life, players)[pick]?.holds(Infinity) ? is(true) : is(false, false);
    case 'exact': return is(pick > 0);
    case 'endedAbove': return pick === 0 ? is(true) : null;
    case 'life': case 'lowestLife': return is(pick > 0);
    case 'knockedOut': return pick === players - 1 ? is(true) : null;
    default: return null;
  }
}

/** Only one player is left at the end, so who wins says who is alive, and the other way round. */
function fatesSettle(a: Pick, b: Pick, life: number, players: number): boolean {
  const [one, two] = [fate(a, life, players), fate(b, life, players)];
  if (!one || !two) return false;
  if (a.seat === b.seat) {
    if (one.stands && two.stands && one.byLife && two.byLife) {
      // Falling low and climbing back is open; never falling below the life they end on is not.
      const [x, y] = [figureIn(a, life, players), figureIn(b, life, players)];
      if (x.name === y.name) return true;
      const [low, end] = x.name === 'lowestLife' ? [x, y] : [y, x];
      return low.span[0] >= end.span[0] || low.span[0] > end.span[1];
    }
    // Whoever concedes, or goes out some other way than by life, can have life left.
    const [alive, out, pick] = one.stands ? [one, two, b] : [two, one, a];
    if (alive.stands && !out.stands && alive.byLife && !out.plain) return pick.kind === 'outHow' && pick.pick === 1;
    return one.stands !== two.stands || one.plain || two.plain;
  }
  if (one.stands && two.stands) return !one.byLife && !two.byLife;
  if (players === 2) return true;
  return (one.stands && two.plain) || (two.stands && one.plain);
}

/** Whether one of two picks settles the other, at a table of `players` that starts on `life`. */
export function settles(a: Pick, b: Pick, life: number, players: number): boolean {
  if (fatesSettle(a, b, life, players) || numbersSettle(a, b, life, players)) return true;
  // One roll of the dice: who goes first says everybody's place.
  if (a.kind === 'turnOrder' && b.kind === 'turnOrder') return true;
  // Ending on 1 life is having fallen to it.
  return [[a, b], [b, a]].some(([x, y]) => x!.kind === 'exact' && x!.pick === 1 && y!.kind === 'fellTo1' && x!.seat === y!.seat);
}
