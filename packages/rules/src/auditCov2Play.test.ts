// Wordings that were read whole and then did nothing, or the wrong thing: each is played here to the
// end, so that a reading which only looks right does not count. Invented cards.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { mainOf, advance } from './testing/advance.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { aimAt, both, countersOf, fight, playTable, readCard, readings, say, pick, written } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { basic } from './testing/scenario.js';

const woods = (): CardSpec[] => Array.from({ length: 12 }, (_x, i) => basic('Forest', 'Spare Wood ' + i));
const libraries = (): CardSpec[][] => [woods(), woods()];
const bear = (name: string): CardSpec => readCard(name, 'Creature — Bear', '{G}', '', '2/2');
const lives = (t: PlayTable): number[] => t.sc.state.players.map((p) => p.life);
/** Plays on to this seat's next first main phase. */
const nextMain = (t: PlayTable, seat: 0 | 1, choose?: Chooser): void => { advance(t, mainOf(seat, t.sc.state.turn.number), choose); };

describe('"them", said of the player an event is about (CR 608.2c, 120.3a)', () => {
  it('is dealt damage as they draw, or as their upkeep begins', () => {
    const t = playTable({ libraries: libraries(), battlefield: [[
      readCard('Test Needler', 'Creature — Devil', '{R}', 'Whenever an opponent draws a card, this creature deals 1 damage to them.', '2/2'),
      readCard('Test Whirl', 'Enchantment', '{R}', "At the beginning of each player's upkeep, this enchantment deals 1 damage to them."),
    ], []] });
    nextMain(t, 1);
    expect(lives(t)).toEqual([40, 38]);
    nextMain(t, 0);
    expect(lives(t)).toEqual([39, 38]);
  });

  it('is dealt damage for a spell cast or a permanent sacrificed: the player, not the spell or what was sacrificed', () => {
    const t = playTable({ libraries: libraries(),
      hands: [[], [readCard('Test Zip', 'Instant', '{U}', 'Draw a card.')]],
      battlefield: [[readCard('Test Jockey', 'Creature — Goblin', '{R}', "Whenever a player casts a spell, if it's not their turn, this creature deals 4 damage to them.\nWhenever an opponent sacrifices an artifact, this creature deals 2 damage to them.", '2/2')],
        [readCard('Test Orb', 'Artifact', '{1}', 'Sacrifice this artifact: Draw a card.')]] });
    t.d.pass(0);
    t.cast(1, 'Test Zip');
    expect(lives(t)).toEqual([40, 36]);
    if (t.sc.state.turn.priority === 0) t.d.pass(0);
    t.activate(1, 'Test Orb', 0);
    expect(lives(t)).toEqual([40, 34]);
  });
});

describe('"it" in an ability whose event is about no object is the permanent itself (CR 608.2c)', () => {
  it('counters on it, at the beginning of a step', () => {
    const t = playTable({ libraries: libraries(), battlefield: [[
      readCard('Test Choker', 'Artifact', '{1}', 'At the beginning of your end step, put a charge counter on this artifact.\nAt the beginning of your upkeep, this artifact deals damage to you equal to the number of charge counters on it.'),
      readCard('Test Relic', 'Artifact', '{1}', '{T}: Add {C}.\nAt the beginning of your draw step, if this artifact is tapped, it deals 2 damage to you.'),
    ], []] });
    nextMain(t, 1);
    nextMain(t, 0);
    expect(lives(t)).toEqual([39, 40]);
  });

  it('the counter put on it, and "you may untap it"', () => {
    const t = playTable({ libraries: libraries(),
      hands: [[readCard('Test Giant', 'Creature — Giant', '{4}', '', '4/4'), readCard('Test Peek', 'Sorcery', '{U}', 'Scry 1.')], []],
      battlefield: [[
        readCard('Test Hoard', 'Enchantment', '{G}', 'When this enchantment enters and whenever you expend 4, put a stash counter on it.'),
        readCard('Test Ranger', 'Creature — Elf', '{G}', '{T}: You gain 1 life.\nWhenever you scry, if this creature is tapped, you may untap it.', '2/2'),
      ], []] });
    t.cast(0, 'Test Giant');
    expect(countersOf(t, 'Test Hoard', 'stash')).toBe(1);
    t.activate(0, 'Test Ranger', 0);
    t.cast(0, 'Test Peek', say(true));
    // Untapped again: it can be used once more.
    t.activate(0, 'Test Ranger', 0);
    expect(t.life(0)).toBe(42);
  });

  it('"equipped creature if it\'s red" asks about the equipped creature', () => {
    for (const cost of ['{R}', '{G}']) {
      const host = readCard('Test Host', 'Creature — Goblin', cost, '', '2/2');
      const t = playTable({ libraries: libraries(), battlefield: [[{ ...readCard('Test Band', 'Artifact — Equipment', '{1}', "At the beginning of your upkeep, put a +1/+1 counter on equipped creature if it's red.") }, host], []] });
      t.sc.find('Test Band').attachedTo = { obj: t.sc.id('Test Host') };
      nextMain(t, 1);
      nextMain(t, 0);
      expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Host')).power).toBe(cost === '{R}' ? 3 : 2);
    }
  });
});

