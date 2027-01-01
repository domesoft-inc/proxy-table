import type { CardRef, DeckList, PlayerView, RoomSummary } from '@proxytable/shared';
import { describe, expect, it } from 'vitest';
import { DeckLoadError } from '../data/cardIndex.js';
import { indexCard, lookup, makeView, playerSummary } from '../testing/tableKit.js';
import {
  commanderChoices, deckChoice, deckColors, deckMatches, deckProblem, folderTrouble, ageText, defaultRoomName, heldDeckNotice, loadProgress, missingWords, roomLink, roomRow, roomStateText, seatRows, selectDeck, settleDeck, shareHint, watchingText,
  mayVote, startState, statusMessage, summarizeDeck, type DeckSelection,
} from './lobbyModel.js';

const index = lookup([
  indexCard('Jace', 'Legendary Planeswalker — Jace'),
  indexCard('Captain', 'Legendary Creature — Soldier'),
  indexCard('Odd Land', 'Legendary Land'),
  indexCard('Speaker', 'Artifact', '', 'Speaker can be your commander.'),
  indexCard('Bear', 'Creature — Bear'),
  indexCard('Plains', 'Basic Land — Plains'),
]);

type Line = [string, number, 'main' | 'side' | 'commander' | 'tokens'];
const deck = (lines: Line[], extra: Partial<DeckList> = {}): DeckList => ({
  name: 'My Deck',
  format: 'commander',
  entries: lines.map(([name, count, zone]) => ({ name, count, zone, set: 'S', num: '7' })),
  ...extra,
});
const ref = (name: string): CardRef => ({ name, set: 'S', num: '7' });
const summarize = (lines: Line[], extra?: Partial<DeckList>) => summarizeDeck('d.cod', deck(lines, extra), index);

describe('summarizeDeck', () => {
  it('lists one ref (name, set, number) per copy of the main and commander zones only', () => {
    const s = summarizeDeck('My Deck.cod', deck([['Bear', 2, 'main'], ['Jace', 1, 'commander'], ['Plains', 3, 'main'], ['Spirit', 1, 'tokens'], ['Other', 1, 'side']]), index);
    expect(s.cards).toEqual([ref('Bear'), ref('Bear'), ref('Jace'), ref('Plains'), ref('Plains'), ref('Plains')]);
    expect(Object.keys(s.cards[0]!).sort()).toEqual(['name', 'num', 'set']);
    expect([s.commanderZone, s.name, s.file]).toEqual([[ref('Jace')], 'My Deck', 'My Deck.cod']);
    expect(summarize([['Bear', 1, 'main']]).commanderZone).toEqual([]);
  });

  it('keeps cards this player does not have, and names them', () => {
    const s = summarize([['Mystery', 2, 'main'], ['Bear', 1, 'main']]);
    expect([s.cards.length, s.missing]).toEqual([3, ['Mystery']]);
  });

  it('refuses a deck with nothing to play, or more cards than the server takes', () => {
    expect(() => summarize([])).toThrow(DeckLoadError);
    expect(() => summarize([['Bird', 1, 'tokens'], ['Bear', 1, 'side']])).toThrow(/no cards/i);
    expect(() => summarize([['Plains', 401, 'main']])).toThrow(/400/);
    expect(() => summarize([['Plains', 1_000_000_000, 'main']])).toThrow(/400/);
    expect(summarize([['Plains', 400, 'main']]).cards).toHaveLength(400);
  });
});

describe('commander choices', () => {
  const summary = summarize([['Bear', 1, 'main'], ['Plains', 9, 'main'], ['Speaker', 1, 'main'], ['Odd Land', 1, 'main'], ['Captain', 1, 'main'], ['Jace', 1, 'main']], { bannerCard: 'Bear' });
  const names = (cards: { name: string }[]) => cards.map((c) => c.name);

  it('offers every distinct card: the banner card and legends first, the rest after, less what is chosen', () => {
    const { likely, rest } = commanderChoices(summary, []);
    expect([names(likely), names(rest)]).toEqual([['Bear', 'Captain', 'Jace', 'Speaker'], ['Odd Land', 'Plains']]);
    expect(names(commanderChoices(summary, [ref('Captain')]).likely)).toEqual(['Bear', 'Jace', 'Speaker']);
  });

  it('sends the whole deck plus the chosen commanders: only those in the deck, at most four', () => {
    expect(deckChoice(summary, [ref('Captain')])).toEqual({ cards: summary.cards, commanders: [ref('Captain')] });
    expect(deckChoice(summary, []).commanders).toEqual([]);
    const many = ['Nope', 'Captain', 'Jace', 'Bear', 'Speaker', 'Odd Land'].map(ref);
    expect(names(deckChoice(summary, many).commanders)).toEqual(['Captain', 'Jace', 'Bear', 'Speaker']);
  });
});

