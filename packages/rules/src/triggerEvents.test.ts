// The trigger events of text/grammar/triggerEvents.ts, read from invented card text and played
// through engine.apply: each is seen to trigger exactly when its words say, and not otherwise
// (CR 603.2, 603.2c, 603.7b, 603.10a, 701.21, 701.9, 122.6, 508.1, 509.1).
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects.js';
import type { GameEvent } from './events.js';
import { aimAt, fight, pick, playTable, written, type PlayTable } from './testing/play.js';
import { basic, placed, type CardSpec } from './testing/scenario.js';

/** A written card every ability of which the engine carries out by itself. */
const read = (name: string, type: string, cost: string, text: string, pt?: string): CardSpec => {
  const card = written(name, type, cost, text, pt === undefined ? {} : { pt });
  expect(card.extra.length, name).toBeGreaterThan(0);
  expect(card.extra.map((a) => [a.conf, isAutomatic(a)]), name + ': ' + text).toStrictEqual(card.extra.map(() => ['understood', true]));
  return card;
};
const renamed = (card: CardSpec, name: string): CardSpec => ({ ...card, card: { ...card.card, name } });
const vanilla = (name: string, pt: string, type = 'Creature — Bear') => written(name, type, '{1}{G}', '', { pt });
const triggersOf = (events: readonly GameEvent[]) => events.filter((e) => e.e.k === 'trigger').length;
const tapFor = (t: PlayTable, seat: number, name: string): GameEvent[] => {
  const events = t.d.act(seat, { t: 'manaAbility', obj: t.sc.id(name), ability: 0, choice: null }).events;
  return [...events, ...t.settle()];
};

const zap = read('Test Zap', 'Instant', '{R}', 'Test Zap deals 1 damage to any target.');
const trinket = read('Test Trinket', 'Artifact — Treasure', '{1}', '{T}, Sacrifice Test Trinket: Add {R}.');
const altar = read('Test Altar', 'Artifact', '{1}', 'Sacrifice a creature: You gain 3 life.');

describe('"whenever you sacrifice a Treasure" (CR 701.21)', () => {
  const hoarder = read('Test Hoarder', 'Creature — Dragon', '{3}{R}', 'Whenever you sacrifice a Treasure, you gain 1 life.', '4/4');
  const table = () => playTable({ battlefield: [[hoarder, trinket, altar, vanilla('Test Bear', '2/2')], [renamed(trinket, 'Their Trinket')]] });

  it('your Treasure, sacrificed for mana: once', () => {
    const t = table();
    expect(triggersOf(tapFor(t, 0, 'Test Trinket'))).toBe(1);
    expect(t.life(0)).toBe(41);
  });

  it('not a creature you sacrifice, and not a Treasure an opponent sacrifices', () => {
    const t = table();
    expect(triggersOf(t.activate(0, 'Test Altar', 0, pick('Test Bear')))).toBe(0);
    expect(t.life(0)).toBe(43);
    t.d.pass(0);
    expect(triggersOf(tapFor(t, 1, 'Their Trinket'))).toBe(0);
    expect(t.life(0)).toBe(43);
  });

  it('not a Treasure that is destroyed', () => {
    const smash = read('Test Smash', 'Instant', '{R}', 'Destroy target artifact.');
    const t = playTable({ hands: [[smash], []], battlefield: [[hoarder, trinket], []] });
    expect(triggersOf(t.cast(0, 'Test Smash', aimAt(['Test Trinket'])))).toBe(0);
  });

  it('"that player" is the one who sacrificed, and the source sees itself sacrificed (CR 603.10a)', () => {
    const judge = read('Test Judge', 'Creature — Spirit', '{2}{B}', 'Whenever an opponent sacrifices a permanent, that player loses 1 life.', '2/2');
    const t = playTable({ players: 3, battlefield: [[judge], [], [renamed(trinket, 'Their Trinket')]] });
    t.d.pass(0);
    t.d.pass(1);
    expect(triggersOf(tapFor(t, 2, 'Their Trinket'))).toBe(1);
    expect([t.life(0), t.life(1), t.life(2)]).toStrictEqual([40, 40, 39]);
    const martyr = read('Test Martyr', 'Creature — Cleric', '{W}', 'Whenever you sacrifice a creature, you gain 1 life.', '1/1');
    const own = playTable({ battlefield: [[martyr, altar], []] });
    expect(triggersOf(own.activate(0, 'Test Altar', 0, pick('Test Martyr')))).toBe(1);
    expect(own.life(0)).toBe(44);
  });
});

