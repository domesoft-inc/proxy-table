// The manual table's controls in a rules room. The table's menus, drag and drop, life buttons and
// viewers send the manual protocol's messages; a rules room refuses those once the game is on, so
// each one becomes the engine action that does the same thing: a play from the view's legal actions
// when there is one (dropping a land on the battlefield plays it), otherwise a fix, which the
// engine logs for everyone (docs/RULES-ENGINE.md section 5.1). Pure.
import type { Card, ClientMsg, Phase } from '@proxytable/shared';
import type { Action, ActionHint, FixOp, SeatView, Step, TokenDef } from '@proxytable/rules';
import type { ClientOut } from '../../net/rulesTypes.js';
import { defKey, parseLoyalty, parsePT, parseTypeLine } from './basics.js';
import { tokenAbilities } from './tokenText.js';

export type Translated =
  /** Send this engine action. */
  | { kind: 'action'; action: Action }
  /** Send this message to the room as it is (chat, dice, undo, ...). */
  | { kind: 'room'; msg: ClientOut }
  /** Nothing to send; why is shown to the player unless it is empty. */
  | { kind: 'none'; why: string };

/** The first step of each of the manual table's phases. */
export const PHASE_STEP: Readonly<Record<Phase, Step>> = {
  Untap: 'untap',
  Upkeep: 'upkeep',
  Draw: 'draw',
  Main1: 'main1',
  Combat: 'beginCombat',
  Main2: 'main2',
  End: 'end',
};

const ROOM_MESSAGES = new Set(['chat', 'die', 'ding', 'pingCard', 'piles', 'undo', 'playmat', 'leave', 'start', 'deck', 'settings', 'join']);

export interface TranslateContext {
  /** The viewer's card database entry for a token name, to build its values. */
  card?: (name: string) => Card | undefined;
  /** The commander card key of a seat, for commander damage taken from it. */
  commanderOf?: (seat: number) => string | null;
  /** Times a commander was cast from the command zone, when known (commander tax is 2 each). */
  casts?: (key: string) => number;
}

const fix = (op: FixOp): Translated => ({ kind: 'action', action: { t: 'fix', op } });

/**
 * The token values the fix tool needs, from a card in the viewer's database (or the bare name).
 * The entry's text is read here, so a token the room was never sent (any token of the token menu
 * that no deck card is linked to) still has its abilities: a Treasure can be sacrificed for mana.
 * Call it through `withTokenReader` (tokenText.ts), or the text may not be readable yet.
 */
export function tokenDefFor(name: string, owner: number, card: Card | undefined): TokenDef {
  const type = parseTypeLine(card?.typeLine ?? 'Token Creature', card?.mainType);
  const pt = parsePT(card?.pt);
  return {
    def: card ? defKey(owner, card.name) : null,
    values: {
      name: card?.name ?? name,
      manaCost: [],
      colors: (card?.colors ?? []).filter((c): c is 'W' | 'U' | 'B' | 'R' | 'G' => ['W', 'U', 'B', 'R', 'G'].includes(c)),
      supertypes: type.supertypes,
      types: type.types.length > 0 ? type.types : ['creature'],
      subtypes: type.subtypes,
      power: pt?.power ?? null,
      toughness: pt?.toughness ?? null,
      loyalty: parseLoyalty(card?.loyalty),
      abilities: tokenAbilities(card),
    },
  };
}

/** The legal play for a card being put onto the battlefield from hand or command zone, if any. */
export function playFor(hints: readonly ActionHint[], obj: string): Action | null {
  const hint = hints.find((h) => h.obj === obj && (h.action.t === 'playLand' || h.action.t === 'cast'));
  return hint ? hint.action : null;
}

