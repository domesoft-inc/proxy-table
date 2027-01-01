// Rules questions the Comprehensive Rules leave open to two readings, as the group decided them
// (issue 189), each played with invented cards.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { viewFor } from './view.js';
import { aimAt, both, countersOf, fight, playTable, readCard, say, type Chooser, type PlayTable } from './testing/play.js';
import { basic, commander, creature, placed, token, type CardSpec, type Placed } from './testing/scenario.js';

const ox = (name: string, p = 2, t = 2): CardSpec => creature('Test ' + name, '{1}', p, t);
const being = (name: string, pt: string, text: string): CardSpec => readCard('Test ' + name, 'Creature — Beast', '{1}', text, pt);
const thing = (name: string, type: string, text: string): CardSpec => readCard('Test ' + name, type, '{1}', text);
const spell = (name: string, text: string): CardSpec => readCard('Test ' + name, 'Instant', '{0}', text);
const lands = (n = 9): CardSpec[] => Array.from({ length: n }, () => basic('Plains'));
const lives = (t: PlayTable): number[] => t.sc.state.players.map((p) => p.life);

describe('decision 2: what is counted "for each target" counts each time a player or object was chosen (CR 115.9a)', () => {
  const twoAims = readCard('Test Fate', 'Instant', '{0}', '~ deals 1 damage to any target. Target player loses 2 life.');
  const pair = spell('Pair', 'Two target creatures each get +1/+1 until end of turn.');
  const reader = being('Reader', '2/2', 'Whenever you cast a spell with one or more targets, draw that many cards.');
  const drawn = (card: CardSpec, ...aims: Parameters<typeof aimAt>): number => {
    const t = playTable({ hands: [[card], []], libraries: [lands(), lands()], battlefield: [[reader, ox('Ox')], []] });
    t.cast(0, card.card.name, aimAt(...aims));
    return t.hand(0).length;
  };
  it('a player chosen for both of two targets is two, as two players are', () => {
    expect([drawn(twoAims, [1], [1]), drawn(twoAims, [0], [1]), drawn(pair, ['Test Ox', 'Test Reader'])]).toStrictEqual([2, 2, 2]);
  });
  it('an object chosen twice is two too, and the spell does both things to it', () => {
    const t = playTable({ hands: [[spell('Knot', 'Target creature gets +1/+1 until end of turn. Target creature gains flying until end of turn.')], []], libraries: [lands(), lands()], battlefield: [[reader, ox('Ox')], []] });
    t.cast(0, 'Test Knot', aimAt(['Test Ox'], ['Test Ox']));
    const d = chars(t.sc.state, t.sc.lib, t.sc.id('Test Ox'));
    expect([t.hand(0).length, d.power, d.keywords.includes('flying')]).toStrictEqual([2, 3, true]);
  });
  it('a cost "for each target beyond the first" counts it each time', () => {
    const strive = readCard('Test Strife', 'Instant', '{0}', 'Strive — Test Strife costs {1} more to cast for each target beyond the first.\nTest Strife deals 1 damage to any target. Target player loses 2 life.');
    const left = (...aims: Parameters<typeof aimAt>): number => {
      const t = playTable({ pools: ['CCC', ''], hands: [[strive], []] });
      t.put(0, 'Test Strife', aimAt(...aims));
      return t.sc.state.players[0]?.pool.length ?? 0;
    };
    expect([left([1], [1]), left([0], [1])]).toStrictEqual([2, 2]);
  });
});