describe('"whenever an opponent discards a card" (CR 701.9)', () => {
  const rack = read('Test Rack', 'Enchantment', '{1}{B}', 'Whenever an opponent discards a card, you gain 1 life.');
  const rot = read('Test Rot', 'Sorcery', '{2}{B}', 'Target player discards two cards.');
  const table = () => playTable({
    hands: [[rot, vanilla('Test Bear', '2/2'), vanilla('Test Elk', '3/3')], [vanilla('Their Ogre', '3/3'), vanilla('Their Imp', '1/1')]],
    battlefield: [[rack], []],
  });

  it('once for each card an opponent discards', () => {
    const t = table();
    expect(triggersOf(t.cast(0, 'Test Rot', aimAt([1])))).toBe(2);
    expect(t.life(0)).toBe(42);
  });

  it('not for your own discards', () => {
    const t = table();
    expect(triggersOf(t.cast(0, 'Test Rot', aimAt([0])))).toBe(0);
    expect(t.life(0)).toBe(40);
  });
});

describe('counters put on a permanent (CR 122.1, 122.6)', () => {
  const smith = read('Test Smith', 'Creature — Dwarf', '{1}{R}', 'Whenever you put one or more counters on a creature you control, Test Smith deals 1 damage to each opponent.', '1/3');
  const growth = read('Test Growth', 'Instant', '{G}', 'Put two +1/+1 counters on target creature.');
  const table = () => playTable({
    hands: [[growth], [renamed(growth, 'Their Growth')]],
    battlefield: [[smith, vanilla('Test Bear', '2/2')], [vanilla('Their Ogre', '3/3')]],
  });

  it('two counters at once on your creature are one putting', () => {
    const t = table();
    expect(triggersOf(t.cast(0, 'Test Growth', aimAt(['Test Bear'])))).toBe(1);
    expect(t.life(1)).toBe(39);
  });

  it("not on an opponent's creature, and not when an opponent puts them on yours", () => {
    const t = table();
    expect(triggersOf(t.cast(0, 'Test Growth', aimAt(['Their Ogre'])))).toBe(0);
    t.d.pass(0);
    expect(triggersOf(t.cast(1, 'Their Growth', aimAt(['Test Bear'])))).toBe(0);
    expect(t.life(1)).toBe(40);
  });

  it('a creature that enters with counters had them put on it by its controller (CR 122.6a)', () => {
    const sprout = read('Test Sprout', 'Creature — Plant', '{1}{G}', 'Test Sprout enters with a +1/+1 counter on it.', '0/1');
    const t = playTable({ hands: [[sprout, vanilla('Test Elk', '3/3')], []], battlefield: [[smith], []] });
    expect(triggersOf(t.cast(0, 'Test Sprout'))).toBe(1);
    expect(triggersOf(t.cast(0, 'Test Elk'))).toBe(0);
    expect(t.life(1)).toBe(39);
  });

  it('"a +1/+1 counter is put on ~": once for each counter of that kind, whoever puts it', () => {
    const idol = read('Test Idol', 'Creature — Golem', '{3}', 'Whenever a +1/+1 counter is put on Test Idol, you gain 1 life.', '1/1');
    const stunner = read('Test Stunner', 'Sorcery', '{U}', 'Put a stun counter on target creature.');
    const t = playTable({ hands: [[stunner], [renamed(growth, 'Their Growth')]], battlefield: [[idol], []] });
    expect(triggersOf(t.cast(0, 'Test Stunner', aimAt(['Test Idol'])))).toBe(0);
    t.d.pass(0);
    expect(triggersOf(t.cast(1, 'Their Growth', aimAt(['Test Idol'])))).toBe(2);
    expect(t.life(0)).toBe(42);
  });
});

