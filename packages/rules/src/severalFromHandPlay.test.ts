// So many cards chosen from a hand that is looked at or revealed (CR 608.2d, 609.3): discarded, or put on top of the library (CR 401.4).
import { expect, it } from 'vitest';
import { both, aimAt, pick, playTable, readCard, readings, written } from './testing/play.js';
import { explainAbility } from './text/explain.js';
import { creature } from './testing/scenario.js';

const cards = ['Test Elk', 'Test Wolf', 'Test Bear'].map((n) => creature(n, '{1}', 1, 1));
const play = (text: string, names: string[], hand = cards, x?: number) => {
  const t = playTable({ pools: ['BBB', ''], hands: [[readCard('Test Probe', 'Sorcery', x === undefined ? '{B}' : '{X}{B}', text)], hand], libraries: [[], [creature('Test Top', '{1}', 1, 1)]] });
  t.cast(0, 'Test Probe', both((p) => (p.body.k === 'x' && x !== undefined ? { k: 'x', x } : undefined), aimAt([1]), pick(...names)));
  return t;
};

it('two are discarded, chosen by the one who looks', () => {
  const t = play("Look at target opponent's hand and choose two cards from it. That player discards those cards.", ['Test Elk', 'Test Bear']);
  expect([t.names(t.hand(1)), t.asked.filter((p) => p.body.k === 'chooseObjects').map((p) => p.seat)]).toEqual([['Test Wolf'], [0]]);
  expect(t.names(t.sc.state.zones.graveyard[1]!).sort()).toEqual(['Test Bear', 'Test Elk']);
});
const X = "Look at target opponent's hand and choose X cards from it. That player discards those cards.";
it('X of them; all there are when the hand holds fewer', () => {
  expect(play(X, ['Test Wolf'], cards, 1).hand(1)).toHaveLength(2);
  expect(play(X, ['Test Elk'], cards.slice(0, 1), 2).hand(1)).toHaveLength(0);
});
it('X as the text defines it', () => {
  const t = play("Look at target opponent's hand and choose X cards from it, where X is the number of cards in your graveyard. That player discards those cards.", []);
  expect(t.hand(1)).toHaveLength(3);
});
it('up to two may be none', () => {
  const t = play("Look at target player's hand and choose up to two cards from it. That player discards those cards.", []);
  expect(t.hand(1).length).toBeGreaterThanOrEqual(1);
  expect(t.asked.find((p) => p.body.k === 'chooseObjects')?.body).toMatchObject({ min: 0, max: 2 });
});
it('two on top of the library', () => {
  const t = play("Look at target player's hand and choose two cards from it. Put them on top of that player's library in any order.", ['Test Elk', 'Test Wolf']);
  expect([t.names(t.hand(1)), t.names(t.sc.state.zones.library[1]!).slice(-2).sort()]).toEqual([['Test Bear'], ['Test Elk', 'Test Wolf']]);
});
it.each(["Look at target player's hand and choose two cards from it. Put them on the bottom of that player's library.", "Look at target player's hand and choose two happy cards from it. That player discards those cards."])('not: %s', (text) => {
  expect(readings(written('Test Odd', 'Sorcery', '{1}', text))).not.toEqual(['understood']);
});
it('is said so', () => {
  const said = (text: string) => explainAbility(readCard('Test Said', 'Sorcery', '{1}', text).extra[0] ?? readCard('Test Said', 'Sorcery', '{1}', text).abilities[0]!);
  expect(said("Look at target player's hand and choose up to two cards from it. That player discards those cards.")).toBe("Look at target player's hand. Choose up to 2 cards from it. Target player discards those cards.");
});
