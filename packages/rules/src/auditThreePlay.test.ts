// Faults found by a third round of playing every card the reader calls automatic, this time on a table
// set up for what each ability needs. One play for each shape, with invented cards, on a table that
// throws as soon as anything is left to the players.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { advance } from './testing/advance.js';
import { explainAbility } from './text/explain.js';
import { aimAt, countersOf, fight, playedWhole, readCard } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { basic } from './testing/scenario.js';

const woods = (): CardSpec[] => Array.from({ length: 12 }, (_x, i) => basic('Forest', 'Spare Wood ' + i));
const libraries = (): CardSpec[][] => [woods(), woods()];
const bear = (name: string, pt = '2/2'): CardSpec => readCard(name, 'Creature — Bear', '{G}', '', pt);
const kill = (): CardSpec => readCard('Test Doom', 'Instant', '{B}', 'Destroy target creature.');
const of = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name, { zone: 'battlefield' }));

/** Casts an Aura on a creature and stops with its enters ability on the stack; offered: what each target prompt of that ability offered. */
function withAbility(text: string, on: string, choose: Chooser): { t: PlayTable; offered: (string | number)[][] } {
  const t = playedWhole({ libraries: libraries(), hands: [[kill(), readCard('Test Ties', 'Enchantment — Aura', '{R}', 'Enchant creature\n' + text)], []], battlefield: [[bear('Test Cub')], [bear('Test Foe', '4/4')]] });
  const offered: (string | number)[][] = [];
  t.put(0, 'Test Ties', aimAt([on]));
  for (let i = 0; i < 40; i++) {
    const state = t.sc.state;
    const prompt = state.pending?.prompts[0];
    if (prompt) {
      if (prompt.body.k === 'targets') offered.push((prompt.body.legal[0] ?? []).map((x) => ('obj' in x ? t.names([x.obj])[0] as string : x.player)));
      t.d.act(prompt.seat, { t: 'answer', prompt: prompt.id, answer: choose(prompt, t) ?? prompt.default });
    } else if (state.objects[state.zones.stack.at(-1) ?? '']?.kind === 'ability') return { t, offered };
    else t.d.pass(state.turn.priority as number);
  }
  throw new Error('the ability was never put on the stack');
}

describe('the enters ability of an Aura whose creature has died since (CR 608.2h)', () => {
  const dies = (text: string, choose: Chooser): PlayTable => {
    const { t } = withAbility(text, 'Test Cub', choose);
    t.cast(0, 'Test Doom', aimAt(['Test Cub']));
    return t;
  };
  it('the creature deals its damage all the same, as it last was', () => {
    expect(dies('When Test Ties enters, enchanted creature deals 3 damage to any other target.', aimAt([1])).life(1)).toBe(37);
    expect(dies('When Test Ties enters, enchanted creature deals damage equal to its power to any other target.', aimAt([1])).life(1)).toBe(38);
  });
  it('its toughness is still known', () => {
    expect(dies("When Test Ties enters, you gain life equal to enchanted creature's toughness.", () => undefined).life(0)).toBe(42);
  });
  it('it fights nobody (CR 701.14b)', () => {
    const t = dies('When Test Ties enters, enchanted creature fights target creature an opponent controls.', aimAt(['Test Foe']));
    expect(t.sc.find('Test Foe').damage).toBe(0);
  });
  it('the creature still there does as before', () => {
    const { t } = withAbility('When Test Ties enters, enchanted creature deals damage equal to its power to any other target.', 'Test Cub', aimAt(['Test Foe']));
    t.settle();
    expect(t.sc.find('Test Foe').damage).toBe(2);
    expect(of(t, 'Test Cub').power).toBe(2);
  });
  it('an Equipment on nothing: nothing deals the damage', () => {
    const t = playedWhole({ libraries: libraries(), battlefield: [[readCard('Test Rod', 'Artifact — Equipment', '{1}', '{1}: Equipped creature deals 2 damage to any target.\nEquip {1}')], []] });
    t.activate(0, 'Test Rod', 0, aimAt([1]));
    expect(t.life(1)).toBe(40);
  });
});

describe('"any other target" of what an enchanted creature deals (CR 115.4)', () => {
  it('is any but that creature', () => {
    const { offered } = withAbility('When Test Ties enters, enchanted creature deals 3 damage to any other target.', 'Test Cub', aimAt([1]));
    expect(offered).toStrictEqual([['Test Foe', 0, 1]]);
  });
  it('"any target" may be the creature itself', () => {
    const { offered } = withAbility('When Test Ties enters, enchanted creature deals 3 damage to any target.', 'Test Cub', aimAt([1]));
    expect(offered).toStrictEqual([['Test Cub', 'Test Foe', 0, 1]]);
  });
  it('"fights another target creature" is another than the enchanted one', () => {
    // (The one creature it can be is taken without asking.)
    const { t, offered } = withAbility('When Test Ties enters, enchanted creature fights another target creature.', 'Test Cub', () => undefined);
    t.settle();
    expect(offered).toStrictEqual([]);
    expect(t.sc.find('Test Foe').damage).toBe(2);
  });
});

describe('tokens known by name alone', () => {
  const named = (name: string) => playedWhole({ libraries: libraries(), hands: [[readCard('Test Makers', 'Sorcery', '{G}', 'Create two ' + name + ' tokens.')], []] });
  it('a Walker token is a 2/2 black Zombie (CR 111.10d)', () => {
    const t = named('Walker');
    t.cast(0, 'Test Makers');
    const made = t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id));
    expect(made.map((d) => [d.name, d.types, d.subtypes, d.colors, d.power, d.toughness])).toStrictEqual(Array.from({ length: 2 }, () => ['Walker', ['creature'], ['Zombie'], ['B'], 2, 2]));
  });
  it('a Vibranium token is indestructible and taps for {C}, a Heartwood token is red and green (CR 111.10w, 111.10x)', () => {
    const t = named('Vibranium');
    t.cast(0, 'Test Makers');
    const v = chars(t.sc.state, t.sc.lib, t.sc.state.zones.battlefield[0] as string);
    expect([v.types, v.keywords, v.abilities.some((a) => a.ir.kind === 'activated' && a.ir.mana)]).toStrictEqual([['artifact'], ['indestructible'], true]);
    const u = named('Heartwood');
    u.cast(0, 'Test Makers');
    const h = chars(u.sc.state, u.sc.lib, u.sc.state.zones.battlefield[0] as string);
    expect([h.types, [...h.colors].sort()]).toStrictEqual([['artifact'], ['G', 'R']]);
  });
});

