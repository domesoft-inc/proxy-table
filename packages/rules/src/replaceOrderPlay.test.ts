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

describe('What the engine used to settle for the affected player is theirs to say (CR 616.1)', () => {
  const twice = readCard('Test Doubler', 'Enchantment', '{G}', 'If you would put one or more counters on a permanent or player, put twice that many of each of those kinds of counters on that permanent or player instead.');
  const half = readCard('Test Halver', 'Enchantment', '{B}', 'If an opponent would put one or more counters on a permanent or player, they put half that many of each of those kinds of counters on that permanent or player instead, rounded down.');
  type Asked = { seat: number; options: string[] }[];

  it('poison counters from damage: the player who gets them says', () => {
    for (const [words, poison] of [['Test Halver', 2], ['Test Doubler', 3]] as const) {
      const t = playTable({ battlefield: [[twice, readCard('Test Stinger', 'Creature — Insect', '{G}', 'Infect', '3/3')], [half]], libraries: [woods, woods] });
      const asked: Asked = [];
      fight(t, [['Test Stinger', 1]], [], order(words, asked));
      expect([asked.map((a) => a.seat), t.sc.state.players[1]!.poison, t.sc.state.players[1]!.life]).toStrictEqual([[1], poison, 40]);
      expect(invariants(t.sc.state, t.sc.lib)).toStrictEqual([]);
    }
  });
  it('poison counters from proliferating', () => {
    for (const [words, poison] of [['Test Halver', 1], ['Test Doubler', 2]] as const) {
      const t = playTable({ hands: [[readCard('Test Spread', 'Sorcery', '{G}', 'Proliferate.')], []], battlefield: [[twice], [half]], libraries: [woods, woods] });
      t.sc.state.players[1]!.poison = 1;
      const asked: Asked = [];
      t.cast(0, 'Test Spread', both(say(true), order(words, asked)));
      expect([asked.map((a) => a.seat), t.sc.state.players[1]!.poison]).toStrictEqual([[1], poison]);
    }
  });
  it('life gained that is doubled and lost instead: lost first it is not doubled, and with one effect nobody is asked', () => {
    const rot = readCard('Test Rot', 'Enchantment', '{B}', 'If an opponent would gain life, that player loses that much life instead.');
    const bloom = readCard('Test Bloom', 'Enchantment', '{W}', 'If you would gain life, you gain twice that much life instead.');
    const herbs = readCard('Test Herbs', 'Instant', '{W}', 'You gain 3 life.');
    const link = readCard('Test Leech', 'Creature — Leech', '{B}', 'Lifelink', '3/3');
    for (const [words, life] of [['lost instead', 37], ['twice', 34]] as const) {
      const t = playTable({ hands: [[herbs], []], battlefield: [[bloom], [rot]], libraries: [woods, woods] });
      const asked: Asked = [];
      t.cast(0, 'Test Herbs', order(words, asked));
      expect([asked.map((a) => a.seat), t.sc.state.players[0]!.life]).toStrictEqual([[0], life]);
      const u = playTable({ battlefield: [[bloom, link], [rot]], libraries: [woods, woods] });
      const also: Asked = [];
      fight(u, [['Test Leech', 1]], [], order(words, also));
      expect([also.map((a) => a.seat), u.sc.state.players[0]!.life]).toStrictEqual([[0], life]);
    }
    const t = playTable({ hands: [[herbs], []], battlefield: [[], [rot, { ...rot, card: { ...rot.card, name: 'Test Rot Too' } }]], libraries: [woods, woods] });
    const asked: Asked = [];
    t.cast(0, 'Test Herbs', order('lost', asked));
    expect([asked, t.sc.state.players[0]!.life]).toStrictEqual([[], 37]);
  });
  it('loyalty counters put to pay for an ability', () => {
    for (const [words, loyalty] of [['Test Halver', 3 + 2], ['Test Doubler', 3 + 3]] as const) {
      const t = playTable({ battlefield: [[twice, readCard('Test Sage', 'Legendary Planeswalker — Sage', '{U}', '[+3]: You gain 1 life.')], [half]], libraries: [woods, woods] });
      t.sc.find('Test Sage').counters.loyalty = 3;
      const asked: Asked = [];
      t.activate(0, 'Test Sage', 0, order(words, asked));
      expect([asked.map((a) => a.seat), countersOf(t, 'Test Sage', 'loyalty'), t.sc.state.players[0]!.life]).toStrictEqual([[0], loyalty, 41]);
    }
  });
  it('cards milled for a cost, of a mana ability too', () => {
    const more = readCard('Test Flood', 'Enchantment', '{U}', 'If an opponent would mill one or more cards, they mill twice that many cards instead.');
    const four = readCard('Test Tide', 'Enchantment', '{U}', 'If an opponent would mill one or more cards, they mill that many cards plus four instead.');
    const mine = readCard('Test Mine', 'Artifact', '{1}', '{T}, Mill a card: You gain 1 life.');
    const well = readCard('Test Well', 'Artifact', '{1}', '{T}, Mill a card: Add {C}.');
    for (const what of [mine, well]) {
      for (const [words, n] of [['Test Flood', 6], ['Test Tide', 10]] as const) {
        const t = playTable({ battlefield: [[what], [more, four]], libraries: [woods, woods] });
        const asked: Asked = [];
        t.activate(0, what.card.name, 0, order(words, asked));
        expect([asked.map((a) => a.seat), t.sc.state.zones.graveyard[0]!.length]).toStrictEqual([[0], n]);
        expect(invariants(t.sc.state, t.sc.lib)).toStrictEqual([]);
      }
    }
  });
  it('a permanent one effect has enter untapped and another tapped, while something waits for it to enter tapped (without that it is untapped, ruling 9b)', () => {
    const light = readCard('Test Lantern', 'Enchantment', '{G}', 'Lands you control enter untapped.');
    const bog = readCard('Test Bog', 'Land', '', 'This land enters tapped.\n{T}: Add {B}.');
    const amulet = readCard('Test Amulet', 'Artifact', '{1}', 'Whenever a land you control enters tapped, you gain 1 life.');
    for (const yes of [true, false]) {
      const t = playTable({ hands: [[bog], []], battlefield: [[light, amulet], []], libraries: [woods, woods] });
      let asks = 0;
      t.d.act(0, { t: 'playLand', obj: t.sc.id('Test Bog'), face: 'front' });
      t.settle((p) => { if (p.body.k !== 'yesNo') return undefined; asks += 1; return { k: 'yesNo', yes }; });
      expect([asks, t.sc.find('Test Bog').status.tapped]).toStrictEqual([1, !yes]);
    }
    const t = playTable({ hands: [[basic('Swamp', 'Plain Swamp')], []], battlefield: [[light], []], libraries: [woods, woods] });
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Plain Swamp'), face: 'front' });
    expect(t.sc.state.pending).toBeNull();
    expect(t.sc.find('Plain Swamp').status.tapped).toBe(false);
  });
});
