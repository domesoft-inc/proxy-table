// What was drawn, put into a hand, left for the graveyard or shuffled away "this way" (CR 608.2c), and wordings that say
// the same as others do: each played whole.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { aimAt, both, pick, playedWhole, readCard, say, written } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const deck = (n = 12) => Array.from({ length: n }, () => basic('Forest'));
const spell = (text: string, cost = '{0}') => readCard('Test Rite', 'Sorcery', cost, text);
const ox = (name = 'Test Ox', p = 2, q = 2) => creature(name, '{1}', p, q);
const conf = (text: string): string[] => written('Test Rite', 'Sorcery', '{1}', text).extra.map((a) => a.conf);

describe('cards drawn this way', () => {
  it('are counted from this instruction on, whoever draws them', () => {
    const t = playedWhole({ hands: [[spell('Draw two cards.'), readCard('Test Toll', 'Sorcery', '{0}', 'Each player draws a card. You gain 3 life for each card drawn this way.')], []], libraries: [deck(), deck()], life: [20, 20] });
    t.cast(0, 'Test Rite');
    t.cast(0, 'Test Toll');
    expect(t.life(0)).toBe(26);
  });
  it('are the ones really drawn (CR 121.3)', () => {
    const rule = readCard('Test Rule', 'Enchantment', '{W}', "Each player can't draw more than one card each turn.");
    const t = playedWhole({ hands: [[spell('Draw three cards. You lose life equal to the number of cards drawn this way.')], []], battlefield: [[], [rule]], libraries: [deck(), deck()], life: [20, 20] });
    t.cast(0, 'Test Rite');
    expect([t.life(0), t.sc.state.zones.hand[0]?.length]).toStrictEqual([19, 1]);
  });
  it('discarded again', () => {
    const t = playedWhole({ hands: [[spell('Draw cards equal to the number of cards in your hand, then discard a card for each card drawn this way.'), ox('A'), ox('B')], []], libraries: [deck(), deck()] });
    t.cast(0, 'Test Rite');
    expect([t.sc.state.zones.hand[0]?.length, t.sc.state.zones.graveyard[0]?.length]).toStrictEqual([2, 3]);
  });
});

describe('cards looked at and divided', () => {
  const top = () => [ox('One'), ox('Two'), ox('Three'), ox('Four'), ...deck()];
  it.each([
    ['You lose 3 life for each card you put into your hand this way.', 14],
    ['You gain 1 life for each card put into your graveyard this way.', 22],
  ])('%s', (then, life) => {
    const t = playedWhole({ hands: [[spell('Look at the top four cards of your library. You may put any number of them into your hand and the rest into your graveyard. ' + then)], []], libraries: [top(), deck()], life: [20, 20] });
    t.cast(0, 'Test Rite', pick('One', 'Three'));
    expect([t.sc.find('One').zone, t.sc.find('Two').zone, t.life(0)]).toStrictEqual(['hand', 'graveyard', life]);
  });
  it('twice X of them', () => {
    const t = playedWhole({ hands: [[spell('Look at twice X cards from the top of your library. Put X cards from among them into your hand and the rest into your graveyard. You lose X life.', '{X}')], []], battlefield: [[basic('Forest'), basic('Forest')], []], libraries: [top(), deck()], life: [20, 20] });
    t.cast(0, 'Test Rite', both((p) => (p.body.k === 'x' ? { k: 'x', x: 2 } : undefined), pick('One', 'Two')));
    expect([t.sc.state.zones.hand[0]?.length, t.sc.state.zones.graveyard[0]?.length, t.life(0)]).toStrictEqual([2, 3, 18]);
  });
});

describe('cards shuffled into a library this way', () => {
  const text = 'Shuffle all nonland cards from your graveyard into your library. You gain life equal to the number of cards shuffled into your library this way.';
  it.each([[[ox('A'), ox('B'), basic('Forest')], 22], [[], 20]])('%#', (yard, life) => {
    const t = playedWhole({ hands: [[spell(text)], []], graveyards: [yard, []], libraries: [deck(), deck()], life: [20, 20] });
    t.cast(0, 'Test Rite');
    expect(t.life(0)).toBe(life);
  });
});

describe('the same said in other words', () => {
  const size = (t: ReturnType<typeof playedWhole>, name: string) => { const d = chars(t.sc.state, t.sc.lib, t.sc.find(name).id); return [d.power, d.toughness]; };
  it('each opponent who searched shuffles', () => {
    const t = playedWhole({ hands: [[spell('Each opponent may search their library for a creature card and put it onto the battlefield. Then each player who searched their library this way shuffles.')], []], libraries: [deck(), [ox('Theirs'), ...deck()]] });
    t.cast(0, 'Test Rite', both(say(true), pick('Theirs')));
    expect([t.sc.find('Theirs').zone, t.sc.find('Theirs').controller]).toStrictEqual(['battlefield', 1]);
  });
  it('unless any player pays', () => {
    for (const pays of [true, false]) {
      const t = playedWhole({ hands: [[spell('Unless any player pays {1}, you gain 5 life.')], []], battlefield: [[], [basic('Forest')]], libraries: [deck(), deck()], life: [20, 20] });
      t.cast(0, 'Test Rite', say(pays));
      expect(t.life(0)).toBe(pays ? 20 : 25);
    }
  });
  it('a colour and a size', () => {
    const t = playedWhole({ hands: [[spell('Target creature becomes green and gets +1/+0 until end of turn.')], []], battlefield: [[ox()], []], libraries: [deck(), deck()] });
    t.cast(0, 'Test Rite', aimAt(['Test Ox']));
    expect([size(t, 'Test Ox'), chars(t.sc.state, t.sc.lib, t.sc.find('Test Ox').id).colors]).toStrictEqual([[3, 2], ['G']]);
  });
  it('every other creature a copy', () => {
    const t = playedWhole({ hands: [[spell("Choose target creature you control. Each creature you control other than the chosen creature becomes a copy of that creature until end of turn, except those creatures aren't legendary.")], []], battlefield: [[ox('Big', 5, 5), ox('Small', 1, 1)], [ox('Theirs')]], libraries: [deck(), deck()] });
    t.cast(0, 'Test Rite', aimAt(['Big']));
    expect(t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id).power)).toStrictEqual([5, 5, 2]);
  });
  it("can't be the target of an opponent's spells this turn", () => {
    const bolt = () => readCard('Test Bolt', 'Instant', '{0}', '~ deals 2 damage to target creature.');
    const t = playedWhole({ hands: [[spell("Target creature can't be the target of spells or abilities your opponents control this turn."), bolt()], [bolt()]], battlefield: [[ox()], []], libraries: [deck(), deck()] });
    t.cast(0, 'Test Rite', aimAt(['Test Ox']));
    t.d.pass(0);
    expect(() => t.cast(1, 'Test Bolt', aimAt(['Test Ox']))).toThrow();
  });
  it('a spell or an ability, unless it is paid for', () => {
    expect(conf('Counter target spell or ability unless its controller pays {3}.')).toStrictEqual(['understood']);
  });
});

it.each([
  'For each card drawn this way, discard a card unless you sacrifice a permanent.',
  'You gain life equal to the number of cards drawn this way.',
  'You lose 1 life for each card shuffled into your library this way.',
  'Unless a player you chose pays {2}, draw a card.',
])('left to the players: %s', (text) => { expect(conf(text)).toStrictEqual(['none']); });
