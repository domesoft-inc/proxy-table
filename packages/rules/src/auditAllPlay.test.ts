// Faults found by playing every card the reader calls automatic: a wording read whole that did the
// wrong thing, nothing, or asked the players. One play for each shape, with invented cards; every
// play also says that nobody was asked to carry anything out by hand.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { advance } from './testing/advance.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { aimAt, both, countNamed, fight, playTable, readCard, say, written } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { asCommander, basic } from './testing/scenario.js';

const woods = (): CardSpec[] => Array.from({ length: 12 }, (_x, i) => basic('Forest', 'Spare Wood ' + i));
const libraries = (): CardSpec[][] => [woods(), woods()];
const bear = (name: string): CardSpec => readCard(name, 'Creature — Bear', '{G}', '', '2/2');
const spell = (name: string, text: string, type = 'Sorcery'): CardSpec => readCard(name, type, '{G}', text);
const byHand = (t: PlayTable): number => t.asked.filter((p) => p.body.k === 'resolveByHand').length;
const of = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name, { zone: 'battlefield' }));

describe('creature types that end in s (CR 205.3m)', () => {
  it('"Astartes" and "Custodes" are no plurals', () => {
    const t = playTable({ libraries: libraries(), battlefield: [[
      readCard('Test Banner', 'Artifact', '{2}', 'Astartes you control get +1/+1.'),
      readCard('Test Marine', 'Creature — Astartes', '{W}', '', '1/1'),
    ], []], hands: [[spell('Test Muster', 'Create two 2/2 white Astartes Warrior creature tokens with vigilance.')], []] });
    t.cast(0, 'Test Muster');
    const made = t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id)).filter((d) => d.kind === 'token');
    expect(made.map((d) => [d.subtypes, d.power])).toEqual([[['Astartes', 'Warrior'], 3], [['Astartes', 'Warrior'], 3]]);
    expect(of(t, 'Test Marine').power).toBe(2);
    expect(byHand(t)).toBe(0);
  });
});

const lives = (t: PlayTable): number[] => t.sc.state.players.map((p) => p.life);

describe('several sources of damage and "its controller" (CR 120.3a, 608.2h)', () => {
  it('"Each creature deals 1 damage to its controller"', () => {
    const t = playTable({ libraries: libraries(), battlefield: [[bear('Test Bear')], [bear('Test Cub'), bear('Test Sow'), bear('Test Boar')]],
      hands: [[spell('Test Turning', 'Each creature deals 1 damage to its controller.', 'Instant'), spell('Test Hunt', "Destroy target creature. Each Bear you control deals 1 damage to that creature's controller.")], []] });
    t.cast(0, 'Test Turning');
    expect(lives(t)).toEqual([39, 37]);
    t.cast(0, 'Test Hunt', aimAt(['Test Cub']));
    expect(lives(t)).toEqual([39, 36]);
    expect(byHand(t)).toBe(0);
  });
});

describe('"sacrifice that token unless you pay an amount of {E} equal to its mana value" (CR 603.7c, 608.2h)', () => {
  const engine = (): CardSpec => readCard('Test Copier', 'Creature — Artificer', '{R}', "Whenever this creature attacks, create a tapped and attacking token that's a copy of up to one other target nontoken creature you control. You get {E}{E} (two energy counters). At the beginning of the next end step, sacrifice that token unless you pay an amount of {E} equal to its mana value.", '2/2');
  const round = (aim: Chooser): PlayTable => {
    const t = playTable({ libraries: libraries(), battlefield: [[engine(), bear('Test Bear')], []] });
    fight(t, [['Test Copier', 1]], [], aim);
    advance(t, (s) => s.turn.active === 1, say(true));
    return t;
  };
  it('with no target there is no token, and nobody is asked for anything', () => {
    const t = round((p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[]] } : undefined));
    expect([byHand(t), t.sc.state.players[0]!.counters.energy, countNamed(t, 'Test Bear')]).toEqual([0, 2, 1]);
  });
  it('with one it is paid for', () => {
    const t = round(aimAt(['Test Bear']));
    expect([byHand(t), t.sc.state.players[0]!.counters.energy, countNamed(t, 'Test Bear')]).toEqual([0, 1, 2]);
  });
});