describe('the sentence after an ability that waits is said of what it is about (CR 603.7c, 608.2c)', () => {
  it('the card exiled each time is the one that may be played', () => {
    const t = playedWhole({ libraries: libraries(), hands: [[readCard('Test Waltz', 'Sorcery', '{R}', 'Target creature you control deals damage equal to its power to each other creature. Until end of turn, whenever a creature you control dies, exile the top card of your library. You may play it until the end of your next turn.')], []], battlefield: [[bear('Test Ox', '3/3'), bear('Test Cub'), bear('Test Pup')], []] });
    t.cast(0, 'Test Waltz', aimAt(['Test Ox']));
    const gone = t.sc.state.zones.exile;
    expect(gone).toHaveLength(2);
    t.d.act(0, { t: 'playLand', obj: gone[0] as string, face: 'front' });
    expect(t.sc.state.zones.exile).toHaveLength(1);
  });
  it('the creature that attacked alone is the one that gains trample', () => {
    const t = playedWhole({ libraries: libraries(), hands: [[readCard('Test Lone', 'Sorcery', '{G}', 'Whenever a creature you control attacks alone this turn, put three +1/+1 counters on it. It gains trample and lifelink until end of turn.')], []], battlefield: [[bear('Test Cub')], [bear('Test Foe', '1/1')]] });
    t.cast(0, 'Test Lone');
    fight(t, [['Test Cub', 1]], [['Test Foe', 'Test Cub']]);
    expect([countersOf(t, 'Test Cub'), t.life(0), t.life(1)]).toStrictEqual([3, 45, 36]);
  });
  it('the creature that comes back is the black Zombie', () => {
    const t = playedWhole({ libraries: libraries(), hands: [[kill()], []], battlefield: [[readCard('Test Grave', 'Enchantment', '{B}', "Whenever a creature you don't control dies, return it to the battlefield under your control with an additional +1/+1 counter on it at the beginning of the next end step. That creature is a black Zombie in addition to its other colors and types.")], [bear('Test Foe')]] });
    t.cast(0, 'Test Doom', aimAt(['Test Foe']));
    advance(t, (s) => s.turn.step === 'end' && s.zones.battlefield.length === 2 && !s.pending);
    const back = of(t, 'Test Foe');
    expect([back.controller, [...back.subtypes].sort(), [...back.colors].sort(), back.power]).toStrictEqual([0, ['Bear', 'Zombie'], ['B', 'G'], 3]);
  });
});

it('"if a creature card in your graveyard has flying. The same is true for ..." reads the graveyard (CR 608.2h)', () => {
  const t = playedWhole({ libraries: libraries(), battlefield: [[readCard('Test Wake', 'Enchantment', '{W}', 'At the beginning of combat on your turn, creatures you control gain flying until end of turn if a creature card in your graveyard has flying. The same is true for first strike, deathtouch, and trample.'), bear('Test Cub')], [readCard('Test Foe', 'Creature — Ogre', '{R}', 'Trample', '2/2')]], graveyards: [[readCard('Test Wasp', 'Creature — Insect', '{G}', 'Flying\nDeathtouch', '1/1')], []] });
  fight(t, [['Test Cub', 1]]);
  expect([...of(t, 'Test Cub').keywords].sort()).toStrictEqual(['deathtouch', 'flying']);
});

describe('an Aura put from the hand "attached to it" goes on what the text speaks of, not on itself (CR 303.4d, 608.2c)', () => {
  const agree: Chooser = (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined);
  const aura = (): CardSpec => readCard('Test Wrap', 'Enchantment — Aura', '{W}', 'Enchant creature\nEnchanted creature gets +1/+1.');
  it('the creature that dealt the damage', () => {
    const t = playedWhole({ libraries: libraries(), hands: [[aura()], []], battlefield: [[bear('Test Cub'), readCard('Test Blade', 'Artifact — Equipment', '{2}', 'Whenever equipped creature deals combat damage, you may put an Aura card from your hand onto the battlefield attached to it.\nEquip {2}')], []] });
    t.activate(0, 'Test Blade', of(t, 'Test Blade').abilities.findIndex((a) => a.ir.kind === 'activated'), aimAt(['Test Cub']));
    fight(t, [['Test Cub', 1]], [], agree);
    expect([t.sc.find('Test Wrap', { zone: 'battlefield' }).attachedTo, of(t, 'Test Cub').power]).toStrictEqual([{ obj: t.sc.id('Test Cub') }, 3]);
  });
  it('the creature that has just come back', () => {
    const t = playedWhole({ libraries: libraries(), hands: [[aura()], []], battlefield: [[], []], graveyards: [[readCard('Test Shrike', 'Creature — Spirit', '{3}{W}', "{X}{W}: Return this card from your graveyard to the battlefield. You may put an Aura card with mana value X or less from your hand onto the battlefield attached to it. If you don't, exile this creature.", '2/2')], []] });
    t.activate(0, 'Test Shrike', 0, (p) => (p.body.k === 'x' ? { k: 'x', x: 1 } : agree(p, t)));
    expect([t.sc.find('Test Wrap', { zone: 'battlefield' }).attachedTo]).toStrictEqual([{ obj: t.sc.id('Test Shrike') }]);
  });
});