describe('a row of the room list', () => {
  const room = (extra: Partial<RoomSummary> = {}): RoomSummary => ({
    id: 'QWER',
    name: "Ann's room",
    mode: 'manual',
    host: 'Ann',
    seats: [
      { name: 'Ann', connected: true },
      { name: 'Bob', connected: true },
    ],
    spectators: 0,
    started: false,
    createdAt: 0,
    ...extra,
  });
  const cy = { name: 'Cy', hasSeatKey: false };
  const four = ['Ann', 'Bob', 'Cat', 'Dan'].map((name) => ({ name, connected: true }));

  it('says the kind of game, the host, the players of four, who is watching, the state and the age', () => {
    expect(roomRow(room(), cy, 5 * 60_000)).toMatchObject({
      id: 'QWER',
      name: "Ann's room",
      kind: 'Free table',
      host: 'Ann',
      players: '2 of 4 players',
      watching: 'Nobody watching',
      state: 'Waiting to start',
      age: '5 minutes ago',
    });
    expect(roomRow(room({ mode: 'rules', spectators: 3, started: true, turn: 7 }), cy, 0)).toMatchObject({
      kind: 'Rules table',
      watching: '3 watching',
      state: 'In progress, turn 7',
      started: true,
    });
    expect(roomRow(room({ seats: [{ name: 'Ann', connected: true }, { name: 'Bob', connected: false }] }), cy, 0).seats).toEqual([
      { name: 'Ann', away: false, you: false },
      { name: 'Bob', away: true, you: false },
    ]);
  });

  it('offers Join while a seat is free and the game has not started', () => {
    expect(roomRow(room(), cy, 0)).toMatchObject({ seat: 'join', seatWhy: '' });
    // Full or started: no seat to take, and the row says why. Watching is always there.
    expect(roomRow(room({ seats: four }), cy, 0)).toMatchObject({ seat: null, seatWhy: 'Every seat is taken. You can watch it.' });
    expect(roomRow(room({ started: true, turn: 2 }), cy, 0)).toMatchObject({ seat: null, seatWhy: 'This game has started. You can watch it.' });
  });

  it('keeps Join from being pressed without a name, or under a name someone at the table has', () => {
    expect(roomRow(room(), { name: '  ', hasSeatKey: false }, 0)).toMatchObject({ seat: 'join', seatWhy: 'Enter your name first.' });
    expect(roomRow(room(), { name: ' bob ', hasSeatKey: false }, 0)).toMatchObject({ seat: 'join', seatWhy: 'Someone called bob is already in this room. Use a different name.' });
  });

  it('offers Rejoin only to the player whose seat it is: by the seat key this tab holds', () => {
    const playing = room({ started: true, turn: 3 });
    expect(roomRow(playing, { name: 'Bob', hasSeatKey: true }, 0)).toMatchObject({ seat: 'rejoin', seatWhy: '' });
    expect(roomRow(playing, { name: '', hasSeatKey: true }, 0)).toMatchObject({ seat: 'rejoin', seatWhy: '' }); // the key is enough
    expect(roomRow(playing, { name: 'Bob', hasSeatKey: false }, 0).seat).toBeNull(); // Bob is connected: that seat is somebody's
    // In a waiting room too, full or not: the key gets the same seat back.
    expect(roomRow(room({ seats: four }), { name: 'Dan', hasSeatKey: true }, 0).seat).toBe('rejoin');
  });

  it('or by their name on a seat nobody is connected to (a closed tab took the key with it)', () => {
    const away = room({ started: true, seats: [{ name: 'Ann', connected: true }, { name: 'Bob', connected: false }] });
    const row = roomRow(away, { name: ' BOB', hasSeatKey: false }, 0);
    expect(row).toMatchObject({ seat: 'rejoin', seatWhy: '' });
    expect(row.seats[1]).toEqual({ name: 'Bob', away: true, you: true });
    expect(roomRow(away, cy, 0).seat).toBeNull();
  });

  it('puts ages and counts in plain words', () => {
    expect([0, 59_999, 60_000, 61 * 60_000, 3 * 3_600_000, 50 * 3_600_000, -5000].map(ageText)).toEqual([
      'just now', 'just now', '1 minute ago', '1 hour ago', '3 hours ago', '2 days ago', 'just now',
    ]);
    expect([0, 1, 8].map(watchingText)).toEqual(['Nobody watching', '1 watching', '8 watching']);
    expect([roomStateText({ started: false }), roomStateText({ started: true }), roomStateText({ started: true, turn: 1 })]).toEqual([
      'Waiting to start', 'In progress', 'In progress, turn 1',
    ]);
    expect([defaultRoomName('Ann'), defaultRoomName('  ')]).toEqual(["Ann's room", 'Your room']);
  });
});