describe('"that spell" after its target was changed (CR 115.7a, 608.2c)', () => {
  it('"You lose life equal to that spell\'s mana value"', () => {
    const t = playTable({ libraries: libraries(), battlefield: [[], []], hands: [[readCard('Test Bolt', 'Instant', '{2}{R}', 'Test Bolt deals 3 damage to target player.'),
      readCard('Test Trick', 'Instant', '{B}', "Change the target of target spell with a single target. You lose life equal to that spell's mana value.")], []] });
    t.put(0, 'Test Bolt', aimAt([0]));
    t.cast(0, 'Test Trick', (p, x) => (p.body.k === 'targets' && x.sc.state.casting ? aimAt(['Test Bolt'])(p, x) : undefined));
    expect(lives(t)).toEqual([37, 37]);
    expect(byHand(t)).toBe(0);
  });
});

describe('"Whenever you activate an ability, ... copy that ability" (CR 707.10, 602.2b)', () => {
  const wand = (): CardSpec => readCard('Test Wand', 'Artifact', '{1}', '{T}: This artifact deals 1 damage to any target.');
  it.each<[string, string]>([
    ["Whenever you activate an ability, if it isn't a mana ability, you may pay {2}. If you do, copy that ability. You may choose new targets for the copy.", 'paid'],
    ["Whenever you activate an ability that isn't a mana ability, copy it. You may choose new targets for the copy.", 'free'],
  ])('%s', (text) => {
    const t = playTable({ libraries: libraries(), battlefield: [[readCard('Test Rings', 'Artifact', '{3}', text), wand(), ...woods().slice(0, 2)], []] });
    t.activate(0, 'Test Wand', 0, both(aimAt([1]), say(true)));
    expect(lives(t)).toEqual([40, 38]);
    expect(byHand(t)).toBe(0);
    expect(countNamed(t, 'Test Rings')).toBe(1);
  });
  it('an ability whose cost sacrificed its own source, and one of the equipped creature', () => {
    const t = playTable({ libraries: libraries(), battlefield: [[
      readCard('Test Rings', 'Artifact', '{3}', "Whenever you activate an ability of an artifact, if it isn't a mana ability, copy that ability. You may choose new targets for the copy."),
      readCard('Test Snack', 'Artifact', '{1}', '{T}, Sacrifice this artifact: You gain 3 life.'),
    ], []] });
    t.activate(0, 'Test Snack', 0);
    expect(lives(t)).toEqual([46, 40]);
    expect(byHand(t)).toBe(0);
  });
});

describe('"Return that card ... under its owner\'s control at the beginning of that player\'s next end step" (CR 603.7)', () => {
  const text = "Exile up to one target creature. Return that card to the battlefield under its owner's control at the beginning of that player's next end step.";
  const after = (aim: Chooser): PlayTable => {
    const t = playTable({ libraries: libraries(), battlefield: [[], [bear('Test Bear')]], hands: [[spell('Test Detour', text)], []] });
    t.cast(0, 'Test Detour', aim);
    return t;
  };
  it("is the owner's end step, not the next one", () => {
    const t = after(aimAt(['Test Bear']));
    advance(t, (s) => s.turn.active === 1 && s.turn.step === 'upkeep');
    expect(countNamed(t, 'Test Bear')).toBe(0);
    advance(t, (s) => s.turn.active === 0);
    expect([countNamed(t, 'Test Bear'), byHand(t)]).toEqual([1, 0]);
  });
  it('with no target nothing is asked', () => {
    expect(byHand(after((p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[]] } : undefined)))).toBe(0);
  });
});

