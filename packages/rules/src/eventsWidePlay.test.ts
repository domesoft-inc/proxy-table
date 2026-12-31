// The rarer trigger events, read and played (grammar/eventsWide.ts, triggerMore.ts; CR 603.2): damage
// of a certain amount, attached and crewing, attackers counted, what a spell is aimed at, groups that
// leave, the first time each turn, where an ability works.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { aimAt, fight, playTable, readCard, readings, written, type PlayTable } from './testing/play.js';
import { basic } from './testing/scenario.js';

const enchantment = (text: string, name = 'Test Witness'): ReturnType<typeof readCard> => readCard(name, 'Enchantment', '{1}', text);
const creature = (name: string, pt: string, text = '', types = 'Bear', cost = '{G}'): ReturnType<typeof readCard> => readCard(name, 'Creature — ' + types, cost, text, pt);
const sorcery = (name: string, text: string): ReturnType<typeof readCard> => readCard(name, 'Sorcery', '{B}', text);
const instant = (name: string, text: string): ReturnType<typeof readCard> => readCard(name, 'Instant', '{B}', text);
const bear = creature('Test Bear', '2/2');
const cub = creature('Test Cub', '1/1');
const giant = creature('Test Giant', '5/5', '', 'Giant');
const land = basic('Forest');
const tapped = (t: PlayTable, name: string): boolean => t.sc.find(name).status.tapped;

describe('read whole', () => {
  it.each([
    'Whenever equipped creature becomes blocked by a creature, you may draw two cards.',
    'Whenever a player attacks with two or more creatures, scry 1.',
    'Whenever two or more creatures you control attack a player, scry 1.',
    'Whenever you cast an Artificer or artifact spell, scry 1.',
    'Whenever you cast another spell that has flash, scry 1.',
    'Whenever one or more nonland cards are milled, scry 1.',
    'At the beginning of each of your postcombat main phases, scry 1.',
    "At the beginning of combat on each opponent's turn, tap target creature that player controls.",
    'Whenever you gain or lose life during your turn, scry 1.',
    "Whenever an ability of equipped creature is activated, if it isn't a mana ability, scry 1.",
  ])('%s', (text) => {
    expect(readings(written('Test Card', 'Artifact — Equipment', '{1}', text))).toStrictEqual(['understood']);
  });

  it.each([
    'Whenever you discard one or more cards for the first time each turn, draw that many cards.',
    'Whenever equipped creature deals damage to a creature, it gets +1/+0 until end of turn.',
    'Whenever equipped creature deals damage to a creature, ~ deals 1 damage to each other creature.',
    'Whenever you cast a spell that targets a creature you control, copy that spell and tap that creature.',
    'Whenever you roll one or more dice, put a number of charge counters on ~ equal to the result.',
    'Whenever a creature is put into a graveyard, draw a card.',
  ])('left by hand: %s', (text) => {
    expect(readings(written('Test Card', 'Artifact — Equipment', '{1}', text))).not.toContain('understood');
  });
});

describe('damage of a certain amount (CR 120)', () => {
  it('"deals 5 or more damage to a player" counts what one source deals', () => {
    const t = playTable({ battlefield: [[giant, bear, enchantment('Whenever a source you control deals 5 or more damage to a player, you gain 10 life.')], []] });
    fight(t, [['Test Giant', 1], ['Test Bear', 1]]);
    expect(t.life(0)).toBe(50);
  });

  it('"is dealt 3 or more damage" adds what two attackers deal at one time, and triggers once (CR 510.2)', () => {
    const wall = creature('Test Wall', '0/9', 'Whenever ~ is dealt 3 or more damage, you gain 10 life.');
    const t = playTable({ battlefield: [[bear, cub, wall], [creature('Test Ox', '2/9'), creature('Test Yak', '2/9')]] });
    t.d.pass(0);
    fight(t, [['Test Wall', 1]], [['Test Ox', 'Test Wall'], ['Test Yak', 'Test Wall']]);
    expect(t.life(0)).toBe(50);
  });
});