describe('"attach it to target creature you control. That creature ..." is said of the creature (CR 608.2c)', () => {
  const made = (then: string): PlayTable => {
    const t = playedWhole({ libraries: libraries(), hands: [[readCard('Test Blade', 'Artifact — Equipment', '{1}', 'When this Equipment enters, attach it to target creature you control. ' + then + '\nEquip {1}')], []], battlefield: [[readCard('Test Sneak', 'Creature — Assassin', '{B}', '', '2/2')], [bear('Test Foe')]] });
    t.sc.find('Test Sneak').status.tapped = true;
    t.cast(0, 'Test Blade', aimAt(['Test Sneak'], ['Test Foe']));
    expect(t.sc.find('Test Blade').attachedTo).toStrictEqual({ obj: t.sc.id('Test Sneak') });
    expect(of(t, 'Test Blade').keywords).toStrictEqual(['equip']);
    return t;
  };
  it('a keyword', () => {
    expect(of(made('That creature gains shroud until end of turn.'), 'Test Sneak').keywords).toStrictEqual(['shroud']);
    expect(of(made('If that creature is an Assassin, it gains deathtouch until end of turn.'), 'Test Sneak').keywords).toStrictEqual(['deathtouch']);
  });
  it('untapping', () => {
    expect(made('Untap that creature.').sc.find('Test Sneak').status.tapped).toBe(false);
  });
  it('the damage it deals', () => {
    const t = made("That creature deals damage equal to its power to up to one target creature you don't control.");
    expect(t.names(t.sc.state.zones.graveyard[1] ?? [])).toStrictEqual(['Test Foe']);
  });
});

describe('"that creature" after cards were milled, discarded or exiled from a graveyard is not one of those cards (CR 608.2c)', () => {
  const agree: Chooser = (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined);
  const both = (aim: Chooser): Chooser => (p, t) => agree(p, t) ?? aim(p, t);
  it('a target after a mill', () => {
    const t = playedWhole({ libraries: libraries(), hands: [[readCard('Test Silt', 'Sorcery', '{B}', 'Choose target creature. Mill four cards, then that creature gets -1/-1 until end of turn for each land card in your graveyard.'), readCard('Test Frost', 'Instant', '{U}', "Tap target creature. Its controller mills two cards. That creature doesn't untap during its controller's next untap step.")], []], battlefield: [[], [bear('Test Foe', '6/6')]] });
    t.cast(0, 'Test Silt', aimAt(['Test Foe']));
    expect(of(t, 'Test Foe').power).toBe(2);
    t.cast(0, 'Test Frost', aimAt(['Test Foe']));
    advance(t, (s) => s.turn.active === 1 && s.turn.step === 'main1');
    expect(t.sc.find('Test Foe').status.tapped).toBe(true);
  });
  it('the creature that entered, after a discard', () => {
    const t = playedWhole({ libraries: libraries(), hands: [[bear('Test Cub'), bear('Test Spare')], []], battlefield: [[readCard('Test Countess', 'Creature — Vampire', '{B}', 'Whenever another creature you control enters, you may discard a card. If you do, put a +1/+1 counter on that creature, it gains haste until end of turn, and it becomes a Vampire in addition to its other types.', '3/3')], []] });
    t.cast(0, 'Test Cub', agree);
    expect([of(t, 'Test Cub').power, of(t, 'Test Cub').keywords, [...of(t, 'Test Cub').subtypes].sort()]).toStrictEqual([3, ['haste'], ['Bear', 'Vampire']]);
  });
  it('the creature that died, after the permanent that brings it back was sacrificed', () => {
    const t = playedWhole({ libraries: libraries(), hands: [[kill()], []], battlefield: [[bear('Test Cub'), readCard('Test Renewal', 'Enchantment', '{W}', 'Whenever a creature is put into your graveyard from the battlefield, you may sacrifice this enchantment. If you do, return that card to the battlefield.')], []] });
    t.cast(0, 'Test Doom', both(aimAt(['Test Cub'])));
    expect(t.names(t.sc.state.zones.battlefield)).toStrictEqual(['Test Cub']);
  });
  it.each(['2/2', '9/9'])('the controller of the target, after a card was exiled: a %s creature', (pt) => {
    const t = playedWhole({ libraries: libraries(), hands: [[readCard('Test Spat', 'Sorcery', '{R}', "Test Spat deals 6 damage to target creature. You may exile a card from your graveyard. If you do, Test Spat also deals 2 damage to that creature's controller.")], []], battlefield: [[], [bear('Test Foe', pt)]], graveyards: [[bear('Test Old')], []] });
    t.cast(0, 'Test Spat', both(aimAt(['Test Foe'])));
    expect([t.life(0), t.life(1)]).toStrictEqual([40, 38]);
  });
  it('a target after the top card was exiled or looked at', () => {
    const top = (): CardSpec[][] => [[readCard('Test Top', 'Creature — Ox', '{3}', '', '3/3'), ...woods()], woods()];
    const t = playedWhole({ libraries: top(), hands: [[readCard('Test Spark', 'Sorcery', '{R}', "Choose target creature. Exile the top card of your library. You may have Test Spark deal damage to that creature equal to the exiled card's mana value. If you don't, you may play that card until end of turn.")], []], battlefield: [[], [bear('Test Foe', '3/3')]] });
    t.cast(0, 'Test Spark', both(aimAt(['Test Foe'])));
    expect(t.names(t.sc.state.zones.battlefield)).toStrictEqual([]);
  });
  it('the enchanted creature, after its controller discarded a card', () => {
    const t = playedWhole({ libraries: libraries(), hands: [[readCard('Test Gloom', 'Enchantment — Aura', '{U}', "Enchant creature\nAt the beginning of enchanted creature's controller's upkeep, that player may discard a card at random. If the player does, untap that creature.")], [bear('Test Card')]], battlefield: [[], [bear('Test Foe')]] });
    t.cast(0, 'Test Gloom', aimAt(['Test Foe']));
    advance(t, (s) => s.turn.active === 1 && s.turn.step === 'upkeep' && s.pending !== null);
    t.sc.find('Test Foe').status.tapped = true;
    t.settle(agree);
    expect([t.sc.find('Test Foe').status.tapped, t.hand(1)]).toStrictEqual([false, []]);
  });
  it.each([['Creature — Ox', '5/5'], ['Land', undefined]])('the enchanted creature, after its controller revealed a %s', (type, pt) => {
    const top = pt ? readCard('Test Top', type, '{9}', '', '1/1') : basic('Forest', 'Test Top');
    const t = playedWhole({ libraries: [woods(), [top, ...woods()]], hands: [[readCard('Test Fit', 'Enchantment — Aura', '{R}', "Enchant creature\nAt the beginning of enchanted creature's controller's upkeep, that player reveals the top card of their library. If that card is a land card, destroy that creature. Otherwise, it gets +3/+3 until end of turn.")], []], battlefield: [[], [bear('Test Foe')]] });
    t.cast(0, 'Test Fit', aimAt(['Test Foe']));
    advance(t, (s) => s.turn.active === 1 && s.turn.step === 'draw');
    expect(t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id).power).filter((n) => n !== null)).toStrictEqual(pt ? [5] : []);
  });
  it('"that spell" is the one cast, not a card revealed since', () => {
    const ox = (name: string, n: number): CardSpec => readCard(name, 'Creature — Ox', '{' + n + '}', '', '1/1');
    const t = playedWhole({ libraries: [[ox('Test Four', 4), ox('Test Two', 2), ox('Test One', 1), ...woods()], woods()], hands: [[ox('Test Three', 3)], []], battlefield: [[readCard('Test Call', 'Enchantment', '{R}', "Whenever you cast a spell from your hand, reveal the top X cards of your library, where X is that spell's mana value. You may cast a spell with mana value X or less from among cards revealed this way without paying its mana cost. Put the rest on the bottom of your library in a random order.")], []] });
    expect(() => t.cast(0, 'Test Three', (p) => (p.body.k === 'chooseObjects' && p.body.max > 0 ? { k: 'chooseObjects', objs: [t.sc.id('Test Four')] } : undefined))).toThrow('Choose from the choices shown');
  });
  it('"those cards" are still the cards milled', () => {
    const t = playedWhole({ libraries: [[bear('Test A'), bear('Test B'), bear('Test C'), ...woods()], woods()], hands: [[readCard('Test Hulk', 'Creature — Construct', '{4}', "When this creature enters, target opponent may have you draw three cards. If the player doesn't, you mill three cards, then this creature deals damage to that player equal to the total mana value of those cards.", '6/6')], []] });
    t.cast(0, 'Test Hulk', (p, at) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: false } : aimAt([1])(p, at)));
    expect([t.life(0), t.life(1)]).toStrictEqual([40, 37]);
  });
});

