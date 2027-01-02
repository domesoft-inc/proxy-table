// Players: "you", "each opponent", "target player", "defending player", "its controller"
// (CR 102, 115.1, 506.2).
import type { PlayerRef, Ref } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, map, remembered, self, seq, word } from './kit.js';

/** A player as the subject or object of an instruction. */
export const player: P<PlayerRef> = remembered(alt<P<PlayerRef>[]>(
  // Of an Aura on a player who is attacked: only the active player attacks (CR 506.2), and only as an opponent of yours (text/settleMore.ts keeps it there).
  map(lit('each opponent attacking that player'), () => 'attackingOpponent' as const),
  map(lit('each player ~ attacked this turn'), () => 'attackedBySource' as const),
  map(lit('each opponent who voted for a choice you voted for'), () => 'votedWithYou' as const),
  map(lit("each opponent who voted for a choice you didn't vote for"), () => 'votedApart' as const),
  map(lit('each player other than its controller'), () => 'eachButControllerOfIt' as const),
  map(lit('each player other than its owner'), () => 'eachButOwnerOfIt' as const),
  map(lit('each player other than that player'), () => 'eachButThatPlayer' as const),
  // Whoever is not that player is an opponent of theirs (CR 102.2, 903.2).
  map(lit("each of its controller's opponents"), () => 'eachButControllerOfIt' as const),
  map(lit("each of that player's opponents"), () => 'eachButThatPlayer' as const),
  map(lit("each opponent who can't"), () => 'opponentsWhoCouldNot' as const),
  map(lit('each of those (opponents|players)'), () => 'thosePlayers' as const),
  map(lit('the player to your right'), () => 'playerToRight' as const),
  map(alt(lit('the player to your left'), lit('the next player in turn order')), () => 'playerToLeft' as const),
  map(lit('each opponent'), () => 'eachOpponent' as const),
  // Every opponent but the player the event was about (text/settleMore.ts keeps it to events that name one).
  map(lit('each other opponent'), () => 'eachOtherOpponent' as const),
  // In a game where nobody is on your side every other player is an opponent (CR 102.2, 903.2).
  map(lit('each other player'), () => 'eachOpponent' as const),
  map(lit('each of those controllers'), () => 'controllerOfEach' as const),
  map(lit('each of your opponents'), () => 'eachOpponent' as const),
  map(lit('your opponents'), () => 'eachOpponent' as const),
  map(lit('each player'), () => 'eachPlayer' as const),
  map(lit('target player'), () => 'targetPlayer' as const),
  map(lit('target opponent'), () => 'targetOpponent' as const),
  map(lit("that player or that permanent's controller"), () => 'thatOrController' as const),
  map(lit('that player'), () => 'thatPlayer' as const),
  // The player chosen as the permanent entered (CR 614.12; text/enterChoice.ts keeps it to cards that make the choice).
  map(lit('the other chosen player'), () => 'otherChosen' as const),
  map(lit('the chosen player'), () => 'chosenPlayer' as const),
  map(lit('the chosen opponent'), () => 'chosenPlayer' as const),
  map(lit('that opponent'), () => 'thatPlayer' as const),
  map(lit('defending player'), () => 'defendingPlayer' as const),
  map(lit('the defending player'), () => 'defendingPlayer' as const),
  map(lit("its controller"), () => 'controllerOfIt' as const),
  // The controller of the card itself, who is not "you" in an ability another player may activate (CR 602.2).
  map(seq(self, word("'s"), word('controller')), () => 'sourceController' as const),
  map(seq(self, word("'s"), word('owner')), () => 'sourceOwner' as const),
  map(lit("that source's controller"), () => 'controllerOfSource' as const),
  map(lit("that creature's controller"), () => 'controllerOfIt' as const),
  // (Without its "'s": a slip the group makes.)
  map(lit('that creature controller'), () => 'controllerOfIt' as const),
  map(lit("that permanent's controller"), () => 'controllerOfIt' as const),
  map(alt(lit("that land's controller"), lit("that artifact's controller"), lit("that enchantment's controller")), () => 'controllerOfIt' as const),
  map(lit("its owner"), () => 'ownerOfIt' as const),
  map(lit("that creature's owner"), () => 'ownerOfIt' as const),
  map(lit("that permanent's owner"), () => 'ownerOfIt' as const),
  map(lit("that card's owner"), () => 'ownerOfIt' as const),
  // Of the card another ability of this one exiled (CR 607.2a; text/settleDesignations.ts keeps it to such abilities).
  map(alt(lit("the exiled card's owner"), lit("the exiled permanent's owner"), lit("the exiled creature's owner")), () => 'ownersOfExiled' as const),
  // The player an Aura is attached to (CR 303.4m), and the monarch (CR 726.1); text/settleDesignations.ts keeps them to where the engine knows who that is.
  map(lit("enchanted (creature's|permanent's|land's|artifact's) controller"), () => 'hostController' as const),
  map(lit("enchanted (creature's|permanent's|land's|artifact's) owner"), () => 'hostOwner' as const),
  map(lit('enchanted player'), () => 'enchantedPlayer' as const),
  map(lit('the monarch'), () => 'monarch' as const),
  map(lit('the promised opponent'), () => 'giftee' as const),
  map(lit('you'), () => 'you' as const),
));