describe('the waiting room', () => {
  /** Seats given as [name, hasDeck, connected = true]; the viewer sits at `seat`. */
  const room = (seats: [string, boolean, boolean?][], seat = 0): PlayerView =>
    makeView({ seat, started: false, players: seats.map(([name, hasDeck, connected = true], i) => playerSummary(i, {}, { name, hasDeck, connected })) });
  const offline = ' is disconnected and will be dealt in if the game starts now.';

  it('lists who is seated, who is you, who is here and who has a deck', () => {
    expect(seatRows(room([['Ann', true], ['Bob', false, false]], 1))).toEqual([
      { seat: 0, name: 'Ann', you: false, note: 'Deck ready', ready: true, offline: false, host: true, commanders: [], commanderRefs: [] },
      { seat: 1, name: 'Bob', you: true, note: 'Choosing a deck · disconnected', ready: false, offline: true, host: false, commanders: [], commanderRefs: [] },
    ]);
  });

  it('names the commanders a seat has chosen (public information)', () => {
    const view = makeView({ started: false, players: [playerSummary(0, {}, { name: 'Ann', commanders: [ref('Jace'), ref('Captain')] })] });
    expect(seatRows(view)[0]!.commanders).toEqual(['Jace', 'Captain']);
  });

  it.each([
    ['can start once everyone seated has a deck', [['Ann', true], ['Bob', true]], true, 'Everyone is ready.'],
    ['names who it is waiting for', [['Ann', true], ['Bob', false], ['Cat', false]], false, 'Waiting for a deck from Bob, Cat.'],
    ['names a disconnected seat as dealt in', [['Ann', true], ['Bob', true, false]], true, `Bob${offline}`],
    ['names several disconnected seats', [['Ann', true], ['Bob', true, false], ['Cat', true, false]], true, `Bob, Cat are${offline.slice(3)}`],
    ['says a disconnected seat without a deck frees up', [['Ann', true], ['Bob', false, false]], false, 'Waiting for a deck from Bob. Bob is disconnected; the seat frees up shortly if they do not return.'],
    ['says both when a deck and a connection are missing', [['Ann', false], ['Bob', true, false]], false, `Waiting for a deck from Ann. Bob${offline}`],
  ] as [string, [string, boolean, boolean?][], boolean, string][])('start state: %s', (_, seats, canStart, text) => {
    expect(startState(room(seats))).toEqual({ canStart, text });
  });

  it('does not offer to start a rules game alone, which the server would refuse', () => {
    const view = room([['Ann', true]]);
    const solo = startState({ ...view, settings: { ...view.settings, mode: 'rules' } });
    expect(solo).toEqual({ canStart: false, text: 'A rules game needs a second player. Add a computer player, or wait for someone to join.' });
  });

  it('takes no new vote to start from a player alone at a rules table, but lets one be withdrawn', () => {
    const alone = room([['Ann', true]]);
    const rules = { ...alone, settings: { ...alone.settings, mode: 'rules' as const } };
    expect([mayVote(rules, false), mayVote(rules, true), mayVote(alone, false)]).toEqual([false, true, true]);
  });

  it('allows a solo test but says nobody can join afterwards', () => {
    const solo = startState(room([['Ann', true]]));
    expect(solo.canStart).toBe(true);
    expect(solo.text).toMatch(/only one here/i);
  });

  it('says so when the seat has a deck the picker cannot show', () => {
    const held = room([['Ann', true]]);
    expect(heldDeckNotice(held, null)).toMatch(/^Your seat still has the deck you chose earlier, which could not be read again here\./);
    expect(heldDeckNotice(held, {} as DeckSelection)).toBeNull();
    expect(heldDeckNotice(room([['Ann', false]]), null)).toBeNull();
  });
});

