// The home screen: the room list as it is drawn and kept up to date, the Join / Rejoin / Watch
// buttons of each row, the empty list, the Create room window, and the Deck editor button.
import type { RoomSummary } from '@proxytable/shared';
import { describe, expect, it, vi } from 'vitest';
import { asFake, FakeElement, type FakeText } from '../testing/fakeDom.js';
import { useFakeDom } from '../testing/tableKit.js';
import type { CreateRoomRequest } from './createRoomDialog.js';
import { createRoomList, type RoomListOptions, type RoomListState } from './roomList.js';

useFakeDom({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });

const NOW = 1_000_000;
const room = (id: string, extra: Partial<RoomSummary> = {}): RoomSummary => ({
  id,
  name: `${id} room`,
  mode: 'manual',
  host: 'Ann',
  seats: [{ name: 'Ann', connected: true }],
  spectators: 0,
  started: false,
  createdAt: NOW,
  ...extra,
});
const live = (rooms: RoomSummary[] | null, extra: Partial<RoomListState> = {}): RoomListState => ({ rooms, clockOffsetMs: 0, live: true, trouble: null, ...extra });

function home(options: Partial<RoomListOptions> = {}) {
  vi.setSystemTime(NOW);
  const created: (CreateRoomRequest & { name: string })[] = [];
  const joined: [string, string][] = [];
  const watched: string[] = [];
  const names: string[] = [];
  const screen = createRoomList({
    cardsReady: 1234,
    name: 'Cy',
    hasSeatKey: () => false,
    onName: (name) => names.push(name),
    onCreate: (request) => created.push(request),
    onJoin: (r, name) => joined.push([r.id, name]),
    onWatch: (r) => watched.push(r.id),
    ...options,
  });
  const root = asFake(screen.element);
  const rows = (): FakeElement[] => root.elements().filter((el) => el.tagName === 'li' && el.className.includes('ptl-roomrow'));
  const row = (id: string): FakeElement => root.find(`row ${id}`, (el) => el.tagName === 'li' && el.dataset.room === id);
  const part = (id: string, cls: string): FakeElement => row(id).find(cls, (el) => el.className.split(' ').includes(cls));
  const type = (name: string): void => {
    const input = root.find('name', (el) => el.className === 'name-input');
    input.value = name;
    input.dispatch('input');
  };
  return { screen, root, rows, row, part, type, created, joined, watched, names };
}

/** What a player can read: text under a hidden element is left out. */
const visible = (el: FakeElement): string => (el.hidden ? '' : el.childNodes.map((n) => (n instanceof FakeElement ? visible(n) : (n as FakeText).data)).join(''));
const buttons = (el: FakeElement): string[] => el.elements().filter((b) => b.tagName === 'button' && !b.hidden).map((b) => b.textContent);

