// More that a cost may ask for, played through the engine: evidence (CR 701.59), forage (CR 701.61), the top of a library or
// a graveyard, cards put on the bottom of a library, half a life total, all the counters, one of two costs (CR 602.1a),
// and abilities that work from the hand by showing the card (CR 702.57).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { isAutomatic } from './effects/automatic.js';
import { playTable, readCard, written, aimAt, type PlayTable } from './testing/play.js';
import { basic, placed } from './testing/scenario.js';

type Read = { extra: Parameters<typeof isAutomatic>[0][] };
const reads = (type: string, text: string): boolean => (written('Test Words', type, '{1}', text) as Read).extra.every(isAutomatic);
const deck = (n = 6) => Array.from({ length: n }, () => basic('Forest'));
const bear = (name: string, cost = '{1}{G}', type = 'Creature — Bear') => readCard(name, type, cost, '', '2/2');
const altar = (text: string, over = {}) => placed(readCard('Test Altar', 'Artifact', '{2}', text), over);
const hand = (t: PlayTable, seat = 0): number => t.sc.state.zones.hand[seat]!.length;
const zone = (t: PlayTable, name: string) => t.sc.find(name).zone;

describe('collect evidence', () => {
  it('any cards of your graveyard that add up; what was chosen is exiled, and the ability that watches triggers', () => {
    const watcher = placed(readCard('Test Sleuth', 'Creature — Human', '{B}', 'Whenever you collect evidence, you gain 1 life.', '1/1'), {});
    const t = playTable({ graveyards: [[bear('Test Ox', '{3}{G}'), bear('Test Cub', '{G}'), bear('Test Bear')], []], battlefield: [[altar('Collect evidence 3: Draw a card.'), watcher], []], libraries: [deck(), deck()] });
    t.d.act(0, { t: 'activate', obj: t.sc.id('Test Altar'), ability: 0 });
    const prompt = t.sc.state.pending!.prompts[0]!;
    expect(prompt.body).toMatchObject({ k: 'chooseObjects', min: 0, max: 3, atLeast: { stat: 'manaValue', n: 3 } });
    expect(t.d.refuse(0, { t: 'answer', prompt: prompt.id, answer: { k: 'chooseObjects', objs: [t.sc.id('Test Bear')] } })).toMatch(/total mana value 2/);
    t.d.act(0, { t: 'answer', prompt: prompt.id, answer: { k: 'chooseObjects', objs: [t.sc.id('Test Bear'), t.sc.id('Test Cub')] } });
    t.settle();
    expect([zone(t, 'Test Ox'), zone(t, 'Test Bear'), zone(t, 'Test Cub')]).toStrictEqual(['graveyard', 'exile', 'exile']);
    expect([hand(t), t.life(0)]).toStrictEqual([1, 41]);
  });
  it('cannot be paid with too little', () => {
    const t = playTable({ graveyards: [[bear('Test Bear')], []], battlefield: [[altar('Collect evidence 3: Draw a card.')], []], libraries: [deck(), deck()] });
    expect(() => t.activate(0, 'Test Altar', 0)).toThrow();
  });
  it('as an additional cost, and asked about later', () => {
    const text = 'As an additional cost to cast this spell, you may collect evidence 2.\nYou gain 1 life. If evidence was collected, instead you gain 6 life.';
    for (const [yard, life] of [[[], 41], [[bear('Test Bear')], 46]] as const) {
      const t = playTable({ hands: [[readCard('Test Case File', 'Sorcery', '{0}', text)], []], graveyards: [[...yard], []], libraries: [deck(), deck()] });
      t.cast(0, 'Test Case File', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
      expect(t.life(0)).toBe(life);
    }
  });
  it('as something you may do', () => {
    const t = playTable({ hands: [[readCard('Test Clerk', 'Creature — Human', '{0}', 'When ~ enters, you may collect evidence 2. If you do, draw a card.', '1/1')], []], graveyards: [[bear('Test Bear')], []], libraries: [deck(), deck()] });
    t.cast(0, 'Test Clerk', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : undefined));
    expect([hand(t), zone(t, 'Test Bear')]).toStrictEqual([1, 'exile']);
  });
});

