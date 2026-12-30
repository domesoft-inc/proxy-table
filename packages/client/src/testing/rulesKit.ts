// Test support for rules rooms: a room run in the page (demo/localRulesRoom.ts) with real room
// clients and controllers for each seat, decks of the invented demo cards, and the table drawn on
// the fake DOM. Not imported by app code.
import { DEFAULT_SETTINGS, type PlayerView } from '@proxytable/shared';
import type { Action, ObjectView, Prompt, SeatView } from '@proxytable/rules';
import type { RulesIn } from '../net/rulesTypes.js';
import type { RulesRoomState } from '../net/roomClient.js';
import type { Ui } from '../ui/uiTypes.js';
import { demoIndex } from '../demo/demoCards.js';
import { FIXTURE_DECKS } from '../demo/fixtures.js';
import { LocalRulesRoom, seededRng } from '../demo/localRulesRoom.js';
import { defaultMove, fixtureDeck } from '../demo/rulesDemo.js';
import { deckCardData } from '../net/rulesCards.js';
import type { ClientOut } from '../net/rulesTypes.js';
import { createRoomClient, type RoomClient } from '../net/roomClient.js';
import { cardRefForEntry } from '../data/cardIndex.js';
import { summarizeDeck, deckChoice } from '../ui/lobbyModel.js';
import { Overrides } from '../ui/overrides.js';
import { adaptView, deckRefs } from '../ui/rules/adapter.js';
import { RulesController } from '../ui/rules/controller.js';
import { loadTokenReader } from '../ui/rules/tokenText.js';
import { disposeTable, renderTable } from '../ui/table.js';
import { asElement, FakeElement } from './fakeDom.js';
import { makeView, playerSummary } from './tableKit.js';

/** Keeps a copy of what a connection sends. */
export function recordSends(conn: { send(m: ClientOut): boolean }): ClientOut[] {
  const sent: ClientOut[] = [];
  const send = conn.send.bind(conn);
  conn.send = (m) => (sent.push(m), send(m));
  return sent;
}

export { fixtureDeck };

export const NAMES = ['Ann', 'Bob', 'Cat', 'Dan'];
const DECK_FILES = Object.keys(FIXTURE_DECKS);

/** Lets queued microtasks (the room's first messages, follow-up passes) run. */
export const flush = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

export interface Seat {
  seat: number;
  client: RoomClient;
  rules: RulesController;
  conn: ReturnType<LocalRulesRoom['connect']>;
  /** Every message this seat's client sent, oldest first. */
  sent: ClientOut[];
}

/** n seated players in a rules room, each with a fixture deck sent (card data first). */
export async function rulesWorld(n = 2, seed = 7) {
  // As in the app by the time anyone makes a token.
  await loadTokenReader();
  const index = demoIndex();
  const room = new LocalRulesRoom({ rng: seededRng(seed) });
  const seats: Seat[] = [];
  for (let i = 0; i < n; i++) {
    const conn = room.connect(NAMES[i]!);
    const sent = recordSends(conn);
    const client = createRoomClient(conn, fixtureDeck(i), undefined, { cardData: (d) => deckCardData(d, index).cards });
    const rules = new RulesController(client, { card: (name) => index.byName.get(name) });
    seats.push({ seat: i, client, rules, conn, sent });
    await flush();
  }
  await flush();
  const start = async (): Promise<void> => {
    seats[0]!.client.send({ t: 'start' });
    await flush();
  };
  const view = (seat: number): SeatView => seats[seat]!.client.rules.view!;
  /** The seat the game waits on first. */
  const waited = (): number => view(0).waiting[0]!.seat;
  /** Plays every seat's default move until cond holds for seat 0's view. */
  const playUntil = async (cond: (v: SeatView) => boolean, max = 400): Promise<void> => {
    for (let i = 0; i < max; i++) {
      if (cond(view(0))) return;
      const s = waited();
      const move = defaultMove(view(s));
      if (!move) throw new Error('seat ' + s + ' has nothing to do');
      seats[s]!.rules.act(move);
      await flush();
    }
    throw new Error('not reached in ' + max + ' moves');
  };
  return { room, seats, index, start, view, waited, playUntil, defaultMove };
}

