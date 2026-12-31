// Cards taken off a library and what is said about them over several sentences (grammar/aside.ts,
// effects/aside.ts), and choices under a limit on the total (grammar/together.ts), each on an
// invented card written as text and played through engine.apply (CR 202.3, 601.2c, 608.2c-d, 608.2g).
import { describe, expect, it } from 'vitest';
import { apartProblem } from './targetChoice.js';
import type { Seat } from './state.js';
import { aimAt, both, countersOf, fight, pick, playTable, readCard, readings, say, written, type Chooser, type PlayTable } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { artifact, basic, creature, sorcery } from './testing/scenario.js';

const library = (t: PlayTable, seat: Seat): string[] => t.names([...(t.sc.state.zones.library[seat] ?? [])].reverse());
const zone = (t: PlayTable, name: 'graveyard' | 'hand', seat: Seat): string[] => t.names(t.sc.state.zones[name][seat] ?? []);
const field = (t: PlayTable, seat: Seat): string[] => t.names(t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]?.controller === seat));
const exiled = (t: PlayTable): string[] => t.names(t.sc.state.zones.exile);
const bear = (name: string, cost = '{1}{G}'): CardSpec => creature(name, cost, 2, 2);
const land = (name = 'Forest'): CardSpec => basic(name as never);
const unread = (text: string, type = 'Sorcery'): void => { expect(readings(written('Test Odd', type, '{1}', text)).every((c) => c === 'understood')).toBe(false); };
/** Who starts with what on the battlefield. */
const seats = (...cards: [CardSpec, Seat][]): CardSpec[][] => [0, 1, 2].slice(0, Math.max(...cards.map(([, s]) => s)) + 1).map((seat) => cards.filter(([, s]) => s === seat).map(([c]) => c));

describe('"exile cards from the top of your library until you exile ..."', () => {
  const storm = (): CardSpec => readCard('Test Squall', 'Sorcery', '{2}{R}', "Exile cards from the top of your library until you exile a nonland card. You may cast it without paying its mana cost if that spell's mana value is 3 or less. If you don't, put that card into your hand.");

  it('the card found is cast, the others stay in exile', () => {
    const t = playTable({ hands: [[storm()], []], libraries: [[land(), bear('Test Ant'), bear('Test Bee')], []] });
    t.cast(0, 'Test Squall', say(true));
    expect(field(t, 0)).toStrictEqual(['Test Ant']);
    expect(exiled(t)).toStrictEqual(['Forest']);
    expect(library(t, 0)).toStrictEqual(['Test Bee']);
  });

  it('declined, or worth too much to be cast, it goes to the hand', () => {
    const no = playTable({ hands: [[storm()], []], libraries: [[land(), bear('Test Ant')], []] });
    no.cast(0, 'Test Squall', say(false));
    expect(zone(no, 'hand', 0)).toStrictEqual(['Test Ant']);
    const dear = playTable({ hands: [[storm()], []], libraries: [[land(), bear('Test Whale', '{3}{G}')], []] });
    dear.cast(0, 'Test Squall', say(true));
    expect(dear.asked.some((p) => p.body.k === 'yesNo')).toBe(false);
    expect(zone(dear, 'hand', 0)).toStrictEqual(['Test Whale']);
    expect(exiled(dear)).toStrictEqual(['Forest']);
  });

  it("another player's library: you cast their card, the rest goes under their library", () => {
    const thief = readCard('Test Footpad', 'Creature — Human', '{U}', 'Whenever Test Footpad deals combat damage to a player, that player exiles cards from the top of their library until they exile an instant or sorcery card. You may cast that card without paying its mana cost. Then that player puts the exiled cards that weren\'t cast this way on the bottom of their library in a random order.', '1/1');
    const gift = readCard('Test Boon', 'Sorcery', '{4}{G}', 'You gain 5 life.');
    const t = playTable({ battlefield: seats([thief, 0]), libraries: [[], [bear('Test Ant'), gift, bear('Test Bee')]] });
    fight(t, [['Test Footpad', 1]], [], say(true));
    expect([t.life(0), t.life(1)]).toStrictEqual([45, 39]);
    expect(library(t, 1)).toStrictEqual(['Test Bee', 'Test Ant']);
    expect(zone(t, 'graveyard', 1)).toStrictEqual(['Test Boon']);
    expect(exiled(t)).toStrictEqual([]);
  });

  it('"if you cast a creature spell this way, it gains haste and ...": the permanent has it', () => {
    const sketch = readCard('Test Sketch', 'Sorcery', '{2}{R}', 'Target opponent exiles cards from the top of their library until they exile an instant, sorcery, or creature card. You may cast that card without paying its mana cost. If you cast a creature spell this way, it gains haste and "At the beginning of the end step, sacrifice this creature."');
    const t = playTable({ players: 3, hands: [[sketch], [], []], libraries: [[], [], [land(), bear('Test Ant')]] });
    t.cast(0, 'Test Sketch', both(aimAt([2]), say(true)));
    expect(field(t, 0)).toStrictEqual(['Test Ant']);
    expect(exiled(t)).toStrictEqual(['Forest']);
    fight(t, [['Test Ant', 1]]);
    expect(t.life(1)).toBe(38);
  });

  it('"put two time counters on that card ... it gains suspend"', () => {
    const later = readCard('Test Postpone', 'Sorcery', '{2}{R}', "Exile cards from the top of your library until you exile a nonland card. Put two time counters on that card. If it doesn't have suspend, it gains suspend.");
    const t = playTable({ hands: [[later], []], libraries: [[land(), bear('Test Ant')], []] });
    t.cast(0, 'Test Postpone');
    expect(exiled(t)).toStrictEqual(['Forest', 'Test Ant']);
    expect(countersOf(t, 'Test Ant', 'time')).toBe(2);
    expect(countersOf(t, 'Forest', 'time')).toBe(0);
  });

  it('near misses stay by hand', () => {
    unread('Exile cards from the top of your library until you exile a nonland card. You may cast it for three purple mana.');
    unread('Look at the top three cards of your library. You may cast a spell from among them without paying its mana cost.');
    unread("Put two time counters on that card. If it doesn't have suspend, it gains suspend.");
  });
});