describe('a mana ability paid for with evidence', () => {
  it('gives its mana, and what else it does happens', () => {
    const t = playTable({ pools: [''], graveyards: [[bear('Test Bear'), bear('Test Cub', '{G}')], []], battlefield: [[altar('{T}, Collect evidence 3: Add {G}. Put a charge counter on ~.')], []], libraries: [deck(), deck()] });
    t.activate(0, 'Test Altar', 0);
    expect(t.sc.state.players[0]!.pool).toHaveLength(1);
    expect([t.sc.find('Test Altar').counters.charge, zone(t, 'Test Bear'), zone(t, 'Test Cub')]).toStrictEqual([1, 'exile', 'exile']);
  });
});

describe('one of two costs', () => {
  it('forage: three cards of the graveyard, or a Food', () => {
    const text = '{1}, Forage: Draw a card.';
    const three = playTable({ graveyards: [[bear('A Bear'), bear('B Bear'), bear('C Bear')], []], battlefield: [[altar(text)], []], libraries: [deck(), deck()] });
    three.activate(0, 'Test Altar', 0);
    expect([hand(three), zone(three, 'A Bear')]).toStrictEqual([1, 'exile']);
    expect(() => three.activate(0, 'Test Altar', 1)).toThrow();
    const food = playTable({ battlefield: [[altar(text), placed(readCard('Test Pie', 'Artifact — Food', '{1}', ''), {})], []], libraries: [deck(), deck()] });
    food.activate(0, 'Test Altar', 1);
    expect([hand(food), zone(food, 'Test Pie')]).toStrictEqual([1, 'graveyard']);
  });
  it('two whole costs, each with its own {T}; else what comes before is of both', () => {
    const costs = (text: string) => (written('Test Words', 'Artifact', '{1}', text) as Read).extra.map((a) => (a.kind === 'activated' ? [a.cost.mana?.length ?? 0, a.cost.tap === true, a.cost.parts.map((p) => p.k).join()] : null));
    expect(costs('{3}, {T} or {U}, {T}: Draw a card.')).toStrictEqual([[1, true, ''], [1, true, '']]);
    expect(costs('{T}, Sacrifice an artifact or discard a nonland card: Draw a card.')).toStrictEqual([[0, true, 'sacrifice'], [0, true, 'discard']]);
    expect(costs('Pay 2 life or {2}: Draw a card.')).toStrictEqual([[0, false, 'life'], [1, false, '']]);
  });
  it('is not read where a limit would count both together', () => {
    expect(reads('Artifact', '{3}, {T} or {U}, {T}: Draw a card. Activate only once.')).toBe(false);
    expect(reads('Artifact', 'Pay 2 life or {2}: Draw a card. Activate only once each turn.')).toBe(false);
  });
});

