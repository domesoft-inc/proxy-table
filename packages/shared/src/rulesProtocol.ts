// Wire protocol for rooms played with the rules engine ('rules' mode). Additive to protocol.ts: a
// manual-mode client never sends these messages and the server never sends them to a manual room.
// docs/RULES-ENGINE.md section 6, Stage 3, describes every message and the order they come in.
//
// The engine's own data (its per-seat view, actions, prompts and events) is passed through as plain
// JSON. This package cannot import @proxytable/rules (the engine depends on it), so those types are
// parameters with an opaque default: a client instantiates them with the engine's SeatView,
// Action, GameEvent and OverrideFile types.
import type { PersonaId } from './progress/botKit.js';
import type { Look } from './progress/catalog.js';
import type { CardRef, ClientMsg, Print, ServerMsg } from './protocol.js';

/** Bumped only for a change an existing rules client could not read. */
export const RULES_PROTOCOL_VERSION = 1;

/** How a room plays: the manual table, or the rules engine. Chosen when the room is created. */
export type RoomMode = 'manual' | 'rules';

/**
 * The rules data of one card face, as the deck's owner sends it (the engine's WireCard): a
 * Cockatrice card without art or printings. `related` names the owner's token cards this card makes;
 * `transform` names its other face, which is sent as its own entry with side 'back'.
 */
export interface RulesCard {
  name: string;
  text: string;
  typeLine: string;
  mainType: string;
  manaCost: string;
  colors: string[];
  colorIdentity: string[];
  pt?: string;
  loyalty?: string;
  layout: string;
  side: 'front' | 'back';
  isToken: boolean;
  related: string[];
  transform?: string;
  /** Cards of the owner's database that the text speaks of by name ("a card named ..."), whether or not they are in the deck: the reader takes only known names for names. */
  named?: string[];
}

/** Bounds the server enforces on rules-mode input, besides the 64 KiB message limit (rulesOutside has its own). */
export const RULES_LIMITS = {
  /** Card entries one seat may upload (a 400-card deck's distinct cards, back faces and tokens). */
  maxCardsPerSeat: 600,
  /** Characters of rules text on one card face. */
  maxCardText: 4000,
  /** Total size of one seat's card data, as JSON. */
  maxCardBytesPerSeat: 512 * 1024,
  /** Size of the room's override file, as JSON. */
  maxOverrideBytes: 60_000,
  /** Card entries in one rulesOutside message: the cards picked, their back faces and the tokens they make. */
  maxOutsideCards: 60,
  /** Largest rulesOutside message, in bytes: it cannot be sent in parts, since it is the answer to one question. */
  maxOutsideBytes: 256 * 1024,
  /** Most spectators watching one room, manual or rules. */
  maxSpectators: 8,
  /** Most seconds for the away timeout and the turn timer. */
  maxTimerSeconds: 3600,
} as const;

/** How fully the engine reads a card: every ability, some of them, or none of them. */
export type Reading = 'full' | 'partly' | 'none';
/** The engine's confidence in one ability. */
export type AbilityConfidence = 'understood' | 'partial' | 'none';

export interface RulesCardReport {
  name: string;
  /** full: every ability understood (a card without text too); none: nothing read; partly: the rest. */
  reading: Reading;
  token: boolean;
  /** One row per ability, back face last: its words on the card, its confidence and the engine's reading in English. */
  abilities: { text: string; conf: AbilityConfidence; reads: string | null }[];
  /** What the compiler noticed (flavour text left out, a typo fixed). */
  notes: string[];
  /** Data problems: an unreadable mana cost, a type line with no card type. */
  warnings: string[];
  /**
   * true: the game carries out every ability of this card by itself (the engine's isAutomatic holds
   * for each; a card without abilities counts, one whose type line names no card type does not: it
   * cannot be played). false: understood or not, some part is resolved by hand. Optional so an older server's report still fits; 'full' with automatic false is "understood,
   * but you resolve part of it by hand".
   */
  automatic?: boolean;
}

export interface RulesSeatSummary {
  seat: number;
  name: string;
  hasDeck: boolean;
  /** Distinct cards in the deck (commanders included) and how each is read. */
  cards: number;
  full: number;
  partly: number;
  none: number;
  /** Deck-building warnings (Commander) for this seat's deck; 0 without a deck. Optional for older servers. */
  warnings?: number;
}

/** How well the computer player plays. */
export type BotLevel = 'gentle' | 'steady';

/**
 * The computer player (docs/COMPUTER-PLAYER.md): rules rooms, seat 0 (the host) and the lobby only.
 * Its cards and deck are sent for its seat, in the same messages a player sends for their own.
 */
export type BotMsg =
  | { t: 'bot'; op: 'add'; level?: BotLevel }
  /** quiet: it keeps its remarks to itself. open: watchers may see its hand. */
  | { t: 'bot'; op: 'set'; seat: number; level?: BotLevel; quiet?: boolean; open?: boolean; persona?: PersonaId | 'random' }
  /** What the table's computer players show: personalities, chat and cosmetics. */
  | ({ t: 'bot'; op: 'options' } & Partial<BotOptions>)
  /** The group's own lines for this game, in the form of bot-lines.txt (botLines.ts). */
  | { t: 'bot'; op: 'lines'; text: string }
  /** evil: how evil the deck in msg is, 0 to 100, which the waiting room is shown; an older app leaves it out (then there is no score to show), and an older server ignores it. */
  | { t: 'bot'; op: 'give'; seat: number; evil?: number; msg: Extract<RulesClientMsg, { t: 'rulesCards' }> | Extract<ClientMsg, { t: 'deck' }> }
  | { t: 'bot'; op: 'remove'; seat: number };

