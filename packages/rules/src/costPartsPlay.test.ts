// Costs of more kinds: "unattach ~", "discard a card with mana value X" (X is one of the mana values there are
// to give), things given together that share a name or a color or have none in common, one of each of three.
import { describe, expect, it } from 'vitest';
import { playableActions } from './casting.js';
import { decide, newMemory } from './bot/index.js';
import type { PlayTable } from './testing/play.js';
import { aimAt, playTable, readCard, readings, written } from './testing/play.js';
import { creature } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';
import type { SeatView } from './contracts.js';
import { viewFor } from './view.js';

const canUse = (t: PlayTable, name: string): boolean => playableActions(t.sc.state, t.sc.lib, 0).some((h) => h.obj === t.sc.id(name) && h.action.t === 'activate');
const relic = (cost: string, effect = 'You gain 1 life.') => readCard('Test Relic', 'Artifact', '{1}', cost + ': ' + effect);
const thing = (name: string, cost: string, type = 'Artifact') => written(name, type, cost, '');
/** Equips the blade to a creature, by whatever number its equip ability has. */
const equip = (t: PlayTable, to: string): void => {
  const h = playableActions(t.sc.state, t.sc.lib, 0).find((x) => x.obj === t.sc.id('Test Blade') && x.action.t === 'activate');
  if (h?.action.t !== 'activate') throw new Error('no equip');
  t.activate(0, 'Test Blade', h.action.ability, aimAt([to]));
};
const zoneOf = (t: PlayTable, name: string): string => t.sc.find(name).zone;

describe('"unattach ~" (CR 701.3d)', () => {
  const blade = readCard('Test Blade', 'Artifact — Equipment', '{1}', 'Unattach ~: Tap target creature.\nEquip {1}');
  it('only while it is attached, and it comes off', () => {
    const t = playTable({ battlefield: [[blade, creature('Test Elk', '{1}', 2, 2)], [creature('Test Wolf', '{1}', 2, 2)]] });
    expect(playableActions(t.sc.state, t.sc.lib, 0).filter((h) => h.obj === t.sc.id('Test Blade') && h.action.t === 'activate')).toHaveLength(1);
    equip(t, 'Test Elk');
    t.activate(0, 'Test Blade', 0, aimAt(['Test Wolf']));
    expect([t.sc.state.objects[t.sc.id('Test Wolf')]?.status.tapped, t.sc.state.objects[t.sc.id('Test Blade')]?.attachedTo]).toEqual([true, null]);
    expect(() => t.d.act(0, { t: 'activate', obj: t.sc.id('Test Blade'), ability: 0 })).toThrow();
  });
});

describe('"with mana value X" in a cost (CR 107.3a, 601.2b)', () => {
  const table = (): PlayTable => playTable({ battlefield: [[relic('Discard a card with mana value X', 'You gain X life.')], []], hands: [[thing('Test Two', '{2}'), thing('Test Five', '{5}')], []] });
  it('X is one of the mana values in the hand, and that card is discarded', () => {
    const t = table();
    t.activate(0, 'Test Relic', 0, (p) => (p.body.k === 'x' ? { k: 'x', x: 5 } : undefined));
    const asked = t.asked.find((p) => p.body.k === 'x');
    expect(asked?.body).toEqual({ k: 'x', min: 2, max: 5, only: [2, 5] });
    expect(asked?.private).toBe(true);
    expect([t.life(0), zoneOf(t, 'Test Five'), zoneOf(t, 'Test Two')]).toEqual([45, 'graveyard', 'hand']);
  });
  it('no value in between', () => {
    expect(() => table().activate(0, 'Test Relic', 0, (p) => (p.body.k === 'x' ? { k: 'x', x: 3 } : undefined))).toThrow(/X can be 2 or 5/);
  });
  it('not with an empty hand', () => expect(canUse(playTable({ battlefield: [[relic('Discard a card with mana value X', 'You gain X life.')], []] }), 'Test Relic')).toBe(false));
  it('with {X} beside it: only what can be paid', () => {
    const t = playTable({ pools: ['RR', ''], battlefield: [[relic('{X}, Discard a card with mana value X', 'You gain X life.')], []], hands: [[thing('Test Two', '{2}'), thing('Test Five', '{5}')], []] });
    t.activate(0, 'Test Relic', 0);
    expect([t.life(0), zoneOf(t, 'Test Two'), t.sc.state.players[0]?.pool.length]).toEqual([42, 'graveyard', 0]);
  });
  it('the computer player answers with a value there is', () => {
    const t = table();
    t.d.act(0, { t: 'activate', obj: t.sc.id('Test Relic'), ability: 0 });
    const a = decide(viewFor(t.sc.state, t.sc.lib, 0) as SeatView, Object.assign(newMemory(), { stopsSet: true }), { level: 'steady', own: () => undefined, dice: () => 0.5 });
    expect(a?.t === 'answer' && a.answer.k === 'x' && [2, 5].includes(a.answer.x)).toBe(true);
  });
});