describe('an Aura that enters and speaks of the enchanted creature as "it" (CR 608.2c)', () => {
  const aura = (text: string): CardSpec => readCard('Test Weight', 'Enchantment — Aura', '{R}', 'Enchant creature\n' + text);
  const tap = spell('Test Nap', 'Tap target creature.');
  const on = (...cards: CardSpec[]): PlayTable => playTable({ libraries: libraries(), battlefield: [[bear('Test Bear')], []], hands: [cards, []] });
  it('"if enchanted creature is tapped, untap it", "if enchanted creature is a Bear, tap it"', () => {
    const t = on(tap, aura('When this Aura enters, if enchanted creature is tapped, untap it.'));
    t.cast(0, 'Test Nap', aimAt(['Test Bear']));
    t.cast(0, 'Test Weight', aimAt(['Test Bear']));
    expect(t.sc.find('Test Bear').status.tapped).toBe(false);
    const u = on(aura('When this Aura enters, if enchanted creature is a Bear, tap it.'));
    u.cast(0, 'Test Weight', aimAt(['Test Bear']));
    expect([u.sc.find('Test Bear').status.tapped, byHand(t), byHand(u)]).toEqual([true, 0, 0]);
  });
  it('"enchanted creature deals damage equal to its power"', () => {
    const t = on(aura('When this Aura enters, enchanted creature deals damage equal to its power to any other target.'));
    t.cast(0, 'Test Weight', (p, x) => (p.body.k !== 'targets' ? undefined : x.sc.state.casting ? aimAt(['Test Bear'])(p, x) : aimAt([1])(p, x)));
    expect([lives(t), byHand(t)]).toEqual([[40, 38], 0]);
  });
});

describe('"target creature you control deals damage equal to its power" in an enters ability (CR 608.2h)', () => {
  it.each<[string, string, number]>([['', 'its power', 3], [' twice', 'twice its power', 6]])('the power of the target, not of what entered:%s', (_n, words, dealt) => {
    const t = playTable({ libraries: libraries(), battlefield: [[readCard('Test Boar', 'Creature — Boar', '{G}', '', '3/3')], [readCard('Test Wall', 'Creature — Wall', '{G}', '', '0/9')]],
      hands: [[readCard('Test Trainer', 'Creature — Elf', '{G}', `When this creature enters, target creature you control deals damage equal to ${words} to target creature you don't control.`, '1/1')], []] });
    t.cast(0, 'Test Trainer', aimAt(['Test Boar'], ['Test Wall']));
    expect([t.sc.find('Test Wall').damage, byHand(t)]).toEqual([dealt, 0]);
  });
});

describe('"Exile ~ with three time counters on it" on a sorcery with suspend (CR 608.2n, 702.62)', () => {
  const refrain = (): CardSpec => readCard('Test Refrain', 'Sorcery', '{R}', 'You gain 1 life. Exile Test Refrain with three time counters on it.\nSuspend 3—{R}');
  it('is exiled as it resolves, and cast again when the last counter comes off', () => {
    const t = playTable({ libraries: libraries(), hands: [[refrain()], []] });
    t.cast(0, 'Test Refrain');
    expect([lives(t), t.sc.find('Test Refrain').zone, t.sc.find('Test Refrain').counters]).toEqual([[41, 40], 'exile', { time: 3 }]);
    advance(t, (s) => s.players[0]!.life === 42, say(true));
    expect([t.sc.find('Test Refrain').zone, t.sc.find('Test Refrain').counters, byHand(t)]).toEqual(['exile', { time: 3 }, 0]);
  });
  it('a copy of it only does the rest', () => {
    const t = playTable({ libraries: libraries(), hands: [[refrain(), spell('Test Echo', 'Copy target sorcery spell.', 'Instant')], []] });
    t.put(0, 'Test Refrain');
    t.cast(0, 'Test Echo', aimAt(['Test Refrain']));
    expect([lives(t), t.sc.state.zones.exile.length, byHand(t)]).toEqual([[42, 40], 1, 0]);
  });
});

describe('"the mana value of a commander you own on the battlefield or in the command zone" (CR 608.2d)', () => {
  const study = readCard('Test Lesson', 'Sorcery', '{B}', 'You draw X cards and you lose X life, where X is the mana value of a commander you own on the battlefield or in the command zone.');
  const chief = (name: string, cost: string): CardSpec => asCommander(readCard(name, 'Legendary Creature — Bear', cost, '', '2/2'));
  it('is that of the one chosen, asked once, and only where they differ', () => {
    const t = playTable({ libraries: libraries(), hands: [[study], []], battlefield: [[chief('Test Chief', '{4}{G}'), chief('Test Aide', '{1}{G}')], []] });
    t.cast(0, 'Test Lesson', (p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type: '2' } : undefined));
    expect([t.hand(0).length, t.life(0), byHand(t), t.asked.filter((p) => p.body.k === 'chooseType').length]).toEqual([2, 38, 0, 1]);
    const one = playTable({ libraries: libraries(), hands: [[study], []], battlefield: [[chief('Test Chief', '{4}{G}')], []] });
    one.cast(0, 'Test Lesson');
    expect([one.hand(0).length, one.life(0), byHand(one), one.asked.filter((p) => p.body.k === 'chooseType').length]).toEqual([5, 35, 0, 0]);
  });
});