describe('the room list', () => {
  it('shows each room: its name, kind, host, players of four by name, watchers, state and age', () => {
    const h = home();
    h.screen.update(
      live([
        room('AAAA', { name: 'Friday pod', seats: [{ name: 'Ann', connected: true }, { name: 'Bob', connected: false }], spectators: 2, createdAt: NOW - 5 * 60_000 }),
        room('BBBB', { name: "Dee's room", mode: 'rules', host: 'Dee', seats: [{ name: 'Dee', connected: true }], started: true, turn: 4 }),
      ]),
    );
    expect(h.rows()).toHaveLength(2);
    expect(visible(h.row('AAAA'))).toBe('Friday podFree tableWaiting to startHost: Ann2 of 4 playersAnnBob2 watchingCreated 5 minutes agoJoinWatch');
    expect(h.part('AAAA', 'away').textContent).toBe('Bob');
    expect(h.part('AAAA', 'away').title).toBe('Bob is disconnected');
    expect(visible(h.row('BBBB'))).toBe("Dee's roomRules tableIn progress, turn 4Host: Dee1 of 4 playersDeeNobody watchingCreated just nowWatchThis game has started. You can watch it.");
    expect(h.row('BBBB').dataset.mode).toBe('rules');
    expect(visible(h.root)).toContain('2 open');
    expect(visible(h.root)).toContain('1,234 cards ready');
  });

  it('says so while it has no list yet, and when there are no rooms', () => {
    const h = home();
    expect(visible(h.root)).toContain('Looking for rooms…');
    expect(visible(h.root)).toContain('Connecting…');
    h.screen.update(live([]));
    expect(visible(h.root)).toContain('No rooms yet. Create one.');
    expect(visible(h.root)).toContain('Live');
    expect(h.rows()).toEqual([]);
    h.screen.update(live([room('AAAA')]));
    expect(visible(h.root)).not.toContain('No rooms yet');
  });

  it('follows the list as it changes, without rebuilding the rows that stay', () => {
    const h = home();
    h.screen.update(live([room('AAAA'), room('BBBB')]));
    const kept = h.row('BBBB');
    const watch = kept.button('Watch');
    const before = [kept.disturbances, watch.disturbances];

    h.screen.update(live([room('BBBB', { seats: [{ name: 'Ann', connected: true }, { name: 'Bob', connected: true }], spectators: 1 }), room('CCCC')]));
    expect(h.rows().map((r) => r.dataset.room)).toEqual(['BBBB', 'CCCC']);
    expect(h.row('BBBB')).toBe(kept);
    expect(visible(kept)).toContain('2 of 4 playersAnnBob1 watching');
    // The row and its buttons never left the page, so a click in progress lands.
    expect([kept.disturbances, watch.disturbances]).toEqual(before);
    watch.click();
    expect(h.watched).toEqual(['BBBB']);

    h.screen.update(live([room('BBBB', { started: true, turn: 1 })]));
    expect(visible(kept)).toContain('In progress, turn 1');
    expect(h.rows()).toHaveLength(1);
  });

  it('keeps the ages fresh by itself, against the server\'s clock', () => {
    const h = home();
    // This computer's clock is an hour behind the server's: the age is still right.
    h.screen.update(live([room('AAAA', { createdAt: NOW + 3_600_000 - 30_000 })], { clockOffsetMs: 3_600_000 }));
    expect(h.part('AAAA', 'ptl-room-age').textContent).toBe('Created just now');
    vi.advanceTimersByTime(40_000);
    expect(h.part('AAAA', 'ptl-room-age').textContent).toBe('Created 1 minute ago');
    h.screen.destroy();
    vi.advanceTimersByTime(600_000);
    expect(h.part('AAAA', 'ptl-room-age').textContent).toBe('Created 1 minute ago');
  });

  it('greys the list and says it is reconnecting while there is no connection', () => {
    const h = home();
    h.screen.update(live([room('AAAA')]));
    h.screen.update(live([room('AAAA')], { live: false }));
    expect(visible(h.root)).toContain('Reconnecting…');
    expect(h.root.find('list', (el) => el.tagName === 'ul').className).toContain('stale');
    expect(h.rows()).toHaveLength(1);
  });

  it('shows why the player is back here, and what the server says instead of a list', () => {
    const h = home({ error: 'The room is full.' });
    expect(visible(h.root)).toContain('The room is full.');
    h.screen.showError('');
    expect(visible(h.root)).not.toContain('The room is full.');
    h.screen.update(live(null, { live: false, trouble: 'Too many connections from your address.' }));
    expect(visible(h.root)).toContain('Too many connections from your address.');
  });

  it('marks the room a link pointed at', () => {
    const h = home();
    h.screen.update(live([room('AAAA'), room('BBBB')]));
    h.screen.highlight('BBBB');
    expect([h.row('AAAA').className.includes('marked'), h.row('BBBB').className.includes('marked')]).toEqual([false, true]);
  });
});

describe('Join, Rejoin and Watch', () => {
  const FULL = ['Ann', 'Bob', 'Cat', 'Dan'].map((name) => ({ name, connected: true }));

  it('Join takes a free seat of a game that has not started, under the name in the box', () => {
    const h = home();
    h.screen.update(live([room('AAAA')]));
    expect(buttons(h.row('AAAA'))).toEqual(['Join', 'Watch']);
    h.row('AAAA').button('Join').click();
    expect(h.joined).toEqual([['AAAA', 'Cy']]);
  });

  it('Join waits for a name; Watch never does', () => {
    const h = home({ name: '' });
    h.screen.update(live([room('AAAA')]));
    const join = h.row('AAAA').button('Join');
    expect(join.disabled).toBe(true);
    expect(join.title).toBe('Enter your name first.');
    expect(visible(h.root)).toContain('Enter your name to create or join a room. Watching needs no name.');
    join.click();
    expect(h.joined).toEqual([]);
    h.row('AAAA').button('Watch').click();
    expect(h.watched).toEqual(['AAAA']);

    h.type('  Eve ');
    expect(join.disabled).toBe(false);
    expect(visible(h.root)).not.toContain('Enter your name to create');
    expect(h.names).toEqual(['Eve']);
    join.click();
    expect(h.joined).toEqual([['AAAA', 'Eve']]);
  });

  it('there is no Join for a full room or a started game, only Watch and the reason', () => {
    const h = home();
    h.screen.update(live([room('FULL', { seats: FULL }), room('GAME', { started: true, turn: 2 })]));
    expect(buttons(h.row('FULL'))).toEqual(['Watch']);
    expect(visible(h.row('FULL'))).toContain('Every seat is taken. You can watch it.');
    expect(buttons(h.row('GAME'))).toEqual(['Watch']);
    expect(visible(h.row('GAME'))).toContain('This game has started. You can watch it.');
  });

  it('Rejoin appears on a started game only for the player whose seat it is', () => {
    const game = room('GAME', { started: true, turn: 2, seats: [{ name: 'Ann', connected: true }, { name: 'Bob', connected: false }] });
    // By the seat key this tab holds.
    const mine = home({ name: 'Bob', hasSeatKey: (id) => id === 'GAME' });
    mine.screen.update(live([game, room('ELSE', { started: true })]));
    expect(buttons(mine.row('GAME'))).toEqual(['Rejoin', 'Watch']);
    expect(buttons(mine.row('ELSE'))).toEqual(['Watch']);
    mine.row('GAME').button('Rejoin').click();
    expect(mine.joined).toEqual([['GAME', 'Bob']]);
    expect(visible(mine.row('GAME'))).toContain('Bob (you)');
    // By the name of a seat nobody is connected to, in a tab that has no key.
    const byName = home({ name: 'bob' });
    byName.screen.update(live([game]));
    expect(buttons(byName.row('GAME'))).toEqual(['Rejoin', 'Watch']);
    // Anybody else just watches; so does a "Bob" while Bob's seat is connected.
    const other = home({ name: 'Cy' });
    other.screen.update(live([game]));
    expect(buttons(other.row('GAME'))).toEqual(['Watch']);
    const taken = home({ name: 'Ann' });
    taken.screen.update(live([game]));
    expect(buttons(taken.row('GAME'))).toEqual(['Watch']);
  });

  it('will not join under a name someone at that table already has', () => {
    const h = home({ name: 'ann' });
    h.screen.update(live([room('AAAA')]));
    const join = h.row('AAAA').button('Join');
    expect(join.disabled).toBe(true);
    expect(join.title).toBe('Someone called ann is already in this room. Use a different name.');
  });
});