describe('"whenever you remove a time counter from ~" (CR 122.1)', () => {
  const glass = read('Test Hourglass', 'Artifact', '{2}', '{1}, Remove a time counter from Test Hourglass: You gain 1 life.\nWhenever you remove a time counter from Test Hourglass, create a 2/2 black Skeleton creature token.');
  const drain = read('Test Unwind', 'Instant', '{U}', 'Remove a time counter from target artifact.');

  it('paying the cost with it: once', () => {
    const t = playTable({ battlefield: [[placed(glass, { counters: { time: 2 } })], []] });
    expect(triggersOf(t.activate(0, 'Test Hourglass', 0))).toBe(1);
    expect(t.sc.all('Skeleton', { zone: 'battlefield' }).length).toBe(1);
    expect(t.sc.find('Test Hourglass').counters.time).toBe(1);
  });

  it('not when an opponent removes it, and not for a counter of another kind', () => {
    const t = playTable({ hands: [[], [drain]], battlefield: [[placed(glass, { counters: { time: 2, charge: 1 } })], []] });
    t.d.pass(0);
    expect(triggersOf(t.cast(1, 'Test Unwind', aimAt(['Test Hourglass'])))).toBe(0);
    expect(t.sc.find('Test Hourglass').counters.time).toBe(1);
    expect(t.sc.all('Skeleton', { zone: 'battlefield' }).length).toBe(0);
  });
});

describe('cards exiled, leaving a graveyard, and put into one (CR 404, 406)', () => {
  const priest = read('Test Priest', 'Creature — Cleric', '{1}{W}', 'Whenever a card is exiled from a graveyard, you gain 1 life.', '1/3');
  const purge = read('Test Purge', 'Instant', '{1}{B}', 'Exile target card from a graveyard.');
  const banish = read('Test Banish', 'Instant', '{W}', 'Exile target creature.');
  const kill = read('Test Kill', 'Instant', '{B}', 'Destroy target creature.');

  it('"a card is exiled from a graveyard": from any graveyard, not from the battlefield', () => {
    const t = playTable({ hands: [[purge, banish], []], graveyards: [[], [vanilla('Their Ogre', '3/3')]], battlefield: [[priest], [vanilla('Their Imp', '1/1')]] });
    expect(triggersOf(t.cast(0, 'Test Banish', aimAt(['Their Imp'])))).toBe(0);
    expect(triggersOf(t.cast(0, 'Test Purge', aimAt(['Their Ogre'])))).toBe(1);
    expect(t.life(0)).toBe(41);
  });

  it('"a creature you control dies or is exiled": either, once, and not a creature of an opponent', () => {
    const coach = read('Test Coach', 'Creature — Human', '{2}{W}', 'Whenever a Bear creature you control dies or is exiled, you gain 1 life.', '2/2');
    const t = playTable({
      hands: [[banish, kill, renamed(banish, 'Test Banish Two')], []],
      battlefield: [[coach, vanilla('Test Bear', '2/2'), vanilla('Test Cub', '1/1')], [vanilla('Their Bear', '2/2')]],
    });
    expect(coach.extra[0]).toMatchObject({ when: { ev: 'dies', or: [{ ev: 'exiled', from: ['battlefield'] }] } });
    expect(triggersOf(t.cast(0, 'Test Banish', aimAt(['Test Bear'])))).toBe(1);
    expect(triggersOf(t.cast(0, 'Test Kill', aimAt(['Test Cub'])))).toBe(1);
    expect(triggersOf(t.cast(0, 'Test Banish Two', aimAt(['Their Bear'])))).toBe(0);
    expect(t.life(0)).toBe(42);
  });

  it('"a card leaves your graveyard": yours only', () => {
    const keeper = read('Test Keeper', 'Creature — Zombie', '{1}{B}', 'Whenever a card leaves your graveyard, you gain 1 life.', '2/1');
    const t = playTable({
      hands: [[purge, renamed(purge, 'Test Purge Two')], []],
      graveyards: [[vanilla('Test Bear', '2/2')], [vanilla('Their Ogre', '3/3')]], battlefield: [[keeper], []],
    });
    expect(triggersOf(t.cast(0, 'Test Purge', aimAt(['Their Ogre'])))).toBe(0);
    expect(triggersOf(t.cast(0, 'Test Purge Two', aimAt(['Test Bear'])))).toBe(1);
    expect(t.life(0)).toBe(41);
  });

  it('"a card is put into a graveyard from a library": once for each card milled, not for a discard', () => {
    const stitcher = read('Test Stitcher', 'Creature — Horror', '{2}{U}', 'Whenever a card is put into a graveyard from a library, you gain 1 life.', '1/4');
    const mill = read('Test Grind', 'Sorcery', '{1}{U}', 'Target player mills two cards.');
    const rot = read('Test Rot', 'Sorcery', '{2}{B}', 'Target player discards a card.');
    const t = playTable({
      hands: [[mill, rot], [vanilla('Their Imp', '1/1')]],
      libraries: [[], [vanilla('Their Ogre', '3/3'), vanilla('Their Elk', '3/3'), vanilla('Their Bear', '2/2')]],
      battlefield: [[stitcher], []],
    });
    expect(triggersOf(t.cast(0, 'Test Rot', aimAt([1])))).toBe(0);
    expect(triggersOf(t.cast(0, 'Test Grind', aimAt([1])))).toBe(2);
    expect(t.life(0)).toBe(42);
  });
});

