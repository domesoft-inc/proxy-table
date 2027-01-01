// What an instruction does to several things, to things that have gone, and to cards that wait for an answer: one game for each.
import { describe, expect, it } from 'vitest';
import { decide, newMemory } from './bot/index.js';
import { chars } from './characteristics.js';
import type { GameEvent } from './events.js';
import { stamp, zoneList } from './state.js';
import type { ObjId, Seat } from './state.js';
import { advance } from './testing/advance.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { aimAt, both, countNamed, countersOf, pick, playTable, playedWhole, readCard, say } from './testing/play.js';
import { viewFor } from './view.js';
import { asCommander, basic, creature, placed } from './testing/scenario.js';

const deck = (n = 12) => Array.from({ length: n }, (_x, i) => basic('Forest', 'Spare Wood ' + i));
const spell = (text: string, name = 'Test Spell', cost = '{0}') => readCard(name, 'Instant', cost, text);
const thing = (name: string, text: string, type = 'Enchantment', cost = '{0}') => readCard(name, type, cost, text);
const being = (name: string, text = '', pt = '2/2', cost = '{G}') => readCard(name, 'Creature — Test', cost, text, pt);
const shown = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
const size = (t: PlayTable, name: string) => [shown(t, name).power, shown(t, name).toughness];
const libraryOf = (t: PlayTable, seat: Seat): string[] => t.names(zoneList(t.sc.state, 'library', seat)).reverse();
const shuffles = (events: readonly GameEvent[], seat: Seat): number => events.filter(({ e }) => e.k === 'shuffle' && e.seat === seat).length;
/** The answers to the chooseObjects questions, one after the other, by name. */
const inTurn = (...lists: string[][]): Chooser => (p, t) => (p.body.k === 'chooseObjects' ? pick(...lists.shift() ?? [])(p, t) : undefined);

it('"each equal to its mana value" is a number from then on (CR 611.2d, 608.2h)', () => {
  const t = playedWhole({ battlefield: [[thing('Cog', '{0}: Cog becomes a copy of target artifact.', 'Artifact', '{2}'), thing('Mill', '', 'Artifact', '{5}'), thing('Vat', '', 'Artifact', '{3}')], []],
    hands: [[spell('Each artifact you control becomes an artifact creature with power and toughness each equal to its mana value until end of turn.')], []] });
  const cog = t.sc.id('Cog');
  t.cast(0, 'Test Spell');
  expect([size(t, 'Cog'), size(t, 'Mill'), size(t, 'Vat')]).toEqual([[2, 2], [5, 5], [3, 3]]);
  t.activate(0, 'Cog', 0, (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Mill') }]] } : undefined));
  const d = chars(t.sc.state, t.sc.lib, cog);
  expect([d.name, d.manaValue, d.power, d.toughness]).toEqual(['Mill', 5, 2, 2]);
});

describe('hands that nobody else can have discarded (CR 101.2)', () => {
  const guard = thing('Guard', "Spells and abilities your opponents control can't cause you to discard cards.");
  const play = (text: string, mine = false) => {
    const t = playedWhole({ battlefield: [mine ? [guard] : [], mine ? [] : [guard]], hands: [[spell(text), being('Ant')], [being('Bee'), being('Cow')]], libraries: [deck(), deck()] });
    t.cast(0, 'Test Spell', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from } : undefined));
    return [t.sc.find('Ant').zone, t.sc.find('Bee').zone, t.sc.find('Cow').zone, t.hand(0).length, t.hand(1).length];
  };
  it('any number of cards: none, and no cards for them', () => {
    expect(play('Each player discards any number of cards, then draws that many cards.')).toEqual(['graveyard', 'hand', 'hand', 1, 2]);
  });
  it('the whole hand', () => {
    expect(play('Each player discards their hand, then draws that many cards.')).toEqual(['graveyard', 'hand', 'hand', 1, 2]);
  });
  it('its own controller can', () => {
    expect(play('Each player discards their hand, then draws that many cards.', true)).toEqual(['graveyard', 'graveyard', 'graveyard', 1, 2]);
  });
  it('what is no discard goes all the same', () => {
    expect(play('Each player shuffles the cards from their hand into their library, then draws that many cards.').slice(3)).toEqual([1, 2]);
  });
});