describe('"Target player shuffles" (CR 701.24, 115.1)', () => {
  it('asks for the player, and that library is shuffled', () => {
    const t = playTable({ libraries: libraries(), battlefield: [[readCard('Test Lamp', 'Artifact', '{1}', '{T}, Sacrifice this artifact: Target player shuffles.')], []] });
    const before = t.sc.state.zones.library.map((l) => t.names(l));
    const events = t.activate(0, 'Test Lamp', 0, aimAt([1]));
    const after = t.sc.state.zones.library.map((l) => t.names(l));
    expect(events.flatMap((e) => (e.e.k === 'shuffle' ? [e.e.seat] : []))).toEqual([1]);
    expect([after[0], after[1]!.slice().sort(), byHand(t)]).toEqual([before[0], before[1]!.slice().sort(), 0]);
    expect(after[1]).not.toEqual(before[1]);
  });
});

describe('"Prevent the next X damage that would be dealt to target creature ... deals that much damage to any target" (CR 115.3, 615.5)', () => {
  it('has two targets, and the damage goes to the second', () => {
    const reward = readCard('Test Reward', 'Instant', '{W}', 'Prevent the next X damage that would be dealt to target creature this turn, where X is your devotion to white. If damage is prevented this way, ~ deals that much damage to any target.');
    const bolt = readCard('Test Zap', 'Instant', '{R}', '~ deals 2 damage to any target.');
    const t = playTable({ libraries: libraries(), hands: [[reward, bolt], []], battlefield: [[readCard('Test Saint', 'Creature — Bear', '{W}{W}{W}', '', '2/2')], []] });
    t.cast(0, 'Test Reward', aimAt(['Test Saint'], [1]));
    t.cast(0, 'Test Zap', aimAt(['Test Saint']));
    expect([t.sc.find('Test Saint').zone, t.life(0), t.life(1), byHand(t)]).toEqual(['battlefield', 40, 38, 0]);
  });
});

describe('"This ability costs {1} less to activate if it targets a creature with power 3 or less" (CR 601.2f, 602.2b)', () => {
  it('only with such a target', () => {
    const guard = readCard('Test Guard', 'Creature — Human', '{W}', '{2}, {T}: Tap target creature. This ability costs {1} less to activate if it targets a creature with power 3 or less.', '1/1');
    const paid = (name: string): number => {
      const t = playTable({ libraries: libraries(), battlefield: [[guard], [bear('Test Cub'), readCard('Test Giant', 'Creature — Giant', '{G}', '', '5/5')]] });
      t.activate(0, 'Test Guard', 0, aimAt([name]));
      expect([t.sc.find(name).status.tapped, byHand(t)]).toEqual([true, 0]);
      const p = t.asked.find((x) => x.body.k === 'pay');
      return p?.body.k === 'pay' ? (p.body.cost.mana ?? []).reduce((n, m) => n + (m.kind === 'generic' ? m.n : 1), 0) : 0;
    };
    expect([paid('Test Cub'), paid('Test Giant')]).toEqual([1, 2]);
  });
});

describe('"Whenever your opponents are dealt combat damage, if any of that damage was dealt by a Warrior" (CR 603.2c)', () => {
  it('is one event for all of them', () => {
    const blade = readCard('Test Blade', 'Creature — Azra Warrior', '{B}', 'Whenever your opponents are dealt combat damage, if any of that damage was dealt by a Warrior, you draw a card and you lose 1 life.', '1/3');
    const t = playTable({ players: 3, libraries: [woods(), woods(), woods()], battlefield: [[blade, readCard('Test Fighter', 'Creature — Warrior', '{B}', '', '2/2'), bear('Test Bear')], [], []] });
    fight(t, [['Test Blade', 1], ['Test Fighter', 2], ['Test Bear', 2]], []);
    expect([t.hand(0).length, t.sc.state.players.map((p) => p.life), byHand(t)]).toEqual([1, [39, 39, 36], 0]);
  });
});

