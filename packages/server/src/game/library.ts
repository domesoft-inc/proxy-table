// A player's library: drawing, shuffling, mulligans, and looking at, revealing and milling cards.
import type { CardRef, ClientMsg } from '@proxytable/shared';
import { LIMITS } from '@proxytable/shared';
import * as v from '../validate.js';
import { enterHidden, forget, hide, ownCard } from './cards.js';
import { broadcastCue, log, name } from './seats.js';
import { player, randomInt, Refused, type GameState, type Handler, type PlayerState } from './state.js';

export const HAND_SIZE = 7;
/** A reveal or mill names this many cards and counts the rest. */
const LOG_NAMES = 10;

/** The first few card names, then "and N more". */
function nameList(cards: readonly { ref: CardRef }[]): string {
  const named = cards.slice(0, LOG_NAMES).map((c) => c.ref.name).join(', ');
  return cards.length > LOG_NAMES ? `${named} and ${cards.length - LOG_NAMES} more` : named;
}

export function draw(g: GameState, seat: number, n: number): void {
  const p = player(g, seat);
  const drawn = drawQuiet(g, p, n);
  if (drawn < n) log(g, `${name(g, seat)} tries to draw from an empty library`);
  if (drawn > 0) log(g, `${name(g, seat)} draws ${drawn === 1 ? 'a card' : `${drawn} cards`} (hand: ${p.zones.hand.length}, library: ${p.zones.library.length})`);
}

export function drawQuiet(g: GameState, p: PlayerState, n: number): number {
  let drawn = 0;
  while (drawn < n) {
    const card = p.zones.library.shift();
    if (!card) break;
    hide(g, p, card);
    p.zones.hand.push(card);
    drawn += 1;
  }
  if (drawn > 0) g.showedHidden = true;
  return drawn;
}

/** Fisher-Yates with the injected RNG. Ends any look and un-reveals library cards. */
export function shuffleLibrary(g: GameState, p: PlayerState): void {
  const lib = p.zones.library;
  p.looking = [];
  p.searching = false;
  p.revealed = p.revealed.filter((id) => p.zones.hand.some((c) => c.iid === id));
  for (let i = lib.length - 1; i > 0; i--) {
    const j = randomInt(g, i + 1);
    [lib[i], lib[j]] = [lib[j]!, lib[i]!];
  }
  // Every screen animates it; which cards went where stays here.
  broadcastCue(g, { t: 'cue', cue: 'shuffle', seat: g.table.players.indexOf(p) });
}

/** A search that is ending is said to end without a shuffle: a shuffle ends it by itself. With no library left there is nothing to shuffle. */
function endSearch(g: GameState, seat: number): void {
  const p = player(g, seat);
  if (p.searching && p.zones.library.length > 0) log(g, `${name(g, seat)} stops searching without shuffling`);
  p.searching = false;
}

/** A search is over once the last card looked at has been moved: the panel closes by itself, and nobody sends closeLook. */
export function endEmptySearches(g: GameState): void {
  g.table.players.forEach((p, seat) => { if (p.searching && p.looking.length === 0) endSearch(g, seat); });
}

export const libraryHandlers = {
  draw(g, seat, m) {
    if (!v.intIn(m.n, 1, LIMITS.maxDraw)) throw new Refused('Draw 1 to 20 cards.');
    draw(g, seat, m.n);
    return true;
  },
  mulligan(g, seat) {
    const p = player(g, seat);
    const hand = p.zones.hand.splice(0);
    for (const card of hand) {
      forget(p, card.iid);
      enterHidden(g, card);
    }
    p.zones.library.push(...hand);
    shuffleLibrary(g, p);
    p.mulligans += 1;
    p.owedBottom = Math.max(0, p.mulligans - (g.chosen.freeMulligans ?? 0));
    log(g, `${name(g, seat)} mulligans (mulligan ${p.mulligans}: draws 7, puts ${p.owedBottom} on the bottom)`);
    drawQuiet(g, p, HAND_SIZE);
    return true;
  },
  shuffle(g, seat) {
    const p = player(g, seat);
    shuffleLibrary(g, p);
    log(g, `${name(g, seat)} shuffles their library`);
    return true;
  },
  look(g, seat, m) {
    const p = player(g, seat);
    const size = p.zones.library.length;
    const n = m.n === 'all' ? size : m.n;
    if (!v.intIn(n, 1, size)) throw new Refused(`Look at 1 to ${size} cards (or 'all').`);
    if (m.n !== 'all') endSearch(g, seat);
    p.looking = p.zones.library.slice(0, n).map((c) => c.iid);
    p.searching = m.n === 'all';
    g.showedHidden = true;
    log(
      g,
      m.n === 'all'
        ? `${name(g, seat)} searches their library (${size} cards)`
        : `${name(g, seat)} looks at the top ${n === 1 ? 'card' : `${n} cards`} of their library`,
    );
    return true;
  },
  closeLook(g, seat) {
    const p = player(g, seat);
    // Nothing to close is no action, so it leaves the undo step (maybe another player's) alone.
    if (p.looking.length === 0) return false;
    endSearch(g, seat);
    p.looking = [];
    // Final: undoing the close would open the look again, a second sight of cards already put away.
    g.showedHidden = true;
    return true;
  },
  mill(g, seat, m) {
    const p = player(g, seat);
    const size = p.zones.library.length;
    if (m.to !== 'graveyard' && m.to !== 'exile') throw new Refused('Mill to graveyard or exile.');
    if (!v.intIn(m.n, 1, size)) throw new Refused(`Mill 1 to ${size} cards.`);
    const milled = p.zones.library.splice(0, m.n);
    for (const card of milled) {
      forget(p, card.iid);
      card.faceDown = false;
    }
    p.zones[m.to].push(...milled);
    g.showedHidden = true;
    log(g, `${name(g, seat)} mills ${nameList(milled)} to ${m.to}`);
    return true;
  },
  reveal(g, seat, m) {
    const p = player(g, seat);
    if (!Array.isArray(m.iids) || m.iids.length === 0 || m.iids.length > LIMITS.maxReveal) {
      throw new Refused('Reveal 1 to 100 cards.');
    }
    const cards = m.iids.map((id) => {
      const found = ownCard(g, seat, id);
      if (found.zone !== 'hand' && found.zone !== 'library') {
        throw new Refused('Only cards in your hand or that you are looking at can be revealed.');
      }
      return found.card;
    });
    for (const c of cards) if (!p.revealed.includes(c.iid)) p.revealed.push(c.iid);
    g.showedHidden = true;
    log(g, `${name(g, seat)} reveals ${nameList(cards)}`);
    return true;
  },
  hideRevealed(g, seat) {
    const p = player(g, seat);
    if (p.revealed.length === 0) return false;
    p.revealed = [];
    // Final for the same reason: undoing it would reveal the cards again.
    g.showedHidden = true;
    return true;
  },
} satisfies Partial<Record<ClientMsg['t'], Handler>>;
