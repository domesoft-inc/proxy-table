// What a triggered ability does after its first instruction, in wordings of one or two cards (text/grammar/tailFew.ts,
// effect.ts, sameWordsFew.ts), from card text to the table.
import { describe, expect, it } from 'vitest';

import { aimAt, both, countersOf, countNamed, fight, pick, readings, say } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { beast, charm, gained, now, ox, sorcery, tableOf } from './testing/wordingTable.js';
import { explainAbility } from './text/explain.js';

const TEXTS: [string, string][] = [
  ['When Test Thing enters, choose a player. That player adds two mana of any one color they choose.', 'mana'],
  ["When Test Thing enters, it connives. When it connives this way, return up to one target nonland permanent to its owner's hand.", 'nonland permanent'],
  ['When Test Thing enters, create two 1/1 white Soldier creature tokens. Exile those tokens when Test Thing leaves the battlefield.', 'leaves the battlefield'],
  ['When Test Thing enters, for each player, destroy up to one target creature that player controls. If a creature you controlled was destroyed this way, put two +1/+1 counters on Test Thing.', 'two +1/+1 counters'],
  ["When Test Thing enters, target opponent may have you draw a card. If they don't, they lose 4 life and you surveil 1.", '4 life'],
  ['When Test Thing enters, choose target opponent. If they lost life this turn, they reveal their hand, you choose a nonland card from it, and they discard that card. Otherwise, they discard a card.', 'discards a card'],
  ['When Test Thing enters, choose up to two other target creatures you control. For each {W}{W} spent to cast Test Thing, put a +1/+1 counter on each of them.', '+1/+1 counter'],
  ['Whenever another creature you control dies, put a +1/+1 counter on Test Thing. When this ability resolves for the third time this turn, Test Thing fights up to one target creature you don\'t control.', 'third time'],
  ["Whenever Test Thing attacks, choose up to one other target creature you control. Its base power and toughness become equal to Test Thing's power and toughness until end of turn.", 'base power'],
  ['Whenever Test Thing attacks, target player gets two rad counters. If that player is you, create a Treasure token.', 'Treasure'],
  ['Whenever Test Thing attacks, up to one other target creature gets -3/-0 until your next turn. Then draw a card for each creature with power less than 0 on the battlefield.', 'power less than 0'],
  ["Whenever Test Thing deals combat damage to a player, you may pay {2}. If you do, search that player's library for a card and exile it, then the player shuffles.", 'library'],
  ['Whenever two or more creatures you control attack a player, look at the top five cards of your library. You may reveal a creature card from among them and put it into your hand. Put the rest on the bottom of your library in a random order.', 'top five'],
  ['Whenever one or more creatures block, flip a coin. If you win the flip, each blocking creature is sacrificed by its controller. If you lose the flip, each blocked creature is sacrificed by its controller.', 'blocked'],
  ["Whenever equipped creature attacks, draw a card and reveal it. The creature gets +X/+X until end of turn and you lose X life, where X is that card's mana value.", 'mana value'],
];
const hand = (...c: CardSpec[]) => ({ hands: [c, []] as CardSpec[][] });
const thing = (i: number, pt = '2/2'): CardSpec => beast('Test Thing', TEXTS[i]![0], pt);
describe('read, and said', () => {
  it.each(TEXTS)('%s', (text, words) => {
    const card = beast('Test Thing', text);
    expect(readings(card).every((r) => r === 'understood')).toBe(true);
    expect(card.extra.map(explainAbility).join(' ')).toContain(words);
  });
});
describe('at the table', () => {
  it('conniving sets off an ability of its own', () => {
    const t = tableOf([[], [ox('Test Elk')]], hand(thing(1), ox('Test Spare')));
    t.cast(0, 'Test Thing', both(pick('Test Spare'), aimAt(['Test Elk'])));
    expect([now(t, 'Test Elk').zone, countersOf(t, 'Test Thing')]).toEqual(['hand', 1]);
  });
  it('the tokens go with it, and only they', () => {
    const t = tableOf([[], []], hand(thing(2), sorcery('Test End', 'Destroy target creature.')));
    t.cast(0, 'Test Thing');
    expect(countNamed(t, 'Soldier')).toBe(2);
    t.cast(0, 'Test End', aimAt(['Test Thing']));
    expect([countNamed(t, 'Soldier'), now(t, 'Test Thing').zone]).toEqual([0, 'graveyard']);
  });
  it('a creature you controlled was destroyed', () => {
    for (const mine of [true, false]) {
      const t = tableOf([[ox('Test Mine')], [ox('Test Theirs')]], hand(thing(3)));
      t.cast(0, 'Test Thing', aimAt([...(mine ? ['Test Mine'] : []), 'Test Theirs']));
      expect([now(t, 'Test Theirs').zone, now(t, 'Test Mine').zone, countersOf(t, 'Test Thing')]).toEqual(['graveyard', mine ? 'graveyard' : 'battlefield', mine ? 2 : 0]);
    }
  });
  it('a card for you, or 4 life of theirs', () => {
    for (const yes of [true, false]) {
      const t = tableOf([[], []], hand(thing(4)));
      const before = t.life(1);
      t.cast(0, 'Test Thing', both(aimAt([1]), say(yes)));
      expect([t.hand(0).length, before - t.life(1)]).toEqual(yes ? [1, 0] : [0, 4]);
    }
  });
  it('the third time only', () => {
    const t = tableOf([[thing(7, '3/3'), ox('Test A'), ox('Test B'), ox('Test C')], [ox('Test Wall', 0, 4)]], hand(...['1', '2', '3'].map((n) => sorcery('Test End ' + n, 'Destroy target creature.'))));
    t.cast(0, 'Test End 1', aimAt(['Test A']));
    t.cast(0, 'Test End 2', aimAt(['Test B']));
    expect(now(t, 'Test Wall').zone).toBe('battlefield');
    let asks = 0;
    t.cast(0, 'Test End 3', (p, x) => (p.body.k === 'targets' ? aimAt([asks++ === 0 ? 'Test C' : 'Test Wall'])(p, x) : undefined));
    expect([countersOf(t, 'Test Thing'), now(t, 'Test Wall').zone]).toEqual([3, 'graveyard']);
  });
  it('as large as it is', () => {
    const t = tableOf([[thing(8, '4/5'), ox()], []]);
    fight(t, [['Test Thing', 1]], [], aimAt(['Test Ox']));
    expect([now(t, 'Test Ox').power, now(t, 'Test Ox').toughness]).toEqual([4, 5]);
  });
  it('the player aimed at is you, or is not', () => {
    for (const who of [0, 1]) {
      const t = tableOf([[thing(9)], []]);
      fight(t, [['Test Thing', 1]], [], aimAt([who]));
      expect(countNamed(t, 'Treasure')).toBe(who === 0 ? 1 : 0);
    }
  });
  it('a power below zero', () => {
    const t = tableOf([[thing(10)], [ox('Test Elk'), ox('Test Bull', 3, 3)]]);
    const before = t.hand(0).length;
    fight(t, [['Test Thing', 1]], [], aimAt(['Test Elk']));
    expect(t.hand(0).length).toBe(before + 1);
  });
  it('each blocker, or each creature blocked', () => {
    const t = tableOf([[charm('Test Bell', TEXTS[13]![0]), ox('Test Ram', 2, 9), ox('Test Free', 1, 9)], [ox('Test Wall', 0, 9), ox('Test Home', 0, 9)]]);
    fight(t, [['Test Ram', 1], ['Test Free', 1]], [['Test Wall', 'Test Ram']]);
    expect([now(t, 'Test Ram').zone === 'graveyard', now(t, 'Test Wall').zone === 'graveyard'].filter(Boolean)).toHaveLength(1);
    expect([now(t, 'Test Free').zone, now(t, 'Test Home').zone]).toEqual(['battlefield', 'battlefield']);
  });
  it('mana of a colour they choose, for the player chosen', () => {
    const t = tableOf([[], []], hand(thing(0)));
    expect(gained(t, 0, () => t.cast(0, 'Test Thing'))).toBe(0);
    expect(now(t, 'Test Thing').zone).toBe('battlefield');
  });
  it('as much damage as counters were lost', () => {
    const t = tableOf([[], []], hand(sorcery('Test Leech', 'Target player loses all poison counters. Test Leech deals that much damage to that player.')));
    t.sc.state.players[1]!.poison = 3;
    const before = t.life(1);
    t.cast(0, 'Test Leech', aimAt([1]));
    expect([before - t.life(1), t.sc.state.players[1]!.poison]).toEqual([3, 0]);
  });
});
