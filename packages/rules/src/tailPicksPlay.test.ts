// Wordings of one or two cards whose instruction picks something: one of several things the event was about, the
// strongest of each opponent, a payment of half a life (text/grammar/tailFew.ts), from card text to the table.
import { describe, expect, it } from 'vitest';

import { aimAt, both, countersOf, countNamed, fight, pick, readings, say, written } from './testing/play.js';
import type { Chooser } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { basic } from './testing/scenario.js';
import { beast, charm, instant, now, ox, sorcery, tableOf } from './testing/wordingTable.js';
import { explainAbility } from './text/explain.js';

const TEXTS: [string, string][] = [
  ["At the beginning of each player's upkeep, that player taps an untapped artifact, creature, or land they control for each fade counter on Test Thing.", 'fade counter'],
  ['When Test Thing enters, for each opponent, choose a creature with the greatest power among creatures that player controls. Destroy those creatures.', 'greatest power'],
  ['When you cast this spell, any player may pay half their life, rounded up. If a player does, counter Test Thing.', 'half'],
  ['Whenever a player casts a spell, counter it if a card with the same name is in a graveyard or a nontoken permanent with the same name is on the battlefield.', 'same name'],
  ['Whenever a nontoken creature you control enters, if Test Thing has counters on it, put the same number of each kind of counter on that creature.', 'counter'],
  ["Whenever one or more creatures you control attack, create a token that's a copy of one of them.", 'choose one of them'],
  ['Whenever one or more creatures you control deal combat damage to a player, put a +1/+1 counter on one of them.', 'choose one of them'],
  ["Whenever one or more attacking creatures you control die, you may return one of them to the battlefield tapped under its owner's control with a flying counter on it. Do this only once each turn.", 'choose one of them'],
  ["Whenever one or more creatures you control deal combat damage to a player, you may return one of them to its owner's hand.", 'choose one of them'],
  ['When Test Thing dies, it deals damage equal to its power divided as you choose among any number of targets.', 'divided'],
  ['Whenever you cast an instant or sorcery spell from your hand, if Test Thing attacked this turn, that spell gains rebound.', 'rebound'],
  ['At the beginning of combat on your turn, choose flying or indestructible at random. Test Thing gains that ability until end of turn.', 'at random'],
  ["At the beginning of your upkeep, Test Thing's base toughness becomes equal to 1 plus the number of creature cards in your graveyard.", 'base toughness'],
  ["Whenever you cast an instant or sorcery spell, you may have Test Thing's base power and toughness become 4/1 or 1/4 until end of turn.", '1/4'],
  ['Whenever Test Thing attacks, defending player chooses a nonland card in your graveyard. Return that card to your hand.', 'defending player chooses'],
  ['At the beginning of your end step, target enchantment deals damage equal to its mana value to its controller unless that player sacrifices it.', 'mana value'],
  ['When Test Thing enters, you may cast an instant or sorcery spell with mana value less than or equal to the number of Spirits you control from a graveyard without paying its mana cost. If that spell would be put into a graveyard, exile it instead.', 'Spirit'],
  ["At the beginning of combat on each opponent's turn, that player may exile a card from their graveyard. If the player doesn't, creatures they control can't attack you this turn.", 'exile'],
  ["At the beginning of your upkeep, target opponent may exile a card from their graveyard. If that player doesn't, you may draw a card.", 'target opponent'],
  ['Whenever Test Thing attacks, Test Thing and up to one other target creature you control both gain your choice of first strike or lifelink until end of turn.', 'first strike or lifelink'],
  ["When Test Thing dies, return any number of other creature cards with total power X or less from your graveyard to the battlefield, where X is Test Thing's power. Exile Test Thing.", 'total power'],
];
describe('read, and said', () => {
  it.each(TEXTS)('%s', (text, words) => {
    const card = beast('Test Thing', text);
    expect(readings(card)).toEqual(['understood']);
    expect(explainAbility(card.extra[0]!)).toContain(words);
  });
});