describe('what was sacrificed or beheld in between is not "it" (CR 608.2c)', () => {
  it('the creature that attacks gets the bonus for the token sacrificed', () => {
    const gem = readCard('Test Gem', 'Artifact — Blood', '', '');
    gem.card.isToken = true;
    const t = playedWhole({ libraries: libraries(), battlefield: [[readCard('Test Guest', 'Creature — Vampire', '{B}', 'Whenever this creature attacks, you may sacrifice a Blood token. If you do, it gets +2/+2 until end of turn.', '3/3'), gem], []] });
    fight(t, [['Test Guest', 1]], [], (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
    expect([t.names(t.sc.state.zones.battlefield), t.life(1)]).toStrictEqual([['Test Guest'], 35]);
  });
  it('the equipped creature gains trample for the Forest sacrificed', () => {
    const t = playedWhole({ libraries: libraries(), battlefield: [[bear('Test Cub'), basic('Forest', 'Test Wood'), readCard('Test Saw', 'Artifact — Equipment', '{2}', 'Whenever equipped creature attacks, you may sacrifice a Forest. If you do, that creature gains trample until end of turn.\nEquip {1}')], []] });
    t.activate(0, 'Test Saw', of(t, 'Test Saw').abilities.findIndex((a) => a.ir.kind === 'activated'), aimAt(['Test Cub']));
    fight(t, [['Test Cub', 1]], [], (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
    expect(of(t, 'Test Cub').keywords).toStrictEqual(['trample']);
  });
  it('the land just found is untapped, not the Elf beheld', () => {
    const t = playedWhole({ libraries: libraries(), battlefield: [[readCard('Test Elf', 'Creature — Elf', '{G}', '', '1/1'), readCard('Test Trail', 'Land', '', '{T}, Sacrifice this land: Search your library for a basic land card, put it onto the battlefield tapped, then shuffle. You may behold an Elf. If you do, untap that land.')], []] });
    t.activate(0, 'Test Trail', 0, (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : undefined));
    const land = t.sc.state.zones.battlefield.map((id) => t.sc.state.objects[id]).find((o) => o && o.id !== t.sc.id('Test Elf'));
    expect(land?.status.tapped).toBe(false);
  });
});

describe('"when that creature dies this turn, ~ deals damage" of a spell or permanent that is gone by then (CR 603.7, 608.2h)', () => {
  const later = "When that creature dies this turn, Test Sear deals 3 damage to the creature's controller.";
  it('a spell', () => {
    const t = playedWhole({ libraries: libraries(), hands: [[readCard('Test Sear', 'Instant', '{R}', 'Test Sear deals 2 damage to target creature. ' + later)], []], battlefield: [[], [bear('Test Foe')]] });
    t.cast(0, 'Test Sear', aimAt(['Test Foe']));
    expect([t.life(1), t.sc.state.zones.battlefield]).toStrictEqual([37, []]);
  });
  it('a permanent sacrificed for the ability', () => {
    const t = playedWhole({ libraries: libraries(), battlefield: [[readCard('Test Sear', 'Artifact', '{R}', 'Sacrifice this artifact: This artifact deals 2 damage to target creature. ' + later)], [bear('Test Foe')]] });
    t.activate(0, 'Test Sear', 0, aimAt(['Test Foe']));
    expect([t.life(1), t.sc.state.zones.battlefield]).toStrictEqual([37, []]);
  });
});

describe('"that creature" beside another thing the engine has acted on or the event is about', () => {
  it('earthbend X, where X is the power of the creature that died (CR 608.2h)', () => {
    const t = playedWhole({ libraries: libraries(), hands: [[kill()], []], battlefield: [[bear('Test Cub', '4/4'), basic('Forest', 'Test Wood'), readCard('Test Warden', 'Enchantment', '{G}', "Whenever a nonland creature you control dies, earthbend X, where X is that creature's power.")], []] });
    t.cast(0, 'Test Doom', (p, at) => aimAt([at.sc.all('Test Cub', { zone: 'battlefield' }).length > 0 ? 'Test Cub' : 'Test Wood'])(p, at));
    expect([of(t, 'Test Wood').power, countersOf(t, 'Test Wood')]).toStrictEqual([4, 4]);
  });
  it('the creature chosen, not one of those that attack (CR 603.7c)', () => {
    const oath = readCard('Test Oath', 'Sorcery', '{R}', 'Choose target creature an opponent controls. Whenever you attack this turn, Test Oath deals damage equal to the number of attacking creatures to that creature.');
    expect(oath.extra.map((a) => explainAbility(a)).join(' ')).toContain('to that creature');
    const t = playedWhole({ libraries: libraries(), hands: [[oath], []], battlefield: [[bear('Test Cub'), bear('Test Pup')], [bear('Test Foe')]] });
    t.cast(0, 'Test Oath', aimAt(['Test Foe']));
    fight(t, [['Test Cub', 1], ['Test Pup', 1]]);
    expect([t.names(t.sc.state.zones.battlefield), t.life(1)]).toStrictEqual([['Test Cub', 'Test Pup'], 36]);
  });
});

describe('explanations of what another player reveals and of what is not so', () => {
  const told = (text: string): string => (readCard('Test Teller', 'Creature — Human', '{B}', text, '1/1') as { extra: Parameters<typeof explainAbility>[0][] }).extra.map((a) => explainAbility(a)).join(' ');
  it('a counted number of cards from that player\'s hand', () => {
    expect(told('When Test Teller enters, target player reveals X cards from their hand, where X is the number of Faeries you control. You choose one of those cards. That player discards that card.'))
      .toContain('target player reveals X cards from their hand, where X is the number of Faeries you control');
  });
  it('the power and the toughness of another creature', () => {
    expect(told("Whenever another colorless creature you control enters, you may have Test Teller's base power and toughness become equal to that creature's power and toughness until end of turn."))
      .toContain('base power and toughness equal to its power and toughness');
  });
  it('one of something, and no word twice', () => {
    expect(told('When Test Teller enters, create a 1/1 white Soldier creature token for each color among permanents you control.')).toContain('create a 1/1 white Soldier creature token for each');
    expect(told('Whenever Test Teller attacks, suspect target creature. Goad each suspected creature.')).toContain('Goad each suspected creature');
    expect(told("At the beginning of your upkeep, look at the top card of your library. If it's a land card, you may reveal it and put it into your hand. If you don't put the card into your hand, you may put it into your graveyard."))
      .toContain('you may reveal the top card of your library and put it into your hand');
  });
  it('a counted number of cards looked at, or searched for in the library of another', () => {
    expect(told('{T}: Look at the top X cards of your library, where X is the number of Wizards on the battlefield, then put them back in any order.')).toMatch(/top X cards of your library and put them back in any order, where X is the number of Wizards/);
    expect(told('{T}: Search target player\'s library for up to X cards, where X is the number of Swamps you control, and exile them. Then that player shuffles.')).toMatch(/up to X cards.*where X is the number of Swamps you control/);
  });
  it('a condition that is denied', () => {
    expect(told("Whenever a player casts a spell, if it's not that player's turn, that player draws a card.")).toContain("if it's not that player's turn");
    expect(told('At the beginning of your upkeep, if an opponent is the monarch, you gain 1 life.')).toContain('if an opponent is the monarch');
  });
});

it('"whenever you cast a spell, ~ deals 2 damage to target player. That player discards a card": the target discards, not you (CR 608.2c)', () => {
  const t = playedWhole({ libraries: libraries(), hands: [[readCard('Test Spark', 'Sorcery', '{R}', 'You gain 1 life.'), bear('Test Cub')], [bear('Test Foe')]], battlefield: [[readCard('Test Leech', 'Creature — Worm', '{B}', 'Whenever you cast a spell, this creature deals 2 damage to target player. That player discards a card.', '1/1')], []] });
  t.cast(0, 'Test Spark', aimAt([1]));
  expect([t.life(1), t.names(t.sc.state.zones.hand[0] ?? []), t.names(t.sc.state.zones.graveyard[1] ?? [])]).toStrictEqual([38, ['Test Cub'], ['Test Foe']]);
});

it('"whenever you cast a spell that targets one or more creatures, those creatures gain flying": the creatures, not the spell (CR 608.2c)', () => {
  const flies = (t: ReturnType<typeof playedWhole>, name: string): boolean => of(t, name).keywords.includes('flying');
  const t = playedWhole({
    libraries: libraries(), hands: [[readCard('Test Gust', 'Instant', '{U}', 'Two target creatures get +1/+1 until end of turn.')], []],
    battlefield: [[bear('Test Cub'), bear('Test Pup'), readCard('Test Gale', 'Enchantment', '{U}', 'Whenever you cast a spell that targets one or more creatures, those creatures gain flying until end of turn.')], [bear('Test Foe')]],
  });
  t.cast(0, 'Test Gust', aimAt(['Test Cub', 'Test Foe']));
  expect(['Test Cub', 'Test Foe', 'Test Pup'].map((n) => flies(t, n))).toStrictEqual([true, true, false]);
});

it('"whenever you cast a spell that targets this creature, put a +1/+1 counter on it": on the creature, not on the spell (CR 207.2c, 608.2c)', () => {
  const t = playedWhole({
    libraries: libraries(), hands: [[readCard('Test Cheer', 'Instant', '{W}', 'Target creature gains flying until end of turn.')], []],
    battlefield: [[bear('Test Cub'), readCard('Test Champion', 'Creature — Human Soldier', '{W}', 'Heroic — Whenever you cast a spell that targets this creature, put a +1/+1 counter on it.', '1/1')], []],
  });
  t.cast(0, 'Test Cheer', aimAt(['Test Champion']));
  expect(countersOf(t, 'Test Champion')).toBe(1);
});

it('"when this creature is put into your graveyard from the battlefield, at the beginning of the next end step, ... return this card to your hand" (CR 400.7e, 603.7c)', () => {
  const t = playedWhole({ libraries: libraries(), hands: [[kill()], []], battlefield: [[readCard('Test Roach', 'Creature — Insect', '{B}', 'When this creature is put into your graveyard from the battlefield, at the beginning of the next end step, you lose 1 life and return this card to your hand.', '1/1')], []] });
  t.cast(0, 'Test Doom', aimAt(['Test Roach']));
  advance(t, (s) => s.turn.step === 'end' && s.delayed.length === 0);
  t.settle();
  expect([t.life(0), t.names(t.sc.state.zones.hand[0] ?? [])]).toStrictEqual([39, ['Test Roach']]);
});

it('a Vehicle card in a graveyard has the power its own text counts (CR 208.3, 604.3)', () => {
  const t = playedWhole({
    libraries: libraries(), battlefield: [[readCard('Test Giant', 'Creature — Giant', '{4}', '', '4/4')], []],
    graveyards: [[readCard('Test Cart', 'Artifact — Vehicle', '{2}', "Test Cart's power is equal to the greatest mana value among creatures you control.\nCrew 3\nScavenge {2}{G}", '*/5')], []],
  });
  t.activate(0, 'Test Cart', 2, aimAt(['Test Giant']));
  expect(countersOf(t, 'Test Giant')).toBe(4);
});

it('"each equipped creature and Equipment you control gains deathtouch": the Equipment too, which is never equipped itself (CR 301.5)', () => {
  const t = playedWhole({
    libraries: libraries(),
    battlefield: [[readCard('Test Vial', 'Artifact', '{1}', '{T}: Each equipped creature and Equipment you control gains deathtouch until end of turn.'), bear('Test Bare'), bear('Test Armed'), readCard('Test Blade', 'Artifact — Equipment', '{1}', 'Equip {1}')], []],
  });
  t.activate(0, 'Test Blade', 1, aimAt(['Test Armed']));
  t.activate(0, 'Test Vial', 0);
  expect(['Test Bare', 'Test Armed', 'Test Blade'].map((n) => of(t, n).keywords.includes('deathtouch'))).toStrictEqual([false, true, true]);
});

it.each([
  ['put a -1/-1 counter on that creature', { '-1/-1': 1 }, false],
  ["that player may pay {3}. If they don't, this Aura deals 2 damage to that player and you tap that creature", {}, true],
])('"at the beginning of enchanted creature\'s controller\'s upkeep, %s": the enchanted creature, not the Aura (CR 608.2c)', (text, counters, tapped) => {
  const t = playedWhole({
    libraries: libraries(), battlefield: [[readCard('Test Whip', 'Enchantment — Aura', '{B}', "Enchant creature\nAt the beginning of enchanted creature's controller's upkeep, " + text + '.')], [bear('Test Held', '4/4')]],
  });
  t.sc.find('Test Whip').attachedTo = { obj: t.sc.id('Test Held') };
  advance(t, (s) => s.turn.active === 1 && s.turn.step === 'upkeep');
  t.settle();
  const held = t.sc.find('Test Held');
  expect([held.counters, held.status.tapped, t.sc.find('Test Whip').counters]).toStrictEqual([counters, tapped, {}]);
});

it('"if {R} was spent to cast this spell, it deals ...", "it deals 2 damage to each player who ...": the spell deals it (CR 608.2c)', () => {
  const t = playedWhole({
    libraries: libraries(), battlefield: [[], [bear('Test Cub', '3/3')]],
    hands: [[readCard('Test Spout', 'Sorcery', '{2}{R/G}', 'If {R} was spent to cast this spell, it deals 3 damage to each creature without flying. If {G} was spent to cast this spell, it deals 3 damage to each creature with flying.')], []],
  });
  t.cast(0, 'Test Spout');
  expect(t.names(t.sc.state.zones.battlefield)).toStrictEqual([]);
  const u = playedWhole({
    libraries: libraries(), battlefield: [[], [bear('Test Cub', '3/3')]],
    hands: [[readCard('Test Strife', 'Sorcery', '{R}', 'Test Strife deals 2 damage to each green creature. It deals 2 damage to each player who controls a green creature.')], []],
  });
  const dealt = u.cast(0, 'Test Strife').flatMap(({ e }) => (e.k === 'damage' ? [e.src] : []));
  expect([u.life(0), u.life(1), dealt.length, new Set(dealt).size]).toStrictEqual([40, 38, 2, 1]);
});

it('"target creature an opponent controls deals damage equal to its power to that player": its controller (CR 608.2c)', () => {
  const t = playedWhole({
    libraries: libraries(), battlefield: [[], [bear('Test Brute', '5/5')]],
    hands: [[readCard('Test Tyrant', 'Creature — Human', '{R}', 'When this creature enters, target creature an opponent controls deals damage equal to its power to that player.', '3/3')], []],
  });
  t.cast(0, 'Test Tyrant', aimAt(['Test Brute']));
  expect([t.life(0), t.life(1)]).toStrictEqual([40, 35]);
});

it('"target creature gets +3/+3, up to one other target creature gets +2/+2. Those creatures gain vigilance": both do (CR 608.2c)', () => {
  const t = playedWhole({
    libraries: libraries(), battlefield: [[bear('Test First'), bear('Test Second'), bear('Test Third')], []],
    hands: [[readCard('Test Arms', 'Sorcery', '{W}', 'Until end of turn, target creature gets +3/+3, up to one other target creature gets +2/+2, and up to one other target creature gets +1/+1. Those creatures gain vigilance until end of turn.')], []],
  });
  t.cast(0, 'Test Arms', aimAt(['Test First'], ['Test Second'], []));
  expect(['Test First', 'Test Second', 'Test Third'].map((n) => [of(t, n).power, of(t, n).keywords.includes('vigilance')])).toStrictEqual([[5, true], [4, true], [2, false]]);
});

it('"whenever equipped creature attacks, you may return a land you control to its owner\'s hand. If you do, that creature gets +2/+2": the equipped creature (CR 608.2c)', () => {
  const t = playedWhole({
    libraries: libraries(),
    battlefield: [[bear('Test Smith'), basic('Forest', 'Test Grove'), readCard('Test Slab', 'Artifact — Equipment', '{2}', "Whenever equipped creature attacks, you may return a land you control to its owner's hand. If you do, that creature gets +2/+2 until end of turn.\nEquip {1}")], []],
  });
  t.sc.find('Test Slab').attachedTo = { obj: t.sc.id('Test Smith') };
  fight(t, [['Test Smith', 1]], [], (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
  expect([t.life(1), t.names(t.sc.state.zones.hand[0] ?? [])]).toStrictEqual([36, ['Test Grove']]);
});

it('"whenever a creature dealt damage by enchanted creature this turn dies, put a +1/+1 counter on that creature": on the enchanted one (CR 608.2c)', () => {
  const t = playedWhole({
    libraries: libraries(), battlefield: [[bear('Test Host', '3/3'), readCard('Test Thirst', 'Enchantment — Aura', '{B}', 'Enchant creature\nWhenever a creature dealt damage by enchanted creature this turn dies, put a +1/+1 counter on that creature.')], [bear('Test Prey', '1/1')]],
  });
  t.sc.find('Test Thirst').attachedTo = { obj: t.sc.id('Test Host') };
  fight(t, [['Test Host', 1]], [['Test Prey', 'Test Host']]);
  expect(countersOf(t, 'Test Host')).toBe(1);
});

it('"{X}: put X +1/+1 counters on ~. Then you may have the base power and toughness of each other creature you control become equal to ~\'s power": the X paid (CR 107.3a)', () => {
  const t = playedWhole({
    libraries: libraries(),
    battlefield: [[bear('Test Second'), ...Array.from({ length: 4 }, (_, i) => basic('Forest', 'Test Wood ' + i)), readCard('Test Racer', 'Creature — Human', '{G}', "{X}{G}: Put X +1/+1 counters on this creature. Then you may have the base power and toughness of each other creature you control become equal to this creature's power until end of turn.", '1/3')], []],
  });
  t.activate(0, 'Test Racer', 0, (p) => (p.body.k === 'x' ? { k: 'x', x: 3 } : p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
  expect(['Test Racer', 'Test Second'].map((n) => [of(t, n).power, of(t, n).toughness])).toStrictEqual([[4, 6], [4, 4]]);
});

it('"each opponent chooses fame or fortune. For each player who chose fame, gain control of a creature that player controls": you choose which (CR 608.2d)', () => {
  const words = 'Each opponent chooses fame or fortune. For each player who chose fame, gain control of a creature that player controls until end of turn. Untap those creatures and they gain haste until end of turn. For each player who chose fortune, you draw a card and create a Treasure token.';
  const t = playedWhole({ libraries: libraries(), hands: [[readCard('Test Spotlight', 'Sorcery', '{R}', words)], []], battlefield: [[], [bear('Test First'), bear('Test Second')]] });
  const asked: [string, number][] = [];
  t.cast(0, 'Test Spotlight', (p) => {
    if (p.body.k === 'pay') return undefined;
    asked.push([p.body.k, p.seat]);
    return p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [t.sc.id('Test Second')] } : undefined;
  });
  expect([asked, of(t, 'Test Second').controller]).toStrictEqual([[['chooseType', 1], ['chooseObjects', 0]], 0]);
});

it('"whenever a Mountain you control enters, if you control at least five other Mountains": other than that one, of a land that is no Mountain itself (CR 603.4)', () => {
  const after = (had: number): number => {
    const t = playedWhole({
      libraries: libraries(), hands: [[basic('Mountain', 'Test Last')], []],
      battlefield: [[...Array.from({ length: had }, (_, i) => basic('Mountain', 'Test Peak ' + i)), readCard('Test Crater', 'Land', '', 'Whenever a Mountain you control enters, if you control at least five other Mountains, this land deals 3 damage to any target.\n{T}: Add {R}.')], []],
    });
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Test Last'), face: 'front' });
    t.settle(aimAt([1]));
    return t.life(1);
  };
  expect([after(4), after(5)]).toStrictEqual([40, 37]);
});

it('"whenever a Zombie you control enters, put a +1/+1 counter on it for each other Zombie that entered under your control this turn": not for itself (CR 608.2h)', () => {
  const dead = (name: string): CardSpec => readCard(name, 'Creature — Zombie', '{B}', '', '2/2');
  const t = playedWhole({
    libraries: libraries(), hands: [[dead('Test First'), dead('Test Second'), dead('Test Third')], []],
    battlefield: [[readCard('Test Sewer', 'Creature — Human', '{B}', 'Whenever a Zombie you control enters, put a +1/+1 counter on it for each other Zombie that entered the battlefield under your control this turn.', '2/3')], []],
  });
  const all = ['Test First', 'Test Second', 'Test Third'];
  for (const n of all) t.cast(0, n);
  expect(all.map((n) => countersOf(t, n))).toStrictEqual([0, 1, 2]);
});

it('"exile this card from your graveyard: it deals 3 damage to target player and 3 damage to up to one target creature that player controls": the card deals both (CR 608.2c, 113.7a)', () => {
  const t = playedWhole({
    libraries: libraries(), battlefield: [[], [bear('Test Cub', '1/9')]],
    graveyards: [[readCard('Test Soul', 'Creature — Avatar', '{R}', "{3}{R}, Exile this card from your graveyard: It deals 3 damage to target player or planeswalker and 3 damage to up to one target creature that player or that planeswalker's controller controls.", '6/6')], []],
  });
  t.activate(0, 'Test Soul', 0, aimAt([1], ['Test Cub']));
  expect([t.life(1), t.sc.find('Test Cub').damage]).toStrictEqual([37, 3]);
});

it('"each legendary creature you control gets +1/+1 for each other legendary creature you control": none counts itself, whatever the source is (CR 611.3a)', () => {
  const noble = (name: string): CardSpec => readCard(name, 'Legendary Creature — Elf', '{G}', '', '1/1');
  const t = playedWhole({
    libraries: libraries(),
    battlefield: [[noble('Test Queen'), noble('Test King'), bear('Test Host'), readCard('Test Stage', 'Artifact', '{5}', 'Each legendary creature you control gets +1/+1 for each other legendary creature you control.'),
      readCard('Test Pride', 'Enchantment — Aura', '{W}', 'Enchant creature\nEnchanted creature gets +1/+1 for each +1/+1 counter on other creatures you control.'),
      readCard('Test Crowd', 'Enchantment — Aura', '{W}', 'Enchant creature\nEnchanted creature gets +0/+2 for each other creature you control.')], []],
  });
  for (const aura of ['Test Pride', 'Test Crowd']) t.sc.find(aura).attachedTo = { obj: t.sc.id('Test Host') };
  t.sc.find('Test Host').counters = { '+1/+1': 1 };
  t.sc.find('Test Queen').counters = { '+1/+1': 3 };
  expect(['Test Queen', 'Test King', 'Test Host'].map((n) => [of(t, n).power, of(t, n).toughness])).toStrictEqual([[5, 5], [2, 2], [6, 10]]);
});

it('"whenever equipped creature attacks alone, it gets +1/+1 for each other creature you control", "target attacking creature gets +1/+1 for each other attacking creature": other than that creature (CR 608.2h)', () => {
  const lost = (card: CardSpec, by: string[], worn = false): number => {
    const t = playedWhole({ libraries: libraries(), battlefield: [[bear('Test First'), bear('Test Second'), bear('Test Third'), card], []] });
    if (worn) t.sc.find(card.card.name).attachedTo = { obj: t.sc.id('Test First') };
    fight(t, by.map((n): [string, 1] => [n, 1]), [], aimAt(['Test First']));
    return 40 - t.life(1);
  };
  expect([
    lost(readCard('Test Sigil', 'Artifact — Equipment', '{2}', 'Whenever equipped creature attacks alone, it gets +1/+1 until end of turn for each other creature you control.\nEquip {1}'), ['Test First'], true),
    lost(readCard('Test Oath', 'Enchantment', '{W}', 'Whenever you attack, until end of turn, target attacking creature gets +1/+1 for each other attacking creature and gains double strike.'), ['Test First', 'Test Second']),
  ]).toStrictEqual([4, 8]);
});

it('"exile it. If a card is exiled this way, create a token. It gains "when this token deals combat damage to a player, sacrifice it and return the exiled card"": that card comes back (CR 607.2a)', () => {
  const baron = readCard('Test Baron', 'Creature — Vampire', '{B}', 'Whenever another nontoken Vampire you control dies, you may pay {1}. If you do, exile it. If a card is exiled this way, create a 1/1 black Bat creature token with flying. It gains "When this token deals combat damage to a player, sacrifice it and return the exiled card to the battlefield tapped."', '4/4');
  const t = playedWhole({
    libraries: libraries(), hands: [[readCard('Test End', 'Instant', '{B}', 'Destroy target creature.')], []],
    battlefield: [[baron, readCard('Test Guest', 'Creature — Vampire', '{B}', '', '2/2'), basic('Swamp', 'Test Bog')], []],
  });
  const yes: Chooser = (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined);
  t.cast(0, 'Test End', (p) => (p.body.k === 'targets' ? aimAt(['Test Guest'])(p, t) : yes(p, t)));
  expect(t.names(t.sc.state.zones.exile)).toStrictEqual(['Test Guest']);
  const turn = t.sc.state.turn.number;
  advance(t, (s) => s.turn.number > turn && s.turn.active === 0 && s.turn.step === 'main1');
  fight(t, [['Bat', 1]]);
  expect([t.life(1), t.names(t.sc.state.zones.battlefield).sort(), t.sc.find('Test Guest').status.tapped]).toStrictEqual([39, ['Test Baron', 'Test Bog', 'Test Guest'], true]);
});

it('"choose up to one target card in your graveyard. You may pay an amount of {E} equal to that card\'s mana value. If you do, return it": with none chosen nothing is asked (CR 608.2b)', () => {
  const after = (aim: string[]): [string[], string[]] => {
    const words = "Choose up to one target artifact or creature card in your graveyard. You get {E}{E}. Then you may pay an amount of {E} equal to that card's mana value. If you do, return it to the battlefield.";
    const t = playedWhole({ libraries: libraries(), hands: [[readCard('Test Jolt', 'Sorcery', '{W}', words)], []], battlefield: [[], []], graveyards: [[bear('Test Cub')], []] });
    t.cast(0, 'Test Jolt', (p) => (p.body.k === 'targets' ? aimAt(aim)(p, t) : p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
    // 'pay' is the spell's own cost, 'yesNo' whether to pay the {E} (playedWhole throws at anything left to the players).
    return [t.names(t.sc.state.zones.battlefield), t.asked.map((p) => p.body.k)];
  };
  expect([after([]), after(['Test Cub'])]).toStrictEqual([[[], ['targets', 'pay']], [['Test Cub'], ['targets', 'pay', 'yesNo']]]);
});

it('"put a +1/+1 counter on target creature you control if you weren\'t the starting player. Then that creature deals damage equal to its power": that creature, either way (CR 608.2c)', () => {
  const words = "Put a +1/+1 counter on target creature you control if you weren't the starting player. Then that creature deals damage equal to its power to target creature you don't control.";
  const smite = (seat: 0 | 1): number[] => {
    const own = [bear('Test Claw'), basic('Forest', 'Test Wood')];
    const foe = [bear('Test Prey', '1/9')];
    const hand = [readCard('Test Smite', 'Instant', '{G}', words)];
    const t = playedWhole({ libraries: libraries(), hands: seat === 0 ? [hand, []] : [[], hand], battlefield: seat === 0 ? [own, foe] : [foe, own] });
    if (seat === 1) advance(t, (s) => s.turn.active === 1 && s.turn.step === 'main1');
    t.cast(seat, 'Test Smite', aimAt(['Test Claw'], ['Test Prey']));
    return [countersOf(t, 'Test Claw'), t.sc.find('Test Prey').damage];
  };
  expect([smite(0), smite(1)]).toStrictEqual([[0, 2], [1, 3]]);
});
