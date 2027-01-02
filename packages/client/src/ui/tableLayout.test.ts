// The table's new structure on the fake DOM: seats by player count, the rail and its tabs, the docked
// turn bar, lanes and piles on the battlefield, the seat plates and the fanned hand.
import type { ClientMsg } from '@proxytable/shared';
import { describe, expect, it } from 'vitest';
import { DEMO_SEAT } from '../demo/demoGame.js';
import type { FakeElement } from '../testing/fakeDom.js';
import { mountTable } from '../testing/mountKit.js';
import { cardView, makeView, playerSummary, useFakeDom } from '../testing/tableKit.js';
import { setPref } from '../prefs.js';
import { counterLabel, pileMenu } from './cards.js';
import { fanPosition } from './hand.js';
import { pileShiftHint } from './playerArea.js';
import { RAIL_PREF } from './rail.js';
import type { Ui } from './uiTypes.js';

useFakeDom();

const all = (root: FakeElement, cls: string): FakeElement[] => root.elements().filter((el) => el.classList.contains(cls));
const one = (root: FakeElement, cls: string): FakeElement => root.find('.' + cls, (el) => el.classList.contains(cls));
const cardsIn = (root: FakeElement): FakeElement[] => root.elements().filter((el) => el.classList.contains('card') && el.dataset.iid !== undefined);
const namesIn = (t: ReturnType<typeof mountTable>, seat: number, root: FakeElement): string[] => {
  const field = t.game.viewFor(DEMO_SEAT).players[seat]!.zones.battlefield;
  return cardsIn(root).map((el) => field.find((c) => c.iid === el.dataset.iid)?.ref?.name ?? 'hidden');
};

describe('seats by player count', () => {
  const seated = (players: number) => {
    const t = mountTable({ draw: false });
    t.draw(makeView({ players }));
    const row = one(t.root, 'opponents');
    return { t, row, areas: all(row, 'opp') };
  };

  it('gives one opponent the whole top, and two or three a column each', () => {
    for (const players of [2, 3, 4]) {
      const { row, areas, t } = seated(players);
      expect(areas.length).toBe(players - 1);
      expect(row.dataset).toMatchObject({ count: String(players - 1), rows: '1', columns: String(players - 1) });
      expect(areas.map((a) => a.dataset.column)).toEqual(Array.from({ length: players - 1 }, (_, i) => String(i + 1)));
      expect(areas.every((a) => a.dataset.row === '1')).toBe(true);
      expect(one(t.root, 'table').dataset.seats).toBe(String(players));
    }
  });

  it('seats five players as two rows of two opponents, in turn order clockwise', () => {
    const { row, areas } = seated(5);
    expect(row.dataset).toMatchObject({ count: '4', rows: '2', columns: '2' });
    expect(areas.map((a) => a.textContent.slice(1, 3))).toEqual(['P1', 'P2', 'P3', 'P4']);
    expect(areas.map((a) => `${a.style.gridRow} / ${a.style.gridColumn}`)).toEqual(['2 / 1 / span 1', '1 / 1 / span 1', '1 / 2 / span 1', '2 / 2 / span 1']);
  });

  it('seats six players as three opponents over two, every one drawn with a plate and a battlefield', () => {
    const { row, areas } = seated(6);
    expect(row.dataset).toMatchObject({ count: '5', rows: '2', columns: '6' });
    expect(areas.map((a) => a.dataset.row)).toEqual(['2', '1', '1', '1', '2']);
    expect(areas.map((a) => a.style.gridColumn)).toEqual(['1 / span 3', '1 / span 2', '3 / span 2', '5 / span 2', '4 / span 3']);
    for (const area of areas) {
      expect(all(area, 'seat-plate').length).toBe(1);
      expect(all(area, 'bf').length).toBe(1);
    }
  });

  it('puts the viewer below the opponents, with the largest battlefield and the full plate', () => {
    const { t } = seated(4);
    const main = one(t.root, 'table');
    expect(main.childNodes.map((n) => (n as FakeElement).className.split(' ')[0])).toEqual(['opponents', 'me']);
    const me = one(main, 'me');
    expect(one(me, 'seat-plate').classList.contains('full')).toBe(true);
    expect(one(me, 'bf').classList.contains('small')).toBe(false);
    expect(all(one(t.root, 'opponents'), 'bf').every((bf) => bf.classList.contains('small'))).toBe(true);
    expect(all(one(t.root, 'opponents'), 'seat-plate').every((p) => p.classList.contains('compact'))).toBe(true);
  });
});