describe('"~ deals damage equal to its power" is its own power, whatever was spoken of before (CR 608.2c)', () => {
  it('after a spell was cast', () => {
    const t = playTable({ libraries: libraries(), hands: [[], [readCard('Test Zip', 'Instant', '{U}', 'Draw a card.')]],
      battlefield: [[readCard('Test Arson', 'Creature — Goblin', '{R}', 'Whenever an opponent casts a noncreature spell, this creature deals damage equal to its power to that player.', '3/3')], []] });
    t.d.pass(0);
    t.cast(1, 'Test Zip');
    expect(lives(t)).toEqual([40, 37]);
  });

  it('after another creature was tapped', () => {
    const t = playTable({ libraries: libraries(), battlefield: [[readCard('Test Stalker', 'Creature — Human', '{B}', '{T}: Tap target creature. This creature deals damage equal to its power to that creature.', '1/1')],
      [readCard('Test Ox', 'Creature — Ox', '{G}', '', '5/6')]] });
    t.activate(0, 'Test Stalker', 0, aimAt(['Test Ox']));
    expect(t.sc.find('Test Ox').damage).toBe(1);
  });
});

describe('"that much", with the number the sentence means (CR 608.2c, 608.2h)', () => {
  it('the mana spent on the spell', () => {
    const t = playTable({ libraries: libraries(), hands: [[readCard('Test Big Word', 'Sorcery', '{8}', 'You gain 1 life.')], []],
      battlefield: [[readCard('Test Sage', 'Creature — Wizard', '{U}', 'Whenever you cast a noncreature spell, you gain 1 life. If eight or more mana was spent to cast that spell, sacrifice Test Sage and it deals that much damage to each opponent.', '3/3')], []] });
    t.cast(0, 'Test Big Word');
    expect(lives(t)).toEqual([42, 32]);
    expect(t.sc.find('Test Sage').zone).toBe('graveyard');
  });

  it('what was sacrificed, by the spell or during the turn', () => {
    const t = playTable({ libraries: libraries(), hands: [[readCard('Test Ditch', 'Sorcery', '{R}', 'Sacrifice any number of creatures. Test Ditch deals that much damage to any target.')], []],
      battlefield: [[bear('A'), bear('B'), bear('C'), readCard('Test Ripper', 'Creature — Devil', '{R}', 'At the beginning of your end step, if you sacrificed one or more permanents this turn, this creature deals that much damage to any target.', '3/2')], []] });
    t.cast(0, 'Test Ditch', both(aimAt([1]), pick('A', 'B')));
    expect(lives(t)).toEqual([40, 38]);
    nextMain(t, 1, aimAt([1]));
    expect(lives(t)).toEqual([40, 36]);
  });

  it('the life lost, for each of something', () => {
    const t = playTable({ libraries: libraries(), hands: [[readCard('Test Shriek', 'Sorcery', '{B}', 'Target opponent loses 1 life for each creature you control. You gain that much life.')], []], battlefield: [[bear('A'), bear('B')], []] });
    t.cast(0, 'Test Shriek', aimAt([1]));
    expect(lives(t)).toEqual([42, 38]);
  });

  it('is left to the players where nothing says how many', () => {
    expect(readings(written('Test Leech', 'Sorcery', '{W}', 'Target player loses all poison counters. Test Leech deals that much damage to that player.'))).not.toContain('understood');
    expect(readings(written('Test Fancy', 'Sorcery', '{U}', 'Target player draws cards equal to the number of cards in their hand, then discards that many cards.'))).not.toContain('understood');
  });
});

