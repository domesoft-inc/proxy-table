// From card text to what happens at the table: every Stage 4 addition to the IR is written here
// as an invented card, compiled by the text compiler, played through engine.apply, and checked
// in the game state. Nothing in this file is given to the engine as data.
import { describe, expect, it } from 'vitest';
import { chars } from '../characteristics.js';
import { isAutomatic } from '../effects.js';
import type { GameEvent } from '../events.js';
import { TEXT_CARDS, textCards } from '../testing/table.js';
import { eventsFor } from '../view.js';
import { aimAt, blockChoices, both, fight, pick, playTable, readings, say, written, type PlayTable, countNamed } from '../testing/play.js';
import { basic, placed, type CardSpec } from '../testing/scenario.js';

const kinds = (events: readonly GameEvent[], k: string) => events.filter((ev) => ev.e.k === k).map((ev) => ev.e);
/** A card whose every ability the compiler understood: the pipeline, not a fallback. */
const card = (name: string, type: string, cost: string, text: string, pt?: string, back?: CardSpec): CardSpec => {
  const c = written(name, type, cost, text, { ...(pt === undefined ? {} : { pt }), ...(back ? { back } : {}) });
  expect(readings(c), name + ': ' + text).toStrictEqual(readings(c).map(() => 'understood'));
  if (text !== '') expect(c.extra.length, name).toBeGreaterThan(0);
  return c;
};
const bear = card('Test Bear', 'Creature — Bear', '{1}{G}', '', '2/2');
const cub = card('Test Cub', 'Creature — Bear', '{G}', '', '1/1');
const ogre = card('Test Ogre', 'Creature — Ogre', '{3}{R}', '', '4/4');
const relic = card('Test Relic', 'Artifact', '{1}', '');
const bolt = card('Test Bolt', 'Instant', '{R}', 'Test Bolt deals 3 damage to any target.');
const abilityOf = (t: PlayTable, name: string): number => chars(t.sc.state, t.sc.lib, t.sc.id(name)).abilities.findIndex((a) => a.ir.kind === 'activated');
const power = (t: PlayTable, name: string): number | null => chars(t.sc.state, t.sc.lib, t.sc.id(name)).power;

describe('the cards of the random games (testing/table.ts TEXT_CARDS)', () => {
  it('are all written as text and all understood, with nothing left to do by hand', () => {
    const cards = textCards(0);
    expect(cards.length).toBe(TEXT_CARDS.length);
    for (const c of cards) {
      expect(c.extra.length, c.card.name).toBeGreaterThan(0);
      expect(c.extra.filter((a) => !isAutomatic(a)).map((a) => c.card.name + ': ' + a.span.text)).toStrictEqual([]);
    }
  });
});

describe('paying inside an effect (CR 118.12)', () => {
  const payer = card('Test Forager', 'Creature — Elf', '{1}{G}', 'When Test Forager enters, you may pay {1}{G}. If you do, create a Treasure token.', '1/1');

  it.each([[true, 1], [false, 0]])('"you may pay {1}{G}. If you do, ...": paid %s', (pays, treasures) => {
    const t = playTable({ hands: [[payer], []] });
    t.cast(0, 'Test Forager', say(pays));
    expect(t.asked.filter((p) => p.body.k === 'yesNo')).toHaveLength(1);
    expect(countNamed(t, 'Treasure')).toBe(treasures);
  });

  it.each([[true, 37, 0], [false, 40, 1]])('"counter target spell unless its controller pays {2}": paid %s', (pays, life, countered) => {
    const tax = card('Test Tax', 'Instant', '{1}{U}', 'Counter target spell unless its controller pays {2}.');
    const t = playTable({ hands: [[bolt], [tax]] });
    t.put(0, 'Test Bolt', aimAt([1]));
    t.d.pass(0);
    const events = t.cast(1, 'Test Tax', say(pays));
    expect(t.asked.filter((p) => p.body.k === 'yesNo').map((p) => p.seat)).toStrictEqual([0]);
    expect(kinds(events, 'countered')).toHaveLength(countered);
    expect(t.life(1)).toBe(life);
  });

  it.each([[true, 1], [false, 0]])('"target opponent discards a card unless that player pays {2}": paid %s', (pays, left) => {
    const squeeze = card('Test Squeeze', 'Sorcery', '{B}', 'Target opponent discards a card unless that player pays {2}.');
    const t = playTable({ hands: [[squeeze], [bear]] });
    t.cast(0, 'Test Squeeze', say(pays));
    expect(t.asked.filter((p) => p.body.k === 'yesNo').map((p) => p.seat)).toStrictEqual([1]);
    expect(t.hand(1)).toHaveLength(left);
  });
});

