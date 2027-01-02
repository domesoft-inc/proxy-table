// Demo mode's "server": the real game state machine run in the page, so every click behaves as it
// would online. Imported only by demo mode (and its test), which production builds drop.
// `game.ts` is pure (no Node APIs, no networking). Keep it that way while this import exists.
import type { CardRef, CardView, ClientMsg, Zone } from '@proxytable/shared';
import { Game } from '../../../server/src/game.js';
import { MISSING_CARD } from './demoCards.js';

export const DEMO_SEAT = 0;

interface Placement {
  battlefield: string[];
  hand: string[];
  graveyard: string[];
  exile: string[];
  /** Left in the library for drawing, scrying and searching. */
  library: string[];
  commander: string;
}

const PLAYERS: (Placement & { name: string })[] = [
  {
    name: 'Rowan',
    commander: 'Captain Ilsa Vane',
    battlefield: ['Plains', 'Plains', 'Island', 'Island', 'Mountain', 'Confluence Spire', 'Amber Idol', 'Dawn Recruit', 'Beacon Keeper', 'Hollow Moon Stalker'],
    hand: ['Tidecaller Adept', 'Ember Volley', 'Gloom Tithe', 'Twin Paths // Broken Vow', 'Stormcrown Titan', 'Grave Whisperer', MISSING_CARD],
    graveyard: ['Copper Warden', 'Dawn Recruit'],
    exile: ['Gloom Tithe'],
    library: ['Forest', 'Plains', 'Island', 'Swamp', 'Mountain', 'Plains', 'Island', 'Copper Warden', 'Ember Volley', 'Tidecaller Adept', 'Amber Idol'],
  },
  {
    name: 'Birch',
    commander: 'Old Rootmother',
    battlefield: ['Forest', 'Forest', 'Swamp', 'Stormcrown Titan', 'Grave Whisperer', 'Hollow Moon Stalker'],
    hand: ['Gloom Tithe', 'Forest', 'Dawn Recruit', 'Swamp'],
    graveyard: ['Ember Volley', 'Copper Warden'],
    exile: [],
    library: ['Forest', 'Swamp', 'Forest', 'Grave Whisperer', 'Stormcrown Titan'],
  },
  {
    name: 'Vale',
    commander: 'Captain Ilsa Vane',
    battlefield: ['Island', 'Island', 'Plains', 'Tidecaller Adept', 'Copper Warden'],
    hand: ['Island', 'Beacon Keeper', 'Twin Paths // Broken Vow'],
    graveyard: [],
    exile: ['Ember Volley'],
    library: ['Plains', 'Island', 'Dawn Recruit', 'Beacon Keeper'],
  },
];

const ref = (name: string): CardRef => ({ name, set: 'DMO', num: '' });

function deckOf(p: Placement): CardRef[] {
  return [...p.battlefield, ...p.hand, ...p.graveyard, ...p.exile, ...p.library].map(ref);
}

/** Applies a message and fails loudly: a refused setup step would leave a misleading board. */
function act(game: Game, seat: number, msg: ClientMsg): void {
  game.applyMessage(seat, msg);
  const refused = game.takeMessages(seat).find((m) => m.t === 'error');
  if (refused?.t === 'error') throw new Error(`Demo setup: ${msg.t} refused: ${refused.text}`);
}

function named(cards: readonly CardView[], name: string): CardView {
  const found = cards.find((c) => c.ref?.name === name);
  if (!found) throw new Error(`Demo setup: no ${name} there.`);
  return found;
}

/** Puts a seat's cards where its placement says, through the same messages a player would send. */
function arrange(game: Game, seat: number, p: Placement): void {
  for (const card of game.viewFor(seat).hand) act(game, seat, { t: 'move', iid: card.iid, to: 'library' });
  act(game, seat, { t: 'look', n: 'all' });
  const zones: [Zone, string[]][] = [
    ['battlefield', p.battlefield],
    ['hand', p.hand],
    ['graveyard', p.graveyard],
    ['exile', p.exile],
  ];
  for (const [to, cards] of zones) {
    for (const name of cards) act(game, seat, { t: 'move', iid: named(game.viewFor(seat).looking, name).iid, to });
  }
  act(game, seat, { t: 'shuffle' });
}

/** The board a finished setup leaves: taps, counters, tax, a face-down card, a token, a reveal. */
function decorate(game: Game): void {
  const field = (seat: number) => game.viewFor(seat).players[seat]!.zones.battlefield;
  const tap = (seat: number, name: string) => act(game, seat, { t: 'tap', iid: named(field(seat), name).iid, tapped: true });

  tap(DEMO_SEAT, 'Island');
  tap(DEMO_SEAT, 'Confluence Spire');
  act(game, DEMO_SEAT, { t: 'counter', iid: named(field(DEMO_SEAT), 'Dawn Recruit').iid, kind: '+1/+1', delta: 2 });
  const commander = game.viewFor(DEMO_SEAT).players[DEMO_SEAT]!.zones.command[0]!;
  act(game, DEMO_SEAT, { t: 'counter', iid: commander.iid, kind: 'tax', delta: 2 });
  act(game, DEMO_SEAT, { t: 'life', delta: -3 });
  act(game, DEMO_SEAT, { t: 'counter', iid: null, kind: 'energy', delta: 2 });
  act(game, DEMO_SEAT, { t: 'counter', iid: null, kind: 'cmdr:1', delta: 4 });

  tap(1, 'Swamp');
  tap(1, 'Stormcrown Titan');
  act(game, 1, { t: 'faceDown', iid: named(field(1), 'Hollow Moon Stalker').iid, down: true });
  act(game, 1, { t: 'token', ref: ref('Goblin') });
  act(game, 1, { t: 'life', delta: -11 });
  act(game, 1, { t: 'counter', iid: null, kind: 'poison', delta: 3 });
  act(game, 1, { t: 'reveal', iids: [named(game.viewFor(1).hand, 'Gloom Tithe').iid] });
  act(game, 1, { t: 'chat', text: 'good luck, have fun' });

  tap(2, 'Tidecaller Adept');
  act(game, 2, { t: 'life', delta: -5 });
}

/**
 * A three-player game. By default it is mid-turn with a full board; `lobby` stops after the decks
 * are chosen, before "Start game".
 */
export function createDemoGame(options: { lobby?: boolean } = {}): Game {
  // Fixed during setup (seat 0 goes first, same board every time), random afterwards.
  let settingUp = true;
  let keys = 0;
  // Three seats would draw on turn 1; skipping it keeps the planned board.
  const game = new Game({ rng: () => (settingUp ? 0 : Math.random()), newSeatKey: () => `demo-${++keys}`, settings: { skipFirstDraw: true } });
  for (const p of PLAYERS) game.join(p.name);
  for (const [seat, p] of PLAYERS.entries()) act(game, seat, { t: 'deck', cards: deckOf(p), commanders: [ref(p.commander)] });

  if (!options.lobby) {
    act(game, DEMO_SEAT, { t: 'start' });
    for (const [seat, p] of PLAYERS.entries()) arrange(game, seat, p);
    act(game, DEMO_SEAT, { t: 'phase', phase: 'Main1' });
    decorate(game);
    game.disconnect(2);
  }
  settingUp = false;
  return game;
}
