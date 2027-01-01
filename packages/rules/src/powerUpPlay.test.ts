// Power-up (CR 702.193): an ability activated once, for its permanent's mana cost less on the turn that entered.
import { describe, expect, it } from 'vitest';
import { legalActions } from './engine.js';
import { basic } from './testing/scenario.js';
import { countersOf, playTable, readCard, readings, written } from './testing/play.js';
import type { PlayTable } from './testing/play.js';

const UP = ' (Activate each power-up ability only once. Reduce the cost by its mana cost if it entered this turn.)';
const pup = (cost = '{1}{G}', up = '{4}{G}') => readCard('Test Pup', 'Creature — Dog', cost, 'Power-up — ' + up + ': Put two +1/+1 counters on ~.' + UP, '1/1');
const lands = (n: number, name: 'Forest' | 'Plains' = 'Forest') => Array(n).fill(basic(name));
const free = (t: PlayTable): number => t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]!.controller === 0 && !t.sc.state.objects[id]!.status.tapped).length;
const offered = (t: PlayTable): boolean => legalActions(t.sc.state, t.sc.lib, 0).some((h) => h.action.t === 'activate' && h.action.obj === t.sc.id('Test Pup'));

describe('power-up', () => {
  it('costs its permanent\'s mana cost less on the turn that entered: colour from colour, the rest from generic', () => {
    // {4}{G} less {1}{G} is {3}; two lands for the creature, three for the ability.
    const t = playTable({ pools: ['', ''], hands: [[pup()], []], battlefield: [lands(5), []] });
    t.cast(0, 'Test Pup');
    t.activate(0, 'Test Pup', 0);
    expect([countersOf(t, 'Test Pup'), free(t)]).toEqual([2, 1]);
  });
  it('coloured mana the ability does not ask for comes off the generic part (CR 118.7c)', () => {
    // {4} less {G}{G} is {2}.
    const t = playTable({ pools: ['', ''], hands: [[pup('{G}{G}', '{4}')], []], battlefield: [lands(4), []] });
    t.cast(0, 'Test Pup');
    t.activate(0, 'Test Pup', 0);
    expect([countersOf(t, 'Test Pup'), free(t)]).toEqual([2, 1]);
  });
  it('costs all of it later, and is offered only when that can be paid', () => {
    const t = playTable({ pools: ['', ''], battlefield: [[pup(), ...lands(5)], []] });
    expect(offered(t)).toBe(true);
    t.activate(0, 'Test Pup', 0);
    expect([countersOf(t, 'Test Pup'), free(t)]).toEqual([2, 1]);
    expect(offered(playTable({ pools: ['', ''], battlefield: [[pup(), ...lands(4)], []] }))).toBe(false);
  });
  it('is activated once only', () => {
    const t = playTable({ pools: ['', ''], battlefield: [[pup(), ...lands(12)], []] });
    t.activate(0, 'Test Pup', 0);
    expect(offered(t)).toBe(false);
    expect(() => t.activate(0, 'Test Pup', 0)).toThrow();
  });
  it('others may make power-up abilities cheaper, and see them activated', () => {
    const giant = readCard('Test Giant', 'Creature — Giant', '{4}', 'Power-up abilities of other creatures you control cost {3} less to activate.\nWhenever you activate a power-up ability, you gain 1 life.', '5/5');
    const other = readCard('Test Other', 'Creature — Dog', '{1}', '{4}: Put a +1/+1 counter on ~.', '1/1');
    const t = playTable({ pools: ['', ''], battlefield: [[giant, pup(), other, ...lands(6)], []] });
    t.activate(0, 'Test Pup', 0);
    expect([countersOf(t, 'Test Pup'), free(t), t.life(0)]).toEqual([2, 7, 41]);
    t.activate(0, 'Test Other', 0);
    expect([countersOf(t, 'Test Other'), free(t), t.life(0)]).toEqual([1, 3, 41]);
  });
  it('is not read without a mana cost, or for abilities of another name', () => {
    expect(readings(written('Test Odd', 'Creature — Dog', '{1}', 'Power-down abilities of creatures you control cost {3} less to activate.', { pt: '1/1' }))).not.toEqual(['understood']);
  });
});
