// What is said of a thing just put somewhere, and what calls off an instruction that waits or follows a choice:
// several abilities with no time said (CR 611.2a), an ability and a type more (CR 205.1b), "If you do, A unless B" (CR 608.2c).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { KeywordId } from './ir.js';
import { hasKeyword, type Derived } from './state.js';
import { advance } from './testing/advance.js';
import type { PlayTable } from './testing/play.js';
import { aimAt, both, fight, playedWhole, readings, say, written } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';
import type { CardSpec } from './testing/scenario.js';

const wood = (tag: string): CardSpec[] => Array.from({ length: 12 }, (_x, i) => basic('Forest', tag + i));
const host = (text: string, pt?: string): CardSpec => written('Test Host', pt ? 'Creature \u{2014} Ox' : 'Enchantment', '{1}', text, pt ? { pt } : {});
const table = (mine: CardSpec[], hand: CardSpec[], more: Parameters<typeof playedWhole>[0] = {}): PlayTable =>
  playedWhole({ battlefield: [mine, []], hands: [hand, []], libraries: [wood('A'), wood('B')], turn: { active: 0, step: 'main1', priority: 0 }, ...more });

describe('read', () => {
  it.each([
    'When ~ enters, put target creature card from a graveyard onto the battlefield under your control. That creature gains menace, deathtouch, and haste.',
    'Whenever a creature you control dies, return that card to the battlefield under its owner\'s control. It has flying and is an Angel in addition to its other types.',
    'Whenever ~ deals combat damage to a player, you may draw a card. If you do, discard a card unless ~ entered this turn.',
    'Whenever ~ attacks, create a 1/1 white Soldier creature token. At the beginning of the next end step, exile that token unless you control an Ox.',
  ])('%s', (text) => expect(readings(host(text, '2/2'))).toEqual(['understood']));
  it('not where which player "they" is cannot be said', () =>
    expect(readings(host('Whenever ~ attacks, you may draw a card. If you do, discard a card unless they control an Ox.', '2/2'))).not.toEqual(['understood']));
});

const look = (t: PlayTable, name: string): Derived => chars(t.sc.state, t.sc.lib, t.sc.find(name).id);
const has = (t: PlayTable, name: string, kws: KeywordId[]): boolean[] => kws.map((kw) => hasKeyword(look(t, name), kw));
const soldiers = (t: PlayTable): number => t.sc.state.zones.battlefield.filter((id) => chars(t.sc.state, t.sc.lib, id).subtypes.includes('Soldier')).length;
const nextTurn = (t: PlayTable): void => { const n = t.sc.state.turn.number; advance(t, (s) => s.turn.number > n && s.turn.step === 'main1'); };

describe('said of what was just put there', () => {
  it('several abilities, for as long as it is there', () => {
    const t = table([], [host('When ~ enters, put target creature card from a graveyard onto the battlefield under your control. That creature gains menace, deathtouch, and haste.')],
      { graveyards: [[creature('Test Elk', '{G}', 2, 2)], []] });
    t.cast(0, 'Test Host'); t.settle();
    expect(has(t, 'Test Elk', ['menace', 'deathtouch', 'haste'])).toEqual([true, true, true]);
    nextTurn(t);
    expect(has(t, 'Test Elk', ['menace', 'deathtouch', 'haste'])).toEqual([true, true, true]);
    expect(t.sc.find('Test Elk').zone).toBe('battlefield');
  });
  it('an ability and a type more', () => {
    const t = table([host("Whenever a creature you control dies, return that card to the battlefield under its owner's control with a +1/+1 counter on it. It has flying and is an Angel in addition to its other types."), creature('Test Elk', '{G}', 2, 2, { subtypes: ['Elk'] })],
      [written('Test Bolt', 'Instant', '{0}', '~ deals 2 damage to target creature.')]);
    t.cast(0, 'Test Bolt', aimAt(['Test Elk'])); t.settle();
    const elk = look(t, 'Test Elk');
    expect([elk.subtypes.includes('Elk'), elk.subtypes.includes('Angel'), elk.power, has(t, 'Test Elk', ['flying'])[0]]).toEqual([true, true, 3, true]);
  });
  it.each([[true, 'exile'], [false, 'graveyard']] as const)('a payment before it: paid %s', (paid, where) => {
    const t = table([host('At the beginning of your upkeep, you may pay {0}. If you do, return a creature card at random from your graveyard to the battlefield. It gains flying, trample, and haste. Exile that card at the beginning of your next end step. If it would leave the battlefield, exile it instead of putting it anywhere else.', '2/2')], [],
      { graveyards: [[creature('Test Elk', '{G}', 2, 2)], []], turn: { active: 1, step: 'end', priority: 1 } });
    advance(t, (s) => s.turn.active === 0 && s.turn.step === 'main1', say(paid));
    expect(has(t, 'Test Host', ['flying', 'haste'])).toEqual([false, false]);   // Never the card that says so.
    if (paid) expect(has(t, 'Test Elk', ['flying', 'trample', 'haste'])).toEqual([true, true, true]);
    nextTurn(t);
    expect([t.sc.find('Test Elk').zone, t.sc.find('Test Host').zone]).toEqual([where, 'battlefield']);
  });
});

