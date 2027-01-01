// Played: wordings that used to be left to the players, each with the neighbours it must not be
// mistaken for.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { explainAbility } from './text/explain.js';
import { aimAt, both, fight, playTable, readings, say, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic } from './testing/scenario.js';

const man = (n: string, pt = '2/2') => written(n, 'Creature \u{2014} Soldier', '{1}', '', { pt });
const conf = (type: string, text: string) => readings(written('Test Card', type, '{1}', text, { pt: '1/1' }));
const nameOf = (t: PlayTable, id: string) => chars(t.sc.state, t.sc.lib, id).name;

describe('"enters tapped" as an event (CR 603.6a, 110.5b)', () => {
  const slow = () => written('Test Slow', 'Creature \u{2014} Ogre', '{1}', 'Test Slow enters tapped.', { pt: '3/3' });
  const life = (text: string) => {
    const horn = written('Test Horn', 'Enchantment', '{1}', text);
    expect(readings(horn)).toStrictEqual(['understood']);
    return (card: ReturnType<typeof man>) => {
      const t = playTable({ life: [40, 40], battlefield: [[horn], []], hands: [[card], []] });
      t.cast(0, card.card.name);
      return t.life(0) - 40;
    };
  };
  it('triggers for what entered tapped only, and "enters untapped" and "enters" as before', () => {
    const tapped = life('Whenever a creature enters tapped, you gain 1 life.');
    expect([tapped(slow()), tapped(man('Test Quick'))]).toStrictEqual([1, 0]);
    const untapped = life('Whenever a creature enters untapped, you gain 1 life.');
    expect([untapped(slow()), untapped(man('Test Quick'))]).toStrictEqual([0, 1]);
    const either = life('Whenever a creature enters, you gain 1 life.');
    expect([either(slow()), either(man('Test Quick'))]).toStrictEqual([1, 1]);
  });
  it('with "the battlefield", "under your control" and "one or more"', () => {
    for (const text of ['Whenever a creature enters the battlefield tapped, you gain 1 life.', 'Whenever a creature enters the battlefield tapped under your control, you gain 1 life.', 'Whenever one or more creatures enter tapped, you gain 1 life.']) {
      const gain = life(text);
      expect([gain(slow()), gain(man('Test Quick'))], text).toStrictEqual([1, 0]);
    }
  });
  it('asks how it entered, not what became of it in the same resolution', () => {
    const make = (tapped: string) => 'Create a ' + tapped + '1/1 white Soldier creature token. ';
    const back = 'Return target creature card from your graveyard to the battlefield';
    const life = (when: string, text: string, aim?: Chooser) => {
      const horn = written('Test Horn', 'Enchantment', '{1}', 'Whenever a creature enters ' + when + ', you gain 1 life.');
      const spell = written('Test Rite', 'Sorcery', '{1}', text);
      expect([...readings(horn), ...readings(spell)], text).toStrictEqual(['understood', 'understood']);
      const t = playTable({ life: [40, 40], battlefield: [[horn], []], hands: [[spell], []], graveyards: [[man('Test Quick')], []] });
      t.cast(0, 'Test Rite', aim);
      return t.life(0) - 40;
    };
    const both = (text: string, aim?: Chooser) => [life('tapped', text, aim), life('untapped', text, aim)];
    // [as one that entered tapped, as one that entered untapped]
    expect(both(make('tapped ') + 'Untap all creatures.')).toStrictEqual([1, 0]);
    expect(both(make('') + 'Tap all creatures.')).toStrictEqual([0, 1]);
    expect(both(make('tapped ') + 'Tap all creatures.')).toStrictEqual([1, 0]);
    expect(both(make('') + 'Untap all creatures.')).toStrictEqual([0, 1]);
    expect(both(make('tapped ') + 'Untap all creatures. Tap all creatures.')).toStrictEqual([1, 0]);
    expect(both(back + ' tapped. Untap all creatures.', aimAt(['Test Quick']))).toStrictEqual([1, 0]);
    expect(both(back + '. Tap all creatures.', aimAt(['Test Quick']))).toStrictEqual([0, 1]);
  });
  it('a card revealed as it enters decides it (CR 614.1c), though the question comes after', () => {
    const den = () => written('Test Den', 'Land', '', 'As Test Den enters, you may reveal a Soldier card from your hand. Test Den enters tapped unless you revealed a Soldier card this way or you control a Soldier.');
    expect(readings(den())).toStrictEqual(['understood']);
    const life = (when: string, reveal: boolean) => {
      const horn = written('Test Horn', 'Enchantment', '{1}', 'Whenever a land enters ' + when + ', you gain 1 life.');
      const t = playTable({ life: [40, 40], battlefield: [[horn], []], hands: [[den(), man('A')], []] });
      t.d.act(0, { t: 'playLand', obj: t.sc.id('Test Den'), face: 'front' });
      t.settle((p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: reveal ? p.body.from : [] } : undefined));
      expect(t.sc.find('Test Den').status.tapped).toBe(!reveal);
      return t.life(0) - 40;
    };
    expect([life('tapped', false), life('untapped', false)]).toStrictEqual([1, 0]);
    expect([life('tapped', true), life('untapped', true)]).toStrictEqual([0, 1]);
  });
  it('is not the replacement effect of the same words', () => {
    expect(slow().extra[0]?.kind).toBe('replacement');
    expect(written('Test Mire', 'Enchantment', '{1}', 'Creatures your opponents control enter tapped.').extra[0]?.kind).toBe('replacement');
  });
});