describe('the share hint', () => {
  it('says friends will see the room in the list, at the address the player used; there is no code to pass on', () => {
    expect(shareHint({ origin: 'http://192.168.1.66:8787', hostname: '192.168.1.66' })).toBe('Friends will see this room in the list when they open http://192.168.1.66:8787.');
  });

  it.each(['localhost', '127.0.0.1', '[::1]'])('warns that %s only works on this computer', (hostname) => {
    const hint = shareHint({ origin: `http://${hostname}:8787`, hostname });
    expect(hint).toContain('On your network');
    expect(hint).toContain('in the list');
    expect(hint).not.toContain(`http://${hostname}`);
  });

  it('makes a link that opens the game at the room', () => {
    expect(roomLink({ origin: 'http://192.168.1.66:8787' }, 'QWER')).toBe('http://192.168.1.66:8787/?room=QWER');
    // The desktop app's own address means nothing to anyone else: no link, and no talk of localhost.
    expect(roomLink({ origin: 'http://tauri.localhost', app: true }, 'QWER')).toBeNull();
    expect(shareHint({ origin: 'http://tauri.localhost', hostname: 'tauri.localhost', app: true })).toBe('Friends will see this room in the list when they open Proxy Table.');
  });
});

describe('connection status text', () => {
  it.each([
    [{ state: 'joined' }, null],
    [{ state: 'closed' }, null],
    [{ state: 'connecting' }, 'Connecting to the server…'],
    [{ state: 'waiting', delayMs: 4000, code: 1006 }, 'No connection to the server. Trying again in 4 s.'],
    [{ state: 'waiting', delayMs: 5000, code: 1008 }, 'The server closed the connection (too much traffic). Trying again in 5 s.'],
    [{ state: 'waiting', delayMs: 500, code: 1001 }, 'The server is shutting down. Trying again in 1 s.'],
    [{ state: 'taken-over' }, 'This seat was opened in another tab or window, so this one has stopped. Nothing is lost.'],
    [{ state: 'refused', text: 'The room is full.' }, 'The room is full.'],
  ] as const)('%j', (status, message) => {
    expect(statusMessage(status)).toBe(message);
  });
});

describe('selectDeck', () => {
  const source = { ...index, loadDeck: async () => deck([['Bear', 1, 'main'], ['Captain', 1, 'main'], ['Jace', 1, 'commander']]) };

  it('starts with the commanders of the Commander zone, and keeps those the player had chosen, including none', async () => {
    const first = await selectDeck(source, 'My Deck.cod');
    expect([first.file, first.commanders]).toEqual(['My Deck.cod', [ref('Jace')]]);
    expect((await selectDeck(source, 'd.cod', [ref('Captain')])).commanders).toEqual([ref('Captain')]);
    expect((await selectDeck(source, 'd.cod', [])).commanders).toEqual([]);
  });

  it('drops a remembered commander the deck no longer has', async () => {
    expect((await selectDeck(source, 'd.cod', [ref('Gone')])).commanders).toEqual([]);
  });
});

describe('the deck in force on a picker', () => {
  const alpha = { file: 'a.cod', summary: { name: 'Alpha' }, commanders: [] } as unknown as DeckSelection;
  const beta = { file: 'b.cod', summary: { name: 'Beta' }, commanders: [] } as unknown as DeckSelection;

  it('becomes the one just read', () => {
    expect(settleDeck(null, alpha)).toEqual({ selection: alpha, problem: null, changed: true });
    expect(settleDeck(alpha, beta)).toEqual({ selection: beta, problem: null, changed: true });
  });

  it('stays, with the reason shown, when the new one cannot be used or the choice is cleared', () => {
    expect(settleDeck(alpha, new Error('The deck "Beta" has no cards to play.'))).toEqual({
      selection: alpha,
      problem: 'The deck "Beta" has no cards to play. Still using "Alpha".',
      changed: false,
    });
    expect(settleDeck(alpha, null)).toEqual({ selection: alpha, problem: 'A deck is needed. Still using "Alpha".', changed: false });
  });

  it('is nothing when there was nothing to fall back on', () => {
    expect(settleDeck(null, new Error('Broken.'))).toEqual({ selection: null, problem: 'Broken.', changed: false });
    expect(settleDeck(null, null)).toEqual({ selection: null, problem: null, changed: false });
  });
});

