// The lobby: choosing a deck and the settings, and starting the game.
import type { CardRef, ClientMsg } from '@proxytable/shared';
import { LIMITS, seatLimit } from '@proxytable/shared';
import { changeSettings as applySettings } from '../settings.js';
import { parseLooks } from '../looks.js';
import * as v from '../validate.js';
import { newCard } from './cards.js';
import { drawQuiet, HAND_SIZE, shuffleLibrary } from './library.js';
import { log, name } from './seats.js';
import { emptyZones, player, randomInt, Refused, settings, type CardState, type GameState, type Handler } from './state.js';

/** The library a deck starts with: a commander also listed among the cards leaves it. */
export function libraryOf(deck: { cards: CardRef[]; commanders: CardRef[] }): CardRef[] {
  const library = [...deck.cards];
  for (const c of deck.commanders) {
    // Exact printing first, else by name.
    let i = library.findIndex((x) => x.name === c.name && x.set === c.set && x.num === c.num);
    if (i < 0) i = library.findIndex((x) => x.name === c.name);
    if (i < 0) i = library.findIndex((x) => x.name.trim() === c.name.trim());
    if (i >= 0) library.splice(i, 1);
  }
  return library;
}

function setDeck(g: GameState, seat: number, m: Record<string, unknown>): void {
  if (g.table.started) throw new Refused('Decks can only be changed in the lobby.');
  const cards = v.cardRefs(m.cards, LIMITS.maxDeckSize);
  const commanders = v.cardRefs(m.commanders, LIMITS.maxCommanders);
  if (!cards || !commanders) throw new Refused('Malformed deck.');
  // As start() builds it: a commander listed among the cards is one card, not two.
  if (libraryOf({ cards, commanders }).length + commanders.length > LIMITS.maxDeckSize) {
    throw new Refused('A deck holds at most 400 cards.');
  }
  const looks = parseLooks(m.looks, [...cards, ...commanders]);
  // Only art: a list that does not read is left out, not refused.
  const tokens = m.tokens === undefined ? null : v.cardRefs(m.tokens, LIMITS.maxDeckSize);
  player(g, seat).deck = { cards, commanders, ...(looks ? { looks } : {}), ...(tokens?.length ? { tokens } : {}) };
  const cmdr = commanders.length ? `; commander: ${commanders.map((c) => c.name).join(', ')}` : '';
  log(g, `${name(g, seat)} chose a deck (${cards.length} cards${cmdr})`);
}

function changeSettings(g: GameState, seat: number, m: Record<string, unknown>): void {
  if (g.table.started) throw new Refused('Settings can only be changed before the game starts.');
  if (m.maxPlayers !== undefined && seat !== 0) throw new Refused('Only the host (the first seat) can change how many can play.');
  const result = applySettings(g.chosen, m);
  if (!result) throw new Refused('Malformed settings.');
  if (m.maxPlayers !== undefined && seatLimit(result.chosen) < g.seats.length) throw new Refused(`${g.seats.length} players are already seated.`);
  g.chosen = result.chosen;
  for (const p of g.table.players) p.life = g.chosen.startingLife;
  if (result.notes.length > 0) log(g, `${name(g, seat)} changed the settings: ${result.notes.join(', ')}`);
}

/** Every seated player must have sent a deck. */
function start(g: GameState): void {
  if (g.table.started) throw new Refused('The game has already started.');
  const waiting = g.seats.filter((_, i) => !g.table.players[i]?.deck).map((s) => s.name);
  if (waiting.length) throw new Refused(`Waiting for decks from: ${waiting.join(', ')}`);
  g.table.players.forEach((p, seat) => {
    const deck = p.deck!;
    p.zones = emptyZones();
    const dressed = (card: CardState): CardState => {
      const look = deck.looks && Object.hasOwn(deck.looks, card.ref.name) ? deck.looks[card.ref.name] : undefined;
      return look ? { ...card, look } : card;
    };
    p.zones.library = libraryOf(deck).map((ref) => dressed(newCard(g, ref, seat)));
    p.zones.command = deck.commanders.map((ref) => dressed(newCard(g, ref, seat, { commander: true })));
    p.life = settings(g).startingLife;
    p.counters = {};
    p.mulligans = 0;
    p.owedBottom = 0;
    p.looking = [];
    p.revealed = [];
    shuffleLibrary(g, p);
    drawQuiet(g, p, HAND_SIZE);
  });
  const first = randomInt(g, g.table.players.length);
  g.table.started = true;
  g.table.turn = { activeSeat: first, phase: 'Untap', number: 1 };
  g.table.drewThisTurn = false;
  log(g, `The game starts. ${name(g, first)} goes first.`);
}

export const lobbyHandlers = {
  deck(g, seat, m) {
    setDeck(g, seat, m);
    return true;
  },
  start(g) {
    start(g);
    return true;
  },
  settings(g, seat, m) {
    changeSettings(g, seat, m);
    return false;
  },
} satisfies Partial<Record<ClientMsg['t'], Handler>>;