describe('"attacks enchanted player" (CR 303.4m, 508.1b)', () => {
  const run = (text: string, attacks: [string, number][], more: Chooser = () => undefined) => {
    const curse = written('Test Curse', 'Enchantment \u{2014} Aura', '{1}', 'Enchant player\n' + text);
    expect(readings(curse), text).toStrictEqual(['understood', 'understood']);
    const lands = Array.from({ length: 5 }, (_x, i) => basic('Forest', 'Spare Forest ' + i));
    const t = playTable({ players: 3, life: [40, 40, 40], hands: [[curse], [], []], battlefield: [[man('A'), man('B')], [], []], libraries: [lands, lands, lands] });
    t.cast(0, 'Test Curse', aimAt([1]));
    fight(t, attacks, [], more);
    return [t.life(0), t.life(1), t.life(2)];
  };
  it('each creature that attacks that player, and none that attacks another', () => {
    const text = 'Whenever a creature attacks enchanted player, you gain 1 life.';
    expect(run(text, [['A', 1], ['B', 1]])).toStrictEqual([42, 36, 40]);
    expect(run(text, [['A', 1], ['B', 2]])).toStrictEqual([41, 38, 38]);
    expect(run(text, [['A', 2]])).toStrictEqual([40, 40, 38]);
  });
  it('once for them all with "one or more", "you attack" and "is attacked"', () => {
    for (const text of ['Whenever one or more creatures attack enchanted player, you gain 1 life.', 'Whenever you attack enchanted player with one or more creatures, you gain 1 life.', 'Whenever you attack enchanted player, you gain 1 life.', 'Whenever enchanted player is attacked, you gain 1 life.']) {
      expect(run(text, [['A', 1], ['B', 1]]), text).toStrictEqual([41, 36, 40]);
      expect(run(text, [['A', 2]]), text).toStrictEqual([40, 40, 38]);
    }
  });
  it('counts only those that attack that player', () => {
    const text = 'Whenever you attack enchanted player with two or more creatures, you gain 1 life.';
    expect(run(text, [['A', 1], ['B', 1]])).toStrictEqual([41, 36, 40]);
    expect(run(text, [['A', 1], ['B', 2]])).toStrictEqual([40, 38, 38]);
  });
  it('"that player" could be either of the two and is left to the players; an enchanted "player" that attacks is a creature of the card\'s own', () => {
    expect(conf('Enchantment \u{2014} Aura', 'Enchant player\nWhenever a creature attacks enchanted player, that player loses 1 life.')).toStrictEqual(['understood', 'none']);
    expect(conf('Enchantment \u{2014} Aura', 'Enchant player\nWhenever enchanted player attacks, you gain 1 life.')).toStrictEqual(['none', 'none']);
  });
});

