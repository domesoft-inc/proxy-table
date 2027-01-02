// Wordings a few cards share, each played once: cards of a hand that are shown, of which you choose one (CR 608.2d, 701.20a), a base
// power that becomes another creature's (CR 613.4b), "if you do ... Otherwise ..." (CR 608.2c), a token told afterwards what it
// enters with (CR 614.1c), counters doubled by a name of their own (CR 701.10e), the controller of a source of damage (CR 608.2h).
import { expect, it } from 'vitest';

import { chars } from './characteristics.js';
import { advance } from './testing/advance.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { aimAt, both, countersOf, fight, pick, playedWhole, readings, say, written } from './testing/play.js';
import { asCommander, basic, creature } from './testing/scenario.js';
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

it('"with mana value X or less from among them": the X of the spell, or what the sentence says (CR 107.3c, 107.3m)', () => {
  const cards = (): CardSpec[] => [creature('Test Small', '{1}', 1, 1), creature('Test Middle', '{2}', 2, 2), creature('Test Large', '{3}', 3, 3), ...wood('A')];
  const spell = written('Test Host', 'Creature \u{2014} Ox', '{X}', 'When you cast this spell, reveal the top X cards of your library. You may put a nonland permanent card with mana value X or less from among them onto the battlefield. Then shuffle the rest into your library.', { pt: '1/1' });
  const t = table([basic('Forest', 'L1'), basic('Forest', 'L2')], [spell], [], { libraries: [cards(), wood('B')] });
  t.cast(0, 'Test Host', both((p) => (p.body.k === 'x' ? { k: 'x', x: 2 } : undefined), pick('Test Middle'))); t.settle(pick('Test Middle'));
  expect(['Test Small', 'Test Middle', 'Test Large'].map((n) => t.sc.find(n).zone)).toEqual(['library', 'battlefield', 'library']);
  const u = table([basic('Forest', 'L1'), basic('Forest', 'L2')], [host('When ~ enters, look at the top three cards of your library. You may reveal up to two creature cards with mana value X or less from among them, where X is the number of lands you control. Put the revealed cards into your hand, then put the rest on the bottom of your library in a random order.', '1/1', '{0}')], [], { libraries: [cards(), wood('B')] });
  u.cast(0, 'Test Host', pick('Test Small', 'Test Middle')); u.settle();
  expect(['Test Small', 'Test Middle', 'Test Large'].map((n) => u.sc.find(n).zone)).toEqual(['hand', 'hand', 'library']);
});

it('creatures of the creature type of your choice', () => {
  const t = table([host('When ~ enters, creatures of the creature type of your choice get +2/+2 until end of turn.'), elk(), creature('Test Cow', '{G}', 2, 2, { subtypes: ['Cow'] })].slice(1), [host('When ~ enters, creatures of the creature type of your choice get +2/+2 until end of turn.')]);
  const elks: Chooser = (p) => (p.body.k === 'chooseType' ? { k: 'chooseType', type: 'Elk' } : undefined);
  t.cast(0, 'Test Host', elks); t.settle(elks);
  expect(['Test Elk', 'Test Cow'].map((n) => chars(t.sc.state, t.sc.lib, t.sc.id(n)).power)).toEqual([4, 2]);
});

it('"exile your hand", and "remove all of them"', () => {
  const t = table([], [host('When you cast this spell, you may exile your hand. If you do, draw three cards.'), elk(), elk('Other Elk')]);
  t.cast(0, 'Test Host', say(true)); t.settle(say(true));
  expect([t.sc.find('Test Elk').zone, t.sc.find('Other Elk').zone, t.hand(0).length]).toEqual(['exile', 'exile', 3]);
  const u = table([host('At the beginning of your end step, if ~ has one or more +1/+1 counters on it, you may remove all of them. If you do, exile each other nonland permanent with mana value less than or equal to the number of counters removed this way.', '2/2'), elk(), creature('Test Large', '{3}', 3, 3)]);
  u.sc.find('Test Host').counters['+1/+1'] = 2;
  advance(u, (s) => s.turn.active === 1, say(true));
  expect([countersOf(u, 'Test Host'), u.sc.find('Test Elk').zone, u.sc.find('Test Large').zone]).toEqual([0, 'exile', 'battlefield']);
});