describe('conditions and limits', () => {
  it('"enters tapped unless you control two or more other lands" (CR 614.1c)', () => {
    const glade = card('Test Glade', 'Land', '', 'Test Glade enters tapped unless you control two or more other lands.');
    const alone = playTable({ hands: [[glade], []] });
    alone.d.act(0, { t: 'playLand', obj: alone.sc.id('Test Glade'), face: 'front' });
    expect(alone.sc.find('Test Glade').status.tapped).toBe(true);
    const settled = playTable({ hands: [[glade], []], battlefield: [[basic('Forest'), basic('Island')], []] });
    settled.d.act(0, { t: 'playLand', obj: settled.sc.id('Test Glade'), face: 'front' });
    expect(settled.sc.find('Test Glade').status.tapped).toBe(false);
  });

  it('"Activate only if you control three or more artifacts" (CR 602.5b)', () => {
    const lens = card('Test Lens', 'Artifact', '{2}', '{T}: Draw a card. Activate only if you control three or more artifacts.');
    const few = playTable({ battlefield: [[lens, relic], []], libraries: [[bear], []] });
    expect(few.d.refuse(0, { t: 'activate', obj: few.sc.id('Test Lens'), ability: abilityOf(few, 'Test Lens') })).toBeTypeOf('string');
    const many = playTable({ battlefield: [[lens, relic, { ...relic, card: { ...relic.card, name: 'Other Relic' } }], []], libraries: [[bear], []] });
    many.activate(0, 'Test Lens', abilityOf(many, 'Test Lens'));
    expect(many.names(many.hand(0))).toStrictEqual(['Test Bear']);
  });

  it('"Activate only as a sorcery and only once each turn" (CR 602.5b, 602.5d)', () => {
    const pup = card('Test Sprout', 'Creature — Plant', '{G}', '{1}: Test Sprout gets +1/+1 until end of turn. Activate only as a sorcery and only once each turn.', '1/1');
    const t = playTable({ battlefield: [[pup], []] });
    t.activate(0, 'Test Sprout', abilityOf(t, 'Test Sprout'));
    expect(power(t, 'Test Sprout')).toBe(2);
    expect(t.d.refuse(0, { t: 'activate', obj: t.sc.id('Test Sprout'), ability: abilityOf(t, 'Test Sprout') })).toBeTypeOf('string');
    const theirs = playTable({ battlefield: [[], [pup]] });
    theirs.d.pass(0);
    expect(theirs.d.refuse(1, { t: 'activate', obj: theirs.sc.id('Test Sprout'), ability: abilityOf(theirs, 'Test Sprout') })).toBeTypeOf('string');
  });

  it('"This ability triggers only once each turn" (CR 603.2h)', () => {
    const font = card('Test Font', 'Enchantment', '{1}{W}', 'Whenever you gain life, draw a card. This ability triggers only once each turn.');
    const balm = card('Test Balm', 'Instant', '{W}', 'You gain 2 life.');
    const t = playTable({ hands: [[balm, { ...balm, card: { ...balm.card, name: 'Other Balm' } }], []], battlefield: [[font], []], libraries: [[bear, cub], []] });
    t.cast(0, 'Test Balm');
    t.cast(0, 'Other Balm');
    expect(t.life(0)).toBe(44);
    expect(t.names(t.hand(0))).toStrictEqual(['Test Bear']);
  });

  it('an intervening "if" is checked when the event happens and again on resolution (CR 603.4)', () => {
    const scout = card('Test Scout', 'Creature — Elf', '{G}', 'When Test Scout enters, if you control an artifact, draw a card.', '1/1');
    const without = playTable({ hands: [[scout], []], libraries: [[bear], []] });
    expect(kinds(without.cast(0, 'Test Scout'), 'trigger')).toHaveLength(0);
    const withOne = playTable({ hands: [[scout], []], battlefield: [[relic], []], libraries: [[bear], []] });
    withOne.cast(0, 'Test Scout');
    expect(withOne.names(withOne.hand(0))).toStrictEqual(['Test Bear']);
    // The artifact leaves with the trigger on the stack: the ability does nothing.
    const smash = card('Test Smash', 'Instant', '{R}', 'Destroy target artifact.');
    const lost = playTable({ hands: [[scout], [smash]], battlefield: [[relic], []], libraries: [[bear], []] });
    lost.d.act(0, { t: 'cast', obj: lost.sc.id('Test Scout'), face: 'front' });
    lost.d.run((s) => s.zones.stack.length === 1 && s.objects[s.zones.stack[0] as string]?.kind === 'ability' && s.turn.priority === 1 && !s.pending);
    lost.cast(1, 'Test Smash');
    expect(lost.sc.find('Test Relic').zone).toBe('graveyard');
    expect(lost.hand(0)).toHaveLength(0);
  });

  it('"If ..., ... Otherwise, ..." inside an effect (CR 608.2c)', () => {
    const study = card('Test Study', 'Sorcery', '{U}', 'If you control an artifact, draw two cards. Otherwise, draw a card.');
    const poor = playTable({ hands: [[study], []], libraries: [[bear, cub], []] });
    poor.cast(0, 'Test Study');
    expect(poor.hand(0)).toHaveLength(1);
    const rich = playTable({ hands: [[study], []], battlefield: [[relic], []], libraries: [[bear, cub], []] });
    rich.cast(0, 'Test Study');
    expect(rich.hand(0)).toHaveLength(2);
  });
});