it("the controller of a creature that has died as well as the Aura on it (CR 608.2h)", () => {
  const t = playedWhole({ battlefield: [[placed(thing('Wound', "Enchant creature\nAt the beginning of your upkeep, enchanted creature's controller loses 2 life.", 'Enchantment — Aura'), { attachedTo: 'Ox' })], [being('Ox')]], hands: [[spell('Destroy target creature.', 'Test Kill')], []], libraries: [deck(), deck()] });
  advance(t, (s) => s.turn.active === 0 && s.turn.step === 'upkeep' && s.zones.stack.length === 1 && s.turn.priority === 0);
  t.cast(0, 'Test Kill', aimAt(['Ox']));
  expect([t.sc.find('Ox').zone, t.sc.find('Wound').zone, t.life(0), t.life(1)]).toEqual(['graveyard', 'graveyard', 40, 38]);
});

it('"another target" stays another one where a target is changed to the card itself (CR 115.7b, 115.7e)', () => {
  const bait = being('Bait', '{0}: Change a target of target spell or ability to ~.', '0/9');
  const play = (aims: [string, string]) => {
    const t = playedWhole({ hands: [[spell('~ deals 3 damage to target creature and 2 damage to another target creature.')], []], battlefield: [[], [bait, being('Ox A', '', '2/9'), being('Ox B', '', '2/9')]], libraries: [deck(), deck()] });
    const id = t.put(0, 'Test Spell', aimAt([aims[0]], [aims[1]]));
    t.d.pass(0);
    t.activate(1, 'Bait', 0, (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: id }]] } : undefined));
    return ['Bait', 'Ox A', 'Ox B'].map((n) => t.sc.find(n).damage);
  };
  expect([play(['Bait', 'Ox A']), play(['Ox A', 'Bait']), play(['Ox A', 'Ox B'])]).toEqual([[3, 2, 0], [2, 3, 0], [3, 0, 2]]);
});

describe('"each creature that had a +1/+1 counter put on it this way"', () => {
  const words = 'Put a +1/+1 counter on each creature you control. Tap each creature that had a +1/+1 counter put on it this way.';
  const full = placed(being('Full', "Full can't have more than two +1/+1 counters on it."), { counters: { '+1/+1': 2 } });
  const more = [thing('Moss', 'If one or more +1/+1 counters would be put on a creature you control, twice that many +1/+1 counters are put on it instead.'), thing('Fern', 'If one or more +1/+1 counters would be put on a creature you control, that many plus one +1/+1 counters are put on it instead.')];
  it('not the one with no room for it (CR 609.3)', () => {
    const t = playedWhole({ battlefield: [[full, being('Ox')], []], hands: [[spell(words)], []] });
    t.cast(0, 'Test Spell');
    expect([t.sc.find('Full').status.tapped, t.sc.find('Ox').status.tapped, countersOf(t, 'Full'), countersOf(t, 'Ox')]).toEqual([false, true, 2, 1]);
  });
  it('the same with two effects on their number (CR 616.1)', () => {
    const t = playedWhole({ battlefield: [[full, being('Ox'), ...more], []], hands: [[spell(words)], []] });
    t.cast(0, 'Test Spell');
    expect([t.sc.find('Full').status.tapped, t.sc.find('Ox').status.tapped, countersOf(t, 'Full')]).toEqual([false, true, 2]);
    expect(countersOf(t, 'Ox')).toBeGreaterThan(2);
  });
});

it('a mana cost of {0} can be paid, and no mana cost cannot (CR 118.6, 202.1b)', () => {
  const flux = thing('Flux', 'Enchant creature\nEnchanted creature has "At the beginning of your upkeep, sacrifice this creature unless you pay its mana cost."', 'Enchantment — Aura');
  const after = (cost: string, renamed = false): string => {
    const t = playedWhole({ battlefield: [[being('Husk', '', '2/2', cost), placed(flux, { attachedTo: 'Husk' }), ...(renamed ? [thing('Plain Name', '', 'Artifact', cost === '' ? '{0}' : '{5}')] : [])], []], libraries: [deck(), deck()] });
    const husk = t.sc.find('Husk').card;
    if (renamed) t.sc.state.effects.push({ id: 'named', source: null, controller: 0, affected: { locked: [t.sc.id('Husk')] }, layer: '3', modify: { k: 'setName', name: 'Plain Name' }, duration: 'permanent', createdTurn: 1, timestamp: stamp(t.sc.state), cda: false, origin: 'resolved' });
    advance(t, (s) => s.turn.active === 0 && s.turn.number > 3 && s.turn.step === 'draw', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : p.body.k === 'modes' ? { k: 'modes', modes: [0] } : undefined));
    return t.sc.state.zones.battlefield.some((id) => t.sc.state.objects[id]?.card === husk) ? 'battlefield' : 'graveyard';
  };
  expect([after('{0}'), after(''), after('{9}')]).toEqual(['battlefield', 'graveyard', 'graveyard']);
  // A name that an effect gives says nothing of the cost, nor does another card of that name (CR 201.2, 613.1c).
  expect([after('{0}', true), after('', true)]).toEqual(['battlefield', 'graveyard']);
});

