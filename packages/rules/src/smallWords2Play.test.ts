// Wordings a few cards share, each played once: goaded for the rest of the game (CR 701.15), "that many cards from the top"
// (CR 608.2h), "... instead" of what was paid for or kicked (CR 608.2c), "if it entered under your control", "each of that
// player's opponents may", a card at random in a graveyard, "one mana of any color for each", no life gained ever again.
import { expect, it } from 'vitest';

import { advance } from './testing/advance.js';
import type { PlayTable } from './testing/play.js';
import { aimAt, countersOf, fight, playedWhole, readings, say, written } from './testing/play.js';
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
const plus = (t: PlayTable, name: string): number => countersOf(t, name);
const inZone = (t: PlayTable, name: string): string => t.sc.find(name).zone;

it('a token goaded for the rest of the game', () => {
  const t = table([host('Whenever ~ deals combat damage to a player, that player creates a 4/2 red Pirate creature token. The token is goaded for the rest of the game.', '2/2')]);
  fight(t, [['Test Host', 1]]);
  const goads = (): unknown[] => t.sc.state.ruleEffects.filter((e) => e.rule === 'mustAttack').map((e) => e.duration);
  expect(goads()).toEqual(['permanent']);
  nextTurn(t); nextTurn(t);
  expect(goads()).toEqual(['permanent']);
});

it('that many cards from the top of a library', () => {
  const t = table([host('Whenever ~ deals combat damage to a player, exile that many cards from the top of your library. You may play those cards this turn.', '3/3')]);
  const before = t.sc.state.zones.exile.length;
  fight(t, [['Test Host', 1]]);
  expect(t.sc.state.zones.exile.length - before).toBe(3);
});

it('the opponent whose land entered exiles cards', () => {
  const t = table([host('Whenever a land an opponent controls enters, that player exiles the top two cards of their library and you draw two cards.')], [], [], { hands: [[], [basic('Forest', 'Their Land')]], turn: { active: 1, step: 'main1', priority: 1 } });
  const mine = t.hand(0).length;
  t.d.act(1, { t: 'playLand', obj: t.sc.id('Their Land'), face: 'front' }); t.settle();
  expect([t.sc.state.zones.exile.every((id) => t.sc.state.objects[id]?.owner === 1), t.sc.state.zones.exile.length, t.hand(0).length - mine]).toEqual([true, 2, 2]);
});

it('two counters instead, once it is paid', () => {
  for (const [paid, sub, want] of [[true, 'Elk', 2], [true, 'Cow', 1], [false, 'Elk', 0]] as const) {
    const t = table([host("Whenever another creature you control enters, you may pay {0}. If you do, put a +1/+1 counter on it. If it's an Elk, put two +1/+1 counters on it instead.")], [creature('Test Beast', '{G}', 2, 2, { subtypes: [sub] })]);
    t.cast(0, 'Test Beast', say(paid)); t.settle(say(paid));
    expect(plus(t, 'Test Beast')).toBe(want);
  }
});

it('all of them instead, if it was kicked', () => {
  for (const kicked of [true, false]) {
    const t = table([elk()], [host('Kicker {0}\nWhen ~ enters, destroy all other creatures you control. If it was kicked, destroy all other creatures instead.', '2/2')], [elk('Their Elk')]);
    t.cast(0, 'Test Host', say(kicked)); t.settle();
    expect([inZone(t, 'Test Elk'), inZone(t, 'Their Elk'), inZone(t, 'Test Host')]).toEqual(['graveyard', kicked ? 'graveyard' : 'battlefield', 'battlefield']);
  }
});

it('"if it entered under your control" waits for the return', () => {
  for (const [name, want] of [['Test Elk', 1], ['Their Elk', 0]] as const) {
    const t = table([host("Whenever ~ attacks, exile up to one other target nonland permanent. At the beginning of the next end step, return that card to the battlefield under its owner's control. If it entered under your control, put a +1/+1 counter on ~.", '2/2'), elk()], [], [elk('Their Elk')]);
    fight(t, [['Test Host', 1]], [], aimAt([name]));
    expect([inZone(t, name), plus(t, 'Test Host')]).toEqual(['exile', 0]);
    nextTurn(t);
    expect([inZone(t, name), plus(t, 'Test Host')]).toEqual(['battlefield', want]);
  }
});

it("each of that player's opponents may draw", () => {
  const t = table([host("Whenever a player casts a noncreature spell, each of that player's opponents may draw a card.")], [written('Test Coin', 'Artifact', '{0}', '')]);
  const before = [t.hand(0).length, t.hand(1).length] as const;
  t.cast(0, 'Test Coin', say(true)); t.settle(say(true));
  expect([t.hand(0).length - before[0], t.hand(1).length - before[1]]).toEqual([-1, 1]);
});

