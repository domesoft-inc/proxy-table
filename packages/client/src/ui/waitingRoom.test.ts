// The waiting room: the room by name (no code), the host, who is watching, the seat plates, and Start.
import { DEFAULT_SETTINGS, type PlayerView } from '@proxytable/shared';
import { describe, expect, it } from 'vitest';
import { asFake, FakeElement, type FakeText } from '../testing/fakeDom.js';
import { deckIndex, makeView, playerSummary, useFakeDom } from '../testing/tableKit.js';
import type { RoomInfo } from '../net/roomClient.js';
import { createWaitingRoom } from './waitingRoom.js';

useFakeDom({ toFake: ['setTimeout', 'clearTimeout'] });

function room(options: { spectator?: boolean; entering?: string; hostname?: string } = {}) {
  const starts: number[] = [];
  const hostname = options.hostname ?? 'table';
  const w = createWaitingRoom({
    index: deckIndex(),
    entering: options.entering ?? 'Creating your room…',
    page: { origin: `http://${hostname}:8787`, hostname },
    deck: null,
    onStart: () => starts.push(1),
    onDeck: () => {},
    onSettings: () => {},
    onLeave: () => {},
    ...(options.spectator ? { spectator: true } : {}),
  });
  return { w, root: asFake(w.element), starts };
}

const INFO: RoomInfo = { id: 'QWER', name: 'Friday pod', mode: 'manual', spectators: 0 };
/** What a player can read: text under a hidden element is left out. */
const visible = (el: FakeElement): string => (el.hidden ? '' : el.childNodes.map((n) => (n instanceof FakeElement ? visible(n) : (n as FakeText).data)).join(''));

const view = (seats: [string, boolean, boolean?][], seat = 0): PlayerView =>
  makeView({
    seat,
    started: false,
    turn: null,
    settings: DEFAULT_SETTINGS,
    players: seats.map(([name, hasDeck, connected = true], i) =>
      playerSummary(i, {}, { name, hasDeck, connected, ...(hasDeck ? { commanders: [{ name: `Leader of ${name}`, set: '', num: '' }] } : {}) }),
    ),
  });
const plates = (root: FakeElement): FakeElement[] => root.elements().filter((el) => el.tagName === 'li' && el.className.includes('ptl-plate'));