it('an artifact its opponents cannot have sacrificed stays, and the card comes back all the same (CR 101.2)', () => {
  const smith = being('Smith', "{0}: Choose target artifact a player controls and target artifact card in that player's graveyard. If both targets are still legal as this ability resolves, that player simultaneously sacrifices the artifact and returns the artifact card to the battlefield.");
  const guard = thing('Guard', "Spells and abilities your opponents control can't cause you to sacrifice permanents.");
  const play = (more: ReturnType<typeof thing>[]) => {
    const t = playedWhole({ battlefield: [[smith], [thing('Cup', '', 'Artifact'), ...more]], graveyards: [[], [thing('Golem', '', 'Artifact')]] });
    t.activate(0, 'Smith', 0, aimAt(['Cup'], ['Golem']));
    return [t.sc.find('Cup').zone, t.sc.find('Golem').zone];
  };
  expect([play([]), play([guard])]).toEqual([['graveyard', 'battlefield'], ['battlefield', 'battlefield']]);
});

it("the choice of a creature's controller is that of who controls it now (CR 109.5, 613.1b)", () => {
  const t = playedWhole({ battlefield: [[being('Ox')], []], hands: [[spell("Target creature gains protection from the color of its controller's choice until end of turn.")], [spell('Gain control of target creature until end of turn.', 'Test Lure')]] });
  t.d.pass(0);
  t.cast(1, 'Test Lure', aimAt(['Ox']));
  t.cast(0, 'Test Spell', aimAt(['Ox']));
  expect(t.asked.filter((p) => p.body.k === 'chooseType').map((p) => p.seat)).toEqual([1]);
});

it('the card an opponent chose is shuffled into the library (CR 701.24a)', () => {
  const t = playedWhole({ hands: [[readCard('Test Spell', 'Sorcery', '{0}', 'Search your library for up to three monocolored cards with different names and exile them. An opponent chooses one of those cards. Shuffle that card into your library. You may cast the other cards without paying their mana costs. Exile Test Spell.')], []], libraries: [[being('Ant'), being('Bee'), ...deck()], deck()] });
  const events = t.cast(0, 'Test Spell', (p, x) => (p.body.k !== 'chooseObjects' ? undefined : p.seat === 1 ? pick('Ant')(p, x) : p.body.from.length === 2 ? pick('Ant', 'Bee')(p, x) : undefined));
  const chosen = events.filter(({ e }) => e.k === 'zone' && e.to === 'library').at(-1)?.seq ?? 0;
  expect([t.sc.find('Ant').zone, shuffles(events.filter((x) => x.seq > chosen), 0)]).toEqual(['library', 1]);
  // Said once, done once (CR 701.24a).
  expect(shuffles(events, 0)).toBe(1);
  expect(t.sc.find('Bee').zone).toBe('exile');
});

it('the same with nothing found, or nobody allowed to search: shuffled once, and nothing is asked of anybody by hand', () => {
  const words = 'Search your library for up to three monocolored cards with different names and exile them. An opponent chooses one of those cards. Shuffle that card into your library. You may cast the other cards without paying their mana costs. Exile Test Spell.';
  for (const more of [[], [thing('Lock', "Players can't search libraries.")]]) {
    const t = playedWhole({ hands: [[readCard('Test Spell', 'Sorcery', '{0}', words)], []], battlefield: [more, []], libraries: [more.length === 0 ? deck() : [being('Ant'), ...deck()], deck()] });
    const events = t.cast(0, 'Test Spell');
    expect([shuffles(events, 0), t.asked.some((p) => p.body.k === 'resolveByHand')]).toEqual([1, false]);
  }
});