describe('"defending player" said by something that does not attack itself (CR 508.5, 508.5a)', () => {
  it('"Whenever equipped creature becomes blocked, it deals 1 damage to defending player"', () => {
    const helm = readCard('Test Helm', 'Artifact — Equipment', '{R}', 'Equipped creature gets +1/+1.\nWhenever equipped creature becomes blocked, it deals 1 damage to defending player.\nEquip {1}');
    const t = playTable({ libraries: libraries(), battlefield: [[bear('Test Runner')], [bear('Test Wall')]], hands: [[helm], []] });
    t.cast(0, 'Test Helm');
    t.activate(0, 'Test Helm', 3, aimAt(['Test Runner']));
    fight(t, [['Test Runner', 1]], [['Test Wall', 'Test Runner']]);
    expect([t.life(1), byHand(t)]).toEqual([39, 0]);
  });
  it('"Each attacking creature gets +1/+0 for each nonbasic land defending player controls": of the player each one attacks', () => {
    const fall = readCard('Test Downfall', 'Instant', '{R}', 'Each attacking creature gets +1/+0 until end of turn for each nonbasic land defending player controls.');
    const cave = (n: number): CardSpec => readCard('Test Cave ' + n, 'Land', '', '{T}: Add {C}.');
    const t = playTable({ players: 3, libraries: [woods(), woods(), woods()], hands: [[fall], [], []], battlefield: [[bear('Test One'), bear('Test Two'), basic('Mountain', 'Test Hill')], [cave(1), cave(2), cave(3)], [cave(4)]] });
    advance(t, (s) => s.pending?.prompts[0]?.body.k === 'attackers');
    t.d.act(0, { t: 'answer', prompt: t.sc.state.pending!.prompts[0]!.id, answer: { k: 'attackers', attacks: [{ id: t.sc.id('Test One'), target: { player: 1 } }, { id: t.sc.id('Test Two'), target: { player: 2 } }] } });
    t.cast(0, 'Test Downfall');
    expect([of(t, 'Test One').power, of(t, 'Test Two').power, byHand(t)]).toEqual([5, 3, 0]);
  });
});

describe('"a token that\'s a copy of the exiled card" (CR 607.2a, 609.3)', () => {
  it('is no token when no card was exiled, and that card\'s copy when one was', () => {
    const steed = readCard('Test Steed', 'Creature — Horse', '{U}', 'When this creature enters, you may exile an artifact card from your hand.\nWhenever this creature attacks, create a tapped and attacking token that\'s a copy of the exiled card. Sacrifice that token at end of combat.\n{1}: Create a token that\'s a copy of the exiled card.', '4/3');
    for (const yes of [true, false]) {
      const t = playTable({ libraries: libraries(), hands: [[steed, readCard('Test Jar', 'Artifact', '{1}', '')], []] });
      t.cast(0, 'Test Steed', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: yes ? p.body.from.slice(0, 1) : [] } : say(yes)(p, t)));
      t.activate(0, 'Test Steed', 2);
      expect([t.sc.state.zones.exile.length, t.names(t.sc.state.zones.battlefield).filter((n) => n === 'Test Jar').length, byHand(t)], String(yes)).toEqual(yes ? [1, 1, 0] : [0, 0, 0]);
    }
  });
});

describe('"return this card to the battlefield transformed under your control attached to target opponent" (CR 303.4a, 712.14a)', () => {
  const curse = written('Test Lament', 'Enchantment — Aura Curse', '', "Enchant player\nAt the beginning of enchanted player's upkeep, that player loses 1 life.");
  it('from an Aura and from a creature', () => {
    const grace = written('Test Grace', 'Enchantment — Aura', '{W}', 'Enchant creature\nWhen enchanted creature dies, return this card to the battlefield transformed under your control attached to target opponent.', { back: curse });
    const witch = written('Test Witch', 'Creature — Human', '{B}', 'When this creature dies, return it to the battlefield transformed under your control attached to target opponent.', { back: curse, pt: '2/2' });
    for (const [card, dies] of [[grace, 'Test Cub'], [witch, 'Test Witch']] as const) {
      const t = playTable({ libraries: libraries(), hands: [[card, spell('Test Doom', 'Destroy target creature.')], []], battlefield: [[bear('Test Cub')], []] });
      t.cast(0, card.card.name, aimAt(['Test Cub']));
      t.cast(0, 'Test Doom', both(aimAt([dies]), aimAt([1])));
      const now = t.sc.state.zones.battlefield.map((id) => t.sc.state.objects[id]!).find((o) => o.attachedTo !== null);
      advance(t, (x) => x.turn.active === 1 && x.turn.step === 'draw');
      expect([now?.attachedTo, now?.controller, t.life(1), byHand(t)], dies).toEqual([{ player: 1 }, 0, 39, 0]);
    }
  });
});

