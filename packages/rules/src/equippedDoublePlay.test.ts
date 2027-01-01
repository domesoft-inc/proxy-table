// "If a triggered ability of equipped creature triggers, that ability triggers an additional time", the same of a creature
// and its Equipment while it is equipped (CR 603.2d, 301.5), and other replacements said to hold "as long as ..." (CR 611.3a).
import { describe, expect, it } from 'vitest';
import type { Chooser, PlayTable } from './testing/play.js';
import { countersOf, playedWhole, readCard, readings, written } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';

const staff = readCard('Test Staff', 'Artifact — Equipment', '{1}', 'If a triggered ability of equipped creature triggers, that ability triggers an additional time.\nWhenever you gain life, put a charge counter on ~.\nEquip {0}');
const soldier = readCard('Test Cloud', 'Creature — Soldier', '{1}', 'As long as ~ is equipped, if a triggered ability of ~ or an Equipment attached to it triggers, that ability triggers an additional time.\nWhenever you gain life, put a +1/+1 counter on ~.', '2/2');
const plain = (name: string): CardSpec => readCard('Test ' + name, 'Creature — Elk', '{1}', 'Whenever you gain life, put a +1/+1 counter on ~.', '2/2');
const blade = readCard('Test Blade', 'Artifact — Equipment', '{1}', 'Whenever you gain life, put a charge counter on ~.\nEquip {0}');
const gain = readCard('Test Gain', 'Instant', '{0}', 'You gain 1 life.');
const table = (hand: CardSpec[], ...mine: CardSpec[]): PlayTable => playedWhole({ hands: [hand, []], battlefield: [mine, []] });
const wear = (t: PlayTable, what: string, who: string): void => { t.sc.find(what).attachedTo = { obj: t.sc.id(who) }; };
const marks = (t: PlayTable, name: string): number => countersOf(t, name, name.includes('Staff') || name.includes('Blade') ? 'charge' : '+1/+1');

describe('an additional time', () => {
  it('of the creature the Equipment is on: not of another creature, nor of the Equipment itself', () => {
    const t = table([gain], staff, plain('Worn'), plain('Bare'));
    wear(t, 'Test Staff', 'Test Worn');
    t.cast(0, 'Test Gain');
    expect(['Test Worn', 'Test Bare', 'Test Staff'].map((n) => marks(t, n))).toEqual([2, 1, 1]);
  });
  it('on nothing it does nothing', () => {
    const t = table([gain], staff, plain('Bare'));
    t.cast(0, 'Test Gain');
    expect(['Test Bare', 'Test Staff'].map((n) => marks(t, n))).toEqual([1, 1]);
  });
  it('of the creature as it dies with the Equipment on', () => {
    const elder = readCard('Test Elder', 'Creature — Elk', '{1}', 'When ~ dies, you gain 2 life.', '2/2');
    const end = readCard('Test End', 'Instant', '{0}', 'Destroy target creature.');
    const t = table([end], staff, elder);
    wear(t, 'Test Staff', 'Test Elder');
    t.cast(0, 'Test End');
    expect(t.life(0)).toBe(44);
  });
  it('of a creature that dies itself, as it was', () => {
    const last = readCard('Test Last', 'Creature — Soldier', '{1}', 'As long as ~ is equipped, if a triggered ability of ~ or an Equipment attached to it triggers, that ability triggers an additional time.\nWhen ~ dies, you gain 2 life.', '2/2');
    const end = readCard('Test End', 'Instant', '{0}', 'Destroy target creature.');
    const run = (on: boolean): number => { const t = table([end], last, blade); if (on) wear(t, 'Test Blade', 'Test Last'); t.cast(0, 'Test End'); return t.life(0); };
    expect([run(true), run(false)]).toEqual([44, 42]);
  });
  it('of the creature itself and the Equipment on it, only while it has one', () => {
    const run = (on: string | null): number[] => {
      const t = table([gain], soldier, blade, plain('Bare'));
      if (on) wear(t, 'Test Blade', on);
      t.cast(0, 'Test Gain');
      return ['Test Cloud', 'Test Blade', 'Test Bare'].map((n) => marks(t, n));
    };
    expect([run('Test Cloud'), run('Test Bare'), run(null)]).toEqual([[2, 2, 1], [1, 1, 1], [1, 1, 1]]);
  });
});

describe('"as long as ..." before an "if ... would"', () => {
  const quest = (n: number): CardSpec => ({ ...readCard('Test Quest', 'Enchantment', '{1}', 'As long as ~ has six or more quest counters on it, if you would draw a card, you may instead search your library for a card, put that card into your hand, then shuffle.'), counters: { quest: n } }) as CardSpec;
  const draw = readCard('Test Draw', 'Sorcery', '{0}', 'Draw two cards.');
  const deck = ['One', 'Two', 'Three', 'Wish'].map((n) => readCard('Test ' + n, 'Creature — Elk', '{1}', '', '1/1'));
  const run = (n: number, choose: Chooser): { hand: string[]; asked: string[] } => {
    const t = playedWhole({ hands: [[draw], []], battlefield: [[quest(n)], []], libraries: [deck, []] });
    t.sc.find('Test Quest').counters.quest = n;
    t.cast(0, 'Test Draw', choose);
    return { hand: t.names(t.hand(0)), asked: t.asked.map((p) => p.body.k) };
  };
  const wish = (often: number): Chooser => { let left = often; return (p, t) => {
    if (p.body.k === 'yesNo') return { k: 'yesNo', yes: left-- > 0 };
    if (p.body.k === 'chooseObjects') { const from = p.body.from; return { k: 'chooseObjects', objs: [from.find((id) => t.names([id])[0] === 'Test Wish') ?? from[0]!] }; }
    return undefined;
  }; };
  it('each draw may be a search, or not; with fewer counters nothing is asked', () => {
    const few = run(5, wish(2));
    expect([few.hand.length, few.asked]).toEqual([2, []]);
    const no = run(6, wish(0));
    expect([no.hand.length, no.asked.includes('yesNo'), no.asked.includes('chooseObjects')]).toEqual([2, true, false]);
    const both = run(6, wish(2));
    expect([both.hand.length, both.hand.includes('Test Wish'), both.asked.filter((k) => k === 'yesNo').length, both.asked.filter((k) => k === 'chooseObjects').length]).toEqual([2, true, 2, 2]);
  });
});

it.each(['If a triggered ability of an Equipment attached to it triggers, that ability triggers an additional time.', 'As long as the moon is full, if you would draw a card, draw two cards instead.'])('left by hand: %s', (text) => {
  expect(readings(written('Test Odd', 'Artifact', '{1}', text))).not.toContain('understood');
});
