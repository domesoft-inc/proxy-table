// Actions from the opening hand (opening.ts, CR 103.6), from card text to the first turns of a game.
import { describe, expect, it } from 'vitest';
import { driver } from './testing/harness.js';
import { eventsFor, viewFor } from './view.js';
import { written, readCard, readings } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { basic, commander, find } from './testing/scenario.js';
import { newTable } from './testing/table.js';
import type { GameState, Seat } from './state.js';

const filler = (n: number): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', 'Spare Forest ' + i));
const line = readCard('Test Leyline', 'Enchantment', '{2}{U}{U}', "If this card is in your opening hand, you may begin the game with it on the battlefield.\nCreatures you control have hexproof.");
const seer = readCard('Test Chancellor', 'Creature — Giant', '{4}{G}{G}{G}', 'You may reveal this card from your opening hand. If you do, at the beginning of your first main phase of the game, add {G}.', '6/7');
const cavern = readCard('Test Cavern', 'Land', '', "If this card is in your opening hand and you're not the starting player, you may begin the game with it on the battlefield.\n{T}: Add {C}.");

/** A game whose seat 1 has these cards and nothing else to draw beside lands; mulligans kept. */
function begun(cards: CardSpec[], startingPlayer: Seat = 0) {
  const t = newTable([[commander('Lead A', '{1}', 1, 1), ...filler(7)], [commander('Lead B', '{1}', 1, 1), ...cards, ...filler(7 - cards.length)]], 5, { startingPlayer });
  const d = driver(t);
  d.run((s: GameState) => s.pending?.prompts[0]?.title === 'taking actions with their opening hand' || s.stage === 'playing');
  return { t, d };
}
const question = (s: GameState) => s.pending?.prompts[0];

describe('"If ~ is in your opening hand, you may begin the game with it on the battlefield." (CR 103.6a)', () => {
  it('each player is asked in turn order, in private, and the card is there on the first turn', () => {
    const { t, d } = begun([line]);
    expect(question(t.state)).toMatchObject({ seat: 0, private: true, body: { from: [], max: 0 } });
    d.answerDefault(0);
    const p = question(t.state)!;
    const id = find(t.state, t.lib, 'Test Leyline').id;
    expect(p).toMatchObject({ seat: 1, private: true, body: { from: [id] } });
    expect(JSON.stringify(viewFor(t.state, t.lib, 0))).not.toContain('Test Leyline');
    d.act(1, { t: 'answer', prompt: p.id, answer: { k: 'chooseObjects', objs: [id] } });
    expect(find(t.state, t.lib, 'Test Leyline')).toMatchObject({ zone: 'battlefield', controller: 1 });
    expect([t.state.stage, t.state.turn.number, t.state.turn.active]).toStrictEqual(['playing', 1, 0]);
  });
  it('it begins with a counter on it, and a card of the hand is exiled for it', () => {
    const lucky = readCard('Test Grotto', 'Land', '', "If this card is in your opening hand and you're not the starting player, you may begin the game with this card on the battlefield with a luck counter on it. If you do, exile a card from your hand.\n{T}: Add {C}.");
    expect(readings(lucky)).toEqual(['understood', 'understood']);
    const { t, d } = begun([lucky]);
    d.answerDefault(0);
    const p = question(t.state)!;
    d.act(1, { t: 'answer', prompt: p.id, answer: { k: 'chooseObjects', objs: [find(t.state, t.lib, 'Test Grotto').id] } });
    expect(find(t.state, t.lib, 'Test Grotto')).toMatchObject({ zone: 'battlefield', counters: { luck: 1 } });
    const q = question(t.state)!;
    expect(q).toMatchObject({ seat: 1, private: true, body: { min: 1, max: 1 } });
    const [, second] = t.state.zones.hand[1]!;
    d.act(1, { t: 'answer', prompt: q.id, answer: { k: 'chooseObjects', objs: [second!] } });
    expect([t.state.stage, t.state.zones.exile.length, t.state.zones.hand[1]!.length]).toStrictEqual(['playing', 1, 5]);
  });
  it('kept in hand, nobody else learns of it', () => {
    const { t, d } = begun([line]);
    d.answerDefault(0);
    const events = d.answerDefault(1).events;
    expect(find(t.state, t.lib, 'Test Leyline').zone).toBe('hand');
    expect(JSON.stringify([viewFor(t.state, t.lib, 0), eventsFor(t.state, t.lib, 0, events)])).not.toContain('Test Leyline');
  });
  it('nobody is asked when no hand holds such a card, nor the starting player where they may not', () => {
    expect(begun([]).t.state.stage).toBe('playing');
    const { t, d } = begun([cavern]);
    d.answerDefault(0);
    expect(question(t.state)).toMatchObject({ seat: 1, body: { max: 1 } });
    const own = newTable([[commander('Lead A', '{1}', 1, 1), cavern, ...filler(6)], [commander('Lead B', '{1}', 1, 1), ...filler(7)]], 5, { startingPlayer: 0 });
    driver(own).run((s: GameState) => question(s)?.title === 'taking actions with their opening hand' || s.stage === 'playing');
    expect(own.state.stage).toBe('playing');
  });
});

describe('"You may reveal ~ from your opening hand. If you do, ..." (CR 103.6b)', () => {
  it('shows the card and does it once, at its moment', () => {
    // (The player who starts skips their first draw: the decks here are all in hand.)
    const { t, d } = begun([seer], 1);
    const p = question(t.state)!;
    const id = find(t.state, t.lib, 'Test Chancellor').id;
    const events = d.act(1, { t: 'answer', prompt: p.id, answer: { k: 'chooseObjects', objs: [id] } }).events;
    expect(events.map((e) => e.e.k)).toContain('reveal');
    d.answerDefault(0);
    expect(find(t.state, t.lib, 'Test Chancellor').zone).toBe('hand');
    const mine = (s: GameState, seat: Seat): number => s.players[seat]?.pool.length ?? 0;
    d.run((s) => s.turn.active === 1 && mine(s, 1) > 0, 400);
    expect([t.state.turn.number, t.state.turn.step, mine(t.state, 1)]).toStrictEqual([1, 'main1', 1]);
    expect(t.state.delayed).toStrictEqual([]);
  });
  it('a moment nobody knows stays by hand', () => {
    const c = written('Test Odd', 'Creature — Giant', '{4}', 'You may reveal this card from your opening hand. If you do, when each opponent casts their first spell of the game, draw a card.', { pt: '3/3' });
    expect(readings(c)).toStrictEqual(['none']);
  });
});
