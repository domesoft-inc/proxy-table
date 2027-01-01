// Faults found by a third round of playing every card the reader calls automatic, this time on a table
// set up for what each ability needs. One play for each shape, with invented cards, on a table that
// throws as soon as anything is left to the players.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { advance } from './testing/advance.js';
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