describe('trigger events (CR 603.2, 506.5, 509.1h)', () => {
  it('"becomes blocked": once, however many blockers', () => {
    const brawler = card('Test Brawler', 'Creature — Ogre', '{2}{R}', 'Whenever Test Brawler becomes blocked, it gets +2/+0 until end of turn.', '2/5');
    const t = playTable({ battlefield: [[brawler], [ogre, bear]] });
    const events = fight(t, [['Test Brawler', 1]], [['Test Ogre', 'Test Brawler'], ['Test Bear', 'Test Brawler']]);
    expect(kinds(events, 'trigger')).toHaveLength(1);
    // 4 power now: the 4/4 it was blocked by dies (the default assigns lethal damage in order).
    expect(t.sc.find('Test Ogre').zone).toBe('graveyard');
  });

  it('"attacks alone"', () => {
    const duelist = card('Test Duelist', 'Creature — Human', '{W}', 'Whenever Test Duelist attacks alone, you gain 3 life.', '1/1');
    const alone = playTable({ battlefield: [[duelist, bear], []] });
    fight(alone, [['Test Duelist', 1]]);
    expect(alone.life(0)).toBe(43);
    const together = playTable({ battlefield: [[duelist, bear], []] });
    fight(together, [['Test Duelist', 1], ['Test Bear', 1]]);
    expect(together.life(0)).toBe(40);
  });

  it('"whenever you attack": once for the whole attack', () => {
    const drum = card('Test Drum', 'Artifact', '{2}', 'Whenever you attack, create a Treasure token.');
    const t = playTable({ battlefield: [[drum, bear, cub], []] });
    fight(t, [['Test Bear', 1], ['Test Cub', 1]]);
    expect(countNamed(t, 'Treasure')).toBe(1);
  });

  it('"whenever one or more creatures you control deal combat damage to a player": once (CR 603.2c)', () => {
    const spoils = card('Test Spoils', 'Enchantment', '{2}{U}', 'Whenever one or more creatures you control deal combat damage to a player, draw a card.');
    const t = playTable({ battlefield: [[spoils, bear, cub], []], libraries: [[ogre, relic], []] });
    fight(t, [['Test Bear', 1], ['Test Cub', 1]]);
    expect(t.life(1)).toBe(37);
    expect(t.hand(0)).toHaveLength(1);
  });

  it('"whenever equipped creature deals combat damage to a player"', () => {
    const spyglass = card('Test Spyglass', 'Artifact — Equipment', '{1}', 'Whenever equipped creature deals combat damage to a player, draw a card.\nEquip {1}');
    const t = playTable({ battlefield: [[spyglass, bear, cub], []], libraries: [[ogre, relic], []] });
    t.activate(0, 'Test Spyglass', abilityOf(t, 'Test Spyglass'), aimAt(['Test Bear']));
    fight(t, [['Test Bear', 1], ['Test Cub', 1]]);
    expect(t.hand(0)).toHaveLength(1);
  });

  it('"enters or attacks": either event', () => {
    const herald = card('Test Herald', 'Creature — Bird', '{1}{W}', 'Whenever Test Herald enters or attacks, you gain 1 life.', '1/1');
    const t = playTable({ hands: [[herald], []] });
    t.cast(0, 'Test Herald');
    expect(t.life(0)).toBe(41);
    const later = playTable({ battlefield: [[herald], []] });
    fight(later, [['Test Herald', 1]]);
    expect(later.life(0)).toBe(41);
  });

  it('"that player" and "defending player" as the subject of an instruction', () => {
    const mugger = card('Test Mugger', 'Creature — Rogue', '{1}{B}', 'Whenever Test Mugger deals combat damage to a player, that player discards a card.\nWhenever Test Mugger attacks, defending player loses 1 life.', '1/1');
    const t = playTable({ battlefield: [[mugger], []], hands: [[], [bear]] });
    fight(t, [['Test Mugger', 1]]);
    expect(t.life(1)).toBe(38);
    expect(t.hand(1)).toHaveLength(0);
    expect(t.life(0)).toBe(40);
  });
});