describe('"When equipped creature deals combat damage to a player, unattach ~, then transform it" (CR 608.2c, 701.27)', () => {
  it('transforms the Equipment', () => {
    const demon = written('Test Fiend', 'Legendary Creature — Demon', '', 'Flying', { pt: '13/13' });
    const blade = written('Test Binder', 'Legendary Artifact — Equipment', '{7}', 'Equipped creature gets +1/+0.\nWhen equipped creature deals combat damage to a player, unattach ~, then transform it.\nEquip {1}', { back: demon });
    const t = playTable({ libraries: libraries(), battlefield: [[blade, bear('Test Bearer')], []] });
    t.activate(0, 'Test Binder', 3, aimAt(['Test Bearer']));
    fight(t, [['Test Bearer', 1]], []);
    const now = t.sc.state.objects[t.sc.id('Test Fiend')]!;
    expect([t.life(1), now.attachedTo, now.face, chars(t.sc.state, t.sc.lib, now.id).power, byHand(t)]).toEqual([37, null, 'back', 13, 0]);
  });
});

describe('"Whenever a creature an opponent controls dies, ~ deals 1 damage to that player" (CR 608.2c, 608.2h)', () => {
  it('to the one who controlled it', () => {
    const shriek = readCard('Test Screamer', 'Creature — Human', '{U}', 'Whenever a creature an opponent controls dies, ~ deals 1 damage to that player.', '1/1');
    const t = playTable({ players: 3, libraries: [woods(), woods(), woods()], hands: [[spell('Test Doom', 'Destroy target creature.')], [], []], battlefield: [[shriek], [], [bear('Test Foe')]] });
    t.cast(0, 'Test Doom', aimAt(['Test Foe']));
    expect([t.sc.state.players.map((p) => p.life), byHand(t)]).toEqual([[40, 40, 39], 0]);
  });
});

describe('"tap up to one target creature. You gain life equal to that creature\'s power" (CR 107.2, 601.2c)', () => {
  it('is no life with no target, and asks nothing', () => {
    const mare = readCard('Test Mare', 'Creature — Unicorn', '{W}', "When this creature enters, tap up to one target creature. You gain life equal to that creature's power.", '3/3');
    for (const aim of [[], ['Test Foe']]) {
      const t = playTable({ libraries: libraries(), hands: [[mare], []], battlefield: [[], [bear('Test Foe')]] });
      t.cast(0, 'Test Mare', aimAt(aim));
      expect([t.life(0), byHand(t)]).toEqual([aim.length === 0 ? 40 : 42, 0]);
    }
  });
});

describe('"Kicker {X}" (CR 702.33a, 107.3a, 107.3m)', () => {
  it('X is announced when it is kicked, paid, and known as the creature enters', () => {
    const elder = readCard('Test Elder', 'Creature — Treefolk', '{2}{G}', 'Kicker {X}\nWhen ~ enters, if it was kicked, create X 1/1 green Saproling creature tokens.', '2/2');
    for (const yes of [true, false]) {
      const t = playTable({ libraries: libraries(), hands: [[elder], []] });
      t.cast(0, 'Test Elder', (p) => (p.body.k === 'x' ? { k: 'x', x: 2 } : say(yes)(p, t)));
      const pay = t.asked.find((p) => p.body.k === 'pay')?.body;
      const generic = pay?.k === 'pay' ? (pay.cost.mana ?? []).reduce((n, m) => n + (m.kind === 'generic' ? m.n : 0), 0) : 0;
      expect([t.names(t.sc.state.zones.battlefield).filter((n) => n === 'Saproling').length, generic, byHand(t)]).toEqual(yes ? [2, 4, 0] : [0, 2, 0]);
    }
  });
});

