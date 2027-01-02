// Public entry point of @proxytable/shared.
export type { Card, Printing } from './types.js';
export { parseCardDatabase, validateXml } from './cockatriceXml.js';
export { customImageCandidates, imageFileName } from './imagePaths.js';
export type { Color, CostSymbol } from './manaCost.js';
export { parseManaCost } from './manaCost.js';
export type { ManaChoice, SourceProfile } from './manaSources.js';
export { parseManaSource } from './manaSources.js';
export type { CastVerdict, PayInput } from './affordability.js';
export { evaluateCast } from './affordability.js';
export type { DeckEntry, DeckList, DeckZone } from './deck.js';
export { buildNameIndex, parseCod, resolveDeck } from './deck.js';
export { canonicalDeck, codFileName, COMMANDER_ZONE_NAME, numberedCodName, writeCod } from './deckWrite.js';
export type { NameBook, ParsedDeckText, PlainTextOptions, TextEntry } from './deckText.js';
export type { ManaLetter } from './deckStats.js';
export { drawProbability, isLand, MANA_LETTERS, pipsOf } from './deckStats.js';
export { deckToPlainText, deckToSectionText, looseName, nameBook, normaliseCardName, parseDeckText } from './deckText.js';
export type {
  CardRef,
  Print,
  CardView,
  ClientMsg,
  GameSettings,
  Phase,
  PlayerSummary,
  PlayerView,
  PovMsg,
  BookieMsg,
  Aim,
  AimZone,
  CursorsMsg,
  MirrorMsg,
  ResultPlayer,
  PublicZone,
  RoomSummary,
  ServerMsg,
  TurnInfo,
  Zone,
} from './protocol.js';
export { AIM_ZONES, DEFAULT_PLAYERS, DEFAULT_SETTINGS, LIMITS, PHASES, PUBLIC_ZONES, ROOM_GONE, seatLimit, undoLine, ZONES } from './protocol.js';
export type { SharedDeck, ReceiptRow } from './protocol.js';
export type { BoothLine, BoothMsg, BoothOptions, BoothVoice, BotOptions } from './rulesProtocol.js';
export type {
  AbilityConfidence,
  AnyClientMsg,
  AnyServerMsg,
  BotInfo,
  BotLevel,
  BotMsg,
  DeckRefs,
  Reading,
  RoomMode,
  RulesCard,
  RulesCardReport,
  RulesClientMsg,
  RulesSeatSummary,
  RulesServerMsg,
} from './rulesProtocol.js';
export { RULES_LIMITS, RULES_PROTOCOL_VERSION } from './rulesProtocol.js';
export { tokenNames } from './tokenNames.js';
export { APP_VERSION, compareVersions, outdatedText, versionFromProtocols, versionProtocol } from './version.js';
export { colorIdentityOf } from './colorIdentity.js';
export type { Playmat, PlaymatFit, PlaymatPreset } from './playmat.js';
export { isMovingImage, isMovingPicture, isPlaymatImage, parsePlaymat, PLAYMAT_LIMITS, PLAYMAT_PRESETS } from './playmat.js';
export * from './progress/index.js';
export * from './botLines.js';
export * from './mirror.js';
export { BALL_R, FRAME_S, MAX_SPEED, POCKETS, TABLE, freeSpot, groupFor, groupOf, rack, roll, shoot, type Ball, type Frame, type Group, type PoolState, type Shot } from './pool.js';
export { NOUGHTS_PAYS, type NoughtsFoe, blankNoughts, botMove, outcome, play, toMove, winningLine, type Mark, type Noughts, type NoughtsClientMsg, type NoughtsServerMsg } from './noughts.js';
export { BLACKJACK_BET_SECONDS, BLACKJACK_SEATS, BLACKJACK_TURN_SECONDS, type BlackjackClientMsg, type BlackjackPlayer, type BlackjackServerMsg } from './blackjackProtocol.js';
export { DUEL_PAYS, FLEET, SEA, allSunk, botShot, fits, fleetOf, holds, randomFleet, shipCells, sunkShips, type Level, type Ship, type Sighting } from './battleship.js';
export { BOTS, HAND_SPEED, RINK, botAim, newRink, reach, rinkWinner, runRink, type Body, type Point, type Rink } from './airHockey.js';
export { FLOOR_LOOK_MAX, FLOOR_TVS, LAST_BETS_MS, VIDEO_ID } from './floorProtocol.js';
export type { FloorClientMsg, FloorServerMsg, FloorShow, FloorVideo, FloorWalker } from './floorProtocol.js';
export type { DuelClientMsg, DuelGame, DuelPlayer, DuelServerMsg, SeaView } from './duelProtocol.js';
export { MARBLE_SEATS, seededRandom, type MarbleClientMsg, type MarblePlayer, type MarbleServerMsg } from './marbleProtocol.js';
export { POOL_SEATS } from './poolProtocol.js';
export type { PoolClientMsg, PoolServerMsg, PoolTableInfo } from './poolProtocol.js';