describe('triggers that look back (CR 603.10, 603.12, 603.7)', () => {
  it('a dies trigger uses the creature as it last was on the battlefield', () => {
    const martyr = card('Test Martyr', 'Creature — Spirit', '{1}{W}', 'When Test Martyr dies, you gain life equal to its power.', '1/1');
    const t = playTable({ hands: [[bolt], []], battlefield: [[], [placed(martyr, { counters: { '+1/+1': 1 } })]] });
    t.cast(0, 'Test Bolt', aimAt(['Test Martyr']));
    expect(t.sc.find('Test Martyr').zone).toBe('graveyard');
    expect(t.life(1)).toBe(42);
  });

  it('a leaves-the-battlefield trigger fires however it left', () => {
    const haunt = card('Test Haunt', 'Creature — Spirit', '{1}{B}', 'When Test Haunt leaves the battlefield, each opponent loses 2 life.', '1/1');
    const bounce = card('Test Gust', 'Instant', '{U}', "Return target creature to its owner's hand.");
    const t = playTable({ hands: [[bounce], []], battlefield: [[haunt], []] });
    t.cast(0, 'Test Gust');
    expect(t.sc.find('Test Haunt').zone).toBe('hand');
    expect(t.life(1)).toBe(38);
  });

  it('"When you do": a reflexive trigger with its own target, chosen after the choice (CR 603.12)', () => {
    const pyro = card('Test Pyro', 'Creature — Shaman', '{1}{R}', 'When Test Pyro enters, you may discard a card. When you do, Test Pyro deals 2 damage to any target.', '1/1');
    const t = playTable({ hands: [[pyro, relic], []] });
    const events = t.cast(0, 'Test Pyro', both(say(true), aimAt([1])));
    expect(t.sc.find('Test Relic').zone).toBe('graveyard');
    expect(t.life(1)).toBe(38);
    expect(kinds(events, 'trigger')).toHaveLength(2);
    const no = playTable({ hands: [[pyro, relic], []] });
    no.cast(0, 'Test Pyro', say(false));
    expect(no.life(1)).toBe(40);
    expect(no.sc.find('Test Relic').zone).toBe('hand');
  });

  it('"Sacrifice it at the beginning of the next end step": a delayed trigger (CR 603.7)', () => {
    const spark = card('Test Kindle', 'Sorcery', '{R}', 'Create a 1/1 red Elemental creature token with haste. Sacrifice it at the beginning of the next end step.');
    const t = playTable({ hands: [[spark], []], libraries: [[bear], [bear, cub]] });
    t.cast(0, 'Test Kindle');
    expect(countNamed(t, 'Elemental')).toBe(1);
    expect(t.sc.state.delayed).toHaveLength(1);
    t.d.run((s) => s.turn.active === 1);
    expect(countNamed(t, 'Elemental')).toBe(0);
    expect(t.sc.state.delayed).toHaveLength(0);
  });
});

