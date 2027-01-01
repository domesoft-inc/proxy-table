// Instructions one or two cards print (text/grammar/tailFew.ts), from card text to the table.
import { describe, expect, it } from 'vitest';

import { aimAt, both, countersOf, countNamed, fight, pick, readings, say, written } from './testing/play.js';
import type { Chooser } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { basic } from './testing/scenario.js';
import { beast, now, ox, sorcery, tableOf } from './testing/wordingTable.js';
import { explainAbility } from './text/explain.js';

const TEXTS: [string, string][] = [
  ["At the beginning of your upkeep, each player reveals the top card of their library, loses life equal to that card's mana value, then puts it into their hand.", 'top card'],
  ['At the beginning of your upkeep, for each player, Test Thing deals 1 damage to that player unless they pay {B} or {3}.', '{3}'],
  ["At the beginning of each player's upkeep, that player may pay {R}{R} or 2 life. If the player does, they gain control of Test Thing.", 'gain'],
  ['When Test Thing enters, each player chooses a nonland permanent and puts a doom counter on it.', 'doom counter'],
  ["At the beginning of each player's end step, if no creatures attacked this turn, that player sacrifices a creature of their choice that they controlled since the beginning of the turn.", 'since the beginning of the turn'],
  ['When Test Thing enters, mill three cards, then return any number of artifact creature cards with total mana value 6 or less from your graveyard to the battlefield.', 'total mana value 6 or less'],
  ['When Test Thing enters, move all +1/+1 counters from all creatures onto it.', 'move all +1/+1 counters'],
  ['When Test Thing enters, move any number of +1/+1 counters from other permanents you control onto Test Thing.', 'any number of +1/+1 counters'],
  ["When Test Thing enters, pay {E}{E}. If you can't, return Test Thing to its owner's hand and you get {E}.", 'energy'],
  ['When Test Thing enters, you may have it deal 2 damage to another creature you control. If you do, draw a card.', '2 damage'],
  ["When Test Thing enters, tap two target creatures. Put a stun counter on each of those creatures you don't control.", 'stun counter'],
  ["At the beginning of each player's upkeep, that player reveals the top card of their library. If it's an artifact, creature, enchantment, or land card, the player may put it onto the battlefield.", 'that player may'],
  ['Whenever Test Thing deals combat damage to a player, that player reveals the top two cards of their library. You choose one of those cards and put it into their graveyard.', 'graveyard'],
  ['When Test Thing enters, draw two cards. Then discard two cards unless you discard an instant or sorcery card or a creature card with flying.', 'flying'],
  ["At the beginning of your upkeep, you may sacrifice an artifact, enchantment, or token. If you don't, tap Test Thing.", 'token'],
  ['At the beginning of your upkeep, the player with the lowest life total gains control of Test Thing. If two or more players are tied for lowest life total, you choose one of them, and that player gains control of Test Thing.', 'lowest life total'],
  ['When Test Thing enters, discard any number of creature cards. For each card discarded this way, put two +1/+1 counters on Test Thing.', 'for each card discarded this way'],
  ['When Test Thing enters, destroy up to X target artifacts without mana abilities, where X is the number of Vampires you control.', 'mana abilities'],
  ["When Test Thing dies during combat, it deals 6 damage to each creature it blocked this combat.", '6 damage'],
  ["When Test Thing enters, count the number of +1/+1 counters on creatures you control. Creatures your opponents control with power less than or equal to that number can't block this turn.", "can't block"],
  ["Whenever Test Thing attacks and isn't blocked, you may have it deal 1 damage to target creature. If you do, prevent all combat damage Test Thing would deal this turn.", 'prevent'],
  ["Whenever Test Thing attacks, if it's modified, you may have it deal damage equal to its power to you and any target.", 'any target'],
  ['Whenever you roll a 1 or 2, put that many +1/+1 counters on Test Thing.', '+1/+1 counter'],
  ['When Test Thing enters, you may discard any number of land cards. Put that many +1/+1 counters on Test Thing and draw that many cards.', 'Draw a card for each'],
  ["When Test Thing enters, if tribute wasn't paid, it gains haste and \"When this creature dies, return it to its owner's hand.\"", 'haste'],
  ['At the beginning of your upkeep, if Test Thing has five or more charge counters on it, remove all of them from it and create that many 3/1 red Elemental creature tokens with haste. Exile them at the beginning of the next end step.', 'charge counters'],
  ['At the beginning of your end step, you may reveal your hand and put all land cards from it onto the battlefield. If you do, discard your hand.', 'each land'],
];
describe('read, and said', () => {
  it.each(TEXTS)('%s', (text, words) => {
    const card = beast('Test Thing', text);
    expect(readings(card)).toEqual(['understood']);
    expect(explainAbility(card.extra[0]!)).toContain(words);
  });
  it.each(['When Test Thing enters, each player chooses a permanent and puts a doom counter on them.', 'At the beginning of your upkeep, the player with the lowest life total gains control of Test Thing.',
    'When Test Thing enters, move all +1/+1 counters from target creature you like onto it.'])('not read: %s', (text) => expect(readings(beast('Test Thing', text))).not.toEqual(['understood']));
});

