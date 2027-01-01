// Two target players exchange life totals (CR 701.12c), whole hands and graveyards exiled, a token whose ability is said in
// a sentence of its own (CR 111.3) or counts the counters on what made it (CR 201.5a), and a counter of one of several kinds.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { aimAt, both, countersOf, playedWhole, readCard, say, written, type Chooser } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const lib = () => [basic('Forest'), basic('Forest'), basic('Forest')];
const swap = () => readCard('Test Swap', 'Sorcery', '{B}', "Two target players exchange life totals. You create an X/X colorless Horror artifact creature token, where X is the difference between those players' life totals.");
const rule = (text: string) => readCard('Test Rule', 'Enchantment', '{W}', text);
const ox = (name = 'Test Ox') => creature(name, '{1}', 2, 2);

describe('"two target players exchange life totals"', () => {
  const after = (words: string | null, by = 0) => {
    const t = playedWhole({ players: 3, hands: [[swap()], [], []], battlefield: [[], words === null ? [] : [rule(words)], []], libraries: [lib(), lib(), lib()], life: [30, 7, 20] });
    t.cast(by, 'Test Swap', aimAt([1, 2]));
    const made = t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id)).find((d) => d.name === 'Horror');
    return [t.life(0), t.life(1), t.life(2), made?.power ?? null];
  };
  it('each comes to what the other had', () => { expect(after(null)).toStrictEqual([30, 20, 7, 13]); });
  // Seat 1 would gain 13 and seat 2 lose 13: all of it or nothing (CR 701.12a, 119.7).
  it("nothing when one of them can't gain or lose it", () => { expect(after("You can't gain life.")).toStrictEqual([30, 7, 20, 13]); });
  it("nothing when a life total can't change", () => { expect(after("Your life total can't change.")).toStrictEqual([30, 7, 20, 13]); });
  // What changes an amount of life gained changes this one (CR 119.5, 701.12c).
  it('a gain that is replaced is the replaced one', () => { expect(after('If you would gain life, you gain twice that much life instead.')).toStrictEqual([30, 33, 7, 26]); });
  it('may be declined', () => {
    for (const yes of [true, false]) {
      const t = playedWhole({ hands: [[rule('When Test Rule enters, you may have two target players exchange life totals.')], []], libraries: [lib(), lib()], life: [5, 9] });
      t.cast(0, 'Test Rule', both(aimAt([0, 1]), say(yes)));
      expect([t.life(0), t.life(1)]).toStrictEqual(yes ? [9, 5] : [5, 9]);
    }
  });
});

describe('whole hands and graveyards', () => {
  const table = (text: string) => playedWhole({ hands: [[readCard('Test Void', 'Sorcery', '{B}', text), ox('Mine')], [ox('Theirs')]], graveyards: [[ox('Old')], [ox('Older')]], battlefield: [[ox('Here')], [basic('Forest', 'Wood')]], libraries: [lib(), lib()] });
  const where = (t: ReturnType<typeof table>) => ['Mine', 'Theirs', 'Old', 'Older', 'Here', 'Wood'].map((n) => t.sc.find(n).zone[0]).join('');
  it.each([
    ['Exile all cards from all hands and graveyards.', 'eeeebb'],
    ["Exile all cards from all opponents' hands and graveyards.", 'hegebb'],
    ['Exile all artifacts, creatures, and lands from the battlefield, all cards from all graveyards, and all cards from all hands.', 'eeeeee'],
  ])('%s', (text, to) => { const t = table(text); t.cast(0, 'Test Void'); expect(where(t)).toBe(to); });
  it("target player's", () => {
    for (const [text, to] of [["Exile all cards from target player's hand and graveyard.", 'hegebb'], ["Exile target opponent's hand.", 'heggbb']] as const) {
      const t = table(text);
      t.cast(0, 'Test Void', aimAt([1]));
      expect(where(t)).toBe(to);
    }
  });
});

describe('what a token has, in a sentence of its own', () => {
  it('"It has ..." and "They have ..."', () => {
    const t = playedWhole({ hands: [[readCard('Test Brood', 'Sorcery', '{G}', 'If you control an Ox, create three 0/1 colorless Spawn creature tokens. They have "Sacrifice this token: Add {C}." Otherwise, create one of those tokens.')], []], libraries: [lib(), lib()] });
    t.cast(0, 'Test Brood');
    const spawn = t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id));
    expect(spawn.map((d) => [d.toughness, d.abilities.length])).toStrictEqual([[1, 1]]);
  });
  it('with counters of what made it', () => {
    const burst = readCard('Test Burst', 'Enchantment', '{G}', 'When ~ enters, put three fade counters on it.\n{0}: Create a green Saproling creature token. It has "This token\'s power and toughness are each equal to the number of fade counters on Test Burst."\n{1}: Remove a fade counter from ~.'.replace(/~/g, 'Test Burst'));
    const t = playedWhole({ hands: [[burst], [readCard('Test Unmake', 'Instant', '{W}', 'Destroy target enchantment.')]], libraries: [lib(), lib()] });
    t.cast(0, 'Test Burst');
    t.activate(0, 'Test Burst', 1);
    const size = () => { const o = t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id)).find((d) => d.name === 'Saproling'); return o ? [o.power, o.toughness] : null; };
    expect(size()).toStrictEqual([3, 3]);
    t.activate(0, 'Test Burst', 2);
    expect(size()).toStrictEqual([2, 2]);
    t.d.pass(0);
    t.cast(1, 'Test Unmake', aimAt(['Test Burst']));
    expect(size()).toBeNull();
  });
  it('leaves anything else said of its maker to the players', () => {
    expect(written('Test Burst', 'Sorcery', '{G}', 'Create a 1/1 green Saproling creature token with "{T}: Put a fade counter on Test Burst."').extra.map((a) => a.conf)).toStrictEqual(['none']);
  });
});

describe('a counter of one of several kinds', () => {
  const kind = (k: string): Chooser => (p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type: k } : undefined);
  it.each([
    ['Put your choice of a reach counter, a vigilance counter, or a trample counter on target creature.', 'trample', 0],
    ['Put a +1/+1 counter and a counter from among flying, first strike, lifelink, or vigilance on target creature.', 'first strike', 1],
  ])('%s', (text, k, plus) => {
    const t = playedWhole({ hands: [[readCard('Test Boon', 'Instant', '{G}', text)], []], battlefield: [[ox()], []], libraries: [lib(), lib()] });
    t.cast(0, 'Test Boon', both(aimAt(['Test Ox']), kind(k)));
    expect([countersOf(t, 'Test Ox', k), countersOf(t, 'Test Ox', '+1/+1'), Object.keys(t.sc.find('Test Ox').counters).length]).toStrictEqual([1, plus, 1 + plus]);
  });
});