describe('looking at and playing cards from a library (CR 701.20, 116.2)', () => {
  it('"Look at the top three cards ... put one into your hand and the rest on the bottom": only the player sees them', () => {
    const sift = card('Test Sift', 'Sorcery', '{U}', 'Look at the top three cards of your library. Put one of them into your hand and the rest on the bottom of your library in any order.');
    const t = playTable({ hands: [[sift], []], libraries: [[bear, cub, ogre, relic], []] });
    const events = t.cast(0, 'Test Sift', (p, tt) => (p.body.k === 'chooseObjects' && p.body.min === 0 ? undefined : pick('Test Cub')(p, tt)));
    expect(t.names(t.hand(0))).toStrictEqual(['Test Cub']);
    const lib = t.sc.state.zones.library[0] ?? [];
    // The untouched card is on top again (the end of the list); the other two went under it.
    expect(t.names(lib)[2]).toBe('Test Relic');
    expect(t.names(lib).slice(0, 2).sort()).toStrictEqual(['Test Bear', 'Test Ogre']);
    // Only the player was asked, and nothing an opponent is sent says which cards were looked at.
    expect(t.asked.filter((p) => p.body.k !== 'targets').every((p) => p.seat === 0)).toBe(true);
    const sent = JSON.stringify(eventsFor(t.sc.state, t.sc.lib, 1, events));
    for (const name of ['Test Cub', 'Test Bear', 'Test Ogre']) expect(sent.includes(JSON.stringify(t.sc.id(name))), name).toBe(false);
  });

  it('"Exile the top card of your library. You may play it this turn."', () => {
    const rush = card('Test Rush', 'Sorcery', '{R}', 'Exile the top card of your library. You may play it this turn.');
    const t = playTable({ hands: [[rush], []], libraries: [[bear, cub], [cub, cub]] });
    t.cast(0, 'Test Rush');
    expect(t.sc.find('Test Bear').zone).toBe('exile');
    t.cast(0, 'Test Bear');
    expect(t.sc.find('Test Bear').zone).toBe('battlefield');
    // Unplayed, the permission ends with the turn.
    const late = playTable({ hands: [[rush], []], libraries: [[bear, cub], [cub, cub]] });
    late.cast(0, 'Test Rush');
    late.d.run((s) => s.turn.active === 1);
    expect(late.sc.state.ruleEffects).toStrictEqual([]);
  });
});

