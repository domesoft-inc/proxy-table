// "with mana value less than or equal to ..." an amount the ability works out as its targets are
// chosen (CR 601.2c, 608.2b), with invented cards.
import { describe, expect, it } from 'vitest';
import { aimAt, both, fight, pick, playTable, readCard, readings, say, written } from './testing/play.js';
import { placed } from './testing/scenario.js';

const beast = (name: string, cost = '{1}', text = '', pt = '3/3') => readCard(name, 'Creature — Beast', cost, text, pt);
const read = (text: string, type = 'Creature — Test') => readings(written('Test Reader', type, '{1}', text, { pt: '1/1' }));

describe('mana value against an amount', () => {
  it("\"X or less, where X is this creature's power\": only cards it covers can be chosen", () => {
    const caller = beast('Test Caller', '{1}', "{T}: Return target creature card with mana value X or less from your graveyard to the battlefield, where X is this creature's power.", '2/2');
    const t = playTable({ battlefield: [[placed(caller, { sick: false })], []], graveyards: [[beast('Test Cheap', '{2}'), beast('Test Dear', '{3}')], []] });
    t.activate(0, 'Test Caller', 0, aimAt(['Test Cheap']));
    expect([t.sc.find('Test Cheap').zone, t.sc.find('Test Dear').zone]).toStrictEqual(['battlefield', 'graveyard']);
    const again = playTable({ battlefield: [[placed(caller, { sick: false })], []], graveyards: [[beast('Test Dear', '{3}')], []] });
    expect(() => again.activate(0, 'Test Caller', 0, aimAt(['Test Dear']))).toThrow();
  });
  it("\"equal to that spell's mana value\": of the spell cast", () => {
    const echo = beast('Test Echoer', '{1}', "Whenever you cast a noncreature spell, you may return target creature card with mana value equal to that spell's mana value from your graveyard to your hand.");
    const t = playTable({ battlefield: [[echo], []], hands: [[readCard('Test Spark', 'Sorcery', '{1}{R}', 'You gain 1 life.')], []], graveyards: [[beast('Test One', '{1}'), beast('Test Two', '{2}')], []] });
    t.cast(0, 'Test Spark', both(aimAt(['Test Two']), say(true)));
    expect(t.names(t.hand(0))).toStrictEqual(['Test Two']);
  });
  it('"less than or equal to that damage" from the hand', () => {
    const t = playTable({ battlefield: [[placed(beast('Test Raider', '{1}', 'Whenever this creature deals combat damage to a player, you may put a permanent card with mana value less than or equal to that damage from your hand onto the battlefield.', '2/2'), { sick: false })], []], hands: [[beast('Test Small', '{2}'), beast('Test Large', '{3}')], []] });
    fight(t, [['Test Raider', 1]], [], both(pick('Test Small'), say(true)));
    expect([t.sc.find('Test Small').zone, t.sc.find('Test Large').zone]).toStrictEqual(['battlefield', 'hand']);
  });
  it('"another target card" after a death is not the card of the creature that died', () => {
    const mourner = beast('Test Mourner', '{1}', 'Whenever a creature you control with a counter on it dies, return another target permanent card with mana value less than or equal to the number of counters on that creature from your graveyard to your hand.');
    const kill = readCard('Test End', 'Sorcery', '{B}', 'Destroy target creature.');
    const hand = (old: ReturnType<typeof beast>[]) => {
      const t = playTable({ battlefield: [[mourner, placed(beast('Test Marked', '{2}'), { counters: { '+1/+1': 2 } })], []], hands: [[kill], []], graveyards: [[...old, beast('Test Dear', '{3}')], []] });
      t.cast(0, 'Test End', (p, x) => (p.body.k === 'targets' ? aimAt([t.sc.find('Test Marked').zone === 'battlefield' ? 'Test Marked' : 'Test Old'])(p, x) : undefined));
      expect(t.sc.find('Test Marked').zone).toBe('graveyard');
      return t.names(t.hand(0));
    };
    expect(hand([beast('Test Old', '{2}')])).toStrictEqual(['Test Old']);
    expect(hand([])).toStrictEqual([]);
  });
  it('reads the wordings, and leaves what nothing can work out', () => {
    for (const text of [
      'Whenever this creature deals combat damage to a player, you may return target creature card with mana value X or less from your graveyard to the battlefield, where X is the amount of damage this creature dealt to that player.',
      'At the beginning of your end step, return up to one target creature card with mana value less than or equal to the amount of life you lost this turn from your graveyard to the battlefield.',
    ]) expect(read(text), text).toStrictEqual(['understood']);
    for (const text of [
      "Creatures with mana value less than or equal to this creature's power can't block.",
      "Whenever a creature with mana value less than or equal to this creature's power enters, draw a card.",
      'When this creature enters, return target creature card with mana value less than or equal to that damage from your graveyard to your hand.',
      'Whenever this creature attacks, return target creature card with mana value X or less from your graveyard to your hand.',
    ]) expect(read(text), text).not.toStrictEqual(['understood']);
  });
});
