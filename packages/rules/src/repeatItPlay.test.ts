// "If you do, draw a card and repeat this process", "if two cards that share a color were milled this way, repeat this
// process" (CR 608.2c, 105.2, 205.2a): each time round asks only about what was done that time.
import { describe, expect, it } from 'vitest';
import { playedWhole, readings, written } from './testing/play.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { basic, creature, type CardSpec } from './testing/scenario.js';

const wood = (tag: string, n = 8): CardSpec[] => Array.from({ length: n }, (_x, i) => basic('Forest', tag + ' Wood ' + (i + 1)));
const spell = (text: string): CardSpec => written('Test Host', 'Sorcery', '{0}', text);
const yard = (t: PlayTable, seat: number): string[] => t.names(t.sc.state.zones.graveyard[seat] ?? []).filter((n) => n !== 'Test Host');
const go = (text: string, opts: Parameters<typeof playedWhole>[0], choose?: Chooser): PlayTable => {
  const t = playedWhole({ libraries: [wood('A'), wood('B')], ...opts, hands: [[spell(text), ...(opts?.hands?.[0] ?? [])], []] });
  t.cast(0, 'Test Host', choose);
  return t;
};

it.each([
  'Draw a card, then repeat this process.',
  'Draw a card. If you control a Forest, repeat this process. Create a 1/1 red Goblin creature token for each card drawn this way.',
])('stays by hand: %s', (text) => expect(readings(spell(text))).not.toEqual(['understood']));

describe('repeat this process', () => {
  it('what comes after it is done once, when the rounds are over', () => {
    let rounds = 0;
    const t = go('You may pay 1 life. If you do, repeat this process. Draw a card.', {}, (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: rounds++ < 3 } : undefined));
    expect([t.life(0), t.hand(0).length]).toEqual([37, 1]);
  });
  it('lands from the hand for as long as there are any and they are wanted', () => {
    const text = 'You may put a land card from your hand onto the battlefield tapped. If you do, draw a card and repeat this process.';
    const top = [basic('Island', 'Test Top 1'), creature('Test Top 2', '{9}', 1, 1), basic('Island', 'Test Top 3')];
    const run = (rounds: number): [number, number] => {
      let n = 0;
      const t = go(text, { hands: [[basic('Forest', 'Test Mine')], []], libraries: [[...top, ...wood('A')], wood('B')] },
        (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: n++ < rounds } : p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, 1) } : undefined));
      return [t.sc.state.zones.battlefield.length, t.hand(0).length];
    };
    // Mine, then the Island drawn; the creature drawn after it ends it.
    expect([run(0), run(1), run(9)]).toEqual([[0, 1], [1, 1], [2, 1]]);
  });
  it('the top card for as long as it is a land, and a library that runs out', () => {
    const text = "Reveal the top card of your library. If it's a land card, put it into your graveyard and repeat this process.";
    const t = go(text, { libraries: [[...wood('A', 3), creature('Test Stop', '{1}', 1, 1), ...wood('C', 2)], wood('B')] });
    expect([yard(t, 0).length, t.sc.state.zones.library[0]?.length]).toEqual([3, 3]);
    expect(yard(go(text, { libraries: [wood('A', 3), wood('B')] }), 0)).toHaveLength(3);
  });
});

describe('two cards that share something', () => {
  const red = (n: number) => creature('Red ' + n, '{R}', 1, 1), blue = (n: number) => creature('Blue ' + n, '{U}', 1, 1), gold = creature('Gold', '{R}{U}', 1, 1);
  const run = (said: string, top: CardSpec[]): number => yard(go('Target opponent mills two cards. If two ' + said + ' were milled this way, repeat this process.', { libraries: [wood('A'), [...top, ...wood('B')]] }), 1).length;
  it('a colour, asked of the two just milled', () => {
    expect([run('cards that share a color', [red(1), blue(1)]), run('cards that share a color', [red(1), red(2), gold, blue(1), red(3), blue(2), red(4), red(5)]), run('cards that share a color', wood('C', 4))]).toEqual([2, 6, 2]);
  });
  it('nonland cards only, and card types', () => {
    const land = (n: number): CardSpec => ({ ...basic('Forest', 'Painted ' + n), card: { ...basic('Forest', 'Painted ' + n).card, colors: ['G'] } });
    expect([run('cards that share a color', [land(1), land(2), red(1), blue(1)]), run('nonland cards that share a color', [land(1), land(2), red(1), blue(1)])]).toEqual([4, 2]);
    expect(run('cards that share a card type', [red(1), blue(1), red(2), basic('Island'), red(3), red(4)])).toBe(4);
  });
  it('a whole library, of one card at the end', () => {
    const t = go('Target opponent mills two cards. If two cards that share a color were milled this way, repeat this process.', { libraries: [wood('A'), Array.from({ length: 99 }, (_x, i) => red(i))] });
    expect(t.sc.state.zones.library[1]).toHaveLength(0);
  });
});

it('a token of each card exiled at random, until one is no land', () => {
  const t = go("Exile a permanent card from your graveyard at random, then create a tapped token that's a copy of that card. If the exiled card is a land card, repeat this process.", { graveyards: [[basic('Forest', 'Dead Wood 1'), basic('Forest', 'Dead Wood 2')], []] });
  expect([t.sc.state.zones.battlefield.length, t.sc.state.zones.exile.length]).toEqual([2, 2]);
});
