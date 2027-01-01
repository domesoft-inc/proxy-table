// Builders and mounting helpers for the client UI tests: views with N players, cards, the demo table
// on the fake DOM, and the document-level events the table listens to.
import type { Card, CardRef, DeckList, GameSettings, CardView, ClientMsg, PlayerSummary, PlayerView } from '@proxytable/shared';
import { DEFAULT_SETTINGS } from '@proxytable/shared';
import { afterEach, beforeEach, vi } from 'vitest';
import type { CardIndex, IndexCard } from '../data/cardIndex.js';
import { demoIndex } from '../demo/demoCards.js';
import { createDemoGame, DEMO_SEAT } from '../demo/demoGame.js';
import { Overrides } from '../ui/overrides.js';
import { disposeTable, renderTable } from '../ui/table.js';
import { asElement, FakeElement, fakeGlobals } from './fakeDom.js';

// ---- the fake page ---------------------------------------------------------------------------

type Handler = (e: Record<string, unknown>) => void;
let documentHandlers = new Map<string, Set<Handler>>();

/** Fires an event at the document-level listeners, as the browser does for events outside the table. */
export const fireOnDocument = (type: string, event: Record<string, unknown> = {}): void => {
  for (const h of [...(documentHandlers.get(type) ?? [])]) h({ preventDefault: () => {}, ...event });
};
export const documentListeners = (type: string): number => documentHandlers.get(type)?.size ?? 0;