describe('one-shot rule changes (CR 611.2)', () => {
  it('"Target creature can\'t block this turn."', () => {
    const scare = card('Test Scare', 'Sorcery', '{R}', "Target creature can't block this turn.");
    const t = playTable({ hands: [[scare], []], battlefield: [[bear], [ogre]] });
    t.cast(0, 'Test Scare', aimAt(['Test Ogre']));
    expect(blockChoices(t, [['Test Bear', 1]])).toStrictEqual({});
  });

  it('"Tap target creature. It doesn\'t untap during its controller\'s next untap step."', () => {
    const frost = card('Test Frost', 'Instant', '{U}', "Tap target creature. It doesn't untap during its controller's next untap step.");
    const t = playTable({ hands: [[frost], []], battlefield: [[], [ogre]], libraries: [[bear, cub, bear], [bear, cub, bear]] });
    t.cast(0, 'Test Frost');
    expect(t.sc.find('Test Ogre').status.tapped).toBe(true);
    t.d.run((s) => s.turn.active === 1 && s.turn.step === 'upkeep');
    expect(t.sc.find('Test Ogre').status.tapped).toBe(true);
    // Only the next one: it untaps the turn after.
    t.d.run((s) => s.turn.active === 0);
    t.d.run((s) => s.turn.active === 1 && s.turn.step === 'upkeep');
    expect(t.sc.find('Test Ogre').status.tapped).toBe(false);
  });
});

describe('filters, costs and rules of a spell', () => {
  it('"artifact creatures": both types at once', () => {
    const foreman = card('Test Foreman', 'Artifact Creature — Golem', '{3}', 'Other artifact creatures you control get +1/+1.', '2/2');
    const golem = card('Test Golem', 'Artifact Creature — Golem', '{2}', '', '1/1');
    const t = playTable({ battlefield: [[foreman, golem, bear, relic], []] });
    expect([power(t, 'Test Golem'), power(t, 'Test Bear'), power(t, 'Test Foreman')]).toStrictEqual([2, 2, 2]);
  });

  it('"can\'t be countered" (CR 101.2)', () => {
    const titan = card('Test Titan', 'Creature — Giant', '{4}{G}{G}', "Test Titan can't be countered.", '6/6');
    const no = card('Test Denial', 'Instant', '{U}{U}', 'Counter target spell.');
    const t = playTable({ pools: ['GGGGGG', 'UU'], hands: [[titan], [no]] });
    t.put(0, 'Test Titan');
    t.d.pass(0);
    const events = t.cast(1, 'Test Denial');
    expect(kinds(events, 'countered')).toHaveLength(0);
    expect(t.sc.find('Test Titan').zone).toBe('battlefield');
  });

  it('"As an additional cost to cast this spell, discard a card." (CR 601.2b, 601.2f)', () => {
    const rite = card('Test Rite', 'Sorcery', '{1}{R}', 'As an additional cost to cast Test Rite, discard a card.\nDraw two cards.');
    const t = playTable({ hands: [[rite, relic], []], libraries: [[bear, cub], []] });
    t.cast(0, 'Test Rite');
    expect(t.sc.find('Test Relic').zone).toBe('graveyard');
    expect(t.names(t.hand(0)).sort()).toStrictEqual(['Test Bear', 'Test Cub']);
    // With nothing to discard it cannot be cast.
    const empty = playTable({ hands: [[rite], []], libraries: [[bear, cub], []] });
    expect(empty.d.refuse(0, { t: 'cast', obj: empty.sc.id('Test Rite'), face: 'front' })).toBeTypeOf('string');
  });

  it('"each opponent sacrifices a creature": that player chooses (CR 701.21a)', () => {
    const reaper = card('Test Reaper', 'Creature — Horror', '{2}{B}', 'When Test Reaper enters, each opponent sacrifices a creature.', '2/2');
    const t = playTable({ hands: [[reaper], []], battlefield: [[cub], [bear, ogre]] });
    const events = t.cast(0, 'Test Reaper', pick('Test Bear'));
    expect(t.sc.find('Test Bear').zone).toBe('graveyard');
    expect(t.sc.find('Test Ogre').zone).toBe('battlefield');
    expect(t.sc.find('Test Cub').zone).toBe('battlefield');
    expect(kinds(events, 'sacrifice').length + kinds(events, 'zone').length).toBeGreaterThan(0);
    expect(t.asked.find((p) => p.seat === 1 && p.body.k !== 'yesNo')).toBeDefined();
  });

  it('"a token that\'s a copy of target creature you control" (CR 707.2)', () => {
    const twin = card('Test Twin', 'Sorcery', '{2}{U}', "Create a token that's a copy of target creature you control.");
    const t = playTable({ hands: [[twin], []], battlefield: [[ogre], [bear]] });
    t.cast(0, 'Test Twin');
    const copies = t.sc.state.zones.battlefield.filter((id) => t.names([id])[0] === 'Test Ogre');
    expect(copies).toHaveLength(2);
    expect(copies.map((id) => chars(t.sc.state, t.sc.lib, id).power)).toStrictEqual([4, 4]);
  });
});