describe('put on top or on the bottom by their owner', () => {
  const words = 'For each green creature, its owner puts it on their choice of the top or bottom of their library.';
  it('all at once: each sees the others leave (CR 603.10a)', () => {
    const play = (...lists: string[][]) => {
      const t = playedWhole({ hands: [[spell(words)], []], libraries: [deck(2), deck(2)], battlefield: [[being('Watcher', 'Whenever another creature you control leaves the battlefield, you gain 1 life.'), being('Ox')], []] });
      t.cast(0, 'Test Spell', inTurn(...lists));
      return [t.life(0), libraryOf(t, 0)];
    };
    const wood = ['Spare Wood 0', 'Spare Wood 1'];
    expect([play(['Watcher'], ['Ox']), play(['Ox'], ['Watcher'])]).toEqual([[41, ['Watcher', ...wood, 'Ox']], [41, ['Ox', ...wood, 'Watcher']]]);
  });
  it.each([[false, ['Bear A', 'Chief', 'Bear B', 'Spare Wood 0']], [true, ['Bear A', 'Bear B', 'Spare Wood 0']]] as const)('a commander takes the place it was given once its owner has said that it goes there (CR 401.4, 903.9b): %s', (move, lies) => {
    const t = playedWhole({ hands: [[spell(words)], []], libraries: [deck(1), deck(1)], battlefield: [[being('Bear B'), being('Bear A'), asCommander(being('Chief'))], []] });
    t.cast(0, 'Test Spell', both(inTurn(['Bear A', 'Chief', 'Bear B']), (p) => (p.body.k === 'commanderToCommand' ? { k: 'commanderToCommand', move } : undefined)));
    expect(libraryOf(t, 0)).toEqual(lies);
  });
  it('the same on the bottom', () => {
    const t = playedWhole({ hands: [[spell(words)], []], libraries: [deck(1), deck(1)], battlefield: [[being('Bear B'), being('Bear A'), asCommander(being('Chief'))], []] });
    t.cast(0, 'Test Spell', both(inTurn([], ['Bear A', 'Chief', 'Bear B']), (p) => (p.body.k === 'commanderToCommand' ? { k: 'commanderToCommand', move: false } : undefined)));
    expect(libraryOf(t, 0)).toEqual(['Spare Wood 0', 'Bear A', 'Chief', 'Bear B']);
  });
});

it('of a merged permanent only the cards that fit are "creature cards put into a graveyard this way" (CR 731.3, 109.2)', () => {
  const t = playTable({ hands: [[readCard('Grove', 'Creature — Elemental', '{G}', 'Mutate {G}', '3/3'), spell('Destroy all creatures, then return all creature cards put into a graveyard this way to the battlefield under your control.')], []], libraries: [deck(), deck()],
    battlefield: [[thing('Glade', '{0}: Glade becomes a 2/2 Elemental creature. It\'s still a land.', 'Land', '')], []] });
  t.activate(0, 'Glade', 0);
  const host: ObjId = t.sc.id('Glade');
  t.cast(0, 'Grove', both((p) => (p.body.k === 'modes' ? { k: 'modes', modes: [Math.max(0, p.body.texts.findIndex((x) => /mutate cost/.test(x)))] } : undefined), (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: host }]] } : undefined), say(true)));
  expect(t.sc.state.objects[host]?.pile).toHaveLength(1);
  t.cast(0, 'Test Spell');
  expect([t.sc.find('Grove').zone, t.sc.find('Glade').zone]).toEqual(['battlefield', 'graveyard']);
});

describe("a card found in another player's library that has a price (CR 614.12, 701.24a)", () => {
  const ogre = being('Ogre', "If Ogre would enter, sacrifice a land instead. If you do, put Ogre onto the battlefield. If you don't, put it into its owner's graveyard.", '6/6');
  it.each([[true, 'battlefield'], [false, 'graveyard']] as const)('the library is shuffled when it has gone: with lands to give %s', (pays, zone) => {
    const t = playedWhole({ hands: [[spell("Search target opponent's library for a creature card and put that card onto the battlefield under your control. Then that player shuffles.")], []], battlefield: [pays ? [basic('Forest', 'Glen'), basic('Forest', 'Dell')] : [], []], libraries: [deck(), [ogre, ...deck()]] });
    const events = t.cast(0, 'Test Spell', both(aimAt([1]), (p, x) => (p.body.k !== 'chooseObjects' ? undefined : x.names(p.body.from).includes('Ogre') ? pick('Ogre')(p, x) : pick('Glen')(p, x))));
    expect([t.sc.find('Ogre').zone, countNamed(t, 'Glen'), countNamed(t, 'Dell'), shuffles(events, 1)]).toEqual([zone, 0, pays ? 1 : 0, 1]);
  });
});

