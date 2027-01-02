// The last wordings of triggered abilities that one or two cards print (text/grammar/tailLast.ts, sameWordsFew.ts), from
// card text to the table.
import { describe, expect, it } from 'vitest';

import { advance, mainOf } from './testing/advance.js';
import { aimAt, both, countNamed, countersOf, fight, pick, readings, say } from './testing/play.js';
import type { PlayTable } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { beast, charm, now, ox, sorcery, tableOf } from './testing/wordingTable.js';
import { explainAbility } from './text/explain.js';

const TEXTS: [string, string][] = [
  ["At the beginning of each player's end step, tap all untapped creatures that player controls that didn't attack this turn. Test Thing deals damage to the player equal to the number of creatures tapped this way.", 'tapped this way'],
  ["At the beginning of your upkeep, put a +1/+1 counter on Test Thing for each card in your hand, then remove a +1/+1 counter from Test Thing for each card in target opponent's hand.", 'hand'],
  ['When Test Thing enters, you may fateseal 1.', 'top card'],
  ["Whenever you're dealt combat damage, the attacking player gains control of Test Thing and untaps it.", 'gains control'],
  ['When Test Thing dies, the base power and toughness of each creature that dealt damage to it this turn become 0/2. (This effect lasts indefinitely.)', '0/2'],
  ['Hellbent — Whenever Test Thing deals combat damage to a player, if you have no cards in hand, that player discards cards equal to the damage.', 'discard'],
  ["At the beginning of the upkeep of enchanted land's controller, destroy that land unless that player pays {1} or 1 life.", 'destroy'],
  ['Whenever you cast a kicked spell, you may have Test Thing deal damage to any target equal to the number of times that spell was kicked.', 'kicked'],
  ['Whenever Test Thing is dealt combat damage, you gain that much life and attacking player loses that much life.', 'that much life'],
  ['Whenever you discard a nonland card, you may cast it from your graveyard.', 'cast'],
  ["When Test Thing exploits a creature, return to their owners' hands all creatures your opponents control with toughness less than the exploited creature's toughness.", 'toughness less than'],
  ['Whenever a creature attacks you, it loses flanking until end of turn.', 'flanking'],
  ["Whenever Test Thing deals combat damage to a player, double its controller's life total.", 'life'],
  ['When Test Thing enters, exile a creature with the greatest power among creatures target opponent controls.', 'greatest power'],
  ["At the beginning of enchanted player's upkeep, that player exiles two cards from their graveyard.", 'graveyard'],
  ['When Test Thing enters, you gain 2 life for each foretold card you own in exile.', 'foretold'],
  ['At the beginning of your upkeep, put a quest counter on Test Thing. Then if it has two or more quest counters on it, sacrifice it. If you do, draw two cards.', 'draw two cards'],
];
const thing = (i: number, pt = '2/2'): CardSpec => beast('Test Thing', TEXTS[i]![0], pt);
const bell = (i: number): CardSpec => charm('Test Thing', TEXTS[i]![0]);
const nextMain = (t: PlayTable, seat: 0 | 1): void => { advance(t, mainOf(seat, t.sc.state.turn.number)); };
const hand = (...c: CardSpec[]) => ({ hands: [c, []] as CardSpec[][] });
describe('read, and said', () => {
  it.each(TEXTS)('%s', (text, words) => {
    const aura = /\benchanted (land|player)'s|of enchanted land/.exec(text);
    const card = aura ? charm('Test Thing', text) : beast('Test Thing', text);
    expect(readings(card).every((r) => r === 'understood')).toBe(true);
    expect(card.extra.map(explainAbility).join(' ')).toContain(words);
  });
});
describe('at the table', () => {
  it('those that stayed home are tapped, and counted', () => {
    const t = tableOf([[bell(0), ox('Test A'), ox('Test B')], []]);
    const before = t.life(0);
    nextMain(t, 1);
    expect(before - t.life(0)).toBe(2);
  });
  it('changes hands with the hit', () => {
    const t = tableOf([[bell(3)], [ox()]]);
    nextMain(t, 1);
    fight(t, [['Test Ox', 0]], []);
    expect(now(t, 'Test Thing').controller).toBe(1);
  });
  it('what killed it is small for good', () => {
    const t = tableOf([[thing(4, '1/1')], [ox('Test Ram', 5, 5)]]);
    fight(t, [['Test Thing', 1]], [['Test Ram', 'Test Thing']]);
    expect([now(t, 'Test Ram').power, now(t, 'Test Ram').toughness]).toEqual([0, 2]);
  });
  it('the one who attacks loses it, also yourself', () => {
    const t = tableOf([[thing(8, '1/9')], [ox('Test Ram', 3, 9)]]);
    const was = [t.life(0), t.life(1)];
    fight(t, [['Test Thing', 1]], [['Test Ram', 'Test Thing']]);
    expect([t.life(0) - was[0]!, t.life(1) - was[1]!]).toEqual([0, 0]);
    const u = tableOf([[thing(8, '1/9')], [ox('Test Ram', 3, 9)]]);
    nextMain(u, 1);
    const then = [u.life(0), u.life(1)];
    fight(u, [['Test Ram', 0]], [['Test Thing', 'Test Ram']]);
    expect([u.life(0) - then[0]!, u.life(1) - then[1]!]).toEqual([3, -3]);
  });
  it('a discarded card cast out of the graveyard', () => {
    for (const yes of [true, false]) {
      const t = tableOf([[bell(9)], []], hand(sorcery('Test Loss', 'Discard a card.'), ox('Test Calf')));
      t.cast(0, 'Test Loss', both(pick('Test Calf'), say(yes)));
      expect(now(t, 'Test Calf').zone).toBe(yes ? 'battlefield' : 'graveyard');
    }
  });
  it('smaller than what was given up', () => {
    const t = tableOf([[ox('Test Gift', 1, 3)], [ox('Test Small', 9, 2), ox('Test Even', 1, 3)]], hand({ ...beast('Test Thing', 'Exploit\n' + TEXTS[10]![0]) }));
    t.cast(0, 'Test Thing', both(say(true), pick('Test Gift')));
    expect([now(t, 'Test Gift').zone, now(t, 'Test Small').zone, now(t, 'Test Even').zone]).toEqual(['graveyard', 'hand', 'battlefield']);
  });
  it('twice the life', () => {
    const t = tableOf([[thing(12)], []]);
    const before = t.life(0);
    fight(t, [['Test Thing', 1]], []);
    expect(t.life(0)).toBe(2 * before);
  });
  it('the strongest of theirs', () => {
    const t = tableOf([[ox('Test Mine', 9, 9)], [ox('Test Weak', 1, 1), ox('Test Strong', 5, 1)]], hand(thing(13)));
    t.cast(0, 'Test Thing', aimAt([1]));
    expect([now(t, 'Test Strong').zone, now(t, 'Test Weak').zone, now(t, 'Test Mine').zone]).toEqual(['exile', 'battlefield', 'battlefield']);
  });
  it('sacrificed at the second counter, and only then are cards drawn', () => {
    const t = tableOf([[bell(16)], []]);
    nextMain(t, 1); nextMain(t, 0);
    expect([now(t, 'Test Thing').zone, countersOf(t, 'Test Thing', 'quest')]).toEqual(['battlefield', 1]);
    nextMain(t, 1);
    const before = t.hand(0).length;
    nextMain(t, 0);
    expect([now(t, 'Test Thing').zone, t.hand(0).length - before]).toEqual(['graveyard', 3]);
    expect(countNamed(t, 'Test Thing')).toBe(0);
  });
});
