// Several replacement effects on one event: the affected player says which applies (CR 616.1), and only when there are several.
import { describe, expect, it } from 'vitest';
import { invariants } from './state.js';
import type { CardSpec } from './testing/scenario.js';
import { basic } from './testing/scenario.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { aimAt, both, countersOf, fight, pick, playTable, readCard, say } from './testing/play.js';

const bear = readCard('Test Bear', 'Creature — Bear', '{G}', '', '2/2');
const umbra = (name: string): CardSpec => readCard(name, 'Enchantment — Aura', '{1}', 'Enchant creature\nEnchanted creature gets +1/+1.\nUmbra armor');
const murder = readCard('Test Murder', 'Instant', '{B}', 'Destroy target creature.');
const wrath = readCard('Test Wrath', 'Sorcery', '{W}', "Destroy all creatures. They can't be regenerated.");
const blast = readCard('Test Blast', 'Instant', '{R}', 'Test Blast deals 6 damage to target creature.');
const mend = readCard('Test Mend', 'Instant', '{G}', 'Regenerate target creature.');
const woods = Array.from({ length: 12 }, (_x, i) => basic('Forest', 'Spare Wood ' + i));
/** Takes the option that has these words, and keeps what was asked. */
const order = (words: string, asked: { seat: number; options: string[] }[]): Chooser => (p) => {
  if (p.body.k !== 'replacement') return undefined;
  asked.push({ seat: p.seat, options: [...p.body.options] });
  const choice = p.body.options.findIndex((o) => o.includes(words));
  return { k: 'replacement', choice };
};
const zones = (t: PlayTable, ...names: string[]): string[] => names.map((n) => t.sc.find(n).zone);
const guarded = (...hand: CardSpec[]): PlayTable => {
  const t = playTable({ hands: [[umbra('Old Umbra'), umbra('New Umbra'), ...hand], []], battlefield: [[], [bear]], libraries: [woods, woods] });
  t.cast(0, 'Old Umbra', aimAt(['Test Bear']));
  t.cast(0, 'New Umbra', aimAt(['Test Bear']));
  return t;
};

describe('What stands in for a destruction (CR 616.1, 702.89a, 701.19a)', () => {
  it('with two Auras with umbra armor the controller of the creature says which is destroyed: by an effect, by one that destroys all, by damage', () => {
    for (const spell of [murder, wrath, blast]) {
      for (const [chosen, left] of [['New Umbra', 'Old Umbra'], ['Old Umbra', 'New Umbra']] as const) {
        const t = guarded(spell);
        const asked: { seat: number; options: string[] }[] = [];
        t.cast(0, spell.card.name, both(aimAt(['Test Bear']), order(chosen, asked)));
        expect(asked).toStrictEqual([{ seat: 1, options: ['Destroy Old Umbra instead', 'Destroy New Umbra instead'] }]);
        expect(zones(t, 'Test Bear', chosen, left)).toStrictEqual(['battlefield', 'graveyard', 'battlefield']);
        expect([t.sc.find('Test Bear').damage, t.sc.state.saves]).toStrictEqual([0, undefined]);
        expect(invariants(t.sc.state, t.sc.lib)).toStrictEqual([]);
      }
    }
  });
  it('with one Aura nobody is asked, and nothing waits', () => {
    const t = playTable({ hands: [[umbra('Old Umbra'), blast], []], battlefield: [[], [bear]] });
    t.cast(0, 'Old Umbra', aimAt(['Test Bear']));
    const asked: { seat: number; options: string[] }[] = [];
    t.cast(0, 'Test Blast', both(aimAt(['Test Bear']), order('Old', asked)));
    expect([asked, zones(t, 'Test Bear', 'Old Umbra')]).toStrictEqual([[], ['battlefield', 'graveyard']]);
  });
  it('a regeneration shield and an Aura: either, and the shield is not used up by the other', () => {
    for (const [words, tapped, aura] of [['Regenerate', true, 'battlefield'], ['Umbra', false, 'graveyard']] as const) {
      const t = playTable({ hands: [[umbra('Old Umbra'), mend, murder], []], battlefield: [[], [bear]] });
      t.cast(0, 'Old Umbra', aimAt(['Test Bear']));
      t.cast(0, 'Test Mend', aimAt(['Test Bear']));
      t.cast(0, 'Test Murder', both(aimAt(['Test Bear']), order(words, [])));
      expect([zones(t, 'Test Bear', 'Old Umbra'), t.sc.find('Test Bear').status.tapped, t.sc.find('Test Bear').regeneration?.n]).toStrictEqual([['battlefield', aura], tapped, words === 'Regenerate' ? undefined : 1]);
    }
  });
  it('a shield counter is a third choice against an effect, and none against damage', () => {
    for (const spell of [murder, blast]) {
      const t = playTable({ hands: [[umbra('Old Umbra'), mend, spell], []], battlefield: [[], [bear]] });
      t.cast(0, 'Old Umbra', aimAt(['Test Bear']));
      t.cast(0, 'Test Mend', aimAt(['Test Bear']));
      if (spell === murder) t.sc.find('Test Bear').counters.shield = 1;
      const asked: { seat: number; options: string[] }[] = [];
      t.cast(0, spell.card.name, both(aimAt(['Test Bear']), order(spell === murder ? 'shield counter' : 'Umbra', asked)));
      expect(asked[0]?.options).toStrictEqual(['Regenerate it', ...(spell === murder ? ['Remove a shield counter from it'] : []), 'Destroy Old Umbra instead']);
      expect([zones(t, 'Test Bear'), countersOf(t, 'Test Bear', 'shield')]).toStrictEqual([['battlefield'], 0]);
    }
  });
  it('in combat each player is asked for their own creature, the active player first, and the rest of the damage counts', () => {
    const big = (name: string): CardSpec => readCard(name, 'Creature — Ogre', '{G}', '', '6/3');
    const t = playTable({ hands: [[umbra('A1'), umbra('A2'), umbra('B1'), umbra('B2')], []], battlefield: [[big('Test Ogre')], [big('Test Giant')]], libraries: [woods, woods] });
    for (const [a, on] of [['A1', 'Test Ogre'], ['A2', 'Test Ogre'], ['B1', 'Test Giant'], ['B2', 'Test Giant']] as const) t.cast(0, a, aimAt([on]));
    const asked: { seat: number; options: string[] }[] = [];
    fight(t, [['Test Ogre', 1]], [['Test Giant', 'Test Ogre']], order('2', asked));
    expect(asked.map((a) => a.seat)).toStrictEqual([0, 1]);
    expect(zones(t, 'Test Ogre', 'Test Giant', 'A1', 'A2', 'B1', 'B2')).toStrictEqual(['battlefield', 'battlefield', 'battlefield', 'graveyard', 'battlefield', 'graveyard']);
  });
});