describe('things given together', () => {
  const hand = [thing('Test A', '{1}'), thing('Test A', '{1}'), thing('Test B', '{1}')];
  const play = (cost: string, cards: typeof hand, objs?: number[]): PlayTable => {
    const t = playTable({ battlefield: [[relic(cost)], []], hands: [cards, []] });
    const ids = t.hand(0);
    if (canUse(t, 'Test Relic')) t.activate(0, 'Test Relic', 0, (p) => (objs && p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: objs.map((i) => ids[i] as string) } : undefined));
    return t;
  };
  it('with the same name', () => {
    expect(play('Discard two cards with the same name', hand).hand(0)).toHaveLength(1);
    expect(play('Discard two cards with the same name', hand.slice(1)).hand(0)).toHaveLength(2);
    expect(() => play('Discard two cards with the same name', hand, [0, 2])).toThrow(/choices shown/);
  });
  it('with different names', () => {
    expect(play('Discard two cards with different names', hand).life(0)).toBe(41);
    expect(play('Discard two cards with different names', hand.slice(0, 2)).life(0)).toBe(40);
    expect(() => play('Discard two cards with different names', hand, [0, 1])).toThrow(/same name/);
  });
  it('that share a color, which stay in the hand', () => {
    const cards = [creature('Test Red', '{R}', 1, 1), creature('Test Both', '{R}{G}', 1, 1), creature('Test Blue', '{U}', 1, 1)];
    const t = play('Reveal two cards from your hand that share a color', cards);
    expect([t.life(0), t.hand(0).length]).toEqual([41, 3]);
    expect(play('Reveal two cards from your hand that share a color', cards.slice(1)).life(0)).toBe(40);
  });
});

it('one of each of three: no permanent stands for two of them (CR 118.3)', () => {
  const cost = 'Sacrifice a red creature, a green creature, and a white creature';
  const both = creature('Test Both', '{R}{G}', 1, 1);
  const few = playTable({ battlefield: [[relic(cost), both, creature('Test White', '{W}', 1, 1)], []] });
  expect(canUse(few, 'Test Relic')).toBe(false);
  const t = playTable({ battlefield: [[relic(cost), both, creature('Test White', '{W}', 1, 1), creature('Test Red', '{R}', 1, 1)], []] });
  t.activate(0, 'Test Relic', 0);
  expect([t.life(0), zoneOf(t, 'Test Both'), zoneOf(t, 'Test White'), zoneOf(t, 'Test Red')]).toEqual([41, 'graveyard', 'graveyard', 'graveyard']);
});
it('"an artifact, creature, or land", "a black or artifact creature"', () => {
  const t = playTable({ battlefield: [[relic('Sacrifice a black or artifact creature'), creature('Test Black', '{B}', 1, 1), creature('Test White', '{W}', 1, 1)], []] });
  t.activate(0, 'Test Relic', 0);
  expect([zoneOf(t, 'Test Black'), zoneOf(t, 'Test White'), zoneOf(t, 'Test Relic')]).toEqual(['graveyard', 'battlefield', 'battlefield']);
  expect(canUse(t, 'Test Relic')).toBe(false);
});
it('"sacrifice an Equipment attached to ~": no other Equipment', () => {
  const smith = readCard('Test Smith', 'Creature — Human', '{1}', 'Sacrifice an Equipment attached to ~: You gain 1 life.', '1/1');
  const t = playTable({ battlefield: [[smith, readCard('Test Blade', 'Artifact — Equipment', '{1}', 'Equip {1}')], []] });
  expect(canUse(t, 'Test Smith')).toBe(false);
  equip(t, 'Test Smith');
  t.activate(0, 'Test Smith', 0);
  expect([t.life(0), zoneOf(t, 'Test Blade')]).toEqual([41, 'graveyard']);
});
it('"remove X time counters from ~ and exile it"', () => {
  const t = playTable({ battlefield: [[relic('{T}, Remove X time counters from ~ and exile it', 'You gain X life.')], []] });
  t.sc.state.objects[t.sc.id('Test Relic')]!.counters.time = 3;
  t.activate(0, 'Test Relic', 0, (p) => (p.body.k === 'x' ? { k: 'x', x: 2 } : undefined));
  expect([t.life(0), zoneOf(t, 'Test Relic')]).toEqual([42, 'exile']);
});
it('says them', () => {
  expect(explainAbility(relic('Discard three cards with different names').extra[0]!)).toContain('with different names');
  expect(explainAbility(relic('Unattach ~').extra[0]!)).toContain('Unattach ~');
});
it.each(['Discard two cards with the same color', 'Unattach a creature', 'Sacrifice a red creature, a green creature, and a happy one', 'Discard a card with mana value Y'])('not: %s', (cost) => {
  expect(readings(written('Test Odd', 'Artifact', '{1}', cost + ': You gain 1 life.'))).not.toEqual(['understood']);
});