const call = (text: string): CardSpec => beast('Test Thing', text, '2/2');
const cast = (mine: CardSpec[], theirs: CardSpec[], text: string, choose?: Chooser, more: Parameters<typeof tableOf>[1] = {}) => {
  const t = tableOf([mine, theirs], { hands: [[call(text), ...(more.hands?.[0] as CardSpec[] | undefined ?? [])], (more.hands?.[1] as CardSpec[] | undefined) ?? []], ...(more.libraries ? { libraries: more.libraries } : {}), ...(more.graveyards ? { graveyards: more.graveyards } : {}) });
  t.cast(0, 'Test Thing', choose);
  return t;
};
describe('at the table', () => {
  it('each player loses life for their own top card and takes it', () => {
    const t = cast([], [], "When Test Thing enters, each player reveals the top card of their library, loses life equal to that card's mana value, then puts it into their hand.", undefined, { libraries: [[ox('Test Ox'), basic('Forest', 'A')], [beast('Test Big', ''), basic('Forest', 'B')]] });
    expect([t.life(0), t.life(1)]).toEqual([t.life(1), t.life(0)]);
    expect(t.names(t.hand(0))).toContain('Test Ox');
    expect(t.names(t.hand(1))).toContain('Test Big');
  });
  it('damage to each player who pays neither', () => {
    const before = tableOf([[], []]);
    const t = cast([], [], 'When Test Thing enters, for each player, Test Thing deals 1 damage to that player unless they pay {B} or 2 life.', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: false } : undefined));
    expect([before.life(0) - t.life(0), before.life(1) - t.life(1)]).toEqual([1, 1]);
  });
  it('each player puts a counter on a permanent of their choice', () => {
    const t = cast([], [], 'When Test Thing enters, each player chooses a nonland permanent and puts a doom counter on it.', pick('Test Thing'));
    expect(countersOf(t, 'Test Thing', 'doom')).toBe(2);
  });
  it('artifact creature cards back, no more than mana value 6 together', () => {
    const robot = (n: number): CardSpec => written('Test Robot ' + n, 'Artifact Creature — Robot', '{3}', '', { pt: '1/1' });
    const t = cast([], [], 'When Test Thing enters, return any number of artifact creature cards with total mana value 6 or less from your graveyard to the battlefield.', pick('Test Robot 1', 'Test Robot 2'), { graveyards: [[robot(1), robot(2), robot(3)], []] });
    expect([1, 2, 3].map((n) => countNamed(t, 'Test Robot ' + n))).toEqual([1, 1, 0]);
  });
  it('counters from all creatures come onto it at once, or as many as its controller likes from its own', () => {
    const grown = (t: ReturnType<typeof tableOf>): void => { t.sc.find('Test Ox').counters['+1/+1'] = 2; t.sc.find('Test Elk').counters['+1/+1'] = 3; };
    for (const [text, answer, want] of [['move all +1/+1 counters from all creatures onto it', undefined, [5, 0, 0]], ['move any number of +1/+1 counters from other permanents you control onto Test Thing', (p: { body: { k: string } }) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n: 1 } : undefined), [1, 1, 3]]] as const) {
      const t = tableOf([[ox()], [ox('Test Elk')]], { hands: [[call('When Test Thing enters, ' + text + '.')], []] });
      grown(t);
      t.cast(0, 'Test Thing', answer as Chooser | undefined);
      expect(['Test Thing', 'Test Ox', 'Test Elk'].map((n) => countersOf(t, n))).toEqual(want);
    }
  });
  it('energy paid when it is there, else back to the hand with one', () => {
    for (const [have, stays, left] of [[3, 1, 1], [1, 0, 2]] as const) {
      const t = tableOf([[]], { hands: [[call("When Test Thing enters, pay {E}{E}. If you can't, return Test Thing to its owner's hand and you get {E}.")], []] });
      t.sc.state.players[0]!.counters.energy = have;
      t.cast(0, 'Test Thing');
      expect([countNamed(t, 'Test Thing'), t.sc.state.players[0]!.counters.energy]).toEqual([stays, left]);
    }
  });
  it('damage to another creature of yours, chosen as it is done', () => {
    const t = cast([ox()], [], 'When Test Thing enters, you may have it deal 2 damage to another creature you control. If you do, draw a card.', both(say(true), pick('Test Ox')));
    expect([countNamed(t, 'Test Ox'), t.hand(0).length]).toEqual([0, 1]);
  });
  it('stun counters only on those of others', () => {
    const t = cast([ox()], [ox('Test Elk')], "When Test Thing enters, tap two target creatures. Put a stun counter on each of those creatures you don't control.", aimAt(['Test Ox', 'Test Elk']));
    expect([countersOf(t, 'Test Ox', 'stun'), countersOf(t, 'Test Elk', 'stun')]).toEqual([0, 1]);
  });
  it('one of two cards of a library buried', () => {
    const t = tableOf([[call('Whenever Test Thing deals combat damage to a player, that player reveals the top two cards of their library. You choose one of those cards and put it into their graveyard.')], []], { libraries: [[basic('Forest', 'A')], [ox('Test Ox'), ox('Test Elk'), ox('Test Deer')]] });
    fight(t, [['Test Thing', 1]], [], pick('Test Elk'));
    expect(t.names(t.sc.state.zones.graveyard[1]!)).toEqual(['Test Elk']);
    expect(t.names(t.sc.state.zones.library[1]!.slice(0, 2)).sort()).toEqual(['Test Deer', 'Test Ox']);
  });
  it('two cards discarded, or one of the right kind', () => {
    const text = 'When Test Thing enters, discard two cards unless you discard an instant or sorcery card or a creature card with flying.';
    const hand = [written('Test Bird', 'Creature — Bird', '{1}', 'Flying', { pt: '1/1' }), ox('Test A'), ox('Test B')];
    expect(cast([], [], text, both(say(true), pick('Test Bird')), { hands: [hand, []] }).hand(0)).toHaveLength(2);
    expect(cast([], [], text, undefined, { hands: [hand.slice(1), []] }).hand(0)).toHaveLength(0);
  });
  it('two counters for each creature card discarded', () => {
    const t = cast([], [], 'When Test Thing enters, discard any number of creature cards. For each card discarded this way, put two +1/+1 counters on Test Thing.', pick('Test A', 'Test B'), { hands: [[ox('Test A'), ox('Test B'), sorcery('Test Rite', 'Draw a card.')], []] });
    expect([countersOf(t, 'Test Thing'), t.names(t.hand(0))]).toEqual([4, ['Test Rite']]);
  });
  it('as many counters and cards as cards discarded', () => {
    const t = cast([], [], 'When Test Thing enters, you may discard any number of land cards. Put that many +1/+1 counters on Test Thing and draw that many cards.', both(say(true), pick('Test F1', 'Test F2')), { hands: [[basic('Forest', 'Test F1'), basic('Forest', 'Test F2'), ox('Test A')], []] });
    expect([countersOf(t, 'Test Thing'), t.hand(0).length]).toEqual([2, 3]);
  });
  it('as many tokens as counters removed', () => {
    const t = tableOf([[written('Test Furnace', 'Artifact', '{1}', '{1}: Remove all charge counters from Test Furnace and create that many 3/1 red Elemental creature tokens with haste.')]]);
    t.sc.find('Test Furnace').counters.charge = 3;
    t.activate(0, 'Test Furnace', 0);
    expect([countersOf(t, 'Test Furnace', 'charge'), countNamed(t, 'Elemental')]).toEqual([0, 3]);
  });
  it('the player with the least life takes it', () => {
    const text = 'the player with the lowest life total gains control of Test Thing. If two or more players are tied for lowest life total, you choose one of them, and that player gains control of Test Thing.';
    const t = tableOf([[], []], { hands: [[call('When Test Thing enters, ' + text)], []] });
    t.sc.state.players[1]!.life = 5;
    t.cast(0, 'Test Thing');
    expect(now(t, 'Test Thing').controller).toBe(1);
  });
  it('damage to what it blocked as it dies in combat', () => {
    const t = tableOf([[ox('Test Giant', 5, 5), ox('Test Ogre', 5, 7)], [call('When Test Thing dies during combat, it deals 6 damage to each creature it blocked this combat.')]]);
    fight(t, [['Test Giant', 1], ['Test Ogre', 1]], [['Test Thing', 'Test Giant']]);
    expect([countNamed(t, 'Test Giant'), countNamed(t, 'Test Ogre'), countNamed(t, 'Test Thing')]).toEqual([0, 1, 0]);
  });
});