describe('replacement effects read from text (CR 614, 615)', () => {
  it('"If ~ would die, exile it instead."', () => {
    const wisp = card('Test Wisp', 'Creature — Spirit', '{W}', 'If Test Wisp would die, exile it instead.', '1/1');
    const t = playTable({ hands: [[bolt], []], battlefield: [[], [wisp]] });
    t.cast(0, 'Test Bolt', aimAt(['Test Wisp']));
    expect(t.sc.find('Test Wisp').zone).toBe('exile');
  });

  it('"Prevent all combat damage that would be dealt to ~": combat damage only', () => {
    const wall = card('Test Rampart', 'Creature — Wall', '{1}{W}', 'Prevent all combat damage that would be dealt to Test Rampart.', '0/2');
    const t = playTable({ battlefield: [[ogre], [wall]] });
    fight(t, [['Test Ogre', 1]], [['Test Rampart', 'Test Ogre']]);
    expect(t.sc.find('Test Rampart')).toMatchObject({ zone: 'battlefield', damage: 0 });
    const burnt = playTable({ hands: [[bolt], []], battlefield: [[], [wall]] });
    burnt.cast(0, 'Test Bolt', aimAt(['Test Rampart']));
    expect(burnt.sc.find('Test Rampart').zone).toBe('graveyard');
  });
});

describe('transform (CR 701.27, 712)', () => {
  it('"When ~ dies, return it to the battlefield transformed under its owner\'s control" (CR 712.14a)', () => {
    const ghost = card('Test Ghost', 'Creature — Spirit', '', '', '3/1');
    const monk = card('Test Monk', 'Creature — Human', '{1}{W}', "When Test Monk dies, return it to the battlefield transformed under its owner's control.", '1/1', ghost);
    const t = playTable({ hands: [[bolt], []], battlefield: [[], [monk]] });
    t.cast(0, 'Test Bolt', aimAt(['Test Monk']));
    const back = t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id));
    expect(back).toMatchObject([{ name: 'Test Ghost', power: 3, controller: 1 }]);
  });

  it('"{2}: Transform ~": the other face, with its own values', () => {
    const beast = card('Test Beast', 'Creature — Wolf', '', '', '4/4');
    const pup = card('Test Pup', 'Creature — Wolf', '{1}{G}', '{2}: Transform Test Pup.', '1/1', beast);
    const t = playTable({ battlefield: [[pup], []] });
    const events = t.activate(0, 'Test Pup', abilityOf(t, 'Test Pup'));
    expect(kinds(events, 'transform')).toHaveLength(1);
    const id = t.sc.state.zones.battlefield[0] as string;
    expect(chars(t.sc.state, t.sc.lib, id)).toMatchObject({ name: 'Test Beast', power: 4, toughness: 4 });
  });
});
