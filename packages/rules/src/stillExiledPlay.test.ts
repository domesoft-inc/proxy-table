// "Exile the top X cards of your library, where X is the number of creatures you control with
// power 4 or greater. You may play those cards until your next end step. At the beginning of your
// next end step, ~ deals 2 damage to each opponent for each of those cards that are still exiled."
// (CR 107.3, 608.2h, 611.2a, 603.7, 400.7): X is counted once, as the ability resolves; the cards
// may be played until that end step begins; the damage counts the cards of that very resolution
// that have stayed in exile.
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects.js';
import { legalActions } from './engine.js';
import { explainAbility } from './text/explain.js';
import { fight, playTable, written, type PlayTable } from './testing/play.js';
import { basic, type CardSpec } from './testing/scenario.js';

const TEXT = 'exile the top X cards of your library, where X is the number of creatures you control with power 4 or greater. You may play those cards until your next end step. At the beginning of your next end step, NAME deals 2 damage to each opponent for each of those cards that are still exiled.';
const hawk = (name = 'Test Hawk') => written(name, 'Creature — Bird Dragon', '{3}{R}{G}', 'Flying\nWhenever ' + name + ' enters or attacks, ' + TEXT.replace('NAME', name), { pt: '5/5' });
const beast = (name: string, pt: string, cost = '{G}') => written(name, 'Creature — Beast', cost, '', { pt });
const lands = (): CardSpec[] => [...Array.from({ length: 6 }, (_x, i) => basic('Forest', 'My Forest ' + i)), ...Array.from({ length: 6 }, (_x, i) => basic('Mountain', 'My Mountain ' + i))];
const deck = (tag: string): CardSpec[] => Array.from({ length: 10 }, (_x, i) => basic('Forest', 'Spare Forest ' + tag + i));
const offered = (t: PlayTable, kind: 'cast' | 'playLand', name: string): boolean => legalActions(t.sc.state, t.sc.lib, 0).some((h) => h.action.t === kind && h.obj === t.sc.id(name));
const zone = (t: PlayTable, name: string): string => t.sc.find(name).zone;
/** Plays on until the turn after this one has begun. */
const endTurn = (t: PlayTable): void => { const turn = t.sc.state.turn.number; t.d.run((s) => s.turn.number !== turn, 4000); };

describe('"exile the top X cards ... you may play those cards until your next end step ... 2 damage to each opponent for each of those cards that are still exiled"', () => {
  it('reads whole, for "enters" and for "attacks"', () => {
    const [, enters, attacks] = hawk().extra;
    for (const a of [enters!, attacks!]) expect([a.conf, isAutomatic(a)]).toStrictEqual(['understood', true]);
    expect(explainAbility(attacks!)).toBe('Whenever ~ attacks, exile the top X cards of your library, you may play them until your next end step, where X is the number of creatures you control with power 4 or greater. ~ deals 2 damage to each opponent for each of those cards that are still exiled at the beginning of your next end step.');
  });

  it('entering: X counts it and the other creature with power 4; a land played is not counted; each opponent takes 2 for the card left; then the cards stay exiled and cannot be played', () => {
    const t = playTable({
      players: 3, hands: [[hawk()], [], []], battlefield: [[beast('Test Giant', '4/4'), beast('Test Cub', '2/2'), ...lands()], [], []],
      libraries: [[beast('Test Pup', '1/1'), basic('Island', 'Test Island'), beast('Test Kit', '1/1'), ...deck('a')], deck('b'), deck('c')],
    });
    t.cast(0, 'Test Hawk');
    expect([zone(t, 'Test Pup'), zone(t, 'Test Island'), zone(t, 'Test Kit')]).toStrictEqual(['exile', 'exile', 'library']);
    // Face up in exile: everyone sees them.
    expect(t.sc.find('Test Pup').status.faceDown).toBe(false);
    expect([offered(t, 'cast', 'Test Pup'), offered(t, 'playLand', 'Test Island')]).toStrictEqual([true, true]);
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Test Island'), face: 'front' });
    expect(zone(t, 'Test Island')).toBe('battlefield');
    endTurn(t);
    expect([t.life(0), t.life(1), t.life(2)]).toStrictEqual([40, 38, 38]);
    expect(zone(t, 'Test Pup')).toBe('exile');
    // Round the table to the next turn of seat 0: nothing more, and the card is not to be played.
    t.d.run((s) => s.turn.active === 0 && s.turn.step === 'main1' && s.turn.priority === 0 && !s.pending && s.zones.stack.length === 0, 4000);
    expect(offered(t, 'cast', 'Test Pup')).toBe(false);
    endTurn(t);
    expect([t.life(1), t.life(2)]).toStrictEqual([38, 38]);
  });

  it('two resolutions in one turn count their own cards: one of the two cards of the attack is cast, the three of the second Hawk stay', () => {
    const t = playTable({
      hands: [[hawk('Test Hawk B')], []], battlefield: [[hawk('Test Hawk A'), beast('Test Giant', '4/4'), ...lands()], []],
      libraries: [[beast('Test Pup', '1/1'), beast('Test Kit', '1/1'), ...deck('a')], deck('b')],
    });
    fight(t, [['Test Hawk A', 1]]);
    expect(t.life(1)).toBe(35);
    expect([zone(t, 'Test Pup'), zone(t, 'Test Kit'), zone(t, 'Spare Forest a0')]).toStrictEqual(['exile', 'exile', 'library']);
    // The second Hawk enters: three creatures with power 4 or greater now, three more cards.
    t.cast(0, 'Test Hawk B');
    expect([zone(t, 'Spare Forest a0'), zone(t, 'Spare Forest a2'), zone(t, 'Spare Forest a3')]).toStrictEqual(['exile', 'exile', 'library']);
    t.cast(0, 'Test Pup');
    expect(zone(t, 'Test Pup')).toBe('battlefield');
    endTurn(t);
    // 2 for the Kit, and 6 for the three cards of the second Hawk.
    expect(t.life(1)).toBe(35 - 2 - 6);
  });

  it('no creature with power 4 or greater: nothing is exiled and nobody is dealt damage', () => {
    const small = written('Test Finch', 'Creature — Bird', '{1}{G}', 'Whenever Test Finch enters or attacks, ' + TEXT.replace('NAME', 'Test Finch'), { pt: '1/1' });
    const t = playTable({ hands: [[small], []], battlefield: [lands(), []], libraries: [[beast('Test Pup', '1/1'), ...deck('a')], deck('b')] });
    t.cast(0, 'Test Finch');
    expect(zone(t, 'Test Pup')).toBe('library');
    expect(Object.values(t.sc.state.objects).filter((o) => o.zone === 'exile')).toStrictEqual([]);
    endTurn(t);
    expect(t.life(1)).toBe(40);
  });
});