it('a creature card with an even mana value among the milled cards', () => {
  const t = table([], [host('When ~ enters, each player mills two cards. Put a creature card with an even mana value from among the milled cards onto the battlefield under your control.', '2/2', '{0}')], [],
    { libraries: [[creature('Test Odd', '{3}', 3, 3), creature('Test Even', '{2}', 2, 2), ...wood('A')], [creature('Their Zero', '{0}', 1, 1), basic('Forest', 'Their Land'), ...wood('B')]] });
  t.cast(0, 'Test Host', pick('Their Zero')); t.settle(pick('Their Zero'));
  const offered = t.asked.flatMap((p) => (p.body.k === 'chooseObjects' ? p.body.from.length : []));
  expect([offered, t.sc.find('Their Zero').zone, t.sc.find('Their Zero').controller, t.sc.find('Test Even').zone]).toEqual([[2], 'battlefield', 0, 'graveyard']);
});

it('"shares a permanent type with it" leaves kindred out', () => {
  const t = table([host("Whenever a nonartifact permanent you control enters, you may return another permanent you control that shares a permanent type with it to its owner's hand."), written('Test Banner', 'Kindred Artifact \u{2014} Elk', '{1}', ''), elk('My Elk')], [written('Test Feast', 'Kindred Enchantment \u{2014} Elk', '{0}', '')], [written('Their Charm', 'Enchantment', '{1}', '')]);
  const yes = both(say(true), pick('Test Host'));
  t.cast(0, 'Test Feast', yes); t.settle(yes);
  // Only the enchantment that is yours: the kindred artifact shares no permanent type.
  expect([t.sc.find('Test Host').zone, t.sc.find('Test Banner').zone, t.sc.find('Their Charm').zone]).toEqual(['hand', 'battlefield', 'battlefield']);
});

it('"~ and Elks you control each": ~ once, also when it is an Elk', () => {
  const t = table([written('Test Host', 'Creature \u{2014} Elk', '{1}', 'Whenever ~ attacks, ~ and Elks you control each get +X/+X until end of turn, where X is the number of cards in your hand.', { pt: '1/1' }), elk()], [basic('Forest', 'H1'), basic('Forest', 'H2')], [elk('Their Elk')]);
  fight(t, [['Test Host', 1]]);
  expect(['Test Host', 'Test Elk', 'Their Elk'].map((n) => chars(t.sc.state, t.sc.lib, t.sc.id(n)).power)).toEqual([3, 4, 2]);
});

it('a commander cast from the command zone for nothing but its tax (CR 903.8, 118.9d)', () => {
  const t = table([host('Whenever ~ deals combat damage to a player, you may cast your commander from the command zone without paying its mana cost.', '2/2'), basic('Forest', 'L1'), basic('Forest', 'L2')], [], [], { command: [[asCommander(creature('Test Chief', '{7}{G}', 7, 7))], []] });
  t.sc.card('Test Chief').castsFromCommand = 1;
  fight(t, [['Test Host', 1]], [], pick('Test Chief'));
  // Cast once before: {2} is paid, and nothing of its own cost.
  expect(['L1', 'L2'].map((n) => t.sc.find(n).status?.tapped)).toEqual([true, true]);
  expect(t.sc.find('Test Chief').zone).toBe('battlefield');
});

it('near misses stay by hand', () => {
  for (const line of [
    "Whenever you cast a spell, that source's controller loses 1 life.",
    'When ~ enters, target player reveals that many cards from their hand. You choose one of them. That player discards that card.',
    "Whenever another creature you control enters, you may have ~'s base power become equal to that creature's power and toughness until end of turn.",
  ]) expect(readings(host(line)).every((r) => r === 'understood'), line).toBe(false);
});