describe('damage to "that creature\'s controller" (CR 608.2c)', () => {
  const text = "Destroy target creature. Test Bolt deals 2 damage to that creature's controller.";
  it('is dealt to who controlled it', () => {
    const bolt = written('Test Bolt', 'Sorcery', '{1}', text);
    expect(readings(bolt)).toStrictEqual(['understood']);
    const t = playTable({ life: [40, 40], hands: [[bolt], []], battlefield: [[man('Mine')], [man('Theirs')]] });
    t.cast(0, 'Test Bolt', aimAt(['Theirs']));
    expect([t.life(0), t.life(1), t.sc.find('Theirs').zone]).toStrictEqual([40, 38, 'graveyard']);
  });
  it('after an event about a creature, and not after one about a land or about none', () => {
    const last = "Test Card deals 1 damage to that creature's controller.";
    for (const when of ['Whenever a creature becomes tapped, ', 'Whenever a creature dies, ', 'Whenever Test Card blocks a creature, ']) expect(conf('Creature \u{2014} Soldier', when + last), when).toStrictEqual(['understood']);
    for (const when of ['Whenever a land enters, ', 'At the beginning of your upkeep, ']) expect(conf('Creature \u{2014} Soldier', when + last), when).toStrictEqual(['none']);
  });
  it('is the creature named before, when the last thing named is no creature', () => {
    const t = playTable({ life: [40, 40], hands: [[written('Test Bolt', 'Sorcery', '{1}', "Destroy target creature. Destroy target artifact. Test Bolt deals 2 damage to that creature's controller.")], []], battlefield: [[written('Mine', 'Artifact', '{1}', '')], [man('Theirs')]] });
    t.cast(0, 'Test Bolt', aimAt(['Theirs'], ['Mine']));
    expect([t.life(0), t.life(1)]).toStrictEqual([40, 38]);
  });
});

describe('"each creature becomes a copy of ..." (CR 707.2)', () => {
  const play = (text: string) => {
    const card = written('Test Mirror', 'Sorcery', '{1}', text);
    expect(readings(card)).toStrictEqual(['understood']);
    const t = playTable({ hands: [[card], []], battlefield: [[man('A'), man('B')], [man('Titan', '7/7'), man('C')]] });
    const ids = ['A', 'B', 'Titan', 'C'].map((n) => t.sc.id(n));
    t.cast(0, 'Test Mirror', aimAt(['Titan']));
    return ids.map((id) => nameOf(t, id));
  };
  it('every one, or those of one player', () => {
    expect(play('Each creature becomes a copy of target creature until end of turn.')).toStrictEqual(['Titan', 'Titan', 'Titan', 'Titan']);
    expect(play('Each creature you control becomes a copy of target creature until end of turn.')).toStrictEqual(['Titan', 'Titan', 'Titan', 'C']);
  });
  it('one permanent is as it was, and what is no permanent or keeps one name for all is left to the players', () => {
    expect(conf('Sorcery', 'Target creature becomes a copy of another target creature until end of turn.')).toStrictEqual(['understood']);
    for (const text of ['Each creature card in your graveyard becomes a copy of target creature.', 'Each creature you control becomes a copy of target creature, except its name is Test Card.', 'Target creature becomes a copy of each creature you control.']) {
      expect(conf('Sorcery', text), text).toStrictEqual(['none']);
    }
  });
  it('"each other" is explained as it is written', () => {
    const [a] = written('Test Card', 'Sorcery', '{1}', 'Destroy each other creature.').extra;
    expect(explainAbility(a!)).toBe('Destroy each other creature.');
  });
});

describe('X in a cost that is no mana (CR 107.3, 601.2b)', () => {
  it('is asked, bounded by what can be paid, and paid', () => {
    const relic = written('Test Relic', 'Artifact', '{1}', 'Sacrifice X creatures: You gain X life.');
    expect(readings(relic)).toStrictEqual(['understood']);
    const t = playTable({ life: [40, 40], battlefield: [[relic, man('A'), man('B')], []] });
    t.activate(0, 'Test Relic', 0, both((p) => (p.body.k === 'x' ? { k: 'x', x: 2 } : undefined)));
    expect(t.asked.flatMap((p) => (p.body.k === 'x' ? [p.body.max] : []))).toStrictEqual([2]);
    expect([t.life(0), t.sc.find('A').zone, t.sc.find('B').zone]).toStrictEqual([42, 'graveyard', 'graveyard']);
  });
});