describe('decision 4: "its controller" of an enchanted permanent that has gone is who last controlled it (CR 608.2h)', () => {
  const COUNT = 'Then draw a card for each tapped creature its controller controls.';
  const stasis = (first = 'remove enchanted creature from combat', then = COUNT): CardSpec => thing('Stasis', 'Enchantment — Aura', 'Flash\nEnchant creature\nWhen ~ enters, ' + first + '. ' + then);
  const tapped = (card: CardSpec | Placed): Placed => ('spec' in card ? { ...card, tapped: true } : placed(card, { tapped: true }));
  /** Seat 0 enchants "Test Cow" and seat 1 answers the ability with this instant; seat 1 has two more tapped creatures, seat 0 one. */
  const play = (aura: CardSpec, answer: string | null, cow: CardSpec | Placed = tapped(ox('Cow'))): PlayTable => {
    const t = playTable({ libraries: [lands(), lands()], hands: [[aura], answer === null ? [] : [spell('Reply', answer)]], battlefield: [[tapped(ox('Own'))], [cow, tapped(ox('Ant')), tapped(ox('Bee')), ox('Dog')]] });
    t.put(0, 'Test Stasis', aimAt(['Test Cow']));
    while (!t.sc.state.zones.battlefield.includes(t.sc.id('Test Stasis'))) t.d.pass(t.sc.state.turn.priority as number);
    if (answer !== null) {
      while (t.sc.state.turn.priority !== 1) t.d.pass(t.sc.state.turn.priority as number);
      t.d.act(1, { t: 'cast', obj: t.sc.id('Test Reply'), face: 'front' });
    }
    t.settle((p) => (p.body.k === 'commanderToCommand' ? { k: 'commanderToCommand', move: true } : p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Test Cow') }]] } : undefined));
    return t;
  };
  const cards = (t: PlayTable): number => t.hand(0).length;
  it('still there: its controller\'s, itself among them', () => {
    expect(cards(play(stasis(), null))).toBe(3);
  });
  const gone = ['Destroy target creature.', "Return target creature to its owner's hand.", "Shuffle target creature into its owner's library.", 'Exile target creature.'];
  it.each(gone)('gone before the ability resolved: %s', (answer) => {
    expect([ox('Cow'), token('Test Cow', 2, 2), commander('Test Cow', '{1}', 2, 2)].map((cow) => cards(play(stasis(), answer, tapped(cow))))).toStrictEqual([2, 2, 2]);
  });
  it('gone together with the Aura', () => {
    const legend = thing('Stasis', 'Legendary Enchantment — Aura', 'Flash\nEnchant creature\nWhen ~ enters, remove enchanted creature from combat. ' + COUNT);
    const t = play(legend, 'Destroy all legendary permanents.', tapped(commander('Test Cow', '{1}', 2, 2)));
    expect([t.sc.find('Test Stasis').zone, t.sc.find('Test Cow').zone, cards(t)]).toStrictEqual(['graveyard', 'command', 2]);
  });
  it('one its owner had lost to another player: that player\'s creatures', () => {
    // Seat 0 controls it, and owns nothing else that is tapped but "Own".
    const t = play(stasis(), 'Destroy target creature.', placed(ox('Cow'), { tapped: true, controller: 0 }));
    expect(cards(t)).toBe(1);
  });
  it('whatever was done to it first, and also when a player is asked to do something', () => {
    expect(cards(play(stasis('tap enchanted creature'), 'Destroy target creature.'))).toBe(2);
    expect(cards(play(stasis('put a stun counter on enchanted creature'), 'Destroy target creature.'))).toBe(2);
    expect(lives(play(stasis('tap enchanted creature', 'Its controller loses 3 life.'), 'Destroy target creature.'))).toStrictEqual([40, 37]);
  });
  it('only the Aura has gone: the creature is there, and its controller is who controls it now', () => {
    const t = playTable({ libraries: [lands(), lands()], hands: [[stasis()], [spell('Reply', 'Destroy target enchantment.')]], battlefield: [[], [tapped(ox('Cow')), tapped(ox('Ant'))]] });
    t.put(0, 'Test Stasis', aimAt(['Test Cow']));
    while (!t.sc.state.zones.battlefield.includes(t.sc.id('Test Stasis'))) t.d.pass(t.sc.state.turn.priority as number);
    while (t.sc.state.turn.priority !== 1) t.d.pass(t.sc.state.turn.priority as number);
    t.d.act(1, { t: 'cast', obj: t.sc.id('Test Reply'), face: 'front' });
    t.settle((p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Test Stasis') }]] } : undefined));
    expect([t.sc.find('Test Stasis').zone, cards(t)]).toStrictEqual(['graveyard', 2]);
  });
  it('of what the spell itself took away, too', () => {
    const t = playTable({ libraries: [lands(), lands()], hands: [[spell('Doom', 'Destroy target creature. You gain 1 life for each creature its controller controls.')], []], battlefield: [[ox('Own')], [token('Test Cow', 2, 2), ox('Ant'), ox('Bee')]] });
    t.cast(0, 'Test Doom', aimAt(['Test Cow']));
    expect(lives(t)).toStrictEqual([42, 40]);
  });
  it('a target that has gone tells nothing: the ability does nothing at all (CR 608.2b)', () => {
    const t = playTable({ libraries: [lands(), lands()], hands: [[spell('Doze', 'Tap target creature. Draw a card for each tapped creature its controller controls.')], [spell('Reply', 'Destroy target creature.')]], battlefield: [[], [tapped(ox('Cow')), tapped(ox('Ant'))]] });
    t.put(0, 'Test Doze', aimAt(['Test Cow']));
    t.d.pass(0);
    t.cast(1, 'Test Reply', aimAt(['Test Cow']));
    expect(cards(t)).toBe(0);
  });
});

describe('decision 3: "whenever ~ deals damage" triggers once for all it damages at the same time (CR 603.2c, 510.2)', () => {
  const GAIN = 'Whenever ~ deals damage, you gain that much life.';
  const table = (mine: CardSpec[], theirs: CardSpec[] = []): PlayTable => playTable({ libraries: [lands(), lands()], battlefield: [mine, theirs] });
  const triggers = (events: ReturnType<PlayTable['settle']>): number => events.filter((e) => e.e.k === 'trigger').length;

  it('one recipient: once, for what it was dealt', () => {
    const t = table([being('Wolf', '3/3', GAIN)]);
    expect([triggers(fight(t, [['Test Wolf', 1]])), lives(t)]).toStrictEqual([1, [43, 37]]);
  });
  it('two blockers: once, for the total', () => {
    const t = table([being('Wolf', '4/4', GAIN)], [ox('Ant', 1, 2), ox('Bee', 1, 2)]);
    expect([triggers(fight(t, [['Test Wolf', 1]], [['Test Ant', 'Test Wolf'], ['Test Bee', 'Test Wolf']])), lives(t)]).toStrictEqual([1, [44, 40]]);
  });
  it('a blocker and the player, with trample: once, for the total', () => {
    const t = table([being('Wolf', '5/5', 'Trample\n' + GAIN)], [ox('Ant', 1, 2)]);
    expect([triggers(fight(t, [['Test Wolf', 1]], [['Test Ant', 'Test Wolf']])), lives(t)]).toStrictEqual([1, [45, 37]]);
  });
  it('"it" is the one that dealt it, whatever it damaged', () => {
    const t = table([being('Wolf', '5/5', 'Trample\nWhenever ~ deals combat damage, put that many +1/+1 counters on it.')], [ox('Ant', 0, 2)]);
    fight(t, [['Test Wolf', 1]], [['Test Ant', 'Test Wolf']]);
    expect(countersOf(t, 'Test Wolf')).toBe(5);
    const blocked = table([being('Wolf', '2/5', 'Whenever ~ deals combat damage, put a +1/+1 counter on it.')], [ox('Ox', 0, 7)]);
    fight(blocked, [['Test Wolf', 1]], [['Test Ox', 'Test Wolf']]);
    expect([countersOf(blocked, 'Test Wolf'), countersOf(blocked, 'Test Ox')]).toStrictEqual([1, 0]);
  });
  it('"that creature", after ~, is each creature it damaged, and never ~', () => {
    const hit = being('Wolf', '6/6', 'Vigilance\nWhenever ~ deals combat damage, tap that creature.');
    const free = table([hit]);
    fight(free, [['Test Wolf', 1]]);
    expect(free.sc.find('Test Wolf').status.tapped).toBe(false);
    const wall = table([hit], [ox('Ant', 0, 3), ox('Bee', 0, 5), ox('Cow')]);
    fight(wall, [['Test Wolf', 1]], [['Test Ant', 'Test Wolf'], ['Test Bee', 'Test Wolf']]);
    expect(wall.sc.find('Test Ant').zone).toBe('graveyard');
    expect(['Test Wolf', 'Test Bee', 'Test Cow'].map((n) => wall.sc.find(n).status.tapped)).toStrictEqual([false, true, false]);
  });
  it('an Aura that watches the enchanted creature: once, and "its controller" is of that creature', () => {
    const link = thing('Link', 'Enchantment — Aura', 'Enchant creature\nWhenever enchanted creature deals damage, its controller loses that much life.');
    const t = playTable({ hands: [[link], []], libraries: [lands(), lands()], battlefield: [[ox('Wolf', 4, 4)], [ox('Ant', 1, 2), ox('Bee', 1, 2)]] });
    t.cast(0, 'Test Link', aimAt(['Test Wolf']));
    expect([triggers(fight(t, [['Test Wolf', 1]], [['Test Ant', 'Test Wolf'], ['Test Bee', 'Test Wolf']])), lives(t)]).toStrictEqual([1, [36, 40]]);
  });
  it('"a creature you control deals damage": once for each creature that deals it', () => {
    const t = table([thing('Font', 'Enchantment', 'Whenever a creature you control deals combat damage, you gain that much life.'), ox('Wolf', 4, 4), ox('Cat', 1, 1)], [ox('Ant', 1, 2), ox('Bee', 1, 2)]);
    expect([triggers(fight(t, [['Test Wolf', 1], ['Test Cat', 1]], [['Test Ant', 'Test Wolf'], ['Test Bee', 'Test Wolf']])), lives(t)]).toStrictEqual([2, [45, 39]]);
  });
  const each = (words: string): PlayTable => {
    const t = table([being('Imp', '1/9', GAIN + '\n{0}: ' + words)], [ox('Ant', 1, 9), ox('Bee', 1, 9)]);
    t.activate(0, 'Test Imp', 1);
    return t;
  };
  it('damage to each creature, also "and each player", is one event; two instructions are two', () => {
    const one = each('~ deals 1 damage to each creature.');
    expect([one.asked.length, lives(one)]).toStrictEqual([0, [43, 40]]);
    const split = table([being('Imp', '1/9', 'Whenever ~ deals damage, draw a card.\n{0}: ~ deals 1 damage to each creature and each player.\n{0}: ~ deals 1 damage to each creature. ~ deals 1 damage to each player.')], [ox('Ant', 1, 9)]);
    split.activate(0, 'Test Imp', 1);
    expect([split.hand(0).length, lives(split)]).toStrictEqual([1, [39, 39]]);
    split.activate(0, 'Test Imp', 2);
    expect(split.hand(0).length).toBe(3);
  });
  it('a spell that damages each creature, watched by an ability with that spell as the source', () => {
    const watch = thing('Forge', 'Enchantment', 'Whenever an instant or sorcery spell you control deals damage, you gain that much life.');
    const t = playTable({ hands: [[spell('Rain', '~ deals 1 damage to each creature.')], []], libraries: [lands(), lands()], battlefield: [[watch], [ox('Ant', 1, 9), ox('Bee', 1, 9), ox('Cow', 1, 9)]] });
    t.cast(0, 'Test Rain');
    expect(lives(t)).toStrictEqual([43, 40]);
  });
  it('a later ability that watches one creature this turn: once too', () => {
    const rope = being('Scout', '1/1', '{0}: Target creature gets +0/+0 until end of turn. Until end of turn, whenever that creature deals damage, draw a card.');
    const t = table([rope, ox('Wolf', 4, 4)], [ox('Ant', 1, 2), ox('Bee', 1, 2)]);
    t.activate(0, 'Test Scout', 0, aimAt(['Test Wolf']));
    fight(t, [['Test Wolf', 1]], [['Test Ant', 'Test Wolf'], ['Test Bee', 'Test Wolf']]);
    expect(t.hand(0).length).toBe(1);
  });
  it('forms that name what is damaged are as they were: once for each that fits', () => {
    const run = (words: string): number => {
      const t = table([being('Wolf', '5/5', 'Trample\nWhenever ~ deals ' + words + ', draw a card.')], [ox('Ant', 1, 2), ox('Bee', 1, 2)]);
      fight(t, [['Test Wolf', 1]], [['Test Ant', 'Test Wolf'], ['Test Bee', 'Test Wolf']]);
      expect(lives(t)[1]).toBe(39);
      return t.hand(0).length;
    };
    expect(['combat damage to a player', 'damage to a creature', 'damage to an opponent', 'combat damage to a creature'].map(run)).toStrictEqual([1, 2, 1, 2]);
  });
  it('first strike and regular damage are two events (CR 510.4)', () => {
    const t = table([being('Wolf', '2/2', 'Double strike\n' + GAIN)]);
    expect([triggers(fight(t, [['Test Wolf', 1]])), lives(t)]).toStrictEqual([2, [44, 36]]);
  });
});

describe('decision 5: "that token" where several were created is the one its player chooses (CR 608.2d, 614.1a)', () => {
  const banner = thing('Banner', 'Enchantment', 'If one or more tokens would be created under your control, twice that many of those tokens are created instead.');
  const strap = thing('Strap', 'Artifact — Equipment', 'Equipped creature gets +1/+1.\nEquip {1}');
  const web = thing('Web', 'Enchantment — Aura', 'Enchant creature\nEnchanted creature has reach.');
  const root = thing('Root', 'Enchantment — Aura', 'Enchant land\nEnchanted land has hexproof.');
  const RETURN = 'Create a 2/1 white Inkling creature token with flying. When you do, return up to one target Aura or Equipment card from your graveyard to the battlefield attached to that token.';
  const last: Chooser = (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(-1) } : undefined);
  const tokens = (t: PlayTable, name = 'Inkling'): string[] => t.sc.state.zones.battlefield.filter((id) => t.names([id])[0] === name);
  const asks = (t: PlayTable): string[] => t.asked.flatMap((p) => (p.body.k === 'chooseObjects' ? [p.seat + ': ' + p.body.text] : []));
  const cast = (text: string, choose: Chooser, o: { with?: (CardSpec | Placed)[]; grave?: CardSpec[]; foes?: CardSpec[] } = {}): PlayTable => {
    const t = playTable({ hands: [[spell('Call', text)], []], libraries: [lands(), lands()], battlefield: [o.with ?? [banner], o.foes ?? []], graveyards: [o.grave ?? [], []] });
    t.cast(0, 'Test Call', choose);
    return t;
  };
  const hostAt = (t: PlayTable, name: string, token = 'Inkling'): number => { const on = t.sc.find(name).attachedTo; return on && 'obj' in on ? tokens(t, token).indexOf(on.obj) : -1; };

  it('the card returned goes on the token its player picks, and the question says what goes there', () => {
    for (const card of [strap, web]) {
      const t = cast(RETURN, both(aimAt([card.card.name]), last), { grave: [card] });
      expect([tokens(t).length, hostAt(t, card.card.name), asks(t)]).toStrictEqual([2, 1, ['0: Several tokens were created. Choose which one ' + card.card.name + ' is attached to.']]);
    }
  });
  it('asks nothing with one token, with nothing returned, or for an Aura that can go on neither', () => {
    const one = cast(RETURN, aimAt(['Test Strap']), { with: [], grave: [strap] });
    expect([hostAt(one, 'Test Strap'), asks(one)]).toStrictEqual([0, []]);
    expect(asks(cast(RETURN, aimAt([]), { grave: [strap] }))).toStrictEqual([]);
    const none = cast(RETURN, aimAt(['Test Root']), { grave: [root] });
    expect([none.sc.find('Test Root').zone, asks(none)]).toStrictEqual(['graveyard', []]);
  });
  it('"return target Equipment card, then attach it to that token": with one token and with two', () => {
    const text = 'Create a 1/1 black Inkling creature token. When you do, return target Equipment card from your graveyard to the battlefield, then attach it to that token.';
    const one = cast(text, aimAt(['Test Strap']), { with: [], grave: [strap] });
    expect([hostAt(one, 'Test Strap'), asks(one)]).toStrictEqual([0, []]);
    const two = cast(text, both(aimAt(['Test Strap']), last), { grave: [strap] });
    expect([hostAt(two, 'Test Strap'), asks(two)]).toStrictEqual([1, ['0: Several tokens were created. Choose which one Test Strap is attached to.']]);
  });
  it('an Equipment that enters with a token attaches to the one picked, by its words and by keyword', () => {
    for (const [words, token] of [['When ~ enters, create a 1/1 white Soldier creature token, then attach ~ to it.', 'Soldier'], ['Job select', 'Hero']] as const) {
      const kit = readCard('Test Kit', 'Artifact — Equipment', '{0}', words + '\nEquip {2}');
      const t = playTable({ hands: [[kit], []], libraries: [lands(), lands()], battlefield: [[banner], []] });
      t.cast(0, 'Test Kit', last);
      expect([hostAt(t, 'Test Kit', token), asks(t)]).toStrictEqual([1, ['0: Several tokens were created. Choose which one Test Kit is attached to.']]);
    }
  });
  it('a Role attached to the token, and a token that fights', () => {
    const role = cast('Create a 1/1 white Inkling creature token. Create a Monster Role token attached to it.', last);
    expect(asks(role)).toStrictEqual(['0: Several tokens were created. Choose which one the Monster Role token is attached to.']);
    const t = cast('Create a 3/3 green Inkling creature token. It fights target creature you do not control.', both(aimAt(['Test Ox']), last), { foes: [ox('Ox', 1, 9)] });
    expect([tokens(t).map((id) => t.sc.state.objects[id]?.damage), asks(t)]).toStrictEqual([[0, 1], ['0: Several tokens were created. Choose which one fights.']]);
  });
  it('the token that deals damage: one of them, once', () => {
    const text = (n: string): string => 'Create a 4/4 red Inkling creature token. When you do, it deals damage equal to its power to ' + n + '.';
    const t = cast(text('any target'), both(aimAt([1]), last));
    expect([lives(t), asks(t)]).toStrictEqual([[40, 36], ['0: Several tokens were created. Choose which one deals the damage.']]);
    const none = cast(text('up to one target creature'), aimAt([]));
    expect([tokens(none).length, asks(none)]).toStrictEqual([2, []]);
  });
  it('what can be done to every one of them still is, unasked', () => {
    const t = cast('Create a 1/1 white Inkling creature token. That token gains haste until end of turn. Put a +1/+1 counter on it.', last);
    expect([tokens(t).map((id) => { const d = chars(t.sc.state, t.sc.lib, id); return [d.power, d.keywords.includes('haste')]; }), asks(t)]).toStrictEqual([[[2, true], [2, true]], []]);
  });
});

describe('decision 7: a card revealed for the battlefield that cannot enter goes where the rest go (CR 303.4g, 614.17a)', () => {
  const halo = thing('Halo', 'Enchantment — Aura', 'Enchant creature\nEnchanted creature gets +2/+2.');
  const UNTIL = 'Reveal cards from the top of your library until you reveal an enchantment card. Put that card onto the battlefield and the rest ';
  // From the top: two cards, the Aura, two cards that are never revealed.
  const deck = (): CardSpec[] => [basic('Plains', 'Deep One'), basic('Plains', 'Deep Two'), halo, basic('Island', 'Shown Two'), basic('Island', 'Shown One')].reverse();
  const cast = (text: string, mine: CardSpec[] = [], foes: CardSpec[] = [], choose: Chooser = (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, p.body.max) } : undefined)): PlayTable => {
    const t = playTable({ hands: [[spell('Call', text)], []], libraries: [deck(), lands()], battlefield: [mine, foes] });
    t.cast(0, 'Test Call', both(say(true), choose));
    return t;
  };
  const library = (t: PlayTable): string[] => t.names([...(t.sc.state.zones.library[0] ?? [])]).reverse();
  const undermost = (t: PlayTable, n: number): string[] => library(t).slice(-n).sort();
  const three = ['Shown One', 'Shown Two', 'Test Halo'];

  it('"the rest on the bottom": the Aura is one of them, in a random order or in the one its player says', () => {
    for (const order of ['on the bottom of your library in a random order.', 'on the bottom of your library in any order.']) {
      const t = cast(UNTIL + order);
      expect([library(t).slice(0, 2).sort(), undermost(t, 3)]).toStrictEqual([['Deep One', 'Deep Two'], three]);
    }
    const t = cast(UNTIL + 'on the bottom of your library in any order.');
    const asked = t.asked.find((p) => p.body.k === 'chooseObjects' && p.body.max === 3);
    expect(asked).toBeDefined();
  });
  it('"the rest into your graveyard" and into the hand', () => {
    expect(cast(UNTIL + 'into your graveyard.').sc.find('Test Halo').zone).toBe('graveyard');
    expect(cast('Look at the top three cards of your library. You may put any number of permanent cards from among them onto the battlefield. Put the rest into your hand.', [], [], (p, t) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.filter((id) => t.names([id])[0] === 'Test Halo') } : undefined)).sc.find('Test Halo').zone).toBe('hand');
  });
  it('"you may put that card onto the battlefield", and taken from the top cards', () => {
    const until = cast('Reveal cards from the top of your library until you reveal an enchantment card. You may put that card onto the battlefield. Then put the rest on the bottom of your library in a random order.');
    const top = cast('Look at the top three cards of your library. You may put an enchantment card from among them onto the battlefield. Put the rest on the bottom of your library in a random order.');
    expect([undermost(until, 3), undermost(top, 3)]).toStrictEqual([three, three]);
  });
  it('with a creature to enchant it enters, and only the others go under', () => {
    const t = cast(UNTIL + 'on the bottom of your library in a random order.', [ox('Ox')]);
    expect([t.sc.find('Test Halo').zone, undermost(t, 2)]).toStrictEqual(['battlefield', ['Shown One', 'Shown Two']]);
  });
  it('a card that a rule keeps from entering goes with the rest too', () => {
    const lock = thing('Lock', 'Enchantment', "Enchantments your opponents control can't enter the battlefield from their libraries.");
    const t = cast(UNTIL + 'on the bottom of your library in a random order.', [ox('Ox')], [lock]);
    expect(undermost(t, 3)).toStrictEqual(three);
  });
  it('where the words give the rest no place, it stays where it was', () => {
    const t = cast('Reveal the top card of your library. If it is an enchantment card, put it onto the battlefield.', [], []);
    expect(library(t).length).toBe(5);
    const u = playTable({ hands: [[spell('Call', 'Reveal the top card of your library. If it is an enchantment card, put it onto the battlefield. Otherwise, put it on the bottom of your library.')], []], libraries: [[halo, ...lands(3)], lands()], battlefield: [[], []] });
    u.cast(0, 'Test Call');
    expect(library(u)[0]).toBe('Test Halo');
  });
});