describe('"from among them ... put the rest ..."', () => {
  it('looked at: one instant or sorcery is cast, the rest goes to the bottom', () => {
    const boon = readCard('Test Boon', 'Sorcery', '{4}{G}', 'You gain 5 life.');
    const sage = readCard('Test Sage', 'Creature — Dragon', '{2}{R}', "Whenever Test Sage attacks, look at the top three cards of your library. You may cast an instant or sorcery spell with mana value less than or equal to Test Sage's power from among them without paying its mana cost. Put the rest on the bottom of your library in a random order.", '5/5');
    const t = playTable({ battlefield: seats([sage, 0]), libraries: [[bear('Test Ant'), boon, sorcery('Test Huge', '{6}'), bear('Test Bee')], []] });
    fight(t, [['Test Sage', 1]], [], (p, x) => (p.body.k === 'chooseObjects' && p.body.max === 1 ? pick('Test Boon')(p, x) : undefined));
    const offer = t.asked.find((p) => p.body.k === 'chooseObjects' && p.body.max === 1);
    expect(offer).toMatchObject({ private: true });
    expect(offer?.body.k === 'chooseObjects' ? offer.body.from : []).toHaveLength(1);
    expect(t.life(0)).toBe(45);
    expect(library(t, 0)[0]).toBe('Test Bee');
    expect([...library(t, 0)].sort()).toStrictEqual(['Test Ant', 'Test Bee', 'Test Huge']);
  });

  it('exiled: any number are cast, the rest goes to the hand', () => {
    const plan = readCard('Test Plan', 'Sorcery', '{2}{R}', 'Exile the top four cards of your library. You may cast any number of spells from among them without paying their mana costs. Put the rest into your hand.');
    const t = playTable({ hands: [[plan], []], libraries: [[bear('Test Ant'), land(), bear('Test Bee'), bear('Test Cat')], []] });
    const order = ['Test Ant', 'Test Cat'];
    t.cast(0, 'Test Plan', (p, x) => (p.body.k === 'chooseObjects' || p.body.k === 'yesNo' ? (order.length > 0 ? pick(order.shift() as string)(p, x) : p.body.k === 'yesNo' ? { k: 'yesNo', yes: false } : { k: 'chooseObjects', objs: [] }) : undefined));
    expect(field(t, 0).sort()).toStrictEqual(['Test Ant', 'Test Cat']);
    expect(zone(t, 'hand', 0).sort()).toStrictEqual(['Forest', 'Test Bee']);
  });

  it('two choices from the same cards, one with a counter, the rest to the graveyard', () => {
    const cry = readCard('Test Cry', 'Sorcery', '{2}{G}', 'Reveal the top four cards of your library. You may put a permanent card from among them onto the battlefield with an indestructible counter on it. You may put a permanent card from among them into your hand. Put the rest into your graveyard.');
    const t = playTable({ hands: [[cry], []], libraries: [[bear('Test Ant'), sorcery('Test Rite', '{R}'), bear('Test Bee'), land()], []] });
    const want = ['Test Bee', 'Test Ant'];
    t.cast(0, 'Test Cry', (p, x) => (p.body.k === 'chooseObjects' && p.body.max === 1 ? pick(want.shift() as string)(p, x) : undefined));
    expect(field(t, 0)).toStrictEqual(['Test Bee']);
    expect(countersOf(t, 'Test Bee', 'indestructible')).toBe(1);
    expect(zone(t, 'hand', 0)).toStrictEqual(['Test Ant']);
    expect(zone(t, 'graveyard', 0).sort()).toStrictEqual(['Forest', 'Test Cry', 'Test Rite']);
  });

  it('"with total mana value 4 or less": the sum is the limit, asked for and checked', () => {
    const dawn = readCard('Test Dawn', 'Sorcery', '{2}{W}', 'Look at the top four cards of your library. Put any number of nonland permanent cards with total mana value 4 or less from among them onto the battlefield. Put the rest on the bottom of your library in a random order.');
    const start = (): PlayTable => playTable({ hands: [[dawn], []], libraries: [[bear('Test Ant'), bear('Test Bee'), bear('Test Whale', '{4}{G}'), artifact('Test Cog', '{1}')], []] });
    const t = start();
    t.cast(0, 'Test Dawn', pick('Test Ant', 'Test Bee'));
    expect(field(t, 0).sort()).toStrictEqual(['Test Ant', 'Test Bee']);
    const offer = t.asked.find((p) => p.body.k === 'chooseObjects');
    expect(offer?.body).toMatchObject({ min: 0, max: 3, atMost: { stat: 'manaValue', n: 4 } });
    expect(() => start().cast(0, 'Test Dawn', pick('Test Ant', 'Test Bee', 'Test Cog'))).toThrow(/total mana value 5/);
  });

  it('one card: cast it, or play it as a land, or draw it when it is still there', () => {
    const scan = readCard('Test Scan', 'Sorcery', '{G}', "Reveal the top card of your library. You may cast that card without paying its mana cost if that spell's mana value is equal to or less than the number of differently named lands you control. If it's a land card, you may put it onto the battlefield tapped. If that card is still on top of your library, draw a card.");
    const lands: [CardSpec, Seat][] = [[land('Plains'), 0], [land('Island'), 0], [land('Island'), 0]];
    const yes: Chooser = (p) => (p.body.k === 'chooseObjects' && p.body.max === 1 ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined);
    const cast = playTable({ hands: [[scan], []], battlefield: seats(...lands), libraries: [[bear('Test Ant'), bear('Test Bee')], []] });
    cast.cast(0, 'Test Scan', yes);
    expect(field(cast, 0)).toContain('Test Ant');
    expect(cast.hand(0)).toHaveLength(0);
    const played = playTable({ hands: [[scan], []], battlefield: seats(...lands), libraries: [[land(), bear('Test Bee')], []] });
    played.cast(0, 'Test Scan', yes);
    expect(played.sc.find('Forest')).toMatchObject({ zone: 'battlefield', status: { tapped: true } });
    expect(played.hand(0)).toHaveLength(0);
    const dear = playTable({ hands: [[scan], []], battlefield: seats(...lands), libraries: [[bear('Test Whale', '{2}{G}'), bear('Test Bee')], []] });
    dear.cast(0, 'Test Scan', yes);
    expect(zone(dear, 'hand', 0)).toStrictEqual(['Test Whale']);
  });

  it('"each opponent reveals cards ... then puts those cards into their graveyard"', () => {
    const drain = readCard('Test Drain', 'Sorcery', '{B}', 'Each opponent reveals cards from the top of their library until they reveal a land card, then puts those cards into their graveyard.');
    const t = playTable({ players: 3, hands: [[drain], [], []], libraries: [[bear('Test Mine')], [bear('Test Ant'), land(), bear('Test Bee')], [land(), bear('Test Cat')]] });
    t.cast(0, 'Test Drain');
    expect([zone(t, 'graveyard', 1).sort(), zone(t, 'graveyard', 2)]).toStrictEqual([['Forest', 'Test Ant'], ['Forest']]);
    expect(library(t, 0)).toStrictEqual(['Test Mine']);
  });

  it('"when you reveal a creature card this way": a reflexive trigger that knows the card (CR 603.12)', () => {
    const call = readCard('Test Call', 'Sorcery', '{G}', 'Reveal cards from the top of your library until you reveal a creature card. Put that card into your hand and the rest on the bottom of your library in a random order. When you reveal a creature card this way, put X +1/+1 counters on target creature you control, where X is the mana value of that card.');
    const t = playTable({ hands: [[call], []], battlefield: seats([bear('Test Ant'), 0]), libraries: [[land(), bear('Test Whale', '{4}{G}')], []] });
    t.cast(0, 'Test Call', aimAt(['Test Ant']));
    expect(countersOf(t, 'Test Ant')).toBe(5);
    const nothing = playTable({ hands: [[call], []], battlefield: seats([bear('Test Ant'), 0]), libraries: [[land()], []] });
    nothing.cast(0, 'Test Call', aimAt(['Test Ant']));
    expect(countersOf(nothing, 'Test Ant')).toBe(0);
  });

  it('"X can\'t be greater than the number of players in the game" bounds the announced X', () => {
    const open = readCard('Test Path', 'Sorcery', '{X}{G}', "X can't be greater than the number of players in the game.\nReveal cards from the top of your library until you reveal X land cards. Put those land cards onto the battlefield tapped and the rest on the bottom of your library in a random order.");
    const t = playTable({ players: 3, hands: [[open], [], []], libraries: [[land(), bear('Test Ant'), land(), land(), land()], [], []] });
    t.cast(0, 'Test Path', (p) => (p.body.k === 'x' ? { k: 'x', x: 3 } : undefined));
    expect(t.asked.find((p) => p.body.k === 'x')?.body).toMatchObject({ max: 3 });
    expect(field(t, 0)).toStrictEqual(['Forest', 'Forest', 'Forest']);
    expect(library(t, 0)).toStrictEqual(['Forest', 'Test Ant']);
  });
});

