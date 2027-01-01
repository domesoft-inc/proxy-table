// view.eventsFor: what a seat is sent of the events of an action, and setupEvents/checkDeck as
// the package entry exports them.
import { describe, expect, it } from 'vitest';
import { apply, checkDeck, eventsFor, newGame, setupEvents } from './index.js';
import { playTable, spellOf } from './testing/play.js';
import { creature, sorcery } from './testing/scenario.js';
import { setupOf, stockDecks } from './testing/table.js';
import { seedFrom } from './rng.js';

const bear = creature('Test Bear', '{1}{G}', 2, 2);
const raise = sorcery('Test Raise', '{B}', { abilities: [spellOf('Return target creature card from your graveyard to your hand.', [
  { op: 'returnToHand', what: { t: 'target', i: 0, req: { what: 'object', filter: { types: ['creature'], zone: 'graveyard' }, min: 1, max: 1, text: 'target creature card' } } },
])] });

describe('eventsFor', () => {
  it('a card returned from a graveyard to a hand: the others see the move, not the new id', () => {
    const t = playTable({ hands: [[raise], []], graveyards: [[bear], []] });
    const events = t.cast(0, 'Test Raise');
    const inHand = t.sc.id('Test Bear');
    const raw = events.find((ev) => ev.e.k === 'zone' && ev.e.to === 'hand');
    expect(raw).toMatchObject({ vis: 'public', e: { new: inHand } });
    const mine = eventsFor(t.sc.state, t.sc.lib, 0, events);
    const theirs = eventsFor(t.sc.state, t.sc.lib, 1, events);
    const watching = eventsFor(t.sc.state, t.sc.lib, null, events);
    expect(JSON.stringify(mine)).toContain(inHand);
    for (const sent of [theirs, watching]) {
      expect(JSON.stringify(sent)).not.toContain(inHand);
      expect(sent.find((ev) => ev.e.k === 'zone' && ev.e.to === 'hand')).toMatchObject({ e: { new: null, from: 'graveyard', lki: { name: 'Test Bear' } } });
    }
    // The events themselves are not changed, and an event with nothing to hide is the same object.
    expect(raw).toMatchObject({ e: { new: inHand } });
    expect(theirs.length).toBe(events.filter((ev) => ev.vis === 'public' || ev.vis.includes(1)).length);
    expect(mine.find((ev) => ev.e.k !== 'zone')).toBe(events.find((ev) => ev.e.k !== 'zone'));
  });

  it('a fix that names a hand card: the id is blanked for those who may not see the card', () => {
    const t = playTable({ hands: [[bear], []] });
    const id = t.sc.id('Test Bear');
    const r = apply(t.sc.state, t.sc.lib, 0, { t: 'fix', op: { op: 'reveal', objs: [id], to: [0] } }, t.sc.state.v);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(JSON.stringify(r.events)).toContain(id);
    expect(JSON.stringify(eventsFor(r.state, t.sc.lib, 1, r.events))).not.toContain(id);
    expect(JSON.stringify(eventsFor(r.state, t.sc.lib, 0, r.events))).toContain(id);
    expect(eventsFor(r.state, t.sc.lib, 1, r.events).length).toBeGreaterThan(0);
  });

  it('events addressed to other seats are left out', () => {
    const t = playTable({ libraries: [[bear], []], hands: [[sorcery('Test Read', '{U}', { abilities: [spellOf('Draw a card.', [{ op: 'draw', who: 'you', n: 1 }])] })], []] });
    const events = t.cast(0, 'Test Read');
    const drawn = events.filter((ev) => ev.e.k === 'zone' && ev.e.cause === 'draw');
    expect(drawn.map((ev) => ev.vis)).toStrictEqual([[0]]);
    expect(eventsFor(t.sc.state, t.sc.lib, 1, events).some((ev) => ev.e.k === 'zone' && ev.e.cause === 'draw')).toBe(false);
    expect(eventsFor(t.sc.state, t.sc.lib, 0, events).some((ev) => ev.e.k === 'zone' && ev.e.cause === 'draw')).toBe(true);
  });
});

describe('setupEvents and checkDeck', () => {
  it('setupEvents gives the events of newGame: shuffles and opening hands, each seat its own cards only', () => {
    const { lib, setup } = setupOf(stockDecks(2));
    const state = newGame(lib, setup, seedFrom([7]));
    const events = setupEvents(state);
    expect(events.length).toBeGreaterThan(0);
    expect(events.map((ev) => ev.seq)).toStrictEqual(events.map((_, i) => events[0]!.seq + i));
    expect(events.filter((ev) => ev.e.k === 'shuffle')).toHaveLength(2);
    const draws = (seat: number | null) => eventsFor(state, lib, seat, events).filter((ev) => ev.e.k === 'zone' && ev.e.to === 'hand');
    expect(draws(0).length).toBe(7);
    expect(draws(0).every((ev) => ev.e.k === 'zone' && ev.e.seat === 0)).toBe(true);
    expect(draws(null)).toHaveLength(0);
  });

  it('checkDeck is exported: a deck that is not 100 cards is warned about', () => {
    const { lib, setup } = setupOf(stockDecks(2));
    const deck = setup.decks[0]!;
    expect(checkDeck(lib, deck)).toStrictEqual(checkDeck(lib, deck));
    expect(checkDeck(lib, { ...deck, cards: deck.cards.slice(0, 5) }).some((w) => w.includes('exactly 100'))).toBe(true);
  });
});