describe('"you may remove a counter. If you do" with no counter there to remove (CR 118.3, 122.1, 608.2d)', () => {
  it('is not offered, and nothing follows; with enough of them it is', () => {
    for (const held of [0, 1, 2]) {
      const t = playTable({ libraries: libraries(), hands: [[readCard('Test Zip', 'Instant', '{U}', 'Draw a card.')], []],
        battlefield: [[{ ...readCard('Test Droplet', 'Artifact', '{2}', 'Whenever you cast a spell, you may remove two charge counters from this artifact. If you do, you gain 3 life.'), counters: { charge: held } } as CardSpec], []] });
      t.sc.find('Test Droplet').counters = held === 0 ? {} : { charge: held };
      t.cast(0, 'Test Zip', say(true));
      expect([held, t.life(0), t.asked.some((p) => p.body.k === 'yesNo')]).toEqual([held, held === 2 ? 43 : 40, held === 2]);
    }
  });
});

describe('a permission given to cards in a graveyard (CR 601.3b, 611.2c)', () => {
  it('lets them be cast from there this turn, and only what had it', () => {
    const t = playTable({ libraries: libraries(), hands: [[readCard('Test Feast', 'Sorcery', '{W}', 'Creature cards in your graveyard gain "You may cast this card from your graveyard" until end of turn.')], []],
      graveyards: [[bear('Test Fallen'), readCard('Test Zip', 'Instant', '{U}', 'Draw a card.')], []] });
    expect(() => t.cast(0, 'Test Fallen')).toThrow();
    t.cast(0, 'Test Feast');
    expect(() => t.cast(0, 'Test Zip')).toThrow();
    t.cast(0, 'Test Fallen');
    expect(t.sc.find('Test Fallen').zone).toBe('battlefield');
  });
});

describe('"that creature" and "that permanent" are the target named before, also when it was named only in an amount or as what was fought (CR 608.2c)', () => {
  it('an opponent gains control of the permanent whose mana value was counted', () => {
    const t = playTable({ libraries: libraries(), hands: [[readCard('Test Handover', 'Sorcery', '{U}', 'Draw cards equal to the mana value of target artifact or creature you control. An opponent gains control of that permanent.')], []],
      battlefield: [[bear('Test Gift')], []] });
    t.cast(0, 'Test Handover', aimAt(['Test Gift']));
    expect(t.hand(0)).toHaveLength(1);
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Gift')).controller).toBe(1);
  });

  it('the creature that was fought is exiled when it would die', () => {
    const t = playTable({ libraries: libraries(), hands: [[readCard('Test Burrower', 'Creature — Worm', '{G}', 'When this creature enters, it fights up to one target creature an opponent controls. If that creature would die this turn, exile it instead.', '4/4')], []],
      battlefield: [[], [bear('Test Prey')]] });
    t.cast(0, 'Test Burrower', aimAt(['Test Prey']));
    expect(t.sc.find('Test Prey').zone).toBe('exile');
  });
});