it('tokens put in the place of others may be replaced in their turn (CR 616.1f)', () => {
  const t = playedWhole({ libraries: [deck(), deck()], hands: [[spell('Create a Treasure token.')], []], battlefield: [[
    thing('Den', 'If you would create one or more tokens, you may instead create that many 2/2 green Bear creature tokens.'),
    thing('Oven', 'If you would create one or more tokens, you may instead create that many Food tokens.'),
    thing('Drill', 'If one or more creature tokens would be created under your control, twice that many of those tokens are created instead.')], []] });
  t.cast(0, 'Test Spell', (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [1] }
    : p.body.k === 'replacement' ? { k: 'replacement', choice: Math.max(0, ['Den', 'Drill', 'Oven'].map((n) => (p.body.k === 'replacement' ? p.body.options.findIndex((o) => o.startsWith(n)) : -1)).find((i) => i >= 0) ?? 0) } : undefined));
  expect([countNamed(t, 'Food'), countNamed(t, 'Bear'), countNamed(t, 'Treasure')]).toEqual([2, 0, 0]);
});

describe('"you get an additional upkeep step after this step"', () => {
  const clock = thing('Clock', '{0}: You get an additional upkeep step after this step.', 'Artifact');
  it.each([[0, 1], [1, 0]] as const)('in the turn of seat %i: %i more (CR 500.10a)', (active, n) => {
    const t = playedWhole({ battlefield: [[clock], []], libraries: [deck(), deck()], turn: { active, step: 'upkeep', priority: 0 } });
    t.activate(0, 'Clock', 0);
    expect(t.sc.state.turn.extraUpkeeps ?? 0).toBe(n);
  });
  it('that of whoever has the turn goes on as before', () => {
    const t = playedWhole({ battlefield: [[thing('Clock', '{0}: There is an additional upkeep step after this step.', 'Artifact')], []], libraries: [deck(), deck()], turn: { active: 1, step: 'upkeep', priority: 0 } });
    t.activate(0, 'Clock', 0);
    expect(t.sc.state.turn.extraUpkeeps).toBe(1);
  });
});

describe('one more vote for a player (CR 701.38d)', () => {
  const words = 'Each player secretly votes for another player, then those votes are revealed. For each vote you received, draw a card.';
  const broker = being('Broker', 'While voting, you may vote an additional time. (The votes can be for different choices or for the same choice.)');
  const play = (more: string): [number, string[]] => {
    const t = playedWhole({ players: 3, hands: [[spell(words)], [], []], battlefield: [[], [broker], []], libraries: [deck(), deck(), deck()] });
    t.cast(0, 'Test Spell', (p) => (p.title !== 'voting' ? undefined : p.body.k === 'chooseType' ? { k: 'chooseType', type: more } : { k: 'choosePlayer', seat: p.seat === 0 ? 1 : 0 }));
    return [t.hand(0).length, t.asked.flatMap((p) => (p.body.k === 'chooseType' ? p.body.options : []))];
  };
  it('may be left, or given to one of them', () => {
    const offered = ['Seat 3', 'Seat 1', 'no more votes'];
    expect([play('no more votes'), play('Seat 1')].map(([n, o]) => [n, [...o].sort()])).toEqual([[2, [...offered].sort()], [3, [...offered].sort()]]);
  });
  it('the computer player answers it', () => {
    const t = playedWhole({ players: 3, hands: [[spell(words)], [], []], battlefield: [[], [broker], []], libraries: [deck(), deck(), deck()] });
    const said: unknown[] = [];
    t.cast(0, 'Test Spell', (p) => {
      if (p.body.k !== 'chooseType') return undefined;
      const move = decide(viewFor(t.sc.state, t.sc.lib, p.seat), newMemory(), { level: 'steady', own: () => undefined, dice: () => 0.99 });
      said.push(move?.t === 'answer' ? move.answer : null);
      return move?.t === 'answer' ? move.answer : undefined;
    });
    expect(said).toMatchObject([{ k: 'chooseType', type: expect.stringMatching(/^Seat [13]$/) }]);
  });
});

it('"if you do" after a card was returned face down (CR 608.2c, 708.3)', () => {
  const play = (yes: boolean) => {
    const t = playedWhole({ hands: [[spell('Exile target creature. You may return it to the battlefield face down under your control. If you do, draw a card.')], []], battlefield: [[], [being('Ox')]], libraries: [deck(), deck()] });
    t.cast(0, 'Test Spell', both(aimAt(['Ox']), say(yes)));
    return [t.sc.find('Ox').zone, t.sc.find('Ox').status.faceDown, t.hand(0).length];
  };
  expect([play(true), play(false)]).toEqual([['battlefield', true, 1], ['exile', false, 0]]);
});