describe('called off', () => {
  const hacker = host('Haste\nWhenever ~ deals combat damage to a player, you may draw a card. If you do, discard a card unless ~ entered this turn.', '2/2');
  it('the discard, on the turn it entered only', () => {
    const fresh = table([], [hacker, basic('Forest', 'Held')]);
    fresh.cast(0, 'Test Host'); fresh.settle();
    fight(fresh, [['Test Host', 1]], [], say(true));
    expect(fresh.hand(0)).toHaveLength(2);
    const old = table([hacker], [basic('Forest', 'Held')]);
    fight(old, [['Test Host', 1]], [], say(true));
    expect(old.hand(0)).toHaveLength(1);
    const declined = table([hacker], [basic('Forest', 'Held')]);
    fight(declined, [['Test Host', 1]], [], say(false));
    expect(declined.hand(0)).toHaveLength(1);
  });
  it.each([[true, true, 2], [true, false, 0], [false, false, 0]] as const)('tokens exiled at the end step: made %s, blessed %s', (made, blessed, left) => {
    const t = table([host('Whenever ~ attacks, you may pay {0}. If you do, create two 1/1 white Soldier creature tokens that are tapped and attacking. At the beginning of the next end step, exile those tokens unless you control an Elk.', '2/2'),
      ...(blessed ? [creature('Test Elk', '{G}', 2, 2, { subtypes: ['Elk'] })] : [])], []);
    fight(t, [['Test Host', 1]], [], say(made));
    expect(soldiers(t)).toBe(made ? 2 : 0);
    nextTurn(t);
    expect([soldiers(t), t.sc.find('Test Host').zone]).toEqual([left, 'battlefield']);
  });
});

