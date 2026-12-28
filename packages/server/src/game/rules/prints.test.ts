// The printing each player chose travels beside the engine's view, so every screen draws that art.
import { describe, expect, it } from 'vitest';
import type { CardRef, RulesServerMsg } from '@proxytable/shared';
import type { SeatView } from '@proxytable/rules';
import { printedMvp } from './host.js';
import { rulesCards, rulesDeck, rulesGame } from './testkit.js';

type ViewMsg = Extract<RulesServerMsg<SeatView>, { t: 'rulesView' }>;

/** Each seat's copies carry their own set and number, a different one on every copy. */
function started() {
  const game = rulesGame();
  game.join('Ann');
  game.join('Bob');
  for (const [seat, tag] of [[0, 'A'], [1, 'B']] as const) {
    game.applyMessage(seat, { t: 'rulesCards', cards: rulesCards(tag), reset: true });
    const deck = rulesDeck(tag);
    const stamp = (refs: CardRef[], from: number): CardRef[] => refs.map((r, i) => ({ name: r.name, set: 'S' + tag, num: String(from + i) }));
    game.applyMessage(seat, { ...deck, cards: stamp(deck.cards, 100), commanders: stamp(deck.commanders, 1) });
  }
  game.applyMessage(0, { t: 'start' });
  const view = (seat: number) => game.standing(seat).find((m): m is ViewMsg => m.t === 'rulesView')!;
  return { game, view };
}

describe('chosen printings in a rules room', () => {
  it('names the printing of every card a seat may see, and of no other', () => {
    const { view } = started();
    for (const seat of [0, 1]) {
      const prints = Object.values(view(seat).prints ?? {});
      const own = 'S' + (seat === 0 ? 'A' : 'B');
      const other = 'S' + (seat === 0 ? 'B' : 'A');
      // The hand of seven and the commander are its own; of the other player only the commander.
      expect(prints.filter((p) => p.set === own).length).toBeGreaterThanOrEqual(8);
      expect(prints.filter((p) => p.set === other).map((p) => p.num)).toEqual(['1']);
    }
  });

  it('keeps two copies of one card apart, each with its own printing', () => {
    const { view } = started();
    const msg = view(0);
    const hand = Object.entries(msg.prints ?? {}).filter(([, p]) => p.set === 'SA' && p.num !== '1');
    expect(hand.length).toBeGreaterThanOrEqual(7);
    expect(new Set(hand.map(([, p]) => p.num)).size).toBe(hand.length);
  });
});

describe('the best card of a finished rules game', () => {
  it('is told with the printing its player brought it as', () => {
    const name = rulesDeck('A').commanders[0]!.name;
    const deck = { cards: [], commanders: [{ name, set: 'SA', num: '1' }] };
    const mvp = { name, token: false, headline: '', feats: [], title: '' };
    expect(printedMvp(mvp, deck)).toMatchObject({ set: 'SA', num: '1' });
    // A token is no card of the deck, and a game may have no best card.
    expect(printedMvp({ ...mvp, token: true }, deck)).not.toHaveProperty('set');
    expect(printedMvp(null, deck)).toBeNull();
  });
});