describe('the counters on what was sacrificed to pay for its own ability are counted as it last was (CR 608.2h)', () => {
  it('"Sacrifice this artifact: It deals damage equal to the number of charge counters on it"', () => {
    const t = playTable({ libraries: libraries(), battlefield: [[readCard('Test Furnace', 'Artifact', '{2}', '{T}, Sacrifice this artifact: It deals damage equal to the number of charge counters on it to any target.')], []] });
    t.sc.state.objects[t.sc.id('Test Furnace')]!.counters.charge = 3;
    const before = t.sc.state.players[1]!.life;
    t.activate(0, 'Test Furnace', 0, (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ player: 1 }]] } : undefined));
    expect(t.sc.state.players[1]!.life).toBe(before - 3);
  });
});

describe('"it" before anything was acted on is the source of an activated ability (CR 113.7a, 608.2h)', () => {
  const at1: Chooser = (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ player: 1 }]] } : undefined);
  const life = (t: PlayTable): number[] => t.sc.state.players.map((p) => p.life);

  it('"Remove a +1/+1 counter from this creature: It deals 1 damage", and with its last counter, when it dies of it', () => {
    const t = playTable({ libraries: libraries(), battlefield: [[readCard('Test Launcher', 'Artifact Creature — Construct', '{2}', 'Remove a +1/+1 counter from this creature: It deals 1 damage to any target.', '0/0')], []] });
    t.sc.state.objects[t.sc.id('Test Launcher')]!.counters['+1/+1'] = 1;
    t.activate(0, 'Test Launcher', 0, at1);
    expect([life(t)[1], t.sc.find('Test Launcher').zone]).toStrictEqual([39, 'graveyard']);
  });

  it('"Discard this card: It deals 4 damage to target creature"', () => {
    const t = playTable({ libraries: libraries(), hands: [[readCard('Test Flare', 'Creature — Spirit', '{R}', '{R}, Discard this card: It deals 4 damage to target creature.', '1/1')], []], battlefield: [[], [bear('Test Prey')]] });
    t.activate(0, 'Test Flare', 0, aimAt(['Test Prey']));
    expect(t.sc.find('Test Prey').zone).toBe('graveyard');
  });

  it('"Remove all +1/+1 counters: It deals damage equal to the number removed", "Sacrifice ~: You gain life equal to its power", "X counters, where X is its power"', () => {
    const t = playTable({ libraries: libraries(), battlefield: [[
      readCard('Test Heads', 'Creature — Hydra', '{R}', '{T}, Remove all +1/+1 counters from this creature: It deals damage to any target equal to the number of +1/+1 counters removed this way.', '1/1'),
      readCard('Test Cake', 'Creature — Food', '{2}', '{0}, Sacrifice this creature: You gain life equal to its power.', '3/3'),
      readCard('Test Grower', 'Creature — Hydra', '{G}', '{0}: Put X +1/+1 counters on this creature, where X is its power.', '2/2')], []] });
    t.sc.state.objects[t.sc.id('Test Heads')]!.counters['+1/+1'] = 2;
    t.activate(0, 'Test Heads', 0, at1);
    t.activate(0, 'Test Cake', 0);
    t.activate(0, 'Test Grower', 0);
    expect([life(t), chars(t.sc.state, t.sc.lib, t.sc.id('Test Grower')).power]).toStrictEqual([[43, 38], 4]);
  });

  it('"You may have this creature get +1/-1. If you don\'t, it gets -1/+1"', () => {
    for (const [yes, size] of [[true, [4, 2]], [false, [2, 4]]] as const) {
      const t = playTable({ libraries: libraries(), battlefield: [[readCard('Test Shifter', 'Creature — Shapeshifter', '{1}', "{0}: You may have this creature get +1/-1 until end of turn. If you don't, it gets -1/+1 until end of turn.", '3/3')], []] });
      t.activate(0, 'Test Shifter', 0, say(yes));
      const d = chars(t.sc.state, t.sc.lib, t.sc.id('Test Shifter'));
      expect([d.power, d.toughness]).toStrictEqual(size);
    }
  });

  it('"You may have target creature get +2/-2. If you don\'t, it gets -2/+2" has one target', () => {
    for (const [yes, size] of [[true, [5, 1]], [false, [1, 5]]] as const) {
      const t = playTable({ libraries: libraries(), hands: [[readCard('Test Parasite', 'Instant', '{U}', "You may have target creature get +2/-2 until end of turn. If you don't, it gets -2/+2 until end of turn.")], []], battlefield: [[], [readCard('Test Host', 'Creature — Ox', '{G}', '', '3/3')]] });
      let targets = 0;
      t.cast(0, 'Test Parasite', both((p) => { if (p.body.k === 'targets') targets = p.body.reqs.length; return undefined; }, both(aimAt(['Test Host']), say(yes))));
      const d = chars(t.sc.state, t.sc.lib, t.sc.id('Test Host'));
      expect([targets, d.power, d.toughness]).toStrictEqual([1, ...size]);
    }
  });
});