/** The commentary booth (docs/BOOTH.md): rules rooms, seat 0 (the host) only, at any time. */
export type BoothMsg = { t: 'booth' } & Partial<BoothOptions>;

export interface BoothOptions {
  on: boolean;
  /** Without the swearing. */
  clean: boolean;
}

/** Who sits in the booth. */
export type BoothVoice = 'jarvis' | 'veronica';
export interface BoothLine {
  who: BoothVoice;
  text: string;
}

export interface BotOptions {
  /** Off: every one of them talks like the butler. */
  personalities: boolean;
  chat: boolean;
  cosmetics: boolean;
}

/** A computer player as everyone in the room is told of it. */
export interface BotInfo {
  persona?: PersonaId;
  seat: number;
  level: BotLevel;
  quiet: boolean;
  /** Watchers may see its hand. Absent from a server that cannot show it. */
  open?: boolean;
}

/** Client to server, rules rooms only. `Action` is the engine's Action; `Overrides` its OverrideFile. */
export type RulesClientMsg<Action = unknown, Overrides = unknown> =
  /**
   * Card data for your own deck, in chunks that each fit a message. reset: forget what you sent
   * before (and your deck) first. Lobby only. Send it before `deck`: a `deck` naming a card
   * without data is refused.
   */
  | { t: 'rulesCards'; cards: RulesCard[]; reset?: boolean }
  /** The room's override file (packages/rules overrides.ts), or null to drop it. Seat 0 only, lobby only. */
  | { t: 'rulesOverrides'; file: Overrides | null }
  /** One engine action. v: the `v` of the last rulesView you got. */
  | { t: 'rules'; action: Action; v: number }
  /**
   * The answer to an 'outside' question (a card from outside the game), instead of `rules`: the cards
   * picked from your own card files, in the form they have in a deck message, and their data as
   * rulesCards sends it (with their back faces and tokens, and nothing else). To pick none, or a card
   * in exile, answer with `rules` as any other question. Only the seat asked may send it, and only
   * while it is asked. v: as for `rules`. Refusals are rulesRefused.
   */
  | { t: 'rulesOutside'; prompt: string; picks: CardRef[]; cards: RulesCard[]; v: number }
  /** Give the default answer now for a disconnected seat the game is waiting on. */
  | { t: 'rulesActFor'; seat: number }
  | BotMsg
  | BoothMsg
  /** Why can't I play this card? Only about your own hand or commander. */
  | { t: 'rulesWhy'; obj: string };

/**
 * Server to client, rules rooms only. `View` is the engine's SeatView, `Event` its GameEvent,
 * `Action` its Action.
 */
export type RulesServerMsg<View = unknown, Event = unknown, Action = unknown> =
  /**
   * You are watching the room (a join with spectate: true); no seat key. Sent for a manual room
   * too, since the room list lets either kind be watched; the `state` that follows then has seat -1,
   * no hand and nothing looked at. room: the room's id.
   */
  | { t: 'spectator'; room?: string }
  /**
   * The table, as you may see it. Sent after every accepted action, on join and reconnect.
   * undo: true when you may undo your last action now (the server's one-step undo); absent or
   * false otherwise, and always absent for spectators. Optional so an older server's view fits.
   * prints: which printing each card in the view is, by object (or stack item) id, so that everyone
   * sees the art its owner chose. Only of cards the view itself names.
   */
  | { t: 'rulesView'; view: View; v: number; undo?: boolean; looks?: Record<string, Look>; prints?: Record<string, Print> }
  /** What the last action did that you may know of, oldest first, and its public log lines. */
  | { t: 'rulesEvents'; events: Event[]; lines: string[] }
  /**
   * Your action was not applied. fix: the action that does it anyway ("Do it anyway"); send it as
   * { t: 'rules', action: fix, v }. stale: your v was old; view is the table as it is now.
   */
  | { t: 'rulesRefused'; reason: string; v: number; fix?: Action; stale?: true; view?: View }
  /** A seat undid its last action: the next rulesView replaces everything; event seqs after v may repeat. */
  | { t: 'rulesUndone'; seat: number; v: number }
  /** How the engine reads each card of your own deck (only ever sent to the deck's owner). */
  | {
      t: 'rulesReport';
      cards: RulesCardReport[];
      full: number;
      partly: number;
      none: number;
      /** Commander deck-building warnings (engine checkDeck), in English. Never blocks the start. */
      warnings?: string[];
    }
  /** Every seat's deck in numbers, and the room's override file, for everyone in the room. */
  | {
      t: 'rulesSummary';
      protocol: typeof RULES_PROTOCOL_VERSION;
      seats: RulesSeatSummary[];
      overrides: { cards: number; keywords: number; typos: number } | null;
    }
  /** The answer to rulesOverrides: accepted (with warnings) or rejected (with the errors). */
  | { t: 'rulesOverridesResult'; ok: boolean; messages: string[] }
  /** The answer to rulesWhy. reasons: empty when the card can be played. v: the view it was worked out on. */
  | { t: 'rulesWhy'; obj: string; reasons: string[]; v: number };

/** Every message a client may send, either mode. */
export type AnyClientMsg = ClientMsg | RulesClientMsg;
/** Every message a server may send, either mode. */
export type AnyServerMsg = ServerMsg | RulesServerMsg;

/** A deck as the manual `deck` message carries it; rules rooms use the same message. */
export interface DeckRefs {
  cards: CardRef[];
  commanders: CardRef[];
}