describe('"whenever an opponent loses life" (CR 119.3)', () => {
  const leech = read('Test Leech', 'Creature — Leech', '{B}', 'Whenever an opponent loses life, you gain 1 life.', '1/1');

  it('damage to an opponent is a loss of life; your own loss and their gain are not', () => {
    const tonic = read('Test Tonic', 'Instant', '{W}', 'Target player gains 2 life.');
    const t = playTable({ hands: [[zap, renamed(zap, 'Test Zap Two'), tonic], []], battlefield: [[leech], []] });
    expect(triggersOf(t.cast(0, 'Test Zap', aimAt([1])))).toBe(1);
    expect(t.life(0)).toBe(41);
    expect(triggersOf(t.cast(0, 'Test Zap Two', aimAt([0])))).toBe(0);
    expect(triggersOf(t.cast(0, 'Test Tonic', aimAt([1])))).toBe(0);
    expect(t.life(0)).toBe(40);
  });
});

describe('"whenever you activate an ability of an artifact" (CR 602.2, 605.1a)', () => {
  const tinker = read('Test Tinker', 'Creature — Artificer', '{1}{U}', 'Whenever you cast an artifact spell or activate an ability of an artifact, you gain 1 life.', '1/2');
  const lamp = read('Test Lamp', 'Artifact', '{2}', '{1}: You gain 2 life.');
  const rock = read('Test Rock', 'Artifact', '{2}', '{T}: Add {C}.');
  const sage = read('Test Sage', 'Creature — Wizard', '{2}', '{1}: You gain 2 life.', '1/1');
  const table = () => playTable({ hands: [[trinket], []], battlefield: [[tinker, lamp, rock, sage], [renamed(lamp, 'Their Lamp')]] });

  it('an ability on the stack and a mana ability both count', () => {
    const t = table();
    expect(triggersOf(t.activate(0, 'Test Lamp', 0))).toBe(1);
    expect(t.life(0)).toBe(43);
    expect(triggersOf(tapFor(t, 0, 'Test Rock'))).toBe(1);
    expect(t.life(0)).toBe(44);
  });

  it("not an ability of a creature, and not an opponent's artifact", () => {
    const t = table();
    expect(triggersOf(t.activate(0, 'Test Sage', 0))).toBe(0);
    t.d.pass(0);
    expect(triggersOf(t.activate(1, 'Their Lamp', 0))).toBe(0);
    expect(t.life(0)).toBe(42);
  });

  it('the other event of the same ability: casting an artifact spell, once', () => {
    const t = table();
    expect(triggersOf(t.cast(0, 'Test Trinket'))).toBe(1);
    expect(t.life(0)).toBe(41);
  });
});

