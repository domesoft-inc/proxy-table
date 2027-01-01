// Which bets are about the same thing, so that one pick decides the other or sways it strongly. Two
// such picks cannot share a parlay: the second would add to the pay and hardly to the risk. Pure.
import type { Pick } from './wagers.js';

/**
 * A thing bets are about. Any two of `whole` are about it in full; `part` is a share of it (creature
 * spells among all spells), which goes with another part but not with the whole.
 * A name alone is about the bet's own player. `*` after it: about everyone. `>`: about the player in
 * `seat` and what they do to `foe`; `<`: the same the other way round; `foe:` before it: about the foe.
 */
interface Topic {
  whole: readonly string[];
  part?: readonly string[];
  /** At a table of two, one player's answer is the other's too. */
  duel?: true;
}

export const TOPICS: readonly Topic[] = [
  // Life and the result. Whoever wins is alive, and the others mostly are not.
  { whole: ['life', 'exact', 'lowestLife', 'endedAbove', 'winner*', 'mostlife*', 'vs:lifeGap', 'foe:vs:lifeGap'] },
  { whole: ['outHow', 'outTurn', 'firstOut', 'winner', 'mostlife', 'life', 'exact', 'lowestLife', 'endedAbove', 'vs:lifeGap', 'foe:vs:lifeGap'], duel: true },
  { whole: ['fellTo1'], part: ['life', 'exact', 'lowestLife'] },
  { whole: ['highestLife'], part: ['life', 'exact', 'endedAbove'] },
  { whole: ['winningMargin*'], part: ['life', 'exact', 'endedAbove', 'vs:lifeGap'] },
  { whole: ['outHow'], part: ['poisonTaken', 'cmdrDamageTaken', 'libraryLeft'] },
  { whole: ['knockedOut', 'top:knockedOut'], part: ['winner'] },
  { whole: ['leadTurns'], part: ['vs:turnsAhead', 'foe:vs:turnsAhead'] },
  { whole: ['lifeGained', 'top:lifeGained', 'gained20', 'biggestGain', 'timesGained', 'firstGain'] },
  // Damage they deal, and damage they take.
  {
    whole: ['damage', 'top:damage', 'dealt50', 'dealt10Turn', 'dealt20Turn', 'toPlayers', 'combatDamage', 'damagePerTurn', 'averageHit', 'hits', 'biggestHit', 'top:biggestHit', 'mostDamageTurn', 'mostToOne', 'bestCombat', 'opponentsHit', 'hitEveryone', 'firstDealt'],
    part: ['toCreatures', 'toWalkers', 'byFlyers', 'byTokens', 'bySpells', 'cmdrDamage', 'cmdrDamageBest', 'vs:dealt', 'vs:bestHit', 'foe:vs:taken', 'foe:vs:worstHit', 'tableDamage*'],
  },
  { whole: ['cmdrDamage', 'cmdrDamageBest'] },
  { whole: ['firstBlood', 'firstDealt', 'firstBloodTurn*'] },
  {
    whole: ['damageTaken', 'top:damageTaken', 'lifeLost', 'biggestHitTaken', 'mostTakenTurn', 'noCombatDamage', 'untouchedTurns', 'firstTaken'],
    part: ['cmdrDamageTaken', 'vs:taken', 'vs:worstHit', 'foe:vs:dealt', 'foe:vs:bestHit'],
  },
  { whole: ['lifeLost'], part: ['lifePaid', 'lifeDrained'] },
  { whole: ['vs:dealt>', 'vs:bestHit>', 'vs:taken<', 'vs:worstHit<'] },
  // Attacking, blocking and what dies of it.
  {
    whole: ['attacks', 'top:attacks', 'attackTurns', 'mostAttackers', 'differentAttackers', 'powerSent', 'firstAttack', 'cleanCombats'],
    part: ['unblocked', 'blocked', 'attackersLost', 'walkerAttacks', 'cmdrAttacks', 'vs:attacksOn', 'foe:vs:attacksFrom'],
  },
  { whole: ['attackSuccess', 'unblocked'] },
  { whole: ['blocked', 'mostBlockersOnOne'] },
  { whole: ['timesAttacked', 'mostFaced'], part: ['vs:attacksFrom', 'foe:vs:attacksOn'] },
  { whole: ['vs:attacksOn>', 'vs:attacksFrom<', 'vs:favorite>'] },
  { whole: ['blocks', 'firstBlock', 'blockersLost'] },
  { whole: ['creaturesLost', 'top:creaturesLost', 'neverLostCreature', 'firstLost'], part: ['attackersLost', 'blockersLost', 'cmdrDeaths', 'tableDeaths*'] },
  { whole: ['tableDeaths*'], part: ['foesDestroyed'] },
  { whole: ['firstDeathTurn*', 'firstLost'] },
  { whole: ['boardWipes*', 'ownWipes'] },
  { whole: ['destroyed', 'worstLoss'] },
  // Spells and abilities.
  {
    whole: ['spells', 'top:spells', 'mostSpellsTurn', 'fiveSpells', 'manaValueTotal', 'differentSpells', 'spellsOwnTurn', 'firstSpell'],
    part: ['spellsOtherTurns', 'creature', 'instant', 'sorcery', 'artifact', 'enchantment', 'planeswalker', 'white', 'blue', 'black', 'red', 'green', 'colorless', 'multicolor', 'legendary', 'fromGraveyard', 'fromExile', 'countered', 'tableSpells*'],
  },
  { whole: ['creature', 'firstCreature'] },
  { whole: ['firstInstant'], part: ['instant', 'sorcery'] },
  { whole: ['artifact', 'firstArtifact'] },
  { whole: ['enchantment', 'firstEnchantment'] },
  { whole: ['planeswalker', 'firstWalker'] },
  { whole: ['everyType'], part: ['creature', 'instant', 'sorcery', 'artifact', 'enchantment', 'planeswalker', 'firstWalker'] },
  { whole: ['fiveColors'], part: ['white', 'blue', 'black', 'red', 'green', 'multicolor'] },
  { whole: ['manaValueTotal', 'manaValueAverage'] },
  { whole: ['activations', 'firstAbility'] },
  { whole: ['triggers', 'top:triggers', 'mostTriggersTurn'] },
  { whole: ['busiestTurn*'], part: ['mostSpellsTurn', 'fiveSpells', 'mostTriggersTurn'] },
  { whole: ['targetedFoes'], part: ['vs:targetedThem', 'foe:vs:targetedYou'] },
  { whole: ['targeted', 'top:targeted'], part: ['vs:targetedYou', 'foe:vs:targetedThem'] },
  { whole: ['vs:targetedThem>', 'vs:targetedYou<'] },
  // Cards.
  { whole: ['draws', 'top:draws', 'drew20', 'drawsPerTurn', 'mostDrawnTurn', 'extraDraws'], part: ['libraryLeft', 'largestHand'] },
  { whole: ['largestHand', 'averageHand', 'finalHand', 'emptyHandTurns'] },
  { whole: ['graveyard', 'largestGraveyard', 'top:largestGraveyard'], part: ['milled'] },
  { whole: ['exiled', 'largestExile'], part: ['exiledPermanents'] },
  { whole: ['recurred'], part: ['reanimated', 'returnedToHand'] },
  { whole: ['mulligans', 'openingHand'] },
  // Mana, lands, tokens and the board.
  { whole: ['mostManaTurn', 'top:mostManaTurn', 'manaPerTurn'], part: ['manaLands', 'manaCreatures', 'manaArtifacts', 'manaTreasures'] },
  { whole: ['lands', 'top:lands', 'tenLands', 'finalLands', 'mostLands', 'landStreak', 'missedDrops', 'extraDrops'], part: ['nonbasics', 'landsPutIn', 'manaLands'] },
  { whole: ['tokens', 'top:tokens', 'twentyTokens', 'mostTokens', 'firstToken'], part: ['treasures', 'top:treasures', 'copiedTokens'] },
  { whole: ['treasures', 'top:treasures', 'manaTreasures'] },
  { whole: ['biggestBoard', 'top:biggestBoard', 'finalBoard', 'mostCreatures', 'tenCreatures'] },
  { whole: ['highestPower', 'top:highestPower', 'mostTotalPower', 'finalTotalPower'] },
  { whole: ['counters', 'top:counters', 'mostCountersOnOne'], part: ['plusCounters', 'loyaltyCounters', 'otherCounters'] },
  { whole: ['cmdrCasts', 'cmdrTax', 'cmdrFirstCast', 'cmdrDeaths', 'cmdrTurns'] },
  // Time and luck.
  { whole: ['rounds*', 'clock*'] },
  { whole: ['thinkingTime', 'top:thinkingTime', 'averageTurn', 'longestTurn', 'shortestTurn', 'slowestDecision', 'top:slowestDecision', 'clockShare'] },
  { whole: ['monarchTimes', 'monarchTurns'] },
  { whole: ['flipsWon', 'flipsLost'] },
  { whole: ['diceRolled', 'highestRoll', 'averageRoll'] },
];