describe('the right rail', () => {
  it('holds the log, the chat, the card and the mana as tabs, and the turn bar docked at the bottom', () => {
    setPref(RAIL_PREF, undefined);
    const t = mountTable();
    const rail = one(t.root, 'side');
    expect(all(rail, 'rail-tab').map((b) => b.textContent)).toEqual(['Log', 'Chat', 'Card', 'Mana']);
    expect(rail.childNodes.map((n) => (n as FakeElement).className.split(' ')[0])).toEqual(['brand', 'pov-slot', 'rail-tabs', 'rail-body', 'turn-dock']);
    expect(all(one(rail, 'turn-dock'), 'turnbar').length).toBe(1);
    // The turn bar is nowhere else.
    expect(all(one(t.root, 'table'), 'turnbar').length).toBe(0);
    const [log, , card, mana] = all(rail, 'rail-panel');
    expect([log!.hidden, card!.hidden, mana!.hidden]).toEqual([false, true, true]);
    t.root.button('Mana').click();
    expect([log!.hidden, card!.hidden, mana!.hidden]).toEqual([true, true, false]);
    expect(t.root.button('Mana').classList.contains('current')).toBe(true);
    t.root.button('Log').click();
  });

  it('opens on the log where the tab that was last open is no longer there', () => {
    setPref(RAIL_PREF, { collapsed: false, tab: 'words' });
    const t = mountTable();
    expect(all(t.root, 'rail-tab').filter((b) => b.classList.contains('current')).map((b) => b.textContent)).toEqual(['Log']);
    expect(all(t.root, 'rail-panel').map((p) => p.hidden)).toEqual([false, true, true, true]);
    setPref(RAIL_PREF, undefined);
  });

  it('folds away and comes back, and remembers it', () => {
    setPref(RAIL_PREF, undefined);
    const t = mountTable();
    const root = one(t.root, 'pt-root');
    const toggle = one(t.root, 'rail-toggle');
    expect(root.classList.contains('rail-collapsed')).toBe(false);
    toggle.click();
    expect(root.classList.contains('rail-collapsed')).toBe(true);
    expect(toggle.textContent).toBe('◂ Log');
    t.close();
    const again = mountTable();
    expect(one(again.root, 'pt-root').classList.contains('rail-collapsed')).toBe(true);
    one(again.root, 'rail-toggle').click();
    expect(one(again.root, 'pt-root').classList.contains('rail-collapsed')).toBe(false);
  });

  it('marks the Log tab while there are lines the player has not seen', () => {
    setPref(RAIL_PREF, undefined);
    const t = mountTable();
    t.root.button('Card').click();
    expect(t.root.button('Log').classList.contains('unread')).toBe(false);
    t.happen(1, { t: 'chat', text: 'your move' });
    expect(t.root.button('Log').classList.contains('unread')).toBe(true);
    t.root.button('Log').click();
    expect(t.root.button('Log').classList.contains('unread')).toBe(false);
  });

  it('gives the turn bar one large primary button that still passes the turn', () => {
    const t = mountTable();
    const bar = one(t.root, 'turnbar');
    const primary = all(bar, 'turn-primary');
    expect(primary.map((b) => b.textContent)).toEqual(['Pass turn']);
    primary[0]!.click();
    expect(t.last()).toEqual({ t: 'passTurn' });
  });
});