describe('the top of a library or a graveyard, and the bottom', () => {
  it('exiles the top cards of the library, and only when there are enough', () => {
    const t = playTable({ battlefield: [[altar('Exile the top two cards of your library: You gain 1 life.')], []], libraries: [deck(3), deck()] });
    t.activate(0, 'Test Altar', 0);
    expect([t.sc.state.zones.library[0]!.length, t.sc.state.zones.exile.length, t.life(0)]).toStrictEqual([1, 2, 41]);
    expect(() => t.activate(0, 'Test Altar', 0)).toThrow();
  });
  it('exiles the topmost creature card of the graveyard', () => {
    const t = playTable({ graveyards: [[bear('Low Bear'), bear('High Bear'), readCard('Test Trick', 'Instant', '{U}', 'Draw a card.')], []], battlefield: [[altar('Exile the top creature card of your graveyard: You gain 1 life.')], []], libraries: [deck(), deck()] });
    t.activate(0, 'Test Altar', 0);
    expect([zone(t, 'High Bear'), zone(t, 'Low Bear'), zone(t, 'Test Trick')]).toStrictEqual(['exile', 'graveyard', 'graveyard']);
  });
  it('puts itself, or cards of the graveyard, on the bottom of the library', () => {
    const t = playTable({ battlefield: [[altar('Put ~ on the bottom of its owner\'s library: You gain 1 life.')], []], libraries: [deck(), deck()] });
    const id = () => t.sc.state.zones.library[0]![0]!;
    t.activate(0, 'Test Altar', 0);
    expect(chars(t.sc.state, t.sc.lib, id()).name).toBe('Test Altar');
    const u = playTable({ graveyards: [[bear('Test Bear')], []], battlefield: [[altar('Put a card from your graveyard on the bottom of your library: You gain 1 life.')], []], libraries: [deck(), deck()] });
    u.activate(0, 'Test Altar', 0);
    expect(chars(u.sc.state, u.sc.lib, u.sc.state.zones.library[0]![0]!).name).toBe('Test Bear');
  });
  it('puts a card an opponent owns from exile into their graveyard, never one of yours', () => {
    const text = 'Put a card an opponent owns from exile into that player\'s graveyard: You gain 1 life.';
    const t = playTable({ exile: [[bear('My Bear')], [bear('Their Bear')]], battlefield: [[altar(text)], []], libraries: [deck(), deck()] });
    t.activate(0, 'Test Altar', 0);
    expect([zone(t, 'Their Bear'), zone(t, 'My Bear')]).toStrictEqual(['graveyard', 'exile']);
    expect(() => t.activate(0, 'Test Altar', 0)).toThrow();
  });
});

describe('two cards at random', () => {
  it('nobody chooses, and one card is not enough', () => {
    const t = playTable({ hands: [[bear('A Bear'), bear('B Bear'), bear('C Bear')], []], battlefield: [[altar('Discard two cards at random: You gain 1 life.')], []], libraries: [deck(), deck()] });
    t.activate(0, 'Test Altar', 0);
    expect([hand(t), t.life(0), t.asked.length]).toStrictEqual([1, 41, 0]);
    expect(() => t.activate(0, 'Test Altar', 0)).toThrow();
  });
});

describe('amounts', () => {
  it('half your life, rounded up', () => {
    const t = playTable({ battlefield: [[altar('Pay half your life, rounded up: Draw a card.')], []], libraries: [deck(), deck()] });
    t.activate(0, 'Test Altar', 0);
    t.activate(0, 'Test Altar', 0);
    t.activate(0, 'Test Altar', 0);
    t.activate(0, 'Test Altar', 0);
    expect([t.life(0), hand(t)]).toStrictEqual([2, 4]);
  });
  it('all the counters, however many, without a question', () => {
    const t = playTable({ battlefield: [[altar('Remove all charge counters from ~: ~ deals X damage to target player, where X is the number of charge counters removed this way.', { counters: { charge: 3 } })], []], libraries: [deck(), deck()] });
    t.activate(0, 'Test Altar', 0, aimAt([1]));
    expect([t.life(1), t.asked.filter((p) => p.body.k === 'x').length]).toStrictEqual([37, 0]);
  });
  it('one or more: never none', () => {
    const t = playTable({ graveyards: [[bear('A Bear'), bear('B Bear')], []], battlefield: [[altar('Exile one or more creature cards from your graveyard: You gain X life, where X is the number of cards exiled this way.')], []], libraries: [deck(), deck()] });
    t.activate(0, 'Test Altar', 0, (p) => (p.body.k === 'x' ? { k: 'x', x: 2 } : undefined));
    expect(t.asked.find((p) => p.body.k === 'x')?.body).toMatchObject({ min: 1, max: 2 });
    expect(t.life(0)).toBe(42);
    expect(() => t.activate(0, 'Test Altar', 0)).toThrow();
  });
  it('X cards of a color, shown', () => {
    const t = playTable({ hands: [[bear('A Bear'), bear('B Bear'), basic('Forest')], []], battlefield: [[altar('Reveal X green cards from your hand: You gain X life.')], []], libraries: [deck(), deck()] });
    t.activate(0, 'Test Altar', 0, (p) => (p.body.k === 'x' ? { k: 'x', x: 2 } : undefined));
    expect(t.asked.find((p) => p.body.k === 'x')?.body).toMatchObject({ max: 2 });
    expect(t.life(0)).toBe(42);
  });
});