/** Installs the fake DOM globals for each test (and, with `timers`, fake timers); undone after each. */
export function useFakeDom(timers?: true | Parameters<typeof vi.useFakeTimers>[0]): void {
  beforeEach(() => {
    documentHandlers = new Map();
    if (timers) vi.useFakeTimers(timers === true ? undefined : timers);
    const globals = fakeGlobals();
    for (const [name, value] of Object.entries(globals)) vi.stubGlobal(name, value);
    vi.stubGlobal('document', {
      ...globals.document,
      addEventListener: (type: string, h: Handler) => void documentHandlers.set(type, (documentHandlers.get(type) ?? new Set()).add(h)),
      removeEventListener: (type: string, h: Handler) => void documentHandlers.get(type)?.delete(h),
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
}

/**
 * A screen of this scale, for `devicePixelRatio` and `(resolution: <n>dppx)` queries. As in a browser,
 * a query hears of a change only when it starts or stops matching.
 */
export function fakeScreen(scale: number) {
  const heard = new Set<{ at: number; fn: () => void }>();
  let now = scale;
  vi.stubGlobal('devicePixelRatio', scale);
  vi.stubGlobal('matchMedia', (query: string) => {
    const at = Number(/^\(resolution: ([\d.]+)dppx\)$/.exec(query)?.[1]);
    const mine = new Map<() => void, { at: number; fn: () => void }>();
    return {
      get matches() {
        return at === now;
      },
      addEventListener: (_type: string, fn: () => void) => {
        const entry = mine.get(fn) ?? { at, fn };
        mine.set(fn, entry);
        heard.add(entry);
      },
      removeEventListener: (_type: string, fn: () => void) => {
        const entry = mine.get(fn);
        if (entry) heard.delete(entry);
        mine.delete(fn);
      },
    };
  });
  return {
    /** The window is moved to a screen of another scale; no `resize` comes with it. */
    moveTo(next: number): void {
      const before = now;
      now = next;
      vi.stubGlobal('devicePixelRatio', next);
      for (const { at, fn } of [...heard]) if ((at === before) !== (at === next)) fn();
    },
    get listeners(): number {
      return heard.size;
    },
  };
}

/** The first element below `root` whose class is exactly `cls`. */
export const byClass = (root: FakeElement, cls: string): FakeElement => root.find(`.${cls}`, (el) => el.className === cls);

// ---- cards and views -------------------------------------------------------------------------

let nextIid = 1;
export function cardView(name: string, opts: Partial<CardView> = {}): CardView {
  return { iid: `c${nextIid++}`, ref: { name, set: 'TST', num: '1' }, owner: 0, tapped: false, faceDown: false, counters: {}, token: false, commander: false, ...opts };
}

/** An index entry; the main type is read from the type line unless given. */
export function indexCard(name: string, typeLine: string, manaCost = '', text = '', extra: Partial<Card> = {}): IndexCard {
  const isLand = /\bland\b/i.test(typeLine) && !/creature|artifact/i.test(typeLine);
  return {
    name, text, typeLine, manaCost,
    mainType: isLand ? 'Land' : (typeLine.split('—')[0] ?? '').trim().split(' ').pop() ?? '',
    cmc: 0, colors: [], colorIdentity: [], layout: 'normal', side: 'front', isToken: false, related: [],
    printings: [{ set: 'TST', num: '1' }], isCustom: false,
    ...extra,
  };
}

export function lookup(cards: IndexCard[]) {
  const byName = new Map(cards.map((c) => [c.name, c]));
  return { byName, findCard: (ref: CardRef) => byName.get(ref.name) };
}

export function playerSummary(seat: number, zones: Partial<PlayerSummary['zones']> = {}, extra: Partial<PlayerSummary> = {}): PlayerSummary {
  return {
    seat, name: `P${seat}`, connected: true, life: 40, counters: {}, handCount: 7, libraryCount: 50,
    zones: { battlefield: [], graveyard: [], exile: [], command: [], ...zones },
    hasDeck: true, mulligans: 0, owedBottom: 0,
    ...extra,
  };
}

/** A started game as seat 0 sees it; `players` is a count or the summaries themselves. */
export function makeView(extra: Partial<Omit<PlayerView, 'players'>> & { players?: number | PlayerSummary[] } = {}): PlayerView {
  const { players = 2, ...rest } = extra;
  return {
    seat: 0, started: true, turn: { activeSeat: 0, phase: 'Main1', number: 1 },
    players: typeof players === 'number' ? Array.from({ length: players }, (_, seat) => playerSummary(seat)) : players,
    hand: [], looking: [], revealed: [], log: [], settings: DEFAULT_SETTINGS,
    ...rest,
  };
}

// ---- the demo table --------------------------------------------------------------------------

/** The real table drawn from the demo game on the fake DOM; `happen` applies a move and redraws. */
export function mountTable({ draw: drawNow = true }: { draw?: boolean } = {}) {
  const game = createDemoGame();
  const root = new FakeElement('div');
  const sent: ClientMsg[] = [];
  const index = demoIndex();
  const draw = (view: PlayerView = game.viewFor(DEMO_SEAT)): void =>
    renderTable(view, { index, overrides: new Overrides(null), root: asElement(root), images: async () => null, send: (m) => sent.push(m) });
  if (drawNow) draw();
  return {
    game, root, sent, draw,
    happen(seat: number, msg: ClientMsg): void {
      game.applyMessage(seat, msg);
      draw();
    },
    /** Whatever the last click sent comes back as a move by the viewer. */
    echo(): void {
      this.happen(DEMO_SEAT, sent.at(-1)!);
    },
    hand: () => game.viewFor(DEMO_SEAT).hand,
    me: () => game.viewFor(DEMO_SEAT).players[DEMO_SEAT]!,
    last: () => sent.at(-1),
    panel: (cls: string) => byClass(root, cls),
    escape: (): void => fireOnDocument('keydown', { key: 'Escape', defaultPrevented: false, target: root }),
    close: () => disposeTable(asElement(root)),
  };
}

// ---- decks and the lobby ---------------------------------------------------------------------

/** The waiting room as one seated player (Ann, with or without a deck) sees it. */
export const lobbyView = (settings: GameSettings = DEFAULT_SETTINGS, hasDeck = false): PlayerView =>
  makeView({ started: false, turn: null, settings, players: [playerSummary(0, {}, { name: 'Ann', handCount: 0, libraryCount: 0, hasDeck })] });

export const SOLDIERS: DeckList = { name: 'Soldiers', format: '', entries: [{ name: 'Plains', set: '', num: '', count: 3, zone: 'main' }] };

/** A card index that lists one deck, `Soldiers.cod`, and reads it with `loadDeck`. */
export const deckIndex = (loadDeck: () => Promise<DeckList> = async () => SOLDIERS): CardIndex =>
  ({ byName: new Map(), warnings: [], findCard: () => undefined, listDecks: async () => [{ file: 'Soldiers.cod', name: 'Soldiers' }], loadDeck }) as unknown as CardIndex;

/** Lets the deck list and deck file promises run. */
export const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
