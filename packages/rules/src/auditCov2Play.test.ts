// Wordings that were read whole and then did nothing, or the wrong thing: each is played here to the
// end, so that a reading which only looks right does not count. Invented cards.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { mainOf, advance } from './testing/advance.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { aimAt, both, countersOf, playTable, readCard, readings, say, pick, written } from './testing/play.js';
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