/** The table of one seat drawn on the fake DOM, redrawn whenever its room client changes. */
export function mountRulesTable(world: Awaited<ReturnType<typeof rulesWorld>>, seat: number) {
  const s = world.seats[seat]!;
  const root = new FakeElement('div');
  const draw = (): void => {
    const room = s.client.view as PlayerView;
    const sv = s.client.rules.view;
    if (!room || !sv) return;
    const shown = adaptView(room, sv, { refs: deckRefs(sv.viewer, fixtureDeck(seat).cards), tax: s.rules.tax, commanderSeats: s.rules.commanderSeats });
    renderTable(shown, { index: world.index, overrides: new Overrides(null), root: asElement(root), images: async () => null, send: (m) => void s.client.send(m), rules: s.rules });
  };
  const off = s.client.onChange(draw);
  draw();
  return {
    root,
    draw,
    close(): void {
      off();
      disposeTable(asElement(root));
    },
  };
}

// ---- Hand-made views, for unit tests ---------------------------------------------------------------

type RulesPlayer = SeatView['players'][number];

export function rulesPlayer(seat: number, extra: Partial<RulesPlayer> = {}): RulesPlayer {
  return {
    seat,
    life: 40,
    poison: 0,
    counters: {},
    status: 'playing',
    lossReason: null,
    handCount: 0,
    libraryCount: 90,
    pool: [],
    landsPlayed: 0,
    landDrops: 1,
    commanderDamage: {},
    mulligans: 0,
    kept: true,
    stops: null,
    ...extra,
  } as RulesPlayer;
}

/** What the engine reads on a permanent; extra overrides. */
export function objRules(name: string, extra: Partial<NonNullable<ObjectView['rules']>> = {}): NonNullable<ObjectView['rules']> {
  return {
    name,
    types: ['creature'],
    subtypes: [],
    supertypes: [],
    colors: [],
    pt: [2, 2],
    basePt: [2, 2],
    loyalty: null,
    damage: 0,
    sick: false,
    commander: false,
    token: false,
    attacking: null,
    blocking: [],
    attachedTo: null,
    keywords: [],
    conf: 'understood',
    abilities: [],
    partial: false,
    ...extra,
  } as NonNullable<ObjectView['rules']>;
}

/** An object on the battlefield (or wherever extra says), with its name. */
export function obj(id: string, name: string | null, extra: Partial<ObjectView> = {}): ObjectView {
  const owner = extra.owner ?? 0;
  return {
    id,
    kind: 'card',
    zone: 'battlefield',
    owner,
    controller: owner,
    def: name === null ? null : { key: owner + '/' + name.toLowerCase(), name, face: 'front' },
    card: null,
    tapped: false,
    faceDown: false,
    counters: {},
    rules: null,
    ...extra,
  } as ObjectView;
}

export function seatView(extra: Partial<SeatView> = {}): SeatView {
  return {
    v: 5,
    viewer: 0,
    stage: 'playing',
    result: null,
    turn: { number: 3, active: 0, step: 'main1', priority: 0 },
    players: [rulesPlayer(0), rulesPlayer(1)],
    battlefield: [],
    exile: [],
    command: [],
    graveyards: [[], []],
    stack: [],
    hand: [],
    revealed: [],
    combat: null,
    myPrompt: null,
    waiting: [{ seat: 0, what: 'has priority' }],
    myActions: [{ action: { t: 'pass' }, obj: null, label: 'Pass' }],
    readings: [],
    ...extra,
  } as SeatView;
}

/** A prompt for seat 0. */
export function prompt(body: Prompt['body'], dflt: Prompt['default'], extra: Partial<Prompt> = {}): Prompt {
  return { id: 'p1', seat: 0, for: null, title: 'choosing', body, default: dflt, private: false, ...extra };
}