describe('Madness beside another effect on the discarded card (CR 616.1, 702.35a)', () => {
  const imp = readCard('Test Imp', 'Creature — Imp', '{5}{B}', 'Madness {1}{B}', '3/3');
  const loot = readCard('Test Rummage', 'Sorcery', '{1}{R}', 'Discard a card. You draw a card.');
  const peace = (name: string): CardSpec => readCard(name, 'Enchantment', '{W}', 'If a card or token would be put into a graveyard from anywhere, exile it instead.');
  const play = (words: string, field: CardSpec[], asked: { seat: number; options: string[] }[]): PlayTable => {
    const t = playTable({ hands: [[imp, loot], []], battlefield: [[], field], libraries: [woods, woods] });
    t.cast(0, 'Test Rummage', both(pick('Test Imp'), order(words, asked), say(true)));
    return t;
  };
  it('its owner says which: madness lets it be cast, the other only exiles it; the rest of the effect goes on', () => {
    const asked: { seat: number; options: string[] }[] = [];
    const cast = play('Madness', [peace('Test Peace')], asked);
    expect(asked).toHaveLength(1);
    expect([asked[0]?.seat, asked[0]?.options.length]).toStrictEqual([0, 2]);
    expect([zones(cast, 'Test Imp'), cast.hand(0).length]).toStrictEqual([['battlefield'], 1]);
    const gone = play('Test Peace', [peace('Test Peace')], []);
    expect([zones(gone, 'Test Imp'), gone.hand(0).length]).toStrictEqual([['exile'], 1]);
    expect(invariants(gone.sc.state, gone.sc.lib)).toStrictEqual([]);
  });
  it('alone it is not asked about, and two that only exile a card without madness are not either', () => {
    const asked: { seat: number; options: string[] }[] = [];
    expect(zones(play('Madness', [], asked), 'Test Imp')).toStrictEqual(['battlefield']);
    const t = playTable({ hands: [[bear, loot], []], battlefield: [[peace('Test Peace')], [peace('Test Peace Too')]], libraries: [woods, woods] });
    t.cast(0, 'Test Rummage', order('Peace', asked));
    expect([zones(t, 'Test Bear'), asked]).toStrictEqual([['exile'], []]);
  });
});

describe('Amounts two effects change (CR 616.1)', () => {
  it('the player who mills says which comes first', () => {
    const twice = readCard('Test Grindstone', 'Artifact', '{1}', 'If an opponent would mill one or more cards, they mill twice that many cards instead.');
    const more = readCard('Test Undertow', 'Enchantment', '{1}', 'If an opponent would mill one or more cards, they mill that many cards plus four instead.');
    const grind = readCard('Test Grind', 'Sorcery', '{U}', 'Target opponent mills a card.');
    const milled = (words: string): number => {
      const t = playTable({ hands: [[grind], []], battlefield: [[twice, more], []], libraries: [woods, woods] });
      const asked: { seat: number; options: string[] }[] = [];
      t.cast(0, 'Test Grind', both(aimAt([1]), order(words, asked)));
      expect(asked.map((a) => a.seat)).toStrictEqual([1]);
      return t.sc.state.zones.graveyard[1]!.length;
    };
    expect([milled('Grindstone'), milled('Undertow')]).toStrictEqual([6, 10]);
  });
});