export function translateManual(msg: ClientMsg, view: SeatView, ctx: TranslateContext = {}): Translated {
  if (ROOM_MESSAGES.has(msg.t)) return { kind: 'room', msg };
  const me = view.viewer;
  if (me === null) return { kind: 'none', why: 'Spectators can only watch.' };
  const player = view.players[me];
  switch (msg.t) {
    case 'tap':
      return fix({ op: 'tap', obj: msg.iid, tapped: msg.tapped });
    case 'move': {
      const from = [...view.hand, ...view.command].find((o) => o.id === msg.iid);
      if (msg.to === 'battlefield' && from) {
        const play = playFor(view.myActions, msg.iid);
        if (play) return { kind: 'action', action: play };
        // No legal play listed: try it anyway, so the game says why not and offers "Do it anyway".
        if (from.rules) return { kind: 'action', action: from.rules.types.includes('land') ? { t: 'playLand', obj: msg.iid, face: 'front' } : { t: 'cast', obj: msg.iid, face: 'front' } };
      }
      return fix({ op: 'move', obj: msg.iid, to: msg.to, pos: msg.index === -1 ? 'bottom' : 'top', controller: null, tapped: false });
    }
    case 'transform':
      return fix({ op: 'transform', obj: msg.iid });
    case 'life':
      return fix({ op: 'life', seat: me, set: (player?.life ?? 0) + msg.delta });
    case 'counter': {
      if (msg.iid === null) {
        const cmdr = /^cmdr:(\d+)$/.exec(msg.kind);
        if (cmdr) {
          const key = ctx.commanderOf?.(Number(cmdr[1])) ?? null;
          if (key === null) return { kind: 'none', why: 'That player has no commander the table can see.' };
          return fix({ op: 'commanderDamage', seat: me, card: key, set: Math.max(0, (player?.commanderDamage[key] ?? 0) + msg.delta) });
        }
        return fix({ op: 'counters', on: { player: me }, kind: msg.kind, delta: msg.delta });
      }
      if (msg.kind === 'tax') {
        const obj = view.command.find((o) => o.id === msg.iid) ?? view.battlefield.find((o) => o.id === msg.iid);
        if (!obj?.card) return { kind: 'none', why: 'Commander tax is kept by the game.' };
        const casts = ctx.casts?.(obj.card) ?? 0;
        return fix({ op: 'commanderCasts', card: obj.card, set: Math.max(0, casts + Math.round(msg.delta / 2)) });
      }
      return fix({ op: 'counters', on: { obj: msg.iid }, kind: msg.kind, delta: msg.delta });
    }
    case 'token':
      return fix({ op: 'token', def: tokenDefFor(msg.ref.name, me, ctx.card?.(msg.ref.name)), controller: me, n: 1, tapped: false });
    case 'draw':
      return fix({ op: 'draw', seat: me, n: msg.n });
    case 'mill':
      if (msg.to === 'exile') return { kind: 'none', why: 'Exile cards from your library with a look, then move them.' };
      return fix({ op: 'mill', seat: me, n: msg.n });
    case 'shuffle':
      return fix({ op: 'shuffle', seat: me });
    case 'look':
      return fix({ op: 'look', seat: me, n: msg.n === 'all' ? Math.max(1, player?.libraryCount ?? 1) : msg.n });
    case 'reveal':
      return fix({ op: 'reveal', objs: msg.iids, to: 'all' });
    case 'phase':
      return fix({ op: 'setStep', step: PHASE_STEP[msg.phase], active: null });
    case 'closeLook':
    case 'hideRevealed':
      return { kind: 'none', why: '' };
    case 'mulligan':
      return { kind: 'none', why: 'Answer the mulligan question above your hand instead.' };
    case 'passTurn':
      return { kind: 'none', why: 'Use Pass (or "End turn") in the bar above your battlefield.' };
    case 'faceDown':
      return { kind: 'none', why: 'Turning cards face down is not part of rules games yet.' };
    case 'attack':
      return { kind: 'none', why: 'Declare attackers when the game asks you to.' };
    default:
      return { kind: 'none', why: 'That is not available in a rules game.' };
  }
}
