// What one seat may see: the security boundary. Every card leaves the server through cardView, and a
// card in a hidden zone only through a list its viewer may see.
import type { CardView, PlayerSummary, PlayerView, PublicZone } from '@proxytable/shared';
import { PUBLIC_ZONES } from '@proxytable/shared';
import { settings, type CardState, type GameState } from './state.js';

const LOG_VIEW = 100;
/** The most characters of log a view carries, so no player can make every update huge. */
const LOG_VIEW_CHARS = 20_000;

/** What one seat may see. An unknown seat gets the public view with no hand. */
export function viewFor(g: GameState, seat: number): PlayerView {
  const players: PlayerSummary[] = g.seats.map((info, i) => {
    const p = g.table.players[i]!;
    const zones = {} as Record<PublicZone, CardView[]>;
    // What a card wears is for everyone once it is on the battlefield; before that, for its owner.
    for (const z of PUBLIC_ZONES) zones[z] = p.zones[z].map((c) => cardView(c, seat, z === 'battlefield' || (z === 'command' && c.owner === seat)));
    return {
      seat: i,
      name: info.name,
      connected: info.connected,
      life: p.life,
      counters: { ...p.counters },
      handCount: p.zones.hand.length,
      libraryCount: p.zones.library.length,
      zones,
      hasDeck: p.deck !== null,
      ...(p.deck?.commanders.length ? { commanders: p.deck.commanders.map((c) => ({ ...c })) } : {}),
      mulligans: p.mulligans,
      owedBottom: p.owedBottom,
    };
  });
  const own = g.table.players[seat];
  return {
    seat,
    ...(g.table.monarch === undefined ? {} : { monarch: g.table.monarch }),
    started: g.table.started,
    turn: g.table.turn ? { ...g.table.turn } : null,
    players,
    hand: own ? own.zones.hand.map((c) => cardView(c, seat, true)) : [],
    looking: own ? own.zones.library.filter((c) => own.looking.includes(c.iid)).map((c) => cardView(c, seat)) : [],
    // In the order they were revealed, wherever each card is now: the order must not show a draw.
    revealed: g.table.players.flatMap((p, owner) => {
      const hidden = [...p.zones.hand, ...p.zones.library];
      return p.revealed.flatMap((id) => {
        const c = hidden.find((x) => x.iid === id);
        return c ? [{ owner, card: { ...cardView(c, owner), ref: { ...c.ref } } }] : [];
      });
    }),
    log: recentLog(g),
    settings: { ...settings(g) },
  };
}

function cardView(card: CardState, viewer: number, worn = false): CardView {
  const hidden = card.faceDown && card.owner !== viewer;
  const counters = { ...card.counters };
  if (hidden) delete counters.tax;
  const view: CardView = {
    iid: card.iid,
    ref: hidden ? null : { ...card.ref },
    owner: card.owner,
    tapped: card.tapped,
    faceDown: card.faceDown,
    counters,
    token: hidden ? false : card.token,
    commander: hidden ? false : card.commander,
  };
  if (card.pos) view.pos = { ...card.pos };
  if (card.attachedTo !== undefined) view.attachedTo = card.attachedTo;
  if (card.attacking !== undefined) view.attacking = card.attacking;
  if (card.front && !hidden) view.transformed = true;
  if (worn && card.look && !hidden) view.look = { ...card.look };
  return view;
}

/** The newest lines, oldest first: at most LOG_VIEW of them and LOG_VIEW_CHARS characters. */
function recentLog(g: GameState): string[] {
  let from = g.logLines.length;
  let size = 0;
  while (from > 0 && g.logLines.length - from < LOG_VIEW) {
    size += g.logLines[from - 1]!.length;
    if (size > LOG_VIEW_CHARS) break;
    from -= 1;
  }
  return g.logLines.slice(from);
}