/** The bet a name in TOPICS speaks of. */
export const betOf = (name: string): string => name.replace(/^foe:/, '').replace(/[*<>]$/, '');

/** By bet: each topic it is in, whether in full, and the name it goes by there. */
const PLACES = new Map<string, { topic: number; whole: boolean; name: string }[]>();
TOPICS.forEach(({ whole, part = [] }, topic) => {
  for (const [names, full] of [[whole, true], [part, false]] as const) {
    for (const name of names) PLACES.set(betOf(name), [...(PLACES.get(betOf(name)) ?? []), { topic, whole: full, name }]);
  }
});

const EVERYONE = '*';
function aboutWhom(name: string, { seat, foe }: Pick): string {
  if (name.endsWith('*')) return EVERYONE;
  if (name.endsWith('>')) return `${seat}>${foe}`;
  if (name.endsWith('<')) return `${foe}>${seat}`;
  return String(name.startsWith('foe:') ? foe : seat);
}

/** Whether two picks are about the same thing, at a table of so many players. */
export function overlaps(a: Pick, b: Pick, players: number): boolean {
  return (PLACES.get(a.kind) ?? []).some((x) => (PLACES.get(b.kind) ?? []).some((y) => {
    if (x.topic !== y.topic || !(x.whole || y.whole)) return false;
    const [one, two] = [aboutWhom(x.name, a), aboutWhom(y.name, b)];
    return one === two || one === EVERYONE || two === EVERYONE || (players === 2 && !!TOPICS[x.topic]!.duel);
  }));
}