const hand = (...c: CardSpec[]) => ({ hands: [c, []] as CardSpec[][] });
describe('at the table', () => {
  it('the strongest creature of each opponent', () => {
    const t = tableOf([[ox('Test Own', 9, 9)], [ox('Test Small', 1, 1), ox('Test Large', 5, 5)]], hand(beast('Test Thing', TEXTS[1]![0])));
    t.cast(0, 'Test Thing');
    expect(['Test Own', 'Test Small', 'Test Large'].map((n) => countNamed(t, n))).toEqual([1, 1, 0]);
  });
  it('half of the life of whoever pays it, and the spell is countered', () => {
    const t = tableOf([[], []], hand(beast('Test Thing', TEXTS[2]![0])));
    t.sc.state.players[1]!.life = 15;
    const mine = t.life(0);
    t.cast(0, 'Test Thing', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: p.seat === 1 } : p.body.k === 'pay' ? { k: 'pay', plan: p.seat === 1 ? p.body.plan : null } : undefined));
    expect([t.life(0) - mine, t.life(1), countNamed(t, 'Test Thing')]).toEqual([0, 7, 0]);
  });
  it('a second spell of the same name is countered', () => {
    const t = tableOf([[charm('Test Thing', TEXTS[3]![0])], []], { ...hand(sorcery('Test Gift', 'You gain 2 life.'), sorcery('Test Other', 'You gain 3 life.')), graveyards: [[], [sorcery('Test Gift', 'You gain 2 life.')]] });
    const before = t.life(0);
    t.d.act(0, { t: 'cast', obj: t.sc.all('Test Gift', { zone: 'hand' })[0]!.id, face: 'front' });
    t.settle();
    t.cast(0, 'Test Other');
    expect(t.life(0) - before).toBe(3);
  });
  it('as many counters as it has itself', () => {
    const t = tableOf([[charm('Test Thing', TEXTS[4]![0])], []], hand(ox()));
    Object.assign(t.sc.find('Test Thing').counters, { '+1/+1': 2, shield: 1 });
    t.cast(0, 'Test Ox');
    expect([countersOf(t, 'Test Ox'), countersOf(t, 'Test Ox', 'shield'), countersOf(t, 'Test Thing')]).toEqual([2, 1, 2]);
  });
  it('a counter on one of those that dealt damage', () => {
    const t = tableOf([[charm('Test Thing', TEXTS[6]![0]), ox('Test A'), ox('Test B'), ox('Test C')], []]);
    fight(t, [['Test A', 1], ['Test B', 1]], [], pick('Test B'));
    expect(['Test A', 'Test B', 'Test C'].map((n) => countersOf(t, n))).toEqual([0, 1, 0]);
  });
  it('one of the two abilities, by chance', () => {
    const t = tableOf([[], []], hand(beast('Test Thing', TEXTS[11]![0].replace('At the beginning of combat on your turn', 'When Test Thing enters'))));
    t.cast(0, 'Test Thing');
    expect(now(t, 'Test Thing').abilities.filter((a) => a.ir.kind === 'keyword')).toHaveLength(1);
  });
  it('one of two sizes', () => {
    const t = tableOf([[beast('Test Thing', TEXTS[13]![0])], []], hand(instant('Test Spark', 'You gain 1 life.')));
    t.cast(0, 'Test Spark', both(say(true), (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [1] } : undefined)));
    expect([now(t, 'Test Thing').power, now(t, 'Test Thing').toughness]).toEqual([1, 4]);
  });
  it('a card of your graveyard picked by the defending player', () => {
    const t = tableOf([[beast('Test Thing', TEXTS[14]![0])], []], { graveyards: [[ox('Test A'), ox('Test B'), basic('Forest', 'Test Wood')], []] });
    fight(t, [['Test Thing', 1]], [], pick('Test B'));
    expect(t.names(t.hand(0))).toContain('Test B');
  });
  it('a spell from any graveyard, no dearer than the Spirits', () => {
    const t = tableOf([[beast('Test Ghost', '', '1/1', 'Spirit')], []], { ...hand(beast('Test Thing', TEXTS[16]![0])), graveyards: [[], [instant('Test Spark', 'You gain 3 life.'), written('Test Blaze', 'Sorcery', '{3}', 'You gain 9 life.')]] });
    const before = t.life(0);
    t.cast(0, 'Test Thing', both(say(true), pick('Test Spark')));
    expect([t.life(0) - before, t.names(t.sc.state.zones.exile)]).toEqual([3, ['Test Spark']]);
  });
  it('a card of their graveyard, or you draw', () => {
    for (const [yard, drawn] of [[[ox('Test A')], 0], [[], 1]] as const) {
      const t = tableOf([[], []], { ...hand(beast('Test Thing', TEXTS[18]![0].replace('At the beginning of your upkeep', 'When Test Thing enters'))), graveyards: [[], [...yard]] });
      t.cast(0, 'Test Thing', both(aimAt([1]), say(true)) as Chooser);
      expect(t.hand(0)).toHaveLength(drawn);
    }
  });
});