describe('words left out, and sentences said once for each player', () => {
  it('"you may" stands or falls whole', () => {
    const hand = 'Target opponent reveals their hand. ';
    for (const ok of ['Exile a nonland card from it.', 'You exile a nonland card from it.', 'You may exile a nonland card from it.', 'You choose a nonland card from it. Exile that card.']) expect(conf('Sorcery', hand + ok), ok).toStrictEqual(['understood']);
    expect(conf('Sorcery', hand + 'May exile a nonland card from it.')).not.toContain('understood');
    const upTo = (text: string) => JSON.stringify(written('Test Card', 'Sorcery', '{1}', hand + text).extra).includes('"upTo":true');
    expect([upTo('You may exile a nonland card from it.'), upTo('You exile a nonland card from it.')]).toStrictEqual([true, false]);
  });
  it('a list of zones needs its commas or its "or"', () => {
    const from = (zones: string) => conf('Enchantment', "Creatures your opponents control can't enter the battlefield from " + zones + '.');
    for (const ok of ['their graveyards', 'their libraries or graveyards', 'their libraries, hands, or graveyards', 'their libraries, hands or graveyards']) expect(from(ok), ok).toStrictEqual(['understood']);
    expect(from('their libraries hands graveyards')).toStrictEqual(['none']);
  });
  it('"for each player," once: with and without "until ~ leaves the battlefield"', () => {
    const until = (text: string) => { const c = written('Test Card', 'Enchantment', '{1}', 'When Test Card enters, ' + text); return [readings(c), JSON.stringify(c.extra).includes('"until":"sourceLeaves"')]; };
    const exile = 'exile up to one target creature that player controls';
    expect(until('for each player, ' + exile + '.')).toStrictEqual([['understood'], false]);
    expect(until('for each player, ' + exile + ' until Test Card leaves the battlefield.')).toStrictEqual([['understood'], true]);
    expect(until('for each opponent, ' + exile + '.')).toStrictEqual([['understood'], false]);
    expect(until('for each player, for each player, ' + exile + '.')[0]).not.toContain('understood');
  });
  it('"prevent all damage": each place the time may stand', () => {
    const said = (text: string) => { const c = written('Test Card', 'Instant', '{1}', text); expect(readings(c), text).toStrictEqual(['understood']); return c.extra.flatMap((a) => (a.kind === 'spell' ? a.effect.steps : [])); };
    expect(said('Prevent all combat damage that would be dealt this turn.')).toStrictEqual([{ op: 'prevent', combat: true }]);
    expect(said('Prevent all damage that would be dealt to you this turn.')).toStrictEqual([{ op: 'prevent', player: 'you', side: 'to' }]);
    for (const [text, side] of [['Prevent all combat damage that would be dealt this turn by target creature.', 'by'], ['Prevent all combat damage that would be dealt to and dealt by target creature this turn.', 'both']]) {
      expect(said(text as string)[0], text).toMatchObject({ op: 'prevent', combat: true, side });
    }
    expect(said('Until end of turn, target creature gets +1/+1 and prevent all damage that would be dealt to you.')[1]).toMatchObject({ op: 'prevent', player: 'you' });
  });
});