describe('the room, by name', () => {
  it('says what is happening until the server answers, then shows the name, the kind and that friends will see it', () => {
    const { w, root } = room();
    w.update(null, false);
    expect(visible(root)).toContain('Creating your room…');
    expect(visible(root)).not.toContain('Friends will see this room');

    w.update(view([['Ann', false]]), true, undefined, INFO);
    expect(visible(root)).not.toContain('Creating your room…');
    expect(root.find('name', (el) => el.className === 'ptl-room-title').textContent).toBe('Friday pod');
    expect(root.find('kind', (el) => el.className.includes('ptl-room-kind')).textContent).toBe('Free table');
    expect(visible(root)).toContain('Friends will see this room in the list when they open http://table:8787.');
    expect(visible(root)).toContain('http://table:8787/?room=QWER');
  });

  it('has no room code to type or copy any more', () => {
    const { w, root } = room();
    w.update(view([['Ann', false]]), true, undefined, INFO);
    expect(visible(root)).not.toMatch(/room code|copy/i);
    expect(root.elements().filter((el) => el.tagName === 'button').map((b) => b.textContent)).not.toContain('Copy code');
    // The id is in the link only, never shown as something to type.
    expect(visible(root).split('QWER')).toHaveLength(2);
  });

  it('names the host, to the host as "you", and follows it when the first seat changes hands', () => {
    const { w, root } = room();
    const host = () => root.find('host', (el) => el.className === 'ptl-room-hostline').textContent;
    w.update(view([['Ann', true], ['Bob', false]], 1), true, undefined, INFO);
    expect(host()).toBe('Host: Ann');
    // Ann left: the seats moved down, and Bob is the first seat now.
    w.update(view([['Bob', false]], 0), true, undefined, { ...INFO, name: "Bob's room" });
    expect(host()).toBe('You are the host');
    expect(root.find('name', (el) => el.className === 'ptl-room-title').textContent).toBe("Bob's room");
  });

  it('tells the players how many are watching', () => {
    const { w, root } = room();
    const watching = () => root.find('watching', (el) => el.className.includes('ptl-room-watching'));
    w.update(view([['Ann', true]]), true, undefined, INFO);
    expect(watching().textContent).toBe('Nobody watching');
    w.update(view([['Ann', true]]), true, undefined, { ...INFO, spectators: 2 });
    expect(watching().textContent).toBe('2 watching');
    expect(watching().className).toContain('some');
  });

  it('marks a rules room, and says localhost will not do for friends', () => {
    const { w, root } = room({ hostname: 'localhost' });
    w.update(view([['Ann', true]]), true, undefined, { ...INFO, mode: 'rules' });
    expect(root.find('kind', (el) => el.className.includes('ptl-room-kind')).textContent).toBe('Rules table');
    expect(visible(root)).toContain('"On your network" address');
  });

  it('shows who has won their last games, by seat', () => {
    const { w, root } = room();
    w.update(view([['Ann', true], ['Bob', true]]), true, undefined, { ...INFO, streaks: [[1, 3]] });
    expect(visible(root).match(/Win streak: \d+/g)).toEqual(['Win streak: 3']);
  });

  it('gives someone watching no deck, no Start and no settings to change', () => {
    const { w, root } = room({ spectator: true, entering: 'Opening Friday pod…' });
    w.update(null, false);
    expect(visible(root)).toContain('Opening Friday pod…');
    w.update({ ...view([['Ann', true], ['Bob', true]]), seat: -1 }, true, undefined, { ...INFO, spectators: 1 });
    expect(visible(root)).toContain('You are watching this room. The game appears here when it starts.');
    expect(visible(root)).toContain('Host: Ann');
    expect(visible(root)).not.toContain('Start game');
    expect(visible(root)).not.toContain('Your deck');
    expect(plates(root).map((p) => p.className.includes('you'))).toEqual([false, false, false, false]);
    expect(root.button('Leave room').disabled).toBe(false);
  });
});

describe('the seat plates', () => {
  it('show each seat: name, you, host, deck chosen or not, connected or not, commanders; then the open seats', () => {
    const { w, root } = room();
    w.update(view([['Ann', true], ['Bob', false, false]], 1), true);
    const [ann, bob, ...open] = plates(root);
    expect(ann!.className).toContain('ready');
    expect(ann!.textContent).toContain('Host');
    expect(ann!.textContent).not.toContain('You');
    expect(ann!.textContent).toContain('Deck chosen');
    expect(ann!.textContent).toContain('Connected');
    expect(ann!.textContent).toContain('Leader of Ann');
    expect(bob!.className).toContain('choosing');
    expect(bob!.className).toContain('offline');
    expect(bob!.className).toContain('you');
    expect(bob!.textContent).toContain('You');
    expect(bob!.textContent).toContain('Choosing a deck…');
    expect(bob!.textContent).toContain('Disconnected');
    expect(open.map((p) => p.textContent)).toEqual(['Open seat', 'Open seat']);
    expect(root.textContent).toContain('2 of 4 seats');
  });
});

describe('Start', () => {
  it('says who it is waiting for, and is explained while it cannot be pressed', () => {
    const { w, root, starts } = room();
    w.update(view([['Ann', true], ['Bob', false]]), true);
    const start = root.button('Start game');
    expect(start.disabled).toBe(true);
    expect(root.find('text', (el) => el.className.startsWith('start-text')).textContent).toBe('Waiting for a deck from Bob.');
    expect(start.title).toBe('Waiting for a deck from Bob.');
    start.click();
    expect(starts).toEqual([]);

    w.update(view([['Ann', true], ['Bob', true]]), true);
    expect(start.disabled).toBe(false);
    start.click();
    expect(starts).toEqual([1]);
  });

  it('waits for the connection, and says so', () => {
    const { w, root } = room();
    w.update(view([['Ann', true], ['Bob', true]]), false);
    expect(root.button('Start game').disabled).toBe(true);
    expect(root.textContent).toContain('Start works again once the connection is back.');
  });
});