describe('Create room', () => {
  const dialog = (root: FakeElement): FakeElement | undefined => root.elements().find((el) => el.className === 'ptl-overlay');

  it('is the button at the top, and needs only a name', () => {
    const h = home({ name: '' });
    const create = h.root.button('Create room');
    expect(create.disabled).toBe(true);
    create.click();
    expect(dialog(h.root)).toBeUndefined();
    h.type('Ann');
    expect(create.disabled).toBe(false);
    create.click();
    expect(dialog(h.root)).toBeDefined();
  });

  it('asks one small thing: the kind of game, with a room name if you like; nothing about codes', () => {
    const h = home({ name: 'Ann' });
    h.root.button('Create room').click();
    const d = dialog(h.root)!;
    const cards = d.elements().filter((el) => el.tagName === 'label' && el.className.includes('ptl-mode'));
    expect(cards.map((c) => c.find('title', (el) => el.className === 'ptl-mode-title').textContent)).toEqual(['Free table', 'Rules table']);
    expect(cards.map((c) => c.className.includes('on'))).toEqual([true, false]);
    expect(d.find('name', (el) => el.className === 'room-name-input').placeholder).toBe("Ann's room");
    expect(visible(d)).not.toMatch(/code/i);

    d.find('form', (el) => el.tagName === 'form').dispatch('submit');
    expect(h.created).toEqual([{ name: 'Ann', mode: 'manual', roomName: '' }]);
    expect(dialog(h.root)).toBeUndefined();
  });

  it('makes a rules room with the name typed, and shows which kind is chosen', () => {
    const h = home({ name: 'Ann' });
    h.root.button('Create room').click();
    const d = dialog(h.root)!;
    const [free, rules] = ['manual-mode', 'rules-mode'].map((cls) => d.find(cls, (el) => el.className === cls));
    free!.checked = false;
    rules!.checked = true;
    rules!.dispatch('change');
    const cards = d.elements().filter((el) => el.tagName === 'label' && el.className.includes('ptl-mode'));
    expect(cards.map((c) => c.className.includes('on'))).toEqual([false, true]);
    d.find('name', (el) => el.className === 'room-name-input').value = '  Friday pod ';
    d.find('form', (el) => el.tagName === 'form').dispatch('submit');
    expect(h.created).toEqual([{ name: 'Ann', mode: 'rules', roomName: 'Friday pod' }]);
  });

  it('starts on the kind made last time, and Cancel or Escape closes it with nothing made', () => {
    const h = home({ name: 'Ann', mode: 'rules' });
    h.root.button('Create room').click();
    expect(dialog(h.root)!.find('rules', (el) => el.className === 'rules-mode').checked).toBe(true);
    dialog(h.root)!.button('Cancel').click();
    expect(dialog(h.root)).toBeUndefined();
    h.root.button('Create room').click();
    dialog(h.root)!.dispatch('keydown', { key: 'Escape' });
    expect(dialog(h.root)).toBeUndefined();
    expect(h.created).toEqual([]);
  });
});

describe('the Deck editor button', () => {
  it('is there only when the screen is given something to open', () => {
    const without = home();
    expect(buttons(without.root)).not.toContain('Deck editor');
    let opened = 0;
    const withIt = home({ onDeckEditor: () => (opened += 1) });
    expect(buttons(withIt.root)).toContain('Deck editor');
    withIt.root.button('Deck editor').click();
    expect(opened).toBe(1);
  });
});

describe('the Card workshop button', () => {
  it('is in the top bar only where there is a workshop, and says when it cannot open', async () => {
    expect(buttons(home().root)).not.toContain('Card workshop');
    const h = home({ onWorkshop: () => Promise.reject(new Error('no folder')) });
    const button = h.root.find('workshop', (el) => el.tagName === 'button' && el.textContent === 'Card workshop');
    button.dispatch('click');
    await vi.runOnlyPendingTimersAsync();
    expect(visible(h.root)).toContain('The card workshop could not be opened. no folder');
  });
});
