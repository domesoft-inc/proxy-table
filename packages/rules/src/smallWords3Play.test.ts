// Wordings a few cards share, each played once: cards of a hand that are shown, of which you choose one (CR 608.2d, 701.20a), a base
// power that becomes another creature's (CR 613.4b), "if you do ... Otherwise ..." (CR 608.2c), a token told afterwards what it
// enters with (CR 614.1c), counters doubled by a name of their own (CR 701.10e), the controller of a source of damage (CR 608.2h).
import { expect, it } from 'vitest';

import { chars } from './characteristics.js';
import { advance } from './testing/advance.js';
import type { PlayTable } from './testing/play.js';
import { aimAt, both, countersOf, fight, playedWhole, readings, say, written } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';
import type { CardSpec } from './testing/scenario.js';

const wood = (tag: string): CardSpec[] => Array.from({ length: 12 }, (_x, i) => basic('Forest', tag + i));
const host = (text: string, pt?: string, cost = '{1}'): CardSpec => written('Test Host', pt ? 'Creature \u{2014} Ox' : 'Enchantment', cost, text, pt ? { pt } : {});
const elk = (name = 'Test Elk'): CardSpec => creature(name, '{G}', 2, 2, { subtypes: ['Elk'] });
const table = (mine: CardSpec[], hand: CardSpec[] = [], theirs: CardSpec[] = [], more: Parameters<typeof playedWhole>[0] = {}): PlayTable => {
  for (const c of [...mine, ...hand]) expect(readings(c).every((r) => r === 'understood')).toBe(true);
  return playedWhole({ battlefield: [mine, theirs], hands: [hand, []], libraries: [wood('A'), wood('B')], turn: { active: 0, step: 'main1', priority: 0 }, ...more });
};
const nextTurn = (t: PlayTable, choose = say(false)): void => { const n = t.sc.state.turn.number; advance(t, (s) => s.turn.number > n && s.turn.step === 'main1', choose); };

it('they choose which cards are shown, you choose one of those', () => {
  const text = 'When ~ enters, target player reveals X cards from their hand, where X is the number of Elks you control. You choose one of them. That player discards that card.';
  const t = table([elk(), elk('Other Elk')], [host(text, '2/2')], [], { hands: [[host(text, '2/2')], [basic('Forest', 'T1'), basic('Forest', 'T2'), basic('Forest', 'T3')]] });
  t.cast(0, 'Test Host', aimAt([1])); t.settle(aimAt([1]));
  const asked = t.asked.filter((p) => p.body.k === 'chooseObjects').map((p) => p.seat);
  expect([asked, t.hand(1).length, t.sc.state.zones.graveyard[1]?.length]).toEqual([[1, 0], 2, 1]);
});

it("base power and toughness become another creature's, or only the power", () => {
  for (const [what, want] of [['power and toughness become equal to that creature\'s power and toughness', [5, 4]], ["power become equal to that creature's power", [5, 1]]] as const) {
    const t = table([host(`Whenever another creature you control enters, you may have ~'s base ${what} until end of turn.`, '2/1')], [creature('Test Beast', '{G}', 5, 4)]);
    t.cast(0, 'Test Beast', say(true)); t.settle(say(true));
    const size = (): unknown[] => { const d = chars(t.sc.state, t.sc.lib, t.sc.id('Test Host')); return [d.power, d.toughness]; };
    expect(size()).toEqual(want);
    nextTurn(t);
    expect(size()).toEqual([2, 1]);
  }
});

it('"Otherwise" is for who turned it down, or could not', () => {
  for (const [others, yes, zone, drawn] of [[2, true, 'battlefield', 1], [2, false, 'graveyard', 0], [1, true, 'graveyard', 0]] as const) {
    const t = table([host('At the beginning of your end step, you may tap two untapped creatures you control. If you do, draw a card. Otherwise, sacrifice ~.'), ...[elk(), elk('Other Elk')].slice(0, others)]);
    const before = t.hand(0).length;
    advance(t, (s) => s.turn.active === 1, say(yes));
    expect([t.sc.find('Test Host').zone, t.hand(0).length - before]).toEqual([zone, drawn]);
  }
});

it('a token enters with what the next sentence says', () => {
  const t = table([host('Whenever another creature you control enters, if it was cast, create a 0/0 green Ooze creature token. The token enters with X +1/+1 counters on it, where X is the number of Elks you control.'), elk()], [elk('New Elk')]);
  t.cast(0, 'New Elk'); t.settle();
  expect(countersOf(t, 'Ooze')).toBe(2);
});

it('counters of any kind are doubled', () => {
  const t = table([host('When ~ enters, put three growth counters on it.\nWhenever a creature you control enters, double the number of growth counters on ~.')], [elk()]);
  t.sc.find('Test Host').counters.growth = 3;
  t.cast(0, 'Test Elk'); t.settle();
  expect(countersOf(t, 'Test Host', 'growth')).toBe(6);
});

it("damage to that source's controller", () => {
  const t = table([elk()], [], [host("Whenever a source an opponent controls deals damage to you, you may have ~ deal 1 damage to that source's controller.")]);
  const life = t.sc.state.players[0]?.life ?? 0;
  fight(t, [['Test Elk', 1]], [], both(say(true)));
  expect(t.sc.state.players[0]?.life).toBe(life - 1);
});

it('near misses stay by hand', () => {
  for (const line of [
    "Whenever you cast a spell, that source's controller loses 1 life.",
    'When ~ enters, target player reveals that many cards from their hand. You choose one of them. That player discards that card.',
    "Whenever another creature you control enters, you may have ~'s base power become equal to that creature's power and toughness until end of turn.",
  ]) expect(readings(host(line)).every((r) => r === 'understood'), line).toBe(false);
});