it('a card at random in the graveyard', () => {
  for (const [card, where] of [[elk(), 'battlefield'], [basic('Forest', 'Test Elk'), 'hand']] as const) {
    const t = table([host("At the beginning of your upkeep, choose a card at random in your graveyard. If it's a creature card, put it onto the battlefield. Otherwise, put it into your hand.")], [], [], { graveyards: [[card], []], turn: { active: 1, step: 'end', priority: 1 } });
    advance(t, (s) => s.turn.active === 0 && s.turn.step === 'main1');
    expect(inZone(t, 'Test Elk')).toBe(where);
  }
});

it('one mana of any color for each counter removed', () => {
  const t = table([host('When ~ enters, draw a card.\nWhenever you cast a spell, put two charge counters on ~. Remove all charge counters from ~. Add one mana of any color for each charge counter removed this way.')], [written('Test Coin', 'Artifact', '{0}', '')]);
  const before = t.sc.state.players[0]!.pool.length;
  t.cast(0, 'Test Coin'); t.settle();
  expect(t.sc.state.players[0]!.pool.length - before).toBe(2);
});

it('no life gained for the rest of the game', () => {
  const t = table([host("Whenever ~ deals combat damage to a player, that player can't gain life for the rest of the game.", '2/2')], [], [written('Their Well', 'Enchantment', '{1}', 'At the beginning of your upkeep, you gain 3 life.')]);
  fight(t, [['Test Host', 1]]);
  const hurt = t.life(1);
  nextTurn(t); nextTurn(t); nextTurn(t);
  expect(t.life(1)).toBe(hurt);
});

it('a creature you own but do not control', () => {
  const t = table([host("Whenever a creature you own but don't control attacks, you gain 1 life.")], [], [elk()], { turn: { active: 1, step: 'main1', priority: 1 } });
  const before = t.life(0);
  fight(t, [['Test Elk', 0]]);
  expect(t.life(0) - before).toBe(-2);   // Theirs altogether.
});

it('nonland permanents you own and control leave and come back', () => {
  const t = table([elk()], [host('When ~ enters, exile any number of other nonland permanents you own and control. Return those cards to the battlefield at the beginning of the next end step.')], [elk('Their Elk')]);
  const all: Parameters<PlayTable['settle']>[0] = (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [...p.body.from] } : undefined);
  t.cast(0, 'Test Host', all); t.settle(all);
  expect([inZone(t, 'Test Elk'), inZone(t, 'Their Elk')]).toEqual(['exile', 'battlefield']);
  nextTurn(t);
  expect(inZone(t, 'Test Elk')).toBe('battlefield');
});

it('"if ~ is in the command zone": it works there alone', () => {
  for (const zone of ['command', 'battlefield'] as const) {
    const ox = host('At the beginning of your upkeep, if ~ is in the command zone, you gain 2 life.', '2/2');
    const t = table(zone === 'battlefield' ? [ox] : [], [], [], { turn: { active: 1, step: 'end', priority: 1 }, ...(zone === 'command' ? { command: [[{ ...ox, commander: true }], []] } : {}) });
    const before = t.life(0);
    advance(t, (s) => s.turn.active === 0 && s.turn.step === 'main1');
    expect(t.life(0) - before).toBe(zone === 'command' ? 2 : 0);
  }
});

it('a card if it has a counter on it, and a counter if it does not', () => {
  const t = table([host("Whenever a creature you control deals combat damage to a player, draw a card if that creature has a +1/+1 counter on it. If it doesn't, put a +1/+1 counter on it."), elk()]);
  fight(t, [['Test Elk', 1]]);
  expect([plus(t, 'Test Elk'), t.hand(0).length]).toEqual([1, 0]);
  nextTurn(t); nextTurn(t);
  const before = t.hand(0).length;
  fight(t, [['Test Elk', 1]]);
  expect([plus(t, 'Test Elk'), t.hand(0).length - before]).toEqual([1, 1]);
});

it('a coin flipped only once you have said yes', () => {
  for (const yes of [true, false]) {
    const t = table([host('Whenever you cast a spell, you may flip a coin. If you win the flip, you gain 1 life. If you lose the flip, you lose 1 life.')], [written('Test Coin', 'Artifact', '{0}', '')]);
    const before = t.life(0);
    t.cast(0, 'Test Coin', say(yes)); t.settle(say(yes));
    expect(Math.abs(t.life(0) - before)).toBe(yes ? 1 : 0);
  }
});
