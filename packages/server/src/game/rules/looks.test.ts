// The same rule in a rules room, where the looks travel beside the engine's view.
import { describe, expect, it } from 'vitest';
import { ITEM_ENTRIES, type RulesServerMsg } from '@proxytable/shared';
import type { GameState, SeatView } from '@proxytable/rules';
import { rulesCards, rulesDeck, rulesGame } from './testkit.js';

const BORDER = ITEM_ENTRIES.find((i) => i.category === 'border')!.id;
type ViewMsg = Extract<RulesServerMsg<SeatView>, { t: 'rulesView' }>;

describe('the printing of each card', () => {
  it('goes with every card a view names, each physical card its own, and with no card it does not', () => {
    const game = rulesGame();
    game.join('Ann');
    game.join('Bob');
    for (const [seat, tag] of [[0, 'A'], [1, 'B']] as const) {
      game.applyMessage(seat, { t: 'rulesCards', cards: rulesCards(tag), reset: true });
      const deck = rulesDeck(tag);
      game.applyMessage(seat, { ...deck, cards: deck.cards.map((c, i) => ({ ...c, set: 'S' + tag, num: String(i + 1) })), commanders: deck.commanders.map((c) => ({ ...c, set: 'S' + tag, num: '900' })) });
    }
    game.applyMessage(0, { t: 'start' });
    const msg = (seat: number | null) => game.standing(seat).find((m): m is ViewMsg => m.t === 'rulesView')!;
    const chief = msg(0).view.command.find((o) => o.owner === 1)!.id;
    for (const seat of [0, 1, null]) expect(msg(seat).prints![chief]).toEqual({ set: 'SB', num: '900' });
    const hand = msg(1).view.hand.map((o) => o.id);
    expect(hand.map((id) => msg(1).prints![id]?.set)).toEqual(hand.map(() => 'SB'));
    expect(new Set(hand.map((id) => msg(1).prints![id]!.num)).size).toBe(hand.length);
    // Nobody else hears of the hand, not even by an id.
    for (const seat of [0, null]) {
      const v = msg(seat).view;
      const named = [...v.battlefield, ...v.exile, ...v.command, ...v.graveyards.flat(), ...v.hand, ...v.revealed].map((o) => o.id);
      expect(Object.keys(msg(seat).prints!).filter((id) => !named.includes(id))).toEqual([]);
    }
    // Whoever may see the hand from Bob's side sees the same printings.
    expect(game.handOf(1).prints).toEqual(Object.fromEntries(hand.map((id) => [id, msg(1).prints![id]])));
  });
});

describe('card looks in a rules room', () => {
  it('tells only the owner what the cards in their hand wear', () => {
    const game = rulesGame();
    game.join('Ann');
    game.join('Bob');
    for (const [seat, tag] of [[0, 'A'], [1, 'B']] as const) {
      game.applyMessage(seat, { t: 'rulesCards', cards: rulesCards(tag), reset: true });
      const deck = rulesDeck(tag);
      const looks = seat === 0 ? Object.fromEntries([...deck.cards, ...deck.commanders].map((c) => [c.name, { border: BORDER }])) : {};
      game.applyMessage(seat, { ...deck, looks });
    }
    game.applyMessage(0, { t: 'start' });
    const view = (seat: number) => game.standing(seat).find((m): m is ViewMsg => m.t === 'rulesView')!;
    expect(Object.keys(view(0).looks ?? {}).length).toBeGreaterThanOrEqual(7);
    expect(view(1).looks).toBeUndefined();
    expect(JSON.stringify(view(1))).not.toContain(BORDER);
  });

  it('tells only the controller what a face-down permanent wears, not its owner (CR 708.5)', () => {
    const game = rulesGame();
    game.join('Ann');
    game.join('Bob');
    for (const [seat, tag] of [[0, 'A'], [1, 'B']] as const) {
      game.applyMessage(seat, { t: 'rulesCards', cards: rulesCards(tag), reset: true });
      const deck = rulesDeck(tag);
      const looks = seat === 0 ? Object.fromEntries([...deck.cards, ...deck.commanders].map((c) => [c.name, { border: BORDER }])) : {};
      game.applyMessage(seat, { ...deck, looks });
    }
    game.applyMessage(0, { t: 'start' });
    // A card of Ann's as another player's face-down permanent, put there in the engine's own state.
    const running = (game as unknown as { g: { rules: { game: { state: GameState } } } }).g.rules.game;
    const state = structuredClone(running.state);
    const id = state.zones.hand[0]!.pop()!;
    state.zones.battlefield.push(id);
    Object.assign(state.objects[id]!, { zone: 'battlefield', controller: 1, status: { ...state.objects[id]!.status, faceDown: true } });
    running.state = state;
    const looks = (seat: number) => game.standing(seat).find((m): m is ViewMsg => m.t === 'rulesView')!.looks ?? {};
    expect([Object.keys(looks(0)).includes(id), Object.keys(looks(1))]).toEqual([false, [id]]);
  });
});