describe('"its toughness" after "if you sacrificed an Angel this way" is the sacrificed creature\'s (CR 608.2h)', () => {
  it('as many tokens as it was tough, and one for any other creature', () => {
    for (const [type, tokens] of [['Angel', 4], ['Bear', 1]] as const) {
      const t = playTable({ libraries: libraries(), battlefield: [[
        readCard('Test Sire', 'Creature — Demon', '{B}', 'Sacrifice another creature: Create a Blood token. If you sacrificed an Angel this way, create a number of Blood tokens equal to its toughness instead.', '3/3'),
        readCard('Test Gift', 'Creature — ' + type, '{W}', '', '2/4')], []] });
      t.activate(0, 'Test Sire', 0, pick('Test Gift'));
      expect(t.sc.state.zones.battlefield.length).toBe(1 + tokens);
    }
  });
});

describe('"that much" and "that many", one play for each shape of the sentence (CR 608.2c, 608.2h)', () => {
  const at1: Chooser = (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ player: 1 }]] } : undefined);
  const put = (t: PlayTable, name: string, kind: string, n: number): void => { t.sc.state.objects[t.sc.id(name)]!.counters[kind] = n; };

  it('the loyalty counters removed, by paying for its own ability and by damage', () => {
    const t = playTable({ libraries: libraries(), pools: ['', 'R'], hands: [[], [readCard('Test Bolt', 'Instant', '{R}', 'Test Bolt deals 3 damage to target planeswalker.')]],
      battlefield: [[readCard('Test Pyre', 'Legendary Planeswalker — Pyre', '{R}', 'Whenever one or more loyalty counters are removed from Test Pyre, she deals that much damage to target opponent or planeswalker.\n[−2]: You gain 1 life.')], []] });
    put(t, 'Test Pyre', 'loyalty', 6);
    t.activate(0, 'Test Pyre', 1, at1);
    expect(lives(t)).toStrictEqual([41, 38]);
    t.d.pass(0);
    t.cast(1, 'Test Bolt', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[p.seat === 1 ? { obj: t.sc.id('Test Pyre') } : { player: 1 }]] } : undefined));
    expect(lives(t)).toStrictEqual([41, 35]);
  });

  it('the counters removed to pay: any number, and all of them', () => {
    const t = playTable({ libraries: libraries(), battlefield: [[
      readCard('Test Tank', 'Artifact', '{2}', '{T}, Remove any number of charge counters from this artifact: It deals that much damage to any target.'),
      readCard('Test Charm', 'Artifact', '{2}', '{T}, Remove all charge counters from this artifact: It deals that much damage to any target.')], []] });
    put(t, 'Test Tank', 'charge', 5);
    put(t, 'Test Charm', 'charge', 4);
    t.activate(0, 'Test Tank', 0, both((p) => (p.body.k === 'x' ? { k: 'x', x: 3 } : undefined), at1));
    expect([lives(t)[1], countersOf(t, 'Test Tank', 'charge')]).toStrictEqual([37, 2]);
    t.activate(0, 'Test Charm', 0, at1);
    expect([lives(t)[1], countersOf(t, 'Test Charm', 'charge')]).toStrictEqual([33, 0]);
  });

  it('the life paid', () => {
    const t = playTable({ libraries: libraries(), battlefield: [[readCard('Test Font', 'Enchantment', '{B}', 'Whenever you pay life, put that many blood counters on this enchantment.'), readCard('Test Altar', 'Artifact', '{1}', '{0}, Pay 3 life: You gain 1 life.')], []] });
    t.activate(0, 'Test Altar', 0);
    expect([lives(t)[0], countersOf(t, 'Test Font', 'blood')]).toStrictEqual([38, 3]);
  });

  it('the cards drawn for its power are discarded, as many as were drawn', () => {
    const t = playTable({ libraries: libraries(), battlefield: [[readCard('Test Spinner', 'Creature — Horror', '{B}', 'Whenever this creature attacks, you may draw cards equal to its power. If you do, discard that many cards.', '3/3')], []] });
    fight(t, [['Test Spinner', 1]], [], say(true));
    expect([t.hand(0).length, t.sc.state.zones.graveyard[0]!.length, lives(t)[1]]).toStrictEqual([0, 3, 37]);
  });

  it('"Otherwise, you lose that much life": the mana value, though only the other branch says of what', () => {
    const t = playTable({ libraries: libraries(), graveyards: [[readCard('Test Fallen', 'Creature — Ox', '{3}{B}', '', '2/2')], []],
      hands: [[readCard('Test Return', 'Sorcery', '{B}', "Kicker {2}\nReturn target creature card from your graveyard to the battlefield. If this spell was kicked, you gain life equal to that card's mana value. Otherwise, you lose that much life.")], []] });
    t.cast(0, 'Test Return', both(aimAt(['Test Fallen']), say(false)));
    expect([t.sc.find('Test Fallen').zone, lives(t)[0]]).toStrictEqual(['battlefield', 36]);
  });

  it('"Draw a card for each Island you control, then discard that many cards"', () => {
    const t = playTable({ libraries: libraries(), battlefield: [[basic('Island', 'I1'), basic('Island', 'I2')], []],
      hands: [[readCard('Test Stand', 'Sorcery', '{U}', 'You gain 2 life for each Plains you control. Draw a card for each Island you control, then discard that many cards.')], []] });
    t.cast(0, 'Test Stand');
    expect([t.hand(0).length, t.sc.state.zones.graveyard[0]!.length]).toStrictEqual([0, 3]);
  });
});