describe('an Aura put onto the battlefield by an effect (CR 303.4f-g)', () => {
  const song = (): CardSpec => readCard('Test Song', 'Sorcery', '{W}', "Reveal cards from the top of your library until you reveal an Aura card. You may put that card onto the battlefield. If you don't, put it into your hand. Put the rest on the bottom of your library in a random order.");
  const ribbon = (): CardSpec => readCard('Test Ribbon', 'Enchantment — Aura', '{W}', 'Enchant creature\nEnchanted creature gets +2/+2.');

  it('its controller chooses what it enchants', () => {
    const t = playTable({ hands: [[song()], []], battlefield: seats([bear('Test Ant'), 0], [bear('Test Bee'), 1]), libraries: [[land(), ribbon()], []] });
    t.cast(0, 'Test Song', both(say(true), (p, x) => (p.body.k === 'chooseObjects' && p.body.max === 1 ? pick('Test Bee')(p, x) : undefined)));
    expect(t.sc.find('Test Ribbon')).toMatchObject({ zone: 'battlefield', attachedTo: { obj: t.sc.id('Test Bee') } });
    expect(library(t, 0)).toStrictEqual(['Forest']);
  });

  it('declined it goes to the hand; with nothing to enchant it is not put there', () => {
    const no = playTable({ hands: [[song()], []], battlefield: seats([bear('Test Ant'), 0]), libraries: [[land(), ribbon()], []] });
    no.cast(0, 'Test Song', say(false));
    expect(zone(no, 'hand', 0)).toStrictEqual(['Test Ribbon']);
    const bare = playTable({ hands: [[song()], []], libraries: [[land(), ribbon()], []] });
    bare.cast(0, 'Test Song', say(true));
    expect(field(bare, 0)).toStrictEqual([]);
    expect(zone(bare, 'graveyard', 0)).toStrictEqual(['Test Song']);
  });

  it('"if an Equipment is put onto the battlefield this way, you may attach it to a creature you control"', () => {
    const smith = readCard('Test Smith', 'Sorcery', '{W}', 'Look at the top three cards of your library. You may put an Aura or Equipment card from among them onto the battlefield. If an Equipment is put onto the battlefield this way, you may attach it to a creature you control. Put the rest of those cards on the bottom of your library in a random order.');
    const blade = readCard('Test Blade', 'Artifact — Equipment', '{1}', 'Equipped creature gets +1/+1.\nEquip {2}');
    const t = playTable({ hands: [[smith], []], battlefield: seats([bear('Test Ant'), 0], [bear('Test Bee'), 0]), libraries: [[land(), blade, land()], []] });
    let n = 0;
    t.cast(0, 'Test Smith', both(say(true), (p, x) => (p.body.k === 'chooseObjects' ? pick(n++ === 0 ? 'Test Blade' : 'Test Bee')(p, x) : undefined)));
    expect(t.sc.find('Test Blade')).toMatchObject({ attachedTo: { obj: t.sc.id('Test Bee') } });
    expect(library(t, 0)).toHaveLength(2);
  });
});

