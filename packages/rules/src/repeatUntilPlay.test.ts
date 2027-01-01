// "If ..., repeat this process" and "... once" (CR 608.2c), and "two cards that share a color were milled this way"
// (CR 105.2, 205.2a, 201.2): what goes on, and when it ends.
import { describe, expect, it } from 'vitest';
import { aimAt, both, countNamed, countersOf, pick, playedWhole, readCard, say, written } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const red = (n: number) => readCard('Red ' + n, 'Creature — Ox', '{R}', '', '1/1');
const blue = (n: number) => readCard('Blue ' + n, 'Creature — Ox', '{U}', '', '1/1');
const rite = (text: string) => readCard('Test Rite', 'Sorcery', '{0}', text);
const conf = (text: string): string[] => written('Test Rite', 'Sorcery', '{1}', text).extra.map((a) => a.conf);
const forests = (n: number) => Array.from({ length: n }, () => basic('Forest'));
/** The spell cast at seat 1 whose library is this, from the top; how many cards it is left with. */
const milled = (text: string, library: ReturnType<typeof forests>) => {
  const t = playedWhole({ hands: [[rite(text)], []], libraries: [forests(3), library] });
  t.cast(0, 'Test Rite', aimAt([1]));
  return t.sc.state.zones.library[1]?.length;
};

describe('two cards milled this way that share something', () => {
  const COLOR = 'Target player mills two cards. If two cards that share a color were milled this way, repeat this process.';
  const NONLAND = 'Target player mills two cards. If two nonland cards that share a color were milled this way, repeat this process.';
  const TYPE = 'Target player mills two cards. If two cards that share a card type were milled this way, repeat this process.';
  it.each([
    [COLOR, [red(1), red(2), blue(1), blue(2), red(3), blue(3), red(4), red(5)], 2],
    [COLOR, [red(1), blue(1), red(2), red(3)], 2],
    [COLOR, [...forests(4)], 2],
    [COLOR, [red(1), red(2)], 0],
    [NONLAND, [red(1), red(2), red(3), basic('Forest'), red(4), red(5)], 2],
    [TYPE, [red(1), blue(1), basic('Forest'), basic('Forest'), red(2), basic('Forest'), red(3), red(4)], 2],
  ])('%s (%#)', (text, library, left) => { expect(milled(text, library)).toBe(left); });
  it('the same name', () => {
    const t = playedWhole({ hands: [[rite('Target player exiles the top four cards of their library. If two or more of those cards have the same name, repeat this process.')], []], libraries: [forests(2), [...forests(4), red(1), red(2), blue(1), basic('Forest'), red(3), red(4)]] });
    t.cast(0, 'Test Rite', aimAt([1]));
    expect(t.sc.state.zones.library[1]?.length).toBe(2);
  });
});

describe('what is offered each time', () => {
  it('the top card, as long as it is put onto the battlefield', () => {
    const text = "Exile the top card of your library. If it's a permanent card, you may put it onto the battlefield. If you do, repeat this process.";
    const spell = readCard('Test Word', 'Instant', '{U}', 'Draw a card.');
    const go = (take: number) => {
      const t = playedWhole({ hands: [[rite(text)], []], libraries: [[red(1), red(2), spell, red(3)], forests(1)] });
      let n = 0;
      t.cast(0, 'Test Rite', (p) => (p.body.k === 'chooseObjects' && p.body.from.length > 0 ? { k: 'chooseObjects', objs: n++ < take ? [...p.body.from] : [] } : undefined));
      return [t.sc.state.zones.battlefield.length, t.sc.state.zones.exile.length, t.sc.state.zones.library[0]?.length];
    };
    expect(go(9)).toStrictEqual([2, 1, 1]);
    expect(go(1)).toStrictEqual([1, 1, 2]);
    expect(go(0)).toStrictEqual([0, 1, 3]);
  });
  it('a land from the hand, and a card for each', () => {
    const t = playedWhole({ hands: [[rite('You may put a land card from your hand onto the battlefield tapped. If you do, draw a card and repeat this process.'), basic('Forest')], []], libraries: [[basic('Forest'), basic('Forest'), red(1), red(2)], forests(1)] });
    t.cast(0, 'Test Rite', say(true));
    expect([countNamed(t, 'Forest'), t.sc.state.zones.hand[0]?.length]).toStrictEqual([3, 1]);
  });
});

describe('"repeat this process once"', () => {
  const text = 'Create a 1/1 green Ox creature token. If you control two or more creatures, repeat this process once.';
  it.each([[0, 1], [1, 3], [4, 6]])('with %i creatures before it', (before, after) => {
    const t = playedWhole({ hands: [[rite(text)], []], battlefield: [Array.from({ length: before }, (_, i) => red(i)), []], libraries: [forests(1), forests(1)] });
    t.cast(0, 'Test Rite');
    expect(t.sc.state.zones.battlefield.length).toBe(after);
  });
  it('at the same target', () => {
    const t = playedWhole({ hands: [[rite('Put a +1/+1 counter on target creature. Repeat this process once.')], []], battlefield: [[creature('Test Ox', '{1}', 2, 2), creature('Other Ox', '{1}', 2, 2)], []], libraries: [forests(1), forests(1)] });
    t.cast(0, 'Test Rite', aimAt(['Test Ox']));
    expect(countersOf(t, 'Test Ox')).toBe(2);
  });
  it('lands searched for while an opponent has more', () => {
    const t = playedWhole({ hands: [[rite('If an opponent controls more lands than you, you may search your library for a Forest card and put it onto the battlefield tapped. Then if an opponent controls more lands than you, repeat this process once. If you search your library this way, shuffle.')], []], battlefield: [[], forests(5)], libraries: [forests(5), forests(1)] });
    t.cast(0, 'Test Rite', both(say(true), pick('Forest')));
    expect(t.sc.state.zones.library[0]?.length).toBe(3);
  });
});

it.each([
  'Repeat this process.',
  'Draw a card. Repeat this process.',
  'If you control a land, repeat this process once.',
  'Draw a card. At the beginning of the next end step, repeat this process.',
  "Target player mills two cards. If two cards that share a color were milled this way, repeat this process. You gain 1 life for each card milled this way.",
  'Choose one —\n• Draw a card. If you control a land, repeat this process once. Repeat this process once.\n• You gain 1 life.',
])('left to the players: %s', (text) => { expect(conf(text)).toStrictEqual(['none']); });