describe('"exile that card" after a token was made (CR 608.2c)', () => {
  it('is the card of the event, not the token', () => {
    const t = playTable({ libraries: libraries(), battlefield: [[readCard('Test Wight', 'Creature — Zombie', '{B}', 'Whenever a creature dealt damage by this creature this turn dies, create a tapped 2/2 black Zombie creature token and exile that card.', '4/4')], [bear('Test Prey')]] });
    fight(t, [['Test Wight', 1]], [['Test Prey', 'Test Wight']]);
    expect([t.sc.find('Test Prey').zone, t.sc.state.zones.battlefield.length]).toStrictEqual(['exile', 2]);
  });
});

describe('an emblem that gives creatures an ability about themselves (CR 113.3, 114.4)', () => {
  it('"{T}: This creature deals damage equal to its power" is each creature\'s own', () => {
    const t = playTable({ libraries: libraries(), battlefield: [[
      readCard('Test Moon', 'Legendary Planeswalker — Moon', '{G}', '[−2]: You get an emblem with "Creatures you control have haste and \'{T}: This creature deals damage equal to its power to any target.\'"'),
      readCard('Test Wolf', 'Creature — Wolf', '{G}', '', '3/3')], []] });
    t.sc.state.objects[t.sc.id('Test Moon')]!.counters.loyalty = 5;
    t.activate(0, 'Test Moon', 0);
    const at = chars(t.sc.state, t.sc.lib, t.sc.id('Test Wolf')).abilities.findIndex((a) => a.ir.kind === 'activated');
    t.activate(0, 'Test Wolf', at, (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ player: 1 }]] } : undefined));
    expect(lives(t)[1]).toBe(37);
  });
});