describe('"create a Food token or a Treasure token"', () => {
  it('is asked and explained with both', () => {
    const fair = written('Test Fair', 'Sorcery', '{1}', 'Create a Food token or a Treasure token.');
    expect(explainAbility(fair.extra[0]!)).toBe('Create a Food token or a Treasure token.');
    const t = playTable({ hands: [[fair], []] });
    t.cast(0, 'Test Fair', say(false));
    const asked = t.asked.flatMap((p) => (p.body.k === 'yesNo' ? [p.body.text] : []));
    expect(asked).toStrictEqual(['You may: create a Food token. If you do not: create a Treasure token.']);
    expect(t.sc.state.zones.battlefield.map((id) => nameOf(t, id))).toContain('Treasure');
  });
  it('a "you may" says what it offers: how much, to whom, and the card by its name', () => {
    const asked = (text: string): string[] => {
      const t = playTable({ hands: [[written('Test Offer', 'Sorcery', '{1}', text)], []] });
      t.cast(0, 'Test Offer', say(false));
      return t.asked.flatMap((p) => (p.body.k === 'yesNo' ? [p.body.text] : []));
    };
    expect(asked('You may draw two cards.')).toStrictEqual(['You may: draw two cards']);
    expect(asked('You may have ~ deal 3 damage to each opponent.')).toStrictEqual(['You may: Test Offer deals 3 damage to each opponent']);
    // Another player is told how much as well, as what they do themselves.
    const doom = written('Test Doom', 'Sorcery', '{1}', 'Destroy target creature. Its controller may draw two cards.');
    const t = playTable({ hands: [[doom], []], battlefield: [[], [written('Test Bear', 'Creature — Bear', '{1}', '', { pt: '2/2' })]] });
    t.cast(0, 'Test Doom', say(false));
    expect(t.asked.flatMap((p) => (p.body.k === 'yesNo' ? [[p.seat, p.body.text]] : []))).toStrictEqual([[1, 'You may: draw two cards']]);
  });
  it('a "you may" keeps the card\'s name out of the ability it gives (CR 201.5)', () => {
    const asked = (text: string): string[] => {
      const t = playTable({ hands: [[written('Test Offer', 'Sorcery', '{1}', text)], []] });
      t.cast(0, 'Test Offer', say(false));
      return t.asked.flatMap((p) => (p.body.k === 'yesNo' ? [p.body.text] : []));
    };
    expect(asked('You may create a 1/1 red Goblin creature token with "Sacrifice this creature: Draw a card."')).toStrictEqual(['You may: create a 1/1 red Goblin creature token with "Sacrifice this permanent: Draw a card."']);
    // Before the quoted ability and after it, "~" is the card itself.
    const [both] = asked('You may have ~ deal 1 damage to each opponent, then create a 1/1 red Goblin creature token with "Sacrifice this creature: Draw a card.", then ~ deals 2 damage to each opponent.');
    expect(both).toContain('Test Offer deals 1 damage');
    expect(both).toContain('"Sacrifice this permanent: Draw a card."');
    expect(both).toContain('Test Offer deals 2 damage');
  });
  it('is not said that short when a token is tapped or the choice has a limit', () => {
    const said = (text: string) => { const [a] = written('Test Card', 'Sorcery', '{1}', text).extra; expect(a?.conf, text).toBe('understood'); return explainAbility(a!); };
    expect(said("You may create a Food token. If you don't, create a Treasure token.")).toBe('Create a Food token or a Treasure token.');
    for (const text of ["You may create a tapped Food token. If you don't, create a Treasure token.", "You may create a Food token. If you don't, create a tapped Treasure token."]) expect(said(text)).toBe(text);
    const fair = written('Test Fair', 'Sorcery', '{1}', 'Create a Food token or a Treasure token.').extra[0]!;
    const limited = { ...fair, effect: { steps: fair.kind === 'spell' ? fair.effect.steps.map((s) => ({ ...s, once: true })) : [] } } as typeof fair;
    expect(explainAbility(limited)).toBe("You may create a Food token. If you don't, create a Treasure token. Do this only once each turn.");
  });
  it('another "you may" is asked and explained as before', () => {
    const nap = written('Test Nap', 'Sorcery', '{1}', 'You may gain 1 life.');
    const t = playTable({ hands: [[nap], []] });
    t.cast(0, 'Test Nap', say(true));
    expect(t.asked.flatMap((p) => (p.body.k === 'yesNo' ? [p.body.text] : []))[0]).toBe('You may: gain 1 life');
    expect(explainAbility(written('Test Card', 'Sorcery', '{1}', "You may create a Food token. If you don't, you gain 1 life.").extra[0]!)).toBe("You may create a Food token. If you don't, you gain 1 life.");
  });
});

describe('a token made in place of a death (CR 111.10, 614.6)', () => {
  const after = (token: string) => {
    const keeper = written('Test Keeper', 'Enchantment', '{1}', 'If a nontoken creature you control would die, instead exile that card and create ' + token + '.');
    expect(readings(keeper)).toStrictEqual(['understood']);
    const t = playTable({ hands: [[written('Test End', 'Sorcery', '{1}', 'Destroy target creature.')], []], battlefield: [[keeper, man('A')], []] });
    t.cast(0, 'Test End', aimAt(['A']));
    expect(t.sc.find('A').zone).toBe('exile');
    const made = t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id)).filter((d) => d.name !== 'Test Keeper' && !d.types.includes('land'));
    expect(made.length).toBe(1);
    return made[0]!;
  };
  it('a predefined one has its ability, one told by its size is what the text says', () => {
    const food = after('a Food token');
    expect([food.name, food.types, food.subtypes, food.abilities.map((a) => a.ir.kind)]).toStrictEqual(['Food', ['artifact'], ['Food'], ['activated']]);
    const zombie = after('a 2/2 black Zombie creature token');
    expect([zombie.name, zombie.power, zombie.toughness, zombie.colors, zombie.abilities]).toStrictEqual(['Zombie', 2, 2, ['B'], []]);
  });
  it('one of which only the name is told is left to the players', () => {
    expect(conf('Enchantment', 'If a nontoken creature you control would die, instead exile that card and create a Lucky Coin token.')).toStrictEqual(['none']);
  });
});
