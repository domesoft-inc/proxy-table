// Review fixes: the questions before the first turn (opening.ts, CR 103.6, 607.2p).
import { describe, expect, it } from 'vitest';
import type { GameState, ObjId, Seat } from './state.js';
import { driver } from './testing/harness.js';
import { read, readCard, written } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { basic, commander, find } from './testing/scenario.js';
import type { Table } from './testing/harness.js';
import { newTable } from './testing/table.js';
import { viewFor } from './view.js';

const TITLE = 'taking actions with their opening hand';
const filler = (n: number): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', 'Spare Forest ' + i));
const ward = readCard('Test Ward', 'Enchantment', '{2}{U}{U}', 'If this card is in your opening hand, you may begin the game with it on the battlefield.');
const grotto = readCard('Test Grotto', 'Land', '', "If this card is in your opening hand and you're not the starting player, you may begin the game with this card on the battlefield with a luck counter on it. If you do, exile a card from your hand.\n{T}: Add {C}.");
const question = (s: GameState) => s.pending?.prompts[0];
const lead = (x: string): CardSpec => commander('Lead ' + x, '{1}', 1, 1);

/** A game whose seat 1 has these cards among its first seven or, with more lands, anywhere in its deck. */
function begun(cards: CardSpec[], seed = 5, lands = 7 - cards.length) {
  const t = newTable([[lead('A'), ...filler(7)], [lead('B'), ...cards, ...filler(lands)]], seed, { startingPlayer: 0 });
  const d = driver(t);
  d.run((s) => question(s)?.title === TITLE || s.stage === 'playing');
  return { t, d };
}
const reask = (d: ReturnType<typeof driver>, seat: Seat) => d.act(seat, { t: 'fix', op: { op: 'reaskPrompt' } });
const answer = (t: Table, d: ReturnType<typeof driver>, objs: ObjId[]) => {
  const p = question(t.state)!;
  return d.act(p.seat, { t: 'answer', prompt: p.id, answer: { k: 'chooseObjects', objs } });
};

describe('that a question comes before the first turn says nothing of a hand (CR 402.3)', () => {
  it('the same questions whether the other player drew such a card or has it in the library', () => {
    const seen = new Map<string, string>();
    for (let seed = 1; seed < 40 && seen.size < 2; seed++) {
      const { t } = begun([ward], seed, 12);
      const p = viewFor(t.state, t.lib, 0).myPrompt;
      seen.set(find(t.state, t.lib, 'Test Ward').zone, JSON.stringify({ ...p, id: '' }));
    }
    expect([...seen.keys()].sort()).toStrictEqual(['hand', 'library']);
    expect(seen.get('hand')).toBe(seen.get('library'));
    expect(seen.get('hand')).toContain(TITLE);
  });
  it('the other player is asked too with the card in their library, and the game goes on', () => {
    for (let seed = 1; seed < 40; seed++) {
      const { t, d } = begun([ward], seed, 12);
      if (find(t.state, t.lib, 'Test Ward').zone !== 'library') continue;
      d.answerDefault(0);
      expect(question(t.state)).toMatchObject({ seat: 1, private: true, body: { from: [] } });
      d.answerDefault(1);
      expect(t.state.stage).toBe('playing');
      return;
    }
    throw new Error('no such deal');
  });
  it('nobody is asked when no deck has one', () => {
    expect(begun([], 5, 12).t.state.stage).toBe('playing');
  });
});

describe('a question before the first turn can be asked again', () => {
  it("the second player's, with the same cards", () => {
    const { t, d } = begun([ward]);
    d.answerDefault(0);
    const before = question(t.state)!;
    reask(d, 1);
    expect({ ...question(t.state)!, id: '' }).toStrictEqual({ ...before, id: '' });
    reask(d, 0);
    answer(t, d, [find(t.state, t.lib, 'Test Ward').id]);
    expect([find(t.state, t.lib, 'Test Ward').zone, t.state.stage]).toStrictEqual(['battlefield', 'playing']);
  });
  it('the card to exile for what was put there, not the first question', () => {
    const { t, d } = begun([grotto]);
    d.answerDefault(0);
    answer(t, d, [find(t.state, t.lib, 'Test Grotto').id]);
    const before = question(t.state)!;
    expect(before.body).toMatchObject({ min: 1, max: 1 });
    reask(d, 1);
    expect({ ...question(t.state)!, id: '' }).toStrictEqual({ ...before, id: '' });
    d.answerDefault(1);
    expect([t.state.stage, t.state.zones.exile.length, t.state.zones.hand[1]!.length]).toStrictEqual(['playing', 1, 5]);
  });
  it("a commander's color", () => {
    const text = 'If Test Piper is your commander, choose a color before the game begins. Test Piper is the chosen color.';
    const piper: CardSpec = { ...read(written('Test Piper', 'Legendary Creature — Shapeshifter', '{5}', text, { pt: '3/3' })), commander: true };
    const t = newTable([[piper, ...filler(9)], [lead('B'), ...filler(9)]], 5, { startingPlayer: 0 });
    const d = driver(t);
    reask(d, 0);
    const p = question(t.state)!;
    expect(p).toMatchObject({ seat: 0, body: { k: 'chooseColor' } });
    d.act(0, { t: 'answer', prompt: p.id, answer: { k: 'chooseColor', color: 'R' } });
    expect(t.state.zones.hand.map((h) => h.length)).toStrictEqual([7, 7]);
  });
});