// Decision 8 is pinned by lookBackAndPluralsPlay.test.ts and overloadPilesAndMorePlay.test.ts.
describe('what the other decisions keep as it was', () => {
  it('decision 1: an opponent who already controls the permanent does not gain control of it, so nothing follows "when they do" (CR 603.12)', () => {
    const agent = being('Agent', '1/1', '{0}: Target opponent gains control of ~. When they do, you draw two cards.');
    const drawn = (already: boolean): number => {
      const t = playTable({ libraries: [lands(), lands()], hands: [[], [spell('Grab', 'Gain control of target creature.')]], battlefield: [[agent], []] });
      t.d.act(0, { t: 'activate', obj: t.sc.id('Test Agent'), ability: 0 });
      while (t.sc.state.pending) { const p = t.sc.state.pending.prompts[0]!; t.d.act(p.seat, { t: 'answer', prompt: p.id, answer: (aimAt([1])(p, t) ?? p.default)! }); }
      if (already) {
        if (t.sc.state.turn.priority === 0) t.d.pass(0);
        t.cast(1, 'Test Grab', aimAt(['Test Agent']));
      } else t.settle();
      expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Agent')).controller).toBe(1);
      return t.hand(0).length;
    };
    expect([drawn(false), drawn(true)]).toStrictEqual([2, 0]);
  });
  it('decision 6: "draw a card for each ..., then discard a card" with none to count still discards (CR 608.2c)', () => {
    const text = 'Draw a card for each artifact you control, then discard a card.';
    const left = (mine: CardSpec[]): number[] => {
      const t = playTable({ hands: [[spell('Call', text), ox('Ox'), ox('Cat')], []], libraries: [lands(), lands()], battlefield: [mine, []] });
      t.cast(0, 'Test Call');
      return [t.hand(0).length, t.sc.state.zones.graveyard[0]?.length ?? 0];
    };
    expect([left([]), left([thing('Rock', 'Artifact', '')])]).toStrictEqual([[1, 2], [2, 2]]);
  });
  it('decision 9: a spell is public from the moment its casting starts, before it is paid for (CR 601.2a)', () => {
    const t = playTable({ hands: [[spell('Bolt', '~ deals 2 damage to any target.')], []], libraries: [lands(), lands()] });
    const knows = (seat: number | null): boolean => JSON.stringify(viewFor(t.sc.state, t.sc.lib, seat)).includes('Test Bolt');
    expect([knows(0), knows(1), knows(null)]).toStrictEqual([true, false, false]);
    t.d.act(0, { t: 'cast', obj: t.sc.id('Test Bolt'), face: 'front' });
    expect(t.sc.state.pending?.prompts[0]?.body.k).toBe('targets');
    expect([knows(0), knows(1), knows(null)]).toStrictEqual([true, true, true]);
  });
});