describe('battlefield lanes and piles on the table', () => {
  const own = (t: ReturnType<typeof mountTable>): FakeElement => one(one(t.root, 'me'), 'bf');
  const lane = (bf: FakeElement, name: string): FakeElement => bf.find(name, (el) => el.dataset.lane === name);

  it('draws your creatures in front, other permanents next and lands nearest to you', () => {
    const t = mountTable();
    const bf = own(t);
    expect(bf.childNodes.map((n) => (n as FakeElement).dataset.lane)).toEqual(['creatures', 'others', 'lands']);
    expect(namesIn(t, DEMO_SEAT, lane(bf, 'creatures'))).toEqual(['Dawn Recruit', 'Beacon Keeper', 'Hollow Moon Stalker']);
    expect(namesIn(t, DEMO_SEAT, lane(bf, 'others'))).toEqual(['Amber Idol']);
    expect(namesIn(t, DEMO_SEAT, lane(bf, 'lands'))).toEqual(['Plains', 'Island', 'Island', 'Mountain', 'Confluence Spire']);
  });

  it('mirrors an opponent: their lands at the far edge, their creatures towards the middle', () => {
    const t = mountTable();
    const bf = one(all(t.root, 'opp')[0]!, 'bf');
    expect(bf.childNodes.map((n) => (n as FakeElement).dataset.lane)).toEqual(['lands', 'others', 'creatures']);
    expect(namesIn(t, 1, lane(bf, 'lands'))).toEqual(['Forest', 'Swamp']);
  });

  it('tells the layout how much room each lane needs', () => {
    const t = mountTable();
    const lands = lane(own(t), 'lands');
    // A pile of two, a tapped Island, an Island, a Mountain and a tapped Spire.
    expect(lands.dataset.units).toBe('5');
    expect(Number(lands.dataset.span)).toBeCloseTo(1.08 + 1.46 + 1 + 1 + 1.46);
    expect(own(t).dataset.cards).toBe('10');
  });

  it('draws two untapped Plains once with a count, and leaves a tapped and an untapped Island apart', () => {
    const t = mountTable();
    const lands = lane(own(t), 'lands');
    const piles = all(lands, 'bf-pile');
    expect(piles.length).toBe(1);
    expect(piles[0]!.dataset.count).toBe('2');
    expect(one(piles[0]!, 'pile-badge').textContent).toBe('×2');
    // The badge says what Shift-click does to the whole pile.
    expect(one(piles[0]!, 'pile-badge').title).toMatch(/Shift-click the pile to tap or untap all of them/);
    // In a rules game a Shift-click taps a pile of mana makers for mana.
    expect(pileShiftHint(true)).toMatch(/Shift-click the pile to tap all of them for mana/);
    expect(cardsIn(piles[0]!).length).toBe(1);
    expect(cardsIn(lands).length).toBe(5);
  });

  it('acts on one member when the pile is clicked: the same tap a single card sends', () => {
    const t = mountTable();
    const plains = t.me().zones.battlefield.filter((c) => c.ref?.name === 'Plains');
    const pile = one(own(t), 'bf-pile');
    cardsIn(pile)[0]!.click();
    expect(t.sent).toEqual([{ t: 'tap', iid: plains[0]!.iid, tapped: true }]);
    t.echo();
    // One is tapped now: no two are alike, so the pile is gone and both cards are drawn.
    expect(all(own(t), 'bf-pile').length).toBe(0);
    expect(namesIn(t, DEMO_SEAT, lane(own(t), 'lands')).filter((n) => n === 'Plains').length).toBe(2);
  });

  it('taps the whole pile on a shift-click, with one ordinary tap message for each card', () => {
    const t = mountTable();
    const plains = t.me().zones.battlefield.filter((c) => c.ref?.name === 'Plains');
    const pile = one(own(t), 'bf-pile');
    pile.dispatch('click', { shiftKey: true, target: cardsIn(pile)[0] });
    expect(t.sent).toEqual(plains.map((c): ClientMsg => ({ t: 'tap', iid: c.iid, tapped: true })));
    for (const msg of [...t.sent]) t.happen(DEMO_SEAT, msg);
    // Both tapped: a pile again, and a second shift-click untaps both.
    const tapped = one(own(t), 'tapped-pile');
    expect(one(tapped, 'pile-badge').textContent).toBe('×2');
    t.sent.length = 0;
    tapped.dispatch('click', { shiftKey: true, target: cardsIn(tapped)[0] });
    expect(t.sent).toEqual(plains.map((c): ClientMsg => ({ t: 'tap', iid: c.iid, tapped: false })));
  });

  it('does not let a plain click on the pile wrapper, or a shift-click on an opponent\'s pile, send anything', () => {
    const t = mountTable();
    one(own(t), 'bf-pile').dispatch('click', { shiftKey: false, target: null });
    const theirs = one(all(t.root, 'opp')[0]!, 'bf-pile');
    expect(one(theirs, 'pile-badge').textContent).toBe('×2');
    theirs.dispatch('click', { shiftKey: true, target: cardsIn(theirs)[0] });
    expect(t.sent).toEqual([]);
  });

  it('fans a pile out from its count badge, every member a card of its own, and stacks it again', () => {
    const t = mountTable();
    const plains = t.me().zones.battlefield.filter((c) => c.ref?.name === 'Plains');
    one(own(t), 'pile-badge').click();
    expect(all(own(t), 'bf-pile').length).toBe(0);
    const fan = one(own(t), 'bf-fan');
    expect(cardsIn(fan).map((el) => el.dataset.iid)).toEqual(plains.map((c) => c.iid));
    // The room is told, so that everyone else sees it spread too; nothing about the cards changes.
    expect(t.sent).toEqual([{ t: 'piles', fanned: plains.map((c) => c.iid), stacked: [] }]);
    // The second member is a card like any other.
    cardsIn(fan)[1]!.click();
    expect(t.last()).toEqual({ t: 'tap', iid: plains[1]!.iid, tapped: true });
    one(fan, 'pile-restack').click();
    expect(all(own(t), 'bf-fan').length).toBe(0);
    expect(one(own(t), 'pile-badge').textContent).toBe('×2');
  });

  it('takes a card out of its pile when it gets a counter', () => {
    const t = mountTable();
    const plains = t.me().zones.battlefield.filter((c) => c.ref?.name === 'Plains');
    t.happen(DEMO_SEAT, { t: 'counter', iid: plains[1]!.iid, kind: 'charge', delta: 1 });
    expect(all(own(t), 'bf-pile').length).toBe(0);
    t.happen(DEMO_SEAT, { t: 'counter', iid: plains[1]!.iid, kind: 'charge', delta: -1 });
    expect(all(own(t), 'bf-pile').length).toBe(1);
  });

  it('offers the whole pile in its menu: the same tap for every member, or fanning out', () => {
    const sent: ClientMsg[] = [];
    let fanned = 0;
    const cards = [cardView('Plains', { tapped: true }), cardView('Plains', { tapped: true }), cardView('Plains', { tapped: true })];
    const entries = pileMenu({ send: (m: ClientMsg) => sent.push(m) } as unknown as Ui, { cards, fanOut: () => (fanned += 1) });
    const labelled = entries.flatMap((e) => ('label' in e ? [e] : []));
    expect(entries[0]).toEqual({ header: 'Pile of 3' });
    expect(labelled.map((e) => e.label)).toEqual(['Untap all 3', 'Split into single cards']);
    labelled[0]!.action();
    expect(sent).toEqual(cards.map((c) => ({ t: 'tap', iid: c.iid, tapped: false })));
    labelled[1]!.action();
    expect(fanned).toBe(1);
  });

  it('marks a token as a token', () => {
    const t = mountTable();
    const bf = one(all(t.root, 'opp')[0]!, 'bf');
    const token = t.game.viewFor(DEMO_SEAT).players[1]!.zones.battlefield.find((c) => c.token)!;
    const el = cardsIn(bf).find((c) => c.dataset.iid === token.iid)!;
    expect(el.classList.contains('token')).toBe(true);
    expect(one(el, 'tok').textContent).toBe('token');
  });

  it('writes counters short enough for a small card', () => {
    expect(counterLabel('+1/+1', 2)).toBe('+2/+2');
    expect(counterLabel('-1/-1', 3)).toBe('-3/-3');
    expect(counterLabel('charge', 3)).toBe('3 charge');
    expect(counterLabel('+1/+1', -1)).toBe('-1 +1/+1');
    const t = mountTable();
    expect(one(lane(own(t), 'creatures'), 'badge').textContent).toBe('+2/+2');
  });
});