describe('playing a land, and playing or casting from exile (CR 305.1, 601.2a, 701.18b)', () => {
  it('"whenever you play a land": the land you play, not a creature you cast', () => {
    const scout = read('Test Scout', 'Creature — Scout', '{G}', 'Whenever you play a land, you gain 1 life.', '1/1');
    const t = playTable({ hands: [[basic('Forest'), vanilla('Test Bear', '2/2')], []], battlefield: [[scout], []] });
    expect(triggersOf(t.cast(0, 'Test Bear'))).toBe(0);
    const events = t.d.act(0, { t: 'playLand', obj: t.sc.id('Forest'), face: 'front' }).events;
    expect(triggersOf([...events, ...t.settle()])).toBe(1);
    expect(t.life(0)).toBe(41);
  });

  const seer = read('Test Seer', 'Creature — Shaman', '{1}{R}', 'Whenever you play a card from exile, Test Seer deals damage equal to its mana value to target opponent. This ability triggers only once each turn.', '2/2');
  const vision = read('Test Vision', 'Sorcery', '{R}', 'Exile the top two cards of your library. Until end of turn, you may play those cards.');

  it('a spell cast from exile triggers it with that spell\'s mana value; a spell cast from hand does not', () => {
    const elk = written('Test Elk', 'Creature — Elk', '{2}{G}', '', { pt: '3/3' });
    const t = playTable({ hands: [[vision, vanilla('Test Bear', '2/2')], []], libraries: [[elk, basic('Forest')], []], battlefield: [[seer], []] });
    expect(triggersOf(t.cast(0, 'Test Bear'))).toBe(0);
    t.cast(0, 'Test Vision');
    expect(t.sc.find('Test Elk').zone).toBe('exile');
    expect(triggersOf(t.cast(0, 'Test Elk'))).toBe(1);
    expect(t.life(1)).toBe(37);
    // "This ability triggers only once each turn": the land played from exile afterwards does not.
    const events = t.d.act(0, { t: 'playLand', obj: t.sc.id('Forest'), face: 'front' }).events;
    expect(triggersOf([...events, ...t.settle()])).toBe(0);
  });

  it('a land played from exile triggers it too (mana value 0), a land played from hand does not', () => {
    const t = playTable({ hands: [[vision], []], libraries: [[basic('Forest'), vanilla('Test Bear', '2/2')], []], battlefield: [[seer], []] });
    t.cast(0, 'Test Vision');
    const events = t.d.act(0, { t: 'playLand', obj: t.sc.id('Forest'), face: 'front' }).events;
    expect(triggersOf([...events, ...t.settle()])).toBe(1);
    expect(t.life(1)).toBe(40);
    const hand = playTable({ hands: [[basic('Forest')], []], battlefield: [[seer], []] });
    expect(triggersOf(hand.d.act(0, { t: 'playLand', obj: hand.sc.id('Forest'), face: 'front' }).events)).toBe(0);
  });
});

describe('"enters from exile" (CR 603.6a)', () => {
  const warden = read('Test Warden', 'Creature — Spirit', '{2}{W}', "Whenever another creature enters from exile, that creature's owner loses 2 life and you gain 2 life.", '2/3');
  const blink = read('Test Blink', 'Instant', '{W}', "Exile target creature, then return it to the battlefield under its owner's control.");

  it('a creature that comes back from exile, not one that is cast', () => {
    const t = playTable({ hands: [[blink, vanilla('Test Bear', '2/2')], []], battlefield: [[warden], [vanilla('Their Ogre', '3/3')]] });
    expect(triggersOf(t.cast(0, 'Test Bear'))).toBe(0);
    expect(triggersOf(t.cast(0, 'Test Blink', aimAt(['Their Ogre'])))).toBe(1);
    expect([t.life(0), t.life(1)]).toStrictEqual([42, 38]);
  });

  it('"enters from your hand" is not read, so the ability never triggers by itself: a creature cast enters from the stack', () => {
    const elder = written('Test Elder', 'Creature — Monk', '{2}{G}', 'Whenever a Bear creature enters the battlefield from your hand, draw a card.', { pt: '2/2' });
    expect(elder.extra.map((a) => a.kind)).toStrictEqual(['unread']);
  });
});