describe('targets under a limit together (CR 601.2c)', () => {
  it('"any number of target creature cards with total power 10 or less"', () => {
    const back = readCard('Test Reunion', 'Sorcery', '{B}', 'Return any number of target creature cards with total power 5 or less from your graveyard to the battlefield.');
    const start = (): PlayTable => playTable({ hands: [[back], []], graveyards: [[creature('Test Ox', '{3}', 4, 4), bear('Test Ant'), bear('Test Bee')], []] });
    const t = start();
    t.cast(0, 'Test Reunion', aimAt(['Test Ant', 'Test Bee']));
    expect(field(t, 0).sort()).toStrictEqual(['Test Ant', 'Test Bee']);
    expect(() => start().cast(0, 'Test Reunion', aimAt(['Test Ox', 'Test Ant']))).toThrow(/total power 6/);
  });

  it('"with equal toughness" and "controlled by different players"', () => {
    const vat = readCard('Test Volley', 'Instant', '{B}', 'Split second\nChoose any number of target creatures with equal toughness. Destroy the chosen creatures.');
    const start = (card: CardSpec): PlayTable => playTable({ players: 3, hands: [[card], [], []], battlefield: seats([bear('Test Ant'), 0], [bear('Test Bee'), 1], [bear('Test Cat'), 1], [creature('Test Ox', '{3}', 2, 4), 2]) });
    const t = start(vat);
    t.cast(0, 'Test Volley', aimAt(['Test Bee', 'Test Cat']));
    expect([field(t, 0), field(t, 1), field(t, 2)]).toStrictEqual([['Test Ant'], [], ['Test Ox']]);
    expect(() => start(vat).cast(0, 'Test Volley', aimAt(['Test Bee', 'Test Ox']))).toThrow(/equal toughness/);
    const waste = readCard('Test Waste', 'Sorcery', '{B}', 'Exile up to two target creatures controlled by different players.');
    const u = start(waste);
    u.cast(0, 'Test Waste', aimAt(['Test Bee', 'Test Ox']));
    expect(exiled(u).sort()).toStrictEqual(['Test Bee', 'Test Ox']);
    expect(() => start(waste).cast(0, 'Test Waste', aimAt(['Test Bee', 'Test Cat']))).toThrow();
  });

  it('the check itself: no limit, no objection', () => {
    const req = { what: 'object' as const, min: 0, max: 9, text: 'x' };
    const two = [[{ obj: 'a' }, { obj: 'b' }]];
    expect(apartProblem([req], two)).toBeNull();
    expect(apartProblem([{ ...req, atMost: { stat: 'power', n: 3, values: { a: 1, b: 2 } } }], two)).toBeNull();
    expect(apartProblem([{ ...req, atMost: { stat: 'power', n: 2, values: { a: 1, b: 2 } } }], two)).toMatch(/total power 3/);
  });
});