describe('seat plates', () => {
  it('shows an opponent\'s name, life, hand, library and labelled piles that open the viewers', () => {
    const t = mountTable();
    const plate = one(all(t.root, 'opp')[0]!, 'seat-plate');
    expect(one(plate, 'opp-name').textContent).toBe('Birch');
    expect(one(plate, 'plate-life-val').textContent).toBe('29');
    expect(one(plate, 'plate-lib-val').textContent).toBe(String(t.game.viewFor(DEMO_SEAT).players[1]!.libraryCount));
    expect(all(plate, 'zone-pile').map((b) => b.textContent)).toEqual(['Graveyard 2', 'Exile 0', 'Command 1']);
    // At six seats the labels shorten to GY, EX and CMD: the full name stays in the tooltip.
    expect(all(plate, 'zone-pile').map((b) => b.title)).toEqual(["Look at Birch's graveyard", "Look at Birch's exile", "Look at Birch's command"]);
    expect(all(plate, 'plate-counter').map((c) => c.textContent)).toContain('poison 3');
    all(plate, 'zone-pile')[2]!.click();
    expect(t.panel('pile-viewer').textContent).toContain("Birch's command zone");
  });

  it('marks whose turn it is, and who is disconnected', () => {
    const t = mountTable();
    const [birch, vale] = all(t.root, 'opp');
    expect(one(one(t.root, 'me'), 'active-tag').textContent).toBe('your turn');
    expect(all(birch!, 'active-tag').length).toBe(0);
    expect(vale!.classList.contains('offline')).toBe(true);
    expect(one(vale!, 'offline-tag').textContent).toBe('disconnected');
    t.happen(DEMO_SEAT, { t: 'passTurn' });
    expect(one(birch!, 'active-tag').textContent).toBe('active');
    expect(birch!.classList.contains('active')).toBe(true);
    expect(one(one(t.root, 'me'), 'active-tag').hidden).toBe(true);
  });

  it('shows the commander damage a player has taken on their plate', () => {
    const t = mountTable({ draw: false });
    t.draw(makeView({ players: [playerSummary(0), playerSummary(1, {}, { counters: { 'cmdr:0': 7, poison: 2 } })] }));
    const plate = one(one(t.root, 'opp'), 'seat-plate');
    expect(all(plate, 'plate-counter').map((c) => c.textContent)).toEqual(['poison 2', '⚔ P0 7']);
  });
});