/** One player other than you, who can be told to look, to reveal or to discard, or whose library it is: never a group. */
export const SOMEONE: readonly PlayerRef[] = ['thatPlayer', 'targetPlayer', 'targetOpponent', 'defendingPlayer', 'controllerOfIt', 'ownerOfIt'];
/** A player as a reference: a target player is a target of the instruction (CR 115.1). */
export const refOfPlayer = (p: PlayerRef): Ref => (p === 'targetPlayer' || p === 'targetOpponent'
  ? { t: 'target', i: 0, req: { what: 'player', players: p === 'targetOpponent' ? 'opponent' : 'any', min: 1, max: 1, text: p === 'targetOpponent' ? 'target opponent' : 'target player' } }
  : { t: 'player', p });
/** "each player" or "each opponent", and nobody else. */
export const everyone: P<'eachPlayer' | 'eachOpponent'> = alt(map(lit('each player'), () => 'eachPlayer' as const), map(lit('each opponent'), () => 'eachOpponent' as const));

/** The canonical words for a player (explain.ts). */
export const PLAYER_WORDS: Readonly<Record<PlayerRef, string>> = {
  you: 'you', eachOpponent: 'each opponent', eachPlayer: 'each player', targetPlayer: 'target player',
  votedWithYou: 'each opponent who voted for a choice you voted for', votedApart: "each opponent who voted for a choice you didn't vote for",
  defendingPlayer: 'defending player', controllerOfIt: 'its controller', controllerOfEach: 'each of those controllers', ownerOfIt: 'its owner', ownersOfExiled: "the exiled card's owner",
  playerToRight: 'the player to your right', playerToLeft: 'the player to your left',
  attackedBySource: 'each player ~ attacked this turn', thatPlayer: 'that player', targetOpponent: 'target opponent',
  controllerOfSource: "that source's controller", opponentsWhoCouldNot: "each opponent who can't", eachOtherOpponent: 'each other opponent', eachButControllerOfIt: 'each player other than its controller', eachButOwnerOfIt: 'each player other than its owner', eachButThatPlayer: 'each player other than that player', sourceController: "~'s controller", sourceOwner: "~'s owner", chosenPlayer: 'the chosen player',
  enchantedPlayer: 'enchanted player', otherChosen: 'the other chosen player', hostController: "enchanted permanent's controller", hostOwner: "enchanted permanent's owner", monarch: 'the monarch', giftee: 'the promised opponent', thatOrController: "that player or that permanent's controller", thosePlayers: 'each of those players', attackingOpponent: 'each opponent attacking that player',
};