describe('attacks that are counted, or told from the defending side (CR 508.1, 506.2)', () => {
  const bears = (n: number, who = 'Test') => Array.from({ length: n }, (_x, i) => vanilla(who + ' Bear ' + (i + 1), '2/2'));

  it('"an opponent attacks you with three or more creatures": once, and "that player" is the attacker', () => {
    const host = read('Test Host', 'Creature — Clown', '{2}{R}', 'Whenever an opponent attacks you with 3 or more creatures, that player loses 1 life.', '0/6');
    const three = playTable({ players: 3, turn: { active: 1, priority: 1 }, battlefield: [[host], bears(4, 'Their'), []] });
    expect(triggersOf(fight(three, [['Their Bear 1', 0], ['Their Bear 2', 0], ['Their Bear 3', 0], ['Their Bear 4', 2]]))).toBe(1);
    expect(three.life(1)).toBe(39);
    const two = playTable({ players: 3, turn: { active: 1, priority: 1 }, battlefield: [[host], bears(4, 'Their'), []] });
    expect(triggersOf(fight(two, [['Their Bear 1', 0], ['Their Bear 2', 0], ['Their Bear 3', 2], ['Their Bear 4', 2]]))).toBe(0);
    const elsewhere = playTable({ players: 3, turn: { active: 1, priority: 1 }, battlefield: [[host], bears(4, 'Their'), []] });
    expect(triggersOf(fight(elsewhere, [['Their Bear 1', 2], ['Their Bear 2', 2], ['Their Bear 3', 2]]))).toBe(0);
  });

  it('"an opponent attacks a player other than you": once for each such player, never for you', () => {
    const wall = read('Test Rampart', 'Creature — Wall', '{1}{W}', 'Whenever an opponent attacks a player other than you, you gain 1 life.', '0/5');
    const t = playTable({ players: 4, turn: { active: 1, priority: 1 }, battlefield: [[wall], bears(4, 'Their'), [], []] });
    expect(triggersOf(fight(t, [['Their Bear 1', 2], ['Their Bear 2', 2], ['Their Bear 3', 3], ['Their Bear 4', 0]]))).toBe(2);
    expect(t.life(0)).toBe(40);
    const me = playTable({ players: 3, turn: { active: 1, priority: 1 }, battlefield: [[wall], bears(2, 'Their'), []] });
    expect(triggersOf(fight(me, [['Their Bear 1', 0], ['Their Bear 2', 0]]))).toBe(0);
    const mine = playTable({ players: 3, battlefield: [[wall, ...bears(2)], [], []] });
    expect(triggersOf(fight(mine, [['Test Bear 1', 1], ['Test Bear 2', 2]]))).toBe(0);
  });

  it('"~ and at least two other creatures attack"', () => {
    const captain = read('Test Captain', 'Creature — Soldier', '{1}{W}', 'Whenever Test Captain and at least two other creatures attack, you gain 1 life.', '2/2');
    const t = playTable({ battlefield: [[captain, ...bears(3)], []] });
    expect(triggersOf(fight(t, [['Test Captain', 1], ['Test Bear 1', 1], ['Test Bear 2', 1]]))).toBe(1);
    const few = playTable({ battlefield: [[captain, ...bears(3)], []] });
    expect(triggersOf(fight(few, [['Test Captain', 1], ['Test Bear 1', 1]]))).toBe(0);
    const without = playTable({ battlefield: [[captain, ...bears(3)], []] });
    expect(triggersOf(fight(without, [['Test Bear 1', 1], ['Test Bear 2', 1], ['Test Bear 3', 1]]))).toBe(0);
  });

  it('"you attack or block with three or more creatures": the number is said of both, once each time', () => {
    const bench = read('Test Bench', 'Enchantment', '{2}{W}', 'Whenever you attack or block with three or more creatures, you gain 1 life.');
    expect(bench.extra[0]).toMatchObject({ when: { ev: 'attacks', attackers: ['>=', 3], or: [{ ev: 'blocks', attackers: ['>=', 3] }] } });
    const attack = playTable({ battlefield: [[bench, ...bears(3)], []] });
    expect(triggersOf(fight(attack, [['Test Bear 1', 1], ['Test Bear 2', 1], ['Test Bear 3', 1]]))).toBe(1);
    const two = playTable({ battlefield: [[bench, ...bears(3)], []] });
    expect(triggersOf(fight(two, [['Test Bear 1', 1], ['Test Bear 2', 1]]))).toBe(0);
    const block = playTable({ turn: { active: 1, priority: 1 }, battlefield: [[bench, ...bears(3)], bears(3, 'Their')] });
    expect(triggersOf(fight(block, [['Their Bear 1', 0], ['Their Bear 2', 0], ['Their Bear 3', 0]], [['Test Bear 1', 'Their Bear 1'], ['Test Bear 2', 'Their Bear 2'], ['Test Bear 3', 'Their Bear 3']]))).toBe(1);
    const blockTwo = playTable({ turn: { active: 1, priority: 1 }, battlefield: [[bench, ...bears(3)], bears(3, 'Their')] });
    expect(triggersOf(fight(blockTwo, [['Their Bear 1', 0], ['Their Bear 2', 0], ['Their Bear 3', 0]], [['Test Bear 1', 'Their Bear 1'], ['Test Bear 2', 'Their Bear 2']]))).toBe(0);
  });

  it('"cast a spell during an opponent\'s turn or attack with three or more Bears": the turn belongs to the spell', () => {
    const mob = read('Test Mob', 'Enchantment', '{1}{R}', "Whenever you cast a spell during an opponent's turn or attack with three or more Bears, you gain 1 life.");
    const ogre = vanilla('Test Ogre', '3/3', 'Creature — Ogre');
    const mine = playTable({ hands: [[zap], []], battlefield: [[mob, ...bears(3), ogre], []] });
    expect(triggersOf(mine.cast(0, 'Test Zap', aimAt([1])))).toBe(0);
    expect(triggersOf(fight(mine, [['Test Bear 1', 1], ['Test Bear 2', 1], ['Test Ogre', 1]]))).toBe(0);
    const three = playTable({ battlefield: [[mob, ...bears(3), ogre], []] });
    expect(triggersOf(fight(three, [['Test Bear 1', 1], ['Test Bear 2', 1], ['Test Bear 3', 1]]))).toBe(1);
    const theirs = playTable({ turn: { active: 1, priority: 0 }, hands: [[zap], []], battlefield: [[mob], []] });
    expect(triggersOf(theirs.cast(0, 'Test Zap', aimAt([1])))).toBe(1);
    expect(theirs.life(0)).toBe(41);
  });
});