describe('deckProblem', () => {
  it('keeps the words of a deck that cannot be played', () => {
    expect(deckProblem(new DeckLoadError('The deck "X" has no cards.'))).toBe('The deck "X" has no cards.');
  });

  it('turns anything else into plain words, with no raw error in them', () => {
    const plain = 'That deck file cannot be read any more. Choose your Cockatrice folder again (reload this page, then choose the folder), then pick the deck.';
    for (const error of [new DOMException('x', 'NotReadableError'), new DOMException('y', 'NotFoundError'), new TypeError('boom'), 'odd']) {
      expect(deckProblem(error)).toBe(plain);
    }
  });
});

describe('the deck list helpers', () => {
  const colored = lookup([
    indexCard('Captain', 'Legendary Creature — Soldier', '{W}{U}', '', { colorIdentity: ['W', 'U'] }),
    indexCard('Bear', 'Creature — Bear', '{1}{G}', '', { colorIdentity: ['G'] }),
    indexCard('Wisp', 'Creature — Spirit', '{B}', 'Pay {R}: nothing happens.'),
  ]);
  const summary = summarizeDeck('d.cod', deck([['Captain', 1, 'commander'], ['Bear', 1, 'main'], ['Wisp', 1, 'main'], ['Mystery', 1, 'main']]), colored);

  it("takes a deck's colours from its commanders, else from every card, in WUBRG order", () => {
    expect(deckColors(summary, [ref('Captain')], colored)).toEqual(['W', 'U']);
    expect(deckColors(summary, [], colored)).toEqual(['W', 'U', 'B', 'R', 'G']);
    expect(deckColors(summary, [ref('Mystery')], colored)).toEqual([]);
  });

  it('says which cards are missing in plain words, naming a few', () => {
    expect(missingWords([])).toBeNull();
    expect(missingWords(['Odd'])).toBe('1 card is not in your card database: Odd. It is still played, shown as plain text.');
    expect(missingWords(['A', 'B', 'C'], 2)).toBe('3 cards are not in your card database: A, B, …. They are still played, shown as plain text.');
  });

  it('matches a search on every word, in the deck name or a commander, ignoring case', () => {
    expect(deckMatches('', 'Anything')).toBe(true);
    expect(deckMatches('rowan sol', 'Rowan Soldiers')).toBe(true);
    expect(deckMatches('ilsa', 'Rowan Soldiers', ['Captain Ilsa Vane'])).toBe(true);
    expect(deckMatches('rowan roots', 'Rowan Soldiers', ['Captain Ilsa Vane'])).toBe(false);
  });
});

describe('the folder screen helpers', () => {
  it('turns the loader\'s lines into steps, with a percentage while a file is parsed', () => {
    expect(loadProgress('Looking through the Cockatrice folder...')).toEqual({ step: 0, percent: null });
    expect(loadProgress('Parsing cards.xml...')).toEqual({ step: 1, percent: null });
    expect(loadProgress('Parsing customsets/Invented.xml 40%')).toEqual({ step: 1, percent: 40 });
    expect(loadProgress('Using saved cards.xml (12 cards)')).toEqual({ step: 1, percent: null });
    expect(loadProgress('Building the card index...')).toEqual({ step: 2, percent: null });
    expect(loadProgress('Indexed 12 cards (3 custom).')).toEqual({ step: 3, percent: 100 });
    expect(loadProgress('Warning: something')).toBeNull();
  });

  it('gives each kind of failure a heading and what to do next', () => {
    expect(folderTrouble('"Downloads" does not look like a Cockatrice data folder. Pick the folder…').title).toBe('That is not the Cockatrice folder');
    expect(folderTrouble('No cards found in the Cockatrice folder "x".').next).toMatch(/download its card database/);
    expect(folderTrouble('This browser cannot open folders. Use Chrome or Edge.').next).toMatch(/Choose folder another way/);
    expect(folderTrouble('The browser handed over no files. Is the folder empty?').title).toBe('The folder came through empty');
    expect(folderTrouble('Something odd').title).toBe('Your cards could not be loaded');
  });
});
