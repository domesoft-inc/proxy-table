// "The power of the creature exiled this way" and "of the card returned this way" (CR 608.2h), "counter target spell unless its
// controller pays {2}. If they do, ..." (CR 118.12a), "when target creature dies this turn" (CR 601.2c, 603.7c), and
// "choose hexproof or indestructible. Creatures you control gain that ability until end of turn" (CR 608.2d).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { isAutomatic } from './effects/automatic.js';
import type { PlayTable } from './testing/play.js';
import { aimAt, countersOf, playTable, readCard, say, written } from './testing/play.js';
import { creature, sorcery } from './testing/scenario.js';

const byHand = (text: string) => written('Test Page', 'Instant', '{0}', text).extra.some((a) => !isAutomatic(a));
const zap = () => readCard('Test Zap', 'Instant', '{0}', '~ deals 9 damage to target creature.');

describe('a stat of what was moved this way', () => {
  it('of the creature exiled, as it last was on the battlefield', () => {
    const t = playTable({ hands: [[readCard('Test Thirst', 'Instant', '{0}', 'Exile target creature. Put X +1/+1 counters on target creature you control, where X is the power of the creature exiled this way.')], []], battlefield: [[creature('Own Elk', '{G}', 1, 1)], [creature('Big Elk', '{G}', 4, 5)]] });
    t.cast(0, 'Test Thirst', aimAt(['Big Elk'], ['Own Elk']));
    expect(countersOf(t, 'Own Elk')).toBe(4);
  });
  it('of the card returned, not of the creature aimed at', () => {
    const t = playTable({ hands: [[readCard('Test Renewal', 'Instant', '{0}', 'Return target creature card from your graveyard to your hand. Target creature gets -X/-X until end of turn, where X is the toughness of the card returned this way.')], []], graveyards: [[creature('Dead Elk', '{G}', 1, 2)], []], battlefield: [[], [creature('Big Elk', '{G}', 5, 5)]] });
    t.cast(0, 'Test Renewal', aimAt(['Dead Elk'], ['Big Elk']));
    const d = chars(t.sc.state, t.sc.lib, t.sc.id('Big Elk'));
    expect([t.sc.find('Dead Elk').zone, d.power, d.toughness]).toStrictEqual(['hand', 3, 3]);
  });
});

describe('"unless its controller pays {2}. If they do"', () => {
  const quiet = () => readCard('Test Quiet', 'Instant', '{0}', 'Counter target spell unless its controller pays {2}. If they do, you gain 3 life.');
  it.each([[true, 43, 'battlefield'], [false, 40, 'graveyard']])('paid: %s', (paid, life, zone) => {
    const t = playTable({ hands: [[creature('New Elk', '{G}', 1, 1)], [quiet()]] });
    t.put(0, 'New Elk');
    t.d.pass(0);
    t.cast(1, 'Test Quiet', (p, x) => aimAt(['New Elk'])(p, x) ?? say(paid)(p, x));
    expect([t.life(1), t.sc.find('New Elk').zone]).toStrictEqual([life, zone]);
  });
  it('is not read after another instruction', () => expect(byHand('Tap target creature. If they do, you gain 3 life.')).toBe(true));
});

describe('"when target creature dies this turn"', () => {
  const back = () => readCard('Test Valkyrie', 'Creature — Angel', '{1}', '{0}: When target creature other than this creature dies this turn, return that card to the battlefield under your control.', '4/5');
  const table = (): PlayTable => playTable({ hands: [[zap()], []], battlefield: [[back()], [creature('Big Elk', '{G}', 4, 5), creature('Far Elk', '{G}', 4, 5)]] });
  it('the one aimed at comes back to you', () => {
    const t = table();
    t.activate(0, 'Test Valkyrie', 0, aimAt(['Big Elk']));
    t.cast(0, 'Test Zap', aimAt(['Big Elk']));
    expect([t.sc.find('Big Elk').zone, t.sc.find('Big Elk').controller]).toStrictEqual(['battlefield', 0]);
  });
  it('another does not', () => {
    const t = table();
    t.activate(0, 'Test Valkyrie', 0, aimAt(['Big Elk']));
    t.cast(0, 'Test Zap', aimAt(['Far Elk']));
    expect(t.sc.find('Far Elk').zone).toBe('graveyard');
  });
});

describe('"choose ... Creatures you control gain that ability"', () => {
  it('one choice for all of yours', () => {
    const t = playTable({ hands: [[readCard('Test Shield', 'Instant', '{0}', 'Choose hexproof or indestructible. Creatures you control gain that ability until end of turn.')], []], battlefield: [[creature('Own Elk', '{G}', 1, 1), creature('Own Cat', '{G}', 1, 1)], [creature('Far Elk', '{G}', 1, 1)]] });
    t.cast(0, 'Test Shield');
    const has = (name: string) => [...chars(t.sc.state, t.sc.lib, t.sc.id(name)).keywords];
    expect(has('Own Elk')).toHaveLength(1);
    expect([has('Own Cat'), has('Far Elk')]).toStrictEqual([has('Own Elk'), []]);
  });
  it.each(['Choose flying or trample at random. Creatures you control gain that ability until end of turn.',
    'Choose flying or dancing. Creatures you control gain that ability until end of turn.'])('not read: %s', (text) => expect(byHand(text)).toBe(true));
});
