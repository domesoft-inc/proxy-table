// The waiting room's game settings: what they show, and what a player's change sends.
import { DEFAULT_SETTINGS, type GameSettings } from '@proxytable/shared';
import { describe, expect, it } from 'vitest';
import { asFake, type FakeElement } from '../testing/fakeDom.js';
import { lobbyView, useFakeDom } from '../testing/tableKit.js';
import { createRoomSettings } from './roomSettings.js';
import { createWaitingRoom } from './waitingRoom.js';

useFakeDom();

const lifeSelect = (root: FakeElement): FakeElement => root.find('starting life choice', (el) => el.tagName === 'select' && el.className.includes('start-life'));
const box = (root: FakeElement, label: string): FakeElement =>
  root.find(`checkbox "${label}"`, (el) => el.tagName === 'label' && el.textContent === label).find('checkbox', (el) => el.type === 'checkbox');
const offered = (root: FakeElement): string[] => lifeSelect(root).elements().map((o) => o.value);

const UNTAP = 'Untap automatically at the start of a turn';
const DRAW = 'Draw automatically in the draw step';
const SKIP = 'The first player skips the first draw';

/** The controls, with the changes they send. */
function controls() {
  const sent: Partial<GameSettings>[] = [];
  const panel = createRoomSettings((change) => sent.push(change));
  return { sent, panel, root: asFake(panel.element) };
}

describe('game settings controls', () => {
  it('show the values in force, with an unusual starting life added to the usual three', () => {
    const { panel, root } = controls();
    panel.update({ startingLife: 30, autoUntap: true, autoDraw: false, skipFirstDraw: false }, true);
    expect([lifeSelect(root).value, offered(root)]).toEqual(['30', ['20', '30', '40']]);
    expect([UNTAP, DRAW, SKIP].map((l) => box(root, l).checked)).toEqual([true, false, false]);
    panel.update({ ...DEFAULT_SETTINGS, startingLife: 25 }, true);
    expect([lifeSelect(root).value, offered(root)]).toEqual(['25', ['20', '25', '30', '40']]);
  });

  it('send just what the player changed', () => {
    const { panel, root, sent } = controls();
    panel.update(DEFAULT_SETTINGS, true);
    lifeSelect(root).value = '20';
    lifeSelect(root).dispatch('change');
    for (const label of [UNTAP, DRAW, SKIP]) {
      box(root, label).checked = false;
      box(root, label).dispatch('change');
    }
    expect(sent).toEqual([{ startingLife: 20 }, { autoUntap: false }, { autoDraw: false }, { skipFirstDraw: false }]);
  });

  it('let only the host choose the seats, and no fewer than are taken', () => {
    const { panel, root, sent } = controls();
    const seats = root.find('seats choice', (el) => el.tagName === 'select' && el.className.includes('max-players'));
    panel.update(DEFAULT_SETTINGS, true, undefined, { host: false, seated: 3 });
    expect([seats.value, seats.disabled]).toEqual(['4', true]);
    panel.update({ ...DEFAULT_SETTINGS, maxPlayers: 6 }, true, undefined, { host: true, seated: 3 });
    expect([seats.value, seats.disabled]).toEqual(['6', false]);
    expect(seats.elements().filter((o) => !o.disabled).map((o) => o.value)).toEqual(['3', '4', '5', '6', '7', '8']);
    seats.value = '8';
    seats.dispatch('change');
    expect(sent).toEqual([{ maxPlayers: 8 }]);
  });

  it('are greyed out while there is no connection', () => {
    const { panel, root } = controls();
    panel.update(DEFAULT_SETTINGS, false);
    expect([lifeSelect(root), box(root, UNTAP), box(root, DRAW), box(root, SKIP)].map((c) => c.disabled)).toEqual([true, true, true, true]);
    panel.update(DEFAULT_SETTINGS, true);
    expect(lifeSelect(root).disabled).toBe(false);
  });
});

describe('the waiting room', () => {
  it('shows everyone the current settings and passes changes on', () => {
    const sent: Partial<GameSettings>[] = [];
    const room = createWaitingRoom({
      index: { listDecks: async () => [] } as never,
      entering: 'Joining…',
      page: { origin: 'http://host:8787', hostname: 'host' },
      deck: null,
      onStart: () => {},
      onDeck: () => {},
      onSettings: (change) => sent.push(change),
      onLeave: () => {},
    });
    const root = asFake(room.element);
    room.update(lobbyView(DEFAULT_SETTINGS, true), true);
    expect(lifeSelect(root).value).toBe('40');
    room.update(lobbyView({ ...DEFAULT_SETTINGS, startingLife: 20 }, true), true);
    expect(lifeSelect(root).value).toBe('20');
    box(root, DRAW).checked = false;
    box(root, DRAW).dispatch('change');
    expect(sent).toEqual([{ autoDraw: false }]);
  });
});