describe('"Whenever a creature deals combat damage to you, that creature\'s controller gains control of ~" (CR 608.2c)', () => {
  it('goes to the attacker', () => {
    const zone = readCard('Test Front', 'Land', '', "Whenever a creature deals combat damage to you, that creature's controller gains control of this land.\n{T}: Add {C}.");
    const t = playTable({ libraries: libraries(), battlefield: [[bear('Test Raider')], [zone]] });
    fight(t, [['Test Raider', 1]], []);
    expect([of(t, 'Test Front').controller, byHand(t)]).toEqual([0, 0]);
  });
});

describe('"Create a … Role token attached to target creature you control. When you do, that creature fights …" (CR 608.2c, 701.14a)', () => {
  it('the creature fights, not the Role', () => {
    const curse = spell('Test Curse', "Create a Monster Role token attached to target creature you control. When you do, that creature fights up to one target creature you don't control.");
    const t = playTable({ libraries: libraries(), hands: [[curse], []], battlefield: [[readCard('Test Friend', 'Creature — Bear', '{1}{G}', '', '3/3')], [readCard('Test Foe', 'Creature — Wall', '{1}{G}', '', '1/9')]] });
    t.cast(0, 'Test Curse', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [(p.body.legal[0] ?? []).slice(0, 1)] } : undefined));
    expect([of(t, 'Test Foe').damage, of(t, 'Test Friend').damage, byHand(t)]).toEqual([4, 1, 0]);
  });
});

describe('"Gain control of target Equipment, then create a … token and attach that Equipment to it" (CR 608.2c, 704.5f)', () => {
  it('the Equipment goes on the token, which lives by it', () => {
    const grip = spell('Test Grip', 'Gain control of target Equipment, then create a 0/0 black Phyrexian Germ creature token and attach that Equipment to it.');
    const blade = readCard('Test Blade', 'Artifact — Equipment', '{1}', 'Equipped creature gets +1/+1.\nEquip {1}');
    const t = playTable({ libraries: libraries(), hands: [[grip], []], battlefield: [[], [blade]] });
    t.cast(0, 'Test Grip', aimAt(['Test Blade']));
    const germ = t.sc.state.zones.battlefield.find((id) => id !== of(t, 'Test Blade').id);
    expect([of(t, 'Test Blade').controller, of(t, 'Test Blade').attachedTo, t.sc.state.zones.battlefield.length, byHand(t)]).toEqual([0, { obj: germ }, 2, 0]);
  });
});

describe('"Target spell or permanent becomes white until end of turn" (CR 105.3, 400.7a)', () => {
  it('a spell changes color, and so does the permanent it becomes, until the turn ends', () => {
    const tails = readCard('Test Tails', 'Legendary Creature — Fox', '{W}{W}', '{1}: Target spell or permanent becomes white until end of turn.', '2/2');
    const cub = (name: string): CardSpec => readCard(name, 'Creature — Bear', '{G}', '', '2/2');
    const t = playTable({ libraries: libraries(), hands: [[cub('Test Cub'), cub('Test Twin')], []], battlefield: [[tails], []] });
    const onStack = t.put(0, 'Test Cub');
    const before = chars(t.sc.state, t.sc.lib, onStack).colors;
    t.activate(0, 'Test Tails', 0, aimAt(['Test Cub']));
    t.cast(0, 'Test Twin');
    expect([before, of(t, 'Test Cub').colors, of(t, 'Test Twin').colors, byHand(t)]).toEqual([['G'], ['W'], ['G'], 0]);
    advance(t, (s) => s.turn.active === 1);
    expect(of(t, 'Test Cub').colors).toEqual(['G']);
  });
});

describe('"At end of combat, sacrifice it and it deals 5 damage to you" (CR 603.7c, 608.2h)', () => {
  it('the damage is dealt also when the creature died in that combat', () => {
    const spirit = readCard('Test Surge', 'Creature — Elemental', '{U}', 'When this creature attacks or blocks, at end of combat, sacrifice it and it deals 5 damage to you.', '1/2');
    for (const blocks of [[], [['Test Guard', 'Test Surge']]] as [string, string][][]) {
      const t = playTable({ libraries: libraries(), battlefield: [[spirit], [readCard('Test Guard', 'Creature — Bear', '{G}', '', '3/3')]] });
      fight(t, [['Test Surge', 1]], blocks);
      advance(t, (s) => s.turn.step === 'end');
      expect([t.life(0), t.names(t.sc.state.zones.battlefield), byHand(t)]).toEqual([35, ['Test Guard'], 0]);
    }
  });
});