describe('"deals noncombat damage" (CR 120.2)', () => {
  const dynasty = read('Test Dynasty', 'Enchantment', '{2}{W}', 'Whenever a permanent you control deals noncombat damage, you gain life equal to the damage dealt.');
  const pinger = read('Test Pinger', 'Creature — Wizard', '{2}{R}', '{T}: Test Pinger deals 2 damage to any target.', '1/1');

  it('the ability of your permanent, not combat damage and not your instant', () => {
    const t = playTable({ hands: [[zap], []], battlefield: [[dynasty, pinger, vanilla('Test Bear', '2/2')], []] });
    expect(triggersOf(t.activate(0, 'Test Pinger', 0, aimAt([1])))).toBe(1);
    expect(t.life(0)).toBe(42);
    expect(triggersOf(t.cast(0, 'Test Zap', aimAt([1])))).toBe(0);
    expect(triggersOf(fight(t, [['Test Bear', 1]]))).toBe(0);
    expect([t.life(0), t.life(1)]).toStrictEqual([42, 35]);
  });
});

describe('several events of one ability (CR 603.2c)', () => {
  it('"an opponent discards a card or a creature dies": each event, once', () => {
    const ghoul = read('Test Ghoul', 'Creature — Zombie', '{2}{B}', 'Whenever an opponent discards a card or a creature dies, put a +1/+1 counter on Test Ghoul.', '2/2');
    const rot = read('Test Rot', 'Sorcery', '{2}{B}', 'Target player discards a card.');
    const kill = read('Test Kill', 'Instant', '{1}{B}', 'Destroy target creature.');
    const t = playTable({ hands: [[rot, kill], [vanilla('Their Imp', '1/1')]], battlefield: [[ghoul], [vanilla('Their Ogre', '3/3')]] });
    expect(triggersOf(t.cast(0, 'Test Rot', aimAt([1])))).toBe(1);
    expect(triggersOf(t.cast(0, 'Test Kill', aimAt(['Their Ogre'])))).toBe(1);
    expect(t.sc.find('Test Ghoul').counters['+1/+1']).toBe(2);
  });

  it('one event that fits two of them triggers once', () => {
    const mourner = read('Test Mourner', 'Creature — Cleric', '{1}{B}', 'Whenever you sacrifice a creature or a creature you control dies, you gain 1 life.', '1/1');
    const kill = read('Test Kill', 'Instant', '{1}{B}', 'Destroy target creature.');
    const t = playTable({ hands: [[kill], []], battlefield: [[mourner, altar, vanilla('Test Bear', '2/2'), vanilla('Test Cub', '1/1')], []] });
    expect(triggersOf(t.activate(0, 'Test Altar', 0, pick('Test Bear')))).toBe(1);
    expect(t.life(0)).toBe(44);
    expect(triggersOf(t.cast(0, 'Test Kill', aimAt(['Test Cub'])))).toBe(1);
    expect(t.life(0)).toBe(45);
  });

  it('"deals combat damage to a player or blocks a creature"', () => {
    const outlet = read('Test Outlet', 'Creature — Giant', '{3}{G}', 'Whenever Test Outlet deals combat damage to a player or blocks a creature, you gain 1 life.', '3/5');
    const hit = playTable({ battlefield: [[outlet], []] });
    expect(triggersOf(fight(hit, [['Test Outlet', 1]]))).toBe(1);
    const block = playTable({ turn: { active: 1, priority: 1 }, battlefield: [[outlet], [vanilla('Their Bear', '2/2')]] });
    expect(triggersOf(fight(block, [['Their Bear', 0]], [['Test Outlet', 'Their Bear']]))).toBe(1);
    const idle = playTable({ turn: { active: 1, priority: 1 }, battlefield: [[outlet], [vanilla('Their Bear', '2/2')]] });
    expect(triggersOf(fight(idle, [['Their Bear', 0]]))).toBe(0);
  });

  it('a list is not read when the effect speaks of "it": the event was not read whole, so the ability never triggers by itself', () => {
    const vague = written('Test Vague', 'Creature — Sphinx', '{3}{U}', 'Whenever you cast a spell or a creature you control attacks, put a +1/+1 counter on it.', { pt: '2/2' });
    expect(vague.extra.map((a) => a.kind)).toStrictEqual(['unread']);
    
    
    const late = written('Test Late', 'Creature — Sphinx', '{3}{U}', 'Whenever you cast a spell or a creature you control attacks during your turn, draw a card.', { pt: '2/2' });
    expect(late.extra.map((a) => a.kind)).toStrictEqual(['unread']);
  });
});

