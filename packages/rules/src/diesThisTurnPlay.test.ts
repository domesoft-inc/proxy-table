// "If a creature dealt damage this way would die this turn, exile it instead" (CR 614.1a, 608.2c),
// "If a creature would die this turn, exile it instead" and "It can't be regenerated this turn" (CR 701.19c).
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects/automatic.js';
import { aimAt, both, playTable, readCard, written, type Chooser, type PlayTable } from './testing/play.js';
import { creature, placed } from './testing/scenario.js';

const payPlan: Chooser = (prompt) => (prompt.body.k === 'pay' ? { k: 'pay', plan: prompt.body.plan } : undefined);
const ox = (name = 'Test Ox', n = 2) => placed(creature(name, '{1}', n, n), {});
const spell = (name: string, text: string) => readCard(name, 'Instant', '{1}', text);
const zoneOf = (t: PlayTable, name: string): string => t.sc.find(name).zone;
const doom = (name = 'Test Doom') => spell(name, 'Destroy target creature.');

describe('a creature dealt damage this way', () => {
  const flame = (name = 'Test Flame') => spell(name, name + ' deals 2 damage to any target. If a creature dealt damage this way would die this turn, exile it instead.');
  it('is exiled by the damage itself, and by what kills it later in the turn', () => {
    const t = playTable({ hands: [[flame(), flame('Test Fire'), doom(), doom('Test Ruin')], []], battlefield: [[], [ox(), ox('Test Giant', 5), ox('Test Bear')]] });
    t.cast(0, 'Test Flame', both(payPlan, aimAt(['Test Ox'])));
    expect(zoneOf(t, 'Test Ox')).toBe('exile');
    t.cast(0, 'Test Fire', both(payPlan, aimAt(['Test Giant'])));
    expect(zoneOf(t, 'Test Giant')).toBe('battlefield');
    t.cast(0, 'Test Doom', both(payPlan, aimAt(['Test Giant'])));
    t.cast(0, 'Test Ruin', both(payPlan, aimAt(['Test Bear'])));
    // What the damage did not touch dies as ever.
    expect([zoneOf(t, 'Test Giant'), zoneOf(t, 'Test Bear')]).toStrictEqual(['exile', 'graveyard']);
  });
  it('one whose damage was prevented was dealt none', () => {
    const ward = spell('Test Ward', 'Prevent all damage that would be dealt to target creature this turn.');
    const t = playTable({ hands: [[ward, flame(), doom()], []], battlefield: [[], [ox()]] });
    t.cast(0, 'Test Ward', both(payPlan, aimAt(['Test Ox'])));
    t.cast(0, 'Test Flame', both(payPlan, aimAt(['Test Ox'])));
    t.cast(0, 'Test Doom', both(payPlan, aimAt(['Test Ox'])));
    expect(zoneOf(t, 'Test Ox')).toBe('graveyard');
  });
  it('both halves of one instruction are one: each creature and each player', () => {
    const break_ = spell('Test Break', "Test Break deals 2 damage to each creature and each player. Creatures dealt damage this way can't be regenerated this turn.");
    const troll = placed(readCard('Test Troll', 'Creature — Troll', '{1}', '{0}: Regenerate Test Troll.', '2/2'), {});
    const t = playTable({ hands: [[break_], []], battlefield: [[troll], []] });
    t.activate(0, 'Test Troll', 0);
    t.cast(0, 'Test Break', payPlan);
    expect([zoneOf(t, 'Test Troll'), t.life(1)]).toStrictEqual(['graveyard', 38]);
  });
  it('a shield made after the words counts for nothing either; without them it saves', () => {
    const troll = () => placed(readCard('Test Troll', 'Creature — Troll', '{1}', '{0}: Regenerate Test Troll.', '4/4'), {});
    const burn = spell('Test Burn', "Test Burn deals 1 damage to target creature. If it's a creature, it can't be regenerated this turn, and if it would die this turn, exile it instead.");
    const t = playTable({ hands: [[burn, doom()], []], battlefield: [[troll()], []] });
    t.cast(0, 'Test Burn', both(payPlan, aimAt(['Test Troll'])));
    t.activate(0, 'Test Troll', 0);
    t.cast(0, 'Test Doom', both(payPlan, aimAt(['Test Troll'])));
    expect(zoneOf(t, 'Test Troll')).toBe('exile');
    const u = playTable({ hands: [[doom()], []], battlefield: [[troll()], []] });
    u.activate(0, 'Test Troll', 0);
    u.cast(0, 'Test Doom', both(payPlan, aimAt(['Test Troll'])));
    expect(zoneOf(u, 'Test Troll')).toBe('battlefield');
  });
});

describe('whatever fits, this turn', () => {
  it("only an opponent's creatures, also by a later spell", () => {
    const eclipse = spell('Test Eclipse', 'All creatures get -2/-2 until end of turn. If a creature an opponent controls would die this turn, exile it instead.');
    const t = playTable({ hands: [[eclipse, doom()], []], battlefield: [[ox('Test Cat')], [ox(), ox('Test Giant', 5)]] });
    t.cast(0, 'Test Eclipse', payPlan);
    t.cast(0, 'Test Doom', both(payPlan, aimAt(['Test Giant'])));
    expect([zoneOf(t, 'Test Cat'), zoneOf(t, 'Test Ox'), zoneOf(t, 'Test Giant')]).toStrictEqual(['graveyard', 'exile', 'exile']);
  });
});

describe('near misses stay with the players', () => {
  it.each([
    // No instruction before deals damage, or two of them do.
    'If a creature dealt damage this way would die this turn, exile it instead.',
    'Test Odd deals 1 damage to target creature. Test Odd deals 2 damage to target player. If a creature dealt damage this way would die this turn, exile it instead.',
    // "It" is what will have been exiled, and nothing keeps that.
    "If a permanent you control would be put into a graveyard from the battlefield this turn, exile it instead. Return it to the battlefield under its owner's control at the beginning of the next end step.",
    'If a creature would die next turn, exile it instead.',
  ])('%s', (text) => {
    expect(written('Test Odd', 'Instant', '{3}', text).extra.every(isAutomatic)).toBe(false);
  });
});
