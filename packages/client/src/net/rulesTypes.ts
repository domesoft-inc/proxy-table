// The rules-room protocol (packages/shared rulesProtocol.ts) with the engine's own types filled in.
// Types only: the client reads the engine's views and sends its actions as plain JSON.
import type { ClientMsg, RulesClientMsg, RulesServerMsg, ServerMsg } from '@proxytable/shared';
import type { Action, GameEvent, OverrideFile, SeatView } from '@proxytable/rules';

/** A message only a rules room sends. */
export type RulesIn = RulesServerMsg<SeatView, GameEvent, Action>;
/** Anything a server may send, either mode. */
export type ServerIn = ServerMsg | RulesIn;
/** A message only a rules room takes. */
export type RulesOut = RulesClientMsg<Action, OverrideFile>;
/** Anything the client may send, either mode. */
export type ClientOut = ClientMsg | RulesOut;

const RULES_TYPES: ReadonlySet<string> = new Set<RulesIn['t']>([
  'spectator',
  'rulesView',
  'rulesEvents',
  'rulesRefused',
  'rulesUndone',
  'rulesReport',
  'rulesSummary',
  'rulesOverridesResult',
  'rulesWhy',
]);
/** A Record, so that the compiler flags a server message that is added but missing here (and would be dropped). */
const MANUAL: Record<Exclude<ServerMsg['t'], RulesIn['t']>, true> = { state: true, log: true, error: true, seat: true, playmat: true, clocks: true, piles: true, seatBack: true, cue: true, roomList: true, gameEnded: true, room: true, gameResult: true, pov: true, cursors: true, mirror: true, sharedDeck: true, botResult: true, tableReceipts: true, whisper: true, bookie: true, scouts: true, booth: true };
const MANUAL_TYPES: ReadonlySet<string> = new Set(Object.keys(MANUAL));

export function isRulesMessage(m: ServerIn): m is RulesIn {
  return RULES_TYPES.has(m.t);
}

/** A message type this client understands (anything else from a newer server is dropped). */
export function isKnownMessageType(t: unknown): boolean {
  return typeof t === 'string' && (MANUAL_TYPES.has(t) || RULES_TYPES.has(t));
}