/** The room's own view of a started rules game, with these player names. */
export function roomOf(...names: string[]): PlayerView {
  return makeView({ players: names.map((name, seat) => playerSummary(seat, {}, { name })), settings: { ...DEFAULT_SETTINGS, mode: 'rules' } });
}

/** A room client stand-in for a RulesController: the view it holds, what it sent, and a way to receive. */
export function fakeRulesLink(view: SeatView | null, options: { spectator?: boolean; room?: PlayerView | null } = {}) {
  const sent: ClientOut[] = [];
  const listeners = new Set<(m: RulesIn) => void>();
  const rules: RulesRoomState = { summary: null, report: null, view, overridesResult: null };
  const link = {
    rules,
    view: options.room === undefined ? roomOf('Ann', 'Bob') : options.room,
    spectator: options.spectator ?? false,
    send(m: ClientOut): boolean {
      sent.push(m);
      return true;
    },
    onRules(cb: (m: RulesIn) => void) {
      listeners.add(cb);
      return () => void listeners.delete(cb);
    },
  };
  /** A message from the server, as the room client passes it on (a view or a refusal's view replaces the held one). */
  const receive = (m: RulesIn): void => {
    if (m.t === 'rulesView') Object.assign(rules, { view: m.view, prints: m.prints });
    if (m.t === 'rulesRefused' && m.view) rules.view = m.view;
    for (const cb of [...listeners]) cb(m);
  };
  return { link, sent, receive, rules };
}

/** A controller over a fake link. */
export function fakeRules(view: SeatView | null, options: { spectator?: boolean; room?: PlayerView | null } = {}) {
  const f = fakeRulesLink(view, options);
  let now = 1000;
  const controller = new RulesController(f.link, {}, () => now);
  return { ...f, controller, advance: (ms: number) => void (now += ms) };
}

/**
 * The real table drawn on the fake DOM from a hand-made view, over a fake link: what it sends is in
 * `sent`, `receive` plays the server, `draw` draws again (the app does on every message).
 */
export function mountRulesView(view: SeatView, options: { spectator?: boolean; room?: PlayerView } = {}) {
  const room = options.room ?? roomOf('Ann', 'Bob');
  const f = fakeRules(view, { ...options, room });
  const root = new FakeElement('div');
  // One card database for the whole game, as the app has: a different one rebuilds the table.
  const index = demoIndex();
  const draw = (): void => {
    renderTable(adaptView(room, f.controller.view!), { index, overrides: new Overrides(null), root: asElement(root), images: async () => null, send: () => {}, rules: f.controller, ...(options.spectator ? { spectating: true } : {}) });
  };
  draw();
  const body = (): FakeElement => document.body as unknown as FakeElement;
  return {
    ...f,
    root,
    draw,
    /** A message from the server, then the redraw that follows it. */
    arrive(m: RulesIn): void {
      f.receive(m);
      draw();
    },
    card: (id: string): FakeElement => root.find('card ' + id, (el) => el.dataset.iid === id && el.classList.contains('card')),
    /** The dock: the rules bar at the bottom of the rail. */
    dock: (): FakeElement => root.find('the dock', (el) => el.classList.contains('rules-bar')),
    primary: (): FakeElement => root.find('the big button', (el) => el.classList.contains('r-primary')),
    /** An opponent's area. */
    seat: (seat: number): FakeElement => root.find('seat ' + seat, (el) => el.classList.contains('opp') && el.dataset.seat === String(seat)),
    menuItem: (label: string): FakeElement => body().find('menu item ' + label, (el) => el.classList.contains('menu-item') && el.textContent === label),
    close: (): void => disposeTable(asElement(root)),
  };
}

/** The parts of Ui the rules panels use. */
export function rulesUi(rules: RulesController, extra: Partial<Ui> = {}): Ui {
  return {
    rules,
    index: demoIndex(),
    rerender() {},
    send() {},
    showDetails() {},
    ...extra,
  } as unknown as Ui;
}