describe('an ability that names the Equipment giving it (CR 201.5a)', () => {
  const table = (text: string): PlayTable => {
    const t = playTable({ battlefield: [[readCard('Test Torch', 'Artifact — Equipment', '{1}', 'Equipped creature has "' + text + '"\nEquip {0}'), creature('Test Elk', '{1}', 3, 3)], [creature('Test Wolf', '{1}', 2, 2)]] });
    t.sc.state.objects[t.sc.id('Test Torch')]!.attachedTo = { obj: t.sc.id('Test Elk') };
    return t;
  };
  const use = (t: PlayTable, ...aims: Parameters<typeof aimAt>): void => {
    const h = playableActions(t.sc.state, t.sc.lib, 0).find((x) => x.obj === t.sc.id('Test Elk') && x.action.t === 'activate');
    if (h?.action.t !== 'activate') throw new Error('nothing to activate');
    t.activate(0, 'Test Elk', h.action.ability, aimAt(...aims));
  };
  it('the Equipment is sacrificed and deals the damage', () => {
    const t = table('{T}, Sacrifice Test Torch: Test Torch deals 2 damage to any target.');
    use(t, [1]);
    expect([t.life(1), zoneOf(t, 'Test Torch'), zoneOf(t, 'Test Elk')]).toEqual([38, 'graveyard', 'battlefield']);
    expect(t.sc.state.objects[t.sc.id('Test Elk')]?.status.tapped).toBe(true);
  });
  it('the Equipment comes off, deals the damage and goes back to the hand', () => {
    const t = table("{T}, Unattach Test Torch: It deals 1 damage to any target. Return Test Torch to its owner's hand.");
    use(t, [1]);
    expect([t.life(1), zoneOf(t, 'Test Torch'), zoneOf(t, 'Test Elk')]).toEqual([39, 'hand', 'battlefield']);
  });
  it('"this creature" beside it is the creature', () => {
    const t = table('{T}, Unattach Test Torch: This creature deals damage equal to its power to any target.');
    use(t, [1]);
    expect([t.life(1), t.sc.state.objects[t.sc.id('Test Torch')]?.attachedTo, zoneOf(t, 'Test Elk')]).toEqual([37, null, 'battlefield']);
  });
  it.each(['{T}: This creature deals 1 damage to any target. Return Test Torch to its owner\'s hand.', '{T}, Remove a charge counter from Test Torch: Draw a card.', 'Whenever this creature attacks, sacrifice Test Torch.'])('left by hand: %s', (text) => {
    expect(readings(written('Test Torch', 'Artifact — Equipment', '{1}', 'Equipped creature has "' + text + '"'))).not.toEqual(['understood']);
  });
});