describe('more than one thing sacrificed', () => {
  it('~ and another creature: ~ does not pay for both', () => {
    const goat = placed(readCard('Test Goat', 'Creature — Goat', '{G}', 'Sacrifice ~ and a creature you control: Draw a card.', '1/1'), {});
    const alone = playTable({ battlefield: [[goat], []], libraries: [deck(), deck()] });
    expect(() => alone.activate(0, 'Test Goat', 0)).toThrow();
    const t = playTable({ battlefield: [[goat, placed(bear('Test Bear'), {})], []], libraries: [deck(), deck()] });
    t.activate(0, 'Test Goat', 0);
    expect([hand(t), zone(t, 'Test Goat'), zone(t, 'Test Bear')]).toStrictEqual([1, 'graveyard', 'graveyard']);
  });
  it('an artifact or another creature: ~ is a creature, and no artifact', () => {
    const noble = placed(readCard('Test Baron', 'Creature — Human', '{B}', 'Sacrifice an artifact or another creature: You gain 1 life.', '1/1'), {});
    expect(() => playTable({ battlefield: [[noble], []] }).activate(0, 'Test Baron', 0)).toThrow();
    const t = playTable({ battlefield: [[noble, placed(readCard('Test Cog', 'Artifact', '{1}', ''), {})], []] });
    t.activate(0, 'Test Baron', 0);
    expect(t.life(0)).toBe(41);
  });
});

describe('from the hand, by showing the card', () => {
  it('forecast: in your upkeep, once, and the card stays in hand', () => {
    const card = readCard('Test Herald', 'Creature — Bird', '{4}{W}', 'Forecast — {1}{W}, Reveal ~ from your hand: You gain 2 life. (Activate only during your upkeep and only once each turn.)', '2/2');
    const t = playTable({ hands: [[card], []], battlefield: [[placed(basic('Plains'), {}), placed(basic('Plains'), {})], []], libraries: [deck(9), deck(9)] });
    expect(() => t.activate(0, 'Test Herald', 0)).toThrow();
    const turn = t.sc.state.turn.number;
    t.d.run((s) => s.turn.number > turn && s.turn.step === 'upkeep');
    expect(() => t.activate(0, 'Test Herald', 0)).toThrow();
    t.d.run((s) => s.turn.number > turn + 1 && s.turn.step === 'upkeep');
    t.activate(0, 'Test Herald', 0);
    expect([t.life(0), zone(t, 'Test Herald')]).toStrictEqual([42, 'hand']);
    expect(() => t.activate(0, 'Test Herald', 0)).toThrow();
  });
});

describe('near misses stay by hand', () => {
  for (const cost of ['Collect evidence', 'Exile the bottom card of your library', 'Exile the top creature card of an opponent\'s graveyard', 'Pay half your life', 'Remove all counters from another permanent you control', 'Sacrifice ~ and ~', 'Reveal X blue cards from an opponent\'s hand', 'Put a card an opponent controls from exile into your graveyard', 'Pay 2 life or the moon']) {
    it(cost, () => { expect(reads('Artifact', cost + ': Draw a card.')).toBe(false); });
  }
});