// Nothing was made or aimed at, so "that token", "it" is nothing (CR 608.2c): never the attacker that asks.
describe('an offer declined leaves nothing to speak of', () => {
  it.each([
    'Whenever ~ attacks, you may pay {0}. If you do, create a 1/1 white Soldier creature token. Exile that token at the beginning of the next end step.',
    'Whenever ~ attacks, you may sacrifice a land. If you do, create a 1/1 white Soldier creature token. Sacrifice that token at end of combat.',
    'Whenever ~ attacks, you may put a creature card from your hand onto the battlefield. Sacrifice that creature at the beginning of the next end step.',
    'Whenever ~ attacks, you may discard a card. If you do, create a 1/1 white Soldier creature token. That token gains flying until end of turn.',
    'Whenever ~ attacks, you may discard a card. If you do, create a 1/1 white Soldier creature token. It gains flying and haste.',
    'Whenever ~ attacks, you may discard a card. If you do, create a 1/1 white Soldier creature token. Put a +1/+1 counter on that token.',
  ])('%s', (text) => {
    const t = table([host(text, '2/2'), basic('Forest', 'L')], [creature('Test Elk', '{G}', 2, 2)]);
    fight(t, [['Test Host', 1]], [], say(false));
    const now = t.sc.find('Test Host').zone === 'battlefield' ? [look(t, 'Test Host').power, has(t, 'Test Host', ['flying'])[0]] : null;
    nextTurn(t);
    expect([now, t.sc.find('Test Host').zone]).toEqual([[2, false], 'battlefield']);
  });
  // What was aimed at is there all the same, and the sentence about it is one of its own (CR 608.2c): it holds of the target, and never of the attacker.
  it('but a target stays what is spoken of', () => {
    const t = table([host('Whenever ~ attacks, you may pay {0}. If you do, double the power of target creature until end of turn. That creature gains flying until end of turn.', '2/2')], []);
    const u = table([host('Whenever ~ attacks, you may pay {0}. If you do, double the power of target creature until end of turn. That creature gains flying until end of turn.', '2/2'), creature('Test Elk', '{G}', 2, 2)], []);
    fight(t, [['Test Host', 1]], [], say(false));
    expect(has(t, 'Test Host', ['flying'])[0]).toBe(true);   // (The only creature there is the target.)
    fight(u, [['Test Host', 1]], [], both(aimAt(['Test Elk']), say(false)));
    expect([has(u, 'Test Host', ['flying'])[0], has(u, 'Test Elk', ['flying'])[0], look(u, 'Test Elk').power]).toEqual([false, true, 2]);
  });
  it('nor the creature that entered', () => {
    for (const paid of [true, false]) {
      const t = table([host("Whenever a nontoken creature you control enters, you may pay {0}. If you do, create a token that's a copy of that creature. It gains haste. Exile it at the beginning of the next end step.")], [creature('Test Elk', '{G}', 2, 2)]);
      t.cast(0, 'Test Elk', say(paid)); t.settle(say(paid));
      const elks = (): boolean[] => t.sc.state.zones.battlefield.filter((id) => chars(t.sc.state, t.sc.lib, id).name === 'Test Elk').map((id) => hasKeyword(chars(t.sc.state, t.sc.lib, id), 'haste'));
      expect(elks().sort()).toEqual(paid ? [false, true] : [false]);
      nextTurn(t);
      expect(elks()).toEqual([false]);
    }
  });
  it('nor the creature that died', () => {
    const t = table([host("Whenever a creature you control dies, you may pay {0}. If you do, reveal the top card of your library. If it's a creature card, put it onto the battlefield. Otherwise, put it into your graveyard."), creature('Test Elk', '{G}', 2, 2)], [written('Test Bolt', 'Instant', '{0}', '~ deals 2 damage to target creature.')]);
    t.cast(0, 'Test Bolt', both(aimAt(['Test Elk']), say(false))); t.settle(say(false));
    expect(t.sc.find('Test Elk').zone).toBe('graveyard');
  });
});

it('"there are three counters on it" after counters put on the card itself', () => {
  const t = table([host('Whenever you cast a spell, put a charge counter on ~. Then if there are two or more charge counters on it, sacrifice it.')], [creature('Test Elk', '{G}', 2, 2), creature('Test Cow', '{G}', 2, 2)]);
  t.cast(0, 'Test Elk'); t.settle();
  expect(t.sc.find('Test Host').zone).toBe('battlefield');
  t.cast(0, 'Test Cow'); t.settle();
  expect([t.sc.find('Test Host').zone, t.sc.find('Test Cow').zone]).toEqual(['graveyard', 'battlefield']);
});

it('"if there are cards exiled with ~, put them into their owner\'s graveyard, then ~ deals that much damage": as many as went there', () => {
  const t = table([host("When ~ enters, draw a card.\nWhenever you cast a spell, exile the top card of your library. You may play that card for as long as it remains exiled.\nAt the beginning of your end step, if there are cards exiled with ~, put them into their owner's graveyard, then ~ deals that much damage to each opponent.")],
    [creature('Test Elk', '{G}', 2, 2), creature('Test Cow', '{G}', 2, 2)]);
  const before = t.life(1);
  t.cast(0, 'Test Elk'); t.settle(); t.cast(0, 'Test Cow'); t.settle();
  expect(t.sc.state.zones.exile).toHaveLength(2);
  nextTurn(t);
  expect([before - t.life(1), t.sc.state.zones.exile.length]).toEqual([2, 0]);
  nextTurn(t); nextTurn(t);   // Nothing there at the next end step of theirs.
  expect(before - t.life(1)).toBe(2);
});