describe('"When ... this turn" inside an effect is a delayed trigger for the turn (CR 603.7b)', () => {
  const feast = read('Test Feast', 'Sorcery', '{1}{R}', 'Create two Treasure tokens. When you sacrifice a Treasure this turn, you gain 2 life.');

  it('every time until the turn ends, and not before it was set up', () => {
    const t = playTable({ hands: [[feast], []], battlefield: [[trinket], []] });
    expect(triggersOf(tapFor(t, 0, 'Test Trinket'))).toBe(0);
    t.cast(0, 'Test Feast');
    const [a, b] = t.sc.all('Treasure', { zone: 'battlefield' }).map((o) => o.id);
    const sac = (id: string | undefined): GameEvent[] => [...t.d.act(0, { t: 'manaAbility', obj: id as string, ability: 0, choice: 0 }).events, ...t.settle()];
    expect(triggersOf(sac(a))).toBe(1);
    expect(triggersOf(sac(b))).toBe(1);
    expect(t.life(0)).toBe(44);
  });

  it('it is gone when the turn ends', () => {
    const t = playTable({ hands: [[feast], []] });
    t.cast(0, 'Test Feast');
    expect(t.sc.state.delayed.length).toBe(1);
    for (let i = 0; i < 60 && t.sc.state.turn.active === 0; i++) {
      t.settle();
      if (t.sc.state.turn.priority !== null) t.d.pass(t.sc.state.turn.priority);
    }
    expect(t.sc.state.turn.active).toBe(1);
    expect(t.sc.state.delayed.length).toBe(0);
  });
});