describe('two permanents at once', () => {
  it('"becomes attached to a creature": that creature is the one it is on (CR 701.3a)', () => {
    const chain = readCard('Test Chain', 'Artifact — Equipment', '{1}', 'Whenever ~ becomes attached to a creature, tap that creature.\nEquip {0}');
    const t = playTable({ battlefield: [[bear, cub, chain], []] });
    t.activate(0, 'Test Chain', chars(t.sc.state, t.sc.lib, t.sc.id('Test Chain')).abilities.findIndex((a) => a.ir.kind === 'activated'), aimAt(['Test Cub']));
    expect([tapped(t, 'Test Cub'), tapped(t, 'Test Bear')]).toStrictEqual([true, false]);
  });

  it('"~ and at least one other creature attack" (CR 508.1)', () => {
    const lead = creature('Test Lead', '1/1', 'Whenever ~ and at least one other Bear attack, you gain 10 life.');
    const alone = playTable({ battlefield: [[lead, giant], []] });
    fight(alone, [['Test Lead', 1], ['Test Giant', 1]]);
    expect(alone.life(0)).toBe(40);
    const pair = playTable({ battlefield: [[lead, bear], []] });
    fight(pair, [['Test Lead', 1], ['Test Bear', 1]]);
    expect(pair.life(0)).toBe(50);
  });
});

describe('what a spell is aimed at (CR 115.1)', () => {
  const grow = instant('Test Grow', 'Target creature gets +1/+1 until end of turn.');
  it('"that creature" is the target, never the spell', () => {
    const t = playTable({ hands: [[grow], []], battlefield: [[bear, cub, enchantment('Whenever you cast a spell that targets a creature you control, tap that creature.')], []] });
    t.cast(0, 'Test Grow', aimAt(['Test Cub']));
    expect([tapped(t, 'Test Cub'), tapped(t, 'Test Bear')]).toStrictEqual([true, false]);
  });

  it('"targets only a single creature you control" is not one that targets two', () => {
    const two = instant('Test Twins', 'Up to two target creatures each get +1/+1 until end of turn.');
    const t = playTable({ hands: [[grow, two], []], battlefield: [[bear, cub, enchantment('Whenever you cast an instant or sorcery spell that targets only a single creature you control, you gain 1 life.')], []] });
    t.cast(0, 'Test Twins', aimAt(['Test Cub', 'Test Bear']));
    expect(t.life(0)).toBe(40);
    t.cast(0, 'Test Grow', aimAt(['Test Cub']));
    expect(t.life(0)).toBe(41);
  });

  it('"becomes the target of an instant or sorcery spell" is not an ability', () => {
    const rod = readCard('Test Rod', 'Artifact', '{1}', '{0}: Target creature gets +1/+1 until end of turn.');
    const t = playTable({ hands: [[grow], []], battlefield: [[bear, rod, enchantment('Whenever a creature you control becomes the target of an instant or sorcery spell, you gain 1 life.')], []] });
    t.activate(0, 'Test Rod', 0, aimAt(['Test Bear']));
    expect(t.life(0)).toBe(40);
    t.cast(0, 'Test Grow', aimAt(['Test Bear']));
    expect(t.life(0)).toBe(41);
  });
});