describe('the fanned hand', () => {
  it('spreads the cards from -1 at the left to 1 at the right', () => {
    expect(fanPosition(0, 1)).toBe(0);
    expect([0, 1, 2].map((i) => fanPosition(i, 3))).toEqual([-1, 0, 1]);
    expect(fanPosition(1, 5)).toBe(-0.5);
  });

  it('gives each card a slot that knows its place in the fan', () => {
    const t = mountTable();
    const hand = one(t.root, 'hand-cards');
    const slots = all(hand, 'hand-slot');
    expect(slots.length).toBe(t.hand().length);
    expect(hand.dataset.count).toBe(String(t.hand().length));
    expect(slots.map((s) => cardsIn(s).length)).toEqual(slots.map(() => 1));
    expect(Number(slots[0]!.dataset.fan)).toBe(-1);
    expect(Number(slots.at(-1)!.dataset.fan)).toBe(1);
    expect(cardsIn(hand).map((el) => el.dataset.iid)).toEqual(t.hand().map((c) => c.iid));
  });
});

describe('a player who is out', () => {
  const table = (...extra: Parameters<typeof playerSummary>[2][]) => {
    const t = mountTable({ draw: false });
    t.draw(makeView({ players: [playerSummary(0), ...extra.map((e, i) => playerSummary(i + 1, {}, e))] }));
    return { t, row: one(t.root, 'opponents') };
  };

  it('gives up their mat to the others, and gets it back from their chip', () => {
    const outs: Parameters<typeof playerSummary>[2][] = [{ life: 0 }, { counters: { poison: 10 } }, { counters: { 'cmdr:0': 21 } }];
    for (const gone of outs) {
      const { t, row } = table({}, gone, {});
      expect(all(row, 'opp').length).toBe(2);
      expect(row.dataset.count).toBe('2');
      expect(one(t.root, 'table').dataset.seats).toBe('3');
      one(row, 'opp-out-chip').click();
      expect(all(row, 'opp').length).toBe(3);
      one(row, 'opp-out-chip').click();
      expect(all(row, 'opp').length).toBe(2);
    }
  });

  it('keeps the mats when nobody else would be left on them', () => {
    const { row } = table({ life: -3 });
    expect(all(row, 'opp').length).toBe(1);
    expect(all(row, 'opp-out-chip').length).toBe(0);
  });
});
