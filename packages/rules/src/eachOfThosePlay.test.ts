// "Each of those creatures ...", "each of them": every one of the things just spoken of (CR 608.2c).
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects/automatic.js';
import { aimAt, countersOf, fight, playTable, readCard, written } from './testing/play.js';
import { creature, sorcery } from './testing/scenario.js';

const rite = (text: string) => readCard('Test Rite', 'Instant', '{0}', text);
const elks = [creature('Elk A', '{1}', 1, 3), creature('Elk B', '{1}', 1, 3), creature('Elk C', '{1}', 1, 3)];
const pages = [1, 2, 3, 4, 5].map((n) => sorcery('Page ' + n, '{9}'));
const seed = (name: string) => readCard(name, 'Instant', '{0}', 'Put a +1/+1 counter on target creature.');

describe('each of those', () => {
  it('doubles the counters of each by itself', () => {
    const t = playTable({ hands: [[seed('Seed A'), seed('Seed B'), seed('Seed C'), rite('Choose any number of target creatures. Double the number of +1/+1 counters on each of them.')], []], battlefield: [elks, []] });
    t.cast(0, 'Seed A', aimAt(['Elk A']));
    t.cast(0, 'Seed B', aimAt(['Elk B']));
    t.cast(0, 'Seed C', aimAt(['Elk B']));
    t.cast(0, 'Test Rite', aimAt(['Elk A', 'Elk B']));
    expect(['Elk A', 'Elk B', 'Elk C'].map((n) => countersOf(t, n))).toStrictEqual([2, 4, 0]);
  });

  it('every attacking creature of "whenever one or more creatures attack"', () => {
    const field = readCard('Test Field', 'Enchantment', '{1}', 'Whenever one or more creatures attack, Test Field deals damage to each of those creatures equal to the number of attacking creatures.');
    const t = playTable({ battlefield: [elks, [field]] });
    fight(t, [['Elk A', 1], ['Elk B', 1]]);
    expect(['Elk A', 'Elk B', 'Elk C'].map((n) => t.sc.find(n).damage)).toStrictEqual([2, 2, 0]);
  });

  it("the creatures of that player stay tapped through that player's next untap step (CR 502.3)", () => {
    const t = playTable({ hands: [[rite("Tap all creatures target player controls. Those creatures don't untap during that player's next untap step.")], []], battlefield: [[creature('Own Elk', '{1}', 1, 1)], elks], libraries: [pages, pages] });
    t.cast(0, 'Test Rite', aimAt([1]));
    const tapped = () => ['Own Elk', 'Elk A', 'Elk B', 'Elk C'].map((n) => t.sc.find(n).status.tapped);
    expect(tapped()).toStrictEqual([false, true, true, true]);
    t.d.run((s) => s.turn.active === 1 && s.turn.step === 'main1');
    expect(tapped()).toStrictEqual([false, true, true, true]);
    t.d.run((s) => s.turn.active === 0 && s.turn.step === 'main1');
    t.d.run((s) => s.turn.active === 1 && s.turn.step === 'main1');
    expect(tapped()).toStrictEqual([false, false, false, false]);
  });

  it.each([
    'Choose two target creatures. Each of those creatures gets +X/+X until end of turn, where X is its power.',
    'Choose two target creatures. Each of those creatures deals damage equal to its toughness to the other.',
    'Tap two target creatures. Test Rite deals 2 damage to each of those creatures with flying.',
  ])('what is counted for each by itself is not read: %s', (text) => expect(written('Test Rite', 'Instant', '{0}', text).extra.every(isAutomatic)).toBe(false));
});