describe('zones', () => {
  it('"returned to your hand" is a card you own (CR 400.3); a group that leaves is one event (CR 603.2c)', () => {
    const wave = sorcery('Test Wave', "Return all creatures to their owners' hands.");
    const t = playTable({ hands: [[wave], []], battlefield: [[bear, cub, enchantment('Whenever a creature is returned to your hand, you gain 1 life.'), enchantment('Whenever one or more creatures you control leave the battlefield, you gain 10 life.', 'Test Watcher')], [giant]] });
    t.cast(0, 'Test Wave');
    expect(t.life(0)).toBe(52);
  });

  it('"from anywhere other than the battlefield" hears a discard and no death', () => {
    const t = playTable({ hands: [[sorcery('Test Toss', 'Discard a card.'), sorcery('Test Doom', 'Destroy target creature.'), cub], []], battlefield: [[bear, enchantment('Whenever a creature card is put into your graveyard from anywhere other than the battlefield, you gain 1 life.')], []] });
    t.cast(0, 'Test Doom', aimAt(['Test Bear']));
    expect(t.life(0)).toBe(40);
    t.cast(0, 'Test Toss');
    expect(t.life(0)).toBe(41);
  });

  it('an ability that works "while this card is in your graveyard" does not on the battlefield (CR 113.6b)', () => {
    const ghost = creature('Test Ghost', '1/1', 'Whenever a creature you control dies while this card is in your graveyard, you gain 1 life.');
    const doom = (name: string): ReturnType<typeof readCard> => sorcery(name, 'Destroy target creature.');
    const t = playTable({ hands: [[doom('Test Doom'), doom('Test Gloom'), doom('Test Tomb')], []], battlefield: [[ghost, bear, cub], []] });
    t.cast(0, 'Test Doom', aimAt(['Test Bear']));
    expect(t.life(0)).toBe(40);
    t.cast(0, 'Test Gloom', aimAt(['Test Ghost']));
    expect(t.life(0)).toBe(40);
    t.cast(0, 'Test Tomb', aimAt(['Test Cub']));
    expect(t.life(0)).toBe(41);
  });

  it('"when you discard this card" is the card itself (CR 603.6c)', () => {
    const waste = creature('Test Waste', '1/1', 'When ~ dies and when you discard this card, you gain 1 life.');
    const t = playTable({ hands: [[sorcery('Test Toss', 'Discard a card.'), waste], []] });
    t.cast(0, 'Test Toss');
    expect(t.life(0)).toBe(41);
  });
});

describe('the first time each turn (CR 603.2h)', () => {
  it('counts what happened before the ability was there, and starts again next turn', () => {
    const toll = (name: string): ReturnType<typeof readCard> => sorcery(name, 'Sacrifice a creature.');
    const eye = enchantment('Whenever you sacrifice a creature for the first time each turn, you gain 1 life.');
    const late = playTable({ hands: [[toll('Test Toll'), toll('Test Tithe'), eye], []], battlefield: [[bear, cub], []] });
    late.cast(0, 'Test Toll', aimAt(['Test Bear']));
    late.cast(0, 'Test Witness');
    late.cast(0, 'Test Tithe');
    expect(late.life(0)).toBe(40);
    const early = playTable({ hands: [[toll('Test Toll'), toll('Test Tithe')], []], battlefield: [[bear, cub, eye], []] });
    early.cast(0, 'Test Toll', aimAt(['Test Bear']));
    early.cast(0, 'Test Tithe');
    expect(early.life(0)).toBe(41);
  });

  it('"other than your first spell each turn"', () => {
    const look = (name: string): ReturnType<typeof readCard> => sorcery(name, 'Scry 1.');
    const t = playTable({ hands: [[look('Test One'), look('Test Two'), look('Test Three')], []], battlefield: [[enchantment('Whenever you cast a spell other than your first spell each turn, you gain 1 life.')], []] });
    for (const name of ['Test One', 'Test Two', 'Test Three']) t.cast(0, name);
    expect(t.life(0)).toBe(42);
  });
});

describe('players and spells for a turn', () => {
  it('"whenever a creature enters this turn" on a spell lasts the turn (CR 603.7b)', () => {
    const hail = sorcery('Test Hail', 'Whenever a creature you control enters this turn, you gain 1 life.');
    const t = playTable({ hands: [[hail, bear, cub], []] });
    t.cast(0, 'Test Bear');
    t.cast(0, 'Test Hail');
    t.cast(0, 'Test Cub');
    expect(t.life(0)).toBe(41);
  });

  it('"you play a card" is a land or a spell (CR 701.18b)', () => {
    const t = playTable({ hands: [[bear, land], []], battlefield: [[enchantment('Whenever you play a card, you gain 1 life.')], []] });
    t.cast(0, 'Test Bear');
    expect(t.life(0)).toBe(41);
    t.d.act(0, { t: 'playLand', obj: t.sc.id('Forest'), face: 'front' });
    t.settle();
    expect(t.life(0)).toBe(42);
  });
});