describe('split second (CR 702.61)', () => {
  it('while it is on the stack nobody casts a spell or activates an ability, but for mana', () => {
    const quick = readCard('Test Snap', 'Instant', '{B}', 'Split second\nYou lose 1 life.');
    const slow = readCard('Test Slow', 'Instant', '{B}', 'You lose 1 life.');
    const reply = readCard('Test Reply', 'Instant', '{U}', 'You gain 1 life.');
    const rock = readCard('Test Rock', 'Artifact', '{1}', '{T}: Add {C}.\n{1}: You gain 1 life.');
    for (const [card, can] of [[quick, false], [slow, true]] as const) {
      const t = playTable({ hands: [[card], [reply]], battlefield: seats([rock, 1]) });
      t.put(0, card.card.name);
      t.d.pass(0);
      const tried = (a: () => unknown): boolean => { try { a(); return true; } catch { return false; } };
      expect(tried(() => t.d.act(1, { t: 'manaAbility', obj: t.sc.id('Test Rock'), ability: 0, choice: null }))).toBe(true);
      expect(tried(() => t.put(1, 'Test Reply'))).toBe(can);
    }
  });
});

describe('tiered (CR 700.2, 601.2b): one mode with its cost', () => {
  it('the mode chosen says what is paid and done', () => {
    const limit = readCard('Test Limit', 'Sorcery', '{W}', 'Tiered (Choose one additional cost.)\n• Low — {0} — You gain 1 life.\n• High — {3} — You gain 7 life.');
    const t = playTable({ hands: [[limit], []] });
    const before = t.sc.state.players[0]!.pool.length;
    t.cast(0, 'Test Limit', (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [1] } : undefined));
    expect(t.life(0)).toBe(47);
    expect(before - t.sc.state.players[0]!.pool.length).toBe(4);
  });
});
