// One permanent, or one counter, pays for one part of a cost (CR 118.3): what was given up for mana
// (CR 601.2g) is not there any more when the rest of the cost is paid (CR 601.2h).
import { describe, expect, it } from 'vitest';
import { clone } from './clone.js';
import { legalActions } from './engine.js';
import { playTable, readCard, say, type Chooser, type PlayTable } from './testing/play.js';
import { placed, type CardSpec } from './testing/scenario.js';
import { setMany } from './swarm.js';

const coin = (name: string): CardSpec => readCard(name, 'Artifact', '{1}', '{T}, Sacrifice this artifact: Add one mana of any color.');
const dork = (name: string): CardSpec => readCard(name, 'Creature — Elf', '{G}', '{T}: Add {G}.', '1/1');
const seed = (name: string): CardSpec => readCard(name, 'Creature — Plant', '{G}', 'Sacrifice this creature: Add {G}.', '1/1');
const plain = (name: string, type = 'Creature — Cat'): CardSpec => readCard(name, type, '{1}', '', type.startsWith('Creature') ? '1/1' : undefined);
const maker = (cost: string, type = 'Artifact'): CardSpec => readCard('Maker', type, '{1}', cost + ': You gain 1 life.', type.startsWith('Creature') ? '1/1' : undefined);

const table = (...mine: CardSpec[]): PlayTable => playTable({ pools: ['', ''], battlefield: [mine.map((c) => placed(c, {})), []] });
const offered = (t: PlayTable, name = 'Maker', ability = 0): boolean => legalActions(t.sc.state, t.sc.lib, 0).some((h) => h.action.t === 'activate' && h.action.obj === t.sc.id(name) && h.action.ability === ability);
const start = 40;
const left = (t: PlayTable): string[] => t.names(t.sc.state.zones.battlefield).sort();

/** Activates it with the defaults. Where it is not offered, there is no way to pay it either, and taking it back leaves everything as it was. */
function plays(t: PlayTable, choose?: Chooser): boolean {
  const before = t.life(0);
  if (!offered(t)) {
    // It may be begun, since mana can be made by hand (CR 605.3a), but no payment is proposed.
    t.d.act(0, { t: 'activate', obj: t.sc.id('Maker'), ability: 0 });
    for (let p = t.sc.state.pending?.prompts[0]; p && p.body.k !== 'pay'; p = t.sc.state.pending?.prompts[0]) t.d.act(0, { t: 'answer', prompt: p.id, answer: p.default });
    const pay = t.sc.state.pending?.prompts[0]?.body;
    expect(pay?.k === 'pay' ? pay.plan : 'not asked').toBeNull();
    t.d.act(0, { t: 'cancel' });
    return false;
  }
  t.activate(0, 'Maker', 0, choose);
  expect(t.life(0)).toBe(before + 1);
  return true;
}

describe('one permanent for mana and for the rest of a cost', () => {
  it.each<[string, string, CardSpec[], CardSpec]>([
    ['sacrificed for mana and sacrificed', '{1}, Sacrifice another artifact', [coin('Coin')], plain('Cog', 'Artifact')],
    ['tapped for mana and tapped', '{1}, Tap an untapped creature you control', [dork('Dork')], plain('Cat')],
    ['sacrificed for mana and returned', "{1}, Return a creature you control to its owner's hand", [seed('Seed')], plain('Cat')],
    ['sacrificed for mana and exiled', '{1}, Exile a creature you control', [seed('Seed')], plain('Cat')],
  ])('%s: refused with one, paid with two', (_name, cost, one, more) => {
    const alone = table(maker(cost), ...one);
    const was = left(alone);
    expect(plays(alone)).toBe(false);
    expect(left(alone)).toStrictEqual(was);
    // Whichever of the two is found first.
    for (const both of [[...one, more], [more, ...one]]) expect(plays(table(maker(cost), ...both))).toBe(true);
  });

  it('one that is tapped and sacrificed for mana is one creature less, not two', () => {
    const both = readCard('Husk', 'Creature — Plant', '{1}', '{T}, Sacrifice this creature: Add {C}.', '1/1');
    const cost = '{1}, Tap an untapped creature you control';
    expect(plays(table(maker(cost), both))).toBe(false);
    const t = table(maker(cost), both, plain('Cat'));
    expect(plays(t)).toBe(true);
    expect([left(t), t.sc.find('Cat').status.tapped]).toStrictEqual([['Cat', 'Maker'], true]);
  });

  it('two that are alike: both are used', () => {
    const t = table(maker('{1}, Sacrifice another artifact'), coin('Coin 1'), coin('Coin 2'));
    expect(plays(t)).toBe(true);
    expect(left(t)).toStrictEqual(['Maker']);
  });

  it('two mana and a sacrifice take three', () => {
    const cost = '{2}, Sacrifice another artifact';
    expect(plays(table(maker(cost), coin('Coin 1'), coin('Coin 2')))).toBe(false);
    const t = table(maker(cost), coin('Coin 1'), coin('Coin 2'), coin('Coin 3'));
    expect(plays(t)).toBe(true);
    expect(left(t)).toStrictEqual(['Maker']);
  });

  it('the one chosen is not used for mana, whichever it is', () => {
    for (const name of ['Coin 1', 'Coin 2']) {
      const t = table(maker('{1}, Sacrifice another artifact'), coin('Coin 1'), coin('Coin 2'), plain('Cog', 'Artifact'));
      expect(plays(t, (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [t.sc.id(name)] } : undefined))).toBe(true);
      expect(left(t)).toStrictEqual(['Cog', 'Maker']);
    }
  });

  it('a counter removed for mana is not there to remove', () => {
    const cost = 'Remove a charge counter from this artifact';
    const both = (n: number): PlayTable => {
      const t = table(readCard('Maker', 'Artifact', '{1}', '{1}, ' + cost + ': You gain 1 life.\n' + cost + ': Add {C}.'));
      t.sc.find('Maker').counters.charge = n;
      return t;
    };
    expect(plays(both(1))).toBe(false);
    const t = both(2);
    expect(plays(t)).toBe(true);
    expect(t.sc.find('Maker').counters.charge ?? 0).toBe(0);
  });

  it('two abilities that take the same counters: what one may not use is there for the other', () => {
    const take = 'Remove a charge counter from this artifact';
    const store = readCard('Maker', 'Artifact', '{1}', '{G}{G}{G}{C}{C}{C}, ' + take + ': You gain 1 life.\n' + take + ': Add {G}.\n' + take + ': Add {C}.');
    const t = table(store, readCard('Thorn', 'Artifact', '{1}', '{T}, Pay 2 life: Add {G}.'));
    t.sc.find('Maker').counters.charge = 6;
    t.activate(0, 'Maker', 0);
    expect([t.life(0), t.sc.find('Maker').counters.charge ?? 0]).toStrictEqual([start - 2 + 1, 0]);
  });

  it('a source that sacrifices itself for mana does not also sacrifice itself for the cost', () => {
    const text = '{1}, Sacrifice this artifact: You gain 1 life.\n{T}, Sacrifice this artifact: Add {C}.';
    expect(plays(table(readCard('Maker', 'Artifact', '{1}', text)))).toBe(false);
    expect(plays(table(readCard('Maker', 'Artifact', '{1}', text), coin('Coin')))).toBe(true);
  });

  it('tapped for mana and then sacrificed is allowed: tapping did not use it up (CR 601.2g, 601.2h)', () => {
    const t = table(maker('{1}, Sacrifice a creature'), dork('Dork'));
    expect(plays(t)).toBe(true);
    expect(left(t)).toStrictEqual(['Maker']);
  });
});

describe('other payments', () => {
  it('a kicker that is a sacrifice', () => {
    const spell = readCard('Volley', 'Sorcery', '{R}', 'Kicker—Sacrifice an artifact.\nYou gain 2 life. If this spell was kicked, you gain 5 life instead.');
    const t = playTable({ pools: ['', ''], battlefield: [[placed(coin('Coin 1'), {}), placed(coin('Coin 2'), {})], []], hands: [[spell], []] });
    const alone = playTable({ pools: ['', ''], battlefield: [[placed(coin('Coin 1'), {})], []], hands: [[spell], []] });
    t.cast(0, 'Volley', say(true));
    expect([t.life(0) - start, left(t)]).toStrictEqual([5, []]);
    // With one, it can only be cast without the kicker.
    alone.d.act(0, { t: 'cast', obj: alone.sc.id('Volley'), face: 'front' });
    for (let p = alone.sc.state.pending?.prompts[0]; p && p.body.k !== 'pay'; p = alone.sc.state.pending?.prompts[0]) alone.d.act(0, { t: 'answer', prompt: p.id, answer: p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : p.default });
    expect(alone.sc.state.pending?.prompts[0]?.body).toMatchObject({ k: 'pay', plan: null });
    alone.d.act(0, { t: 'cancel' });
    alone.cast(0, 'Volley', say(false));
    expect([alone.life(0) - start, left(alone)]).toStrictEqual([2, []]);
  });

  it('"you may pay {1} and sacrifice an artifact"', () => {
    const spell = readCard('Offer', 'Sorcery', '{0}', 'You may pay {1} and sacrifice an artifact. If you do, you gain 5 life.');
    const on = (...mine: CardSpec[]): PlayTable => playTable({ pools: ['', ''], battlefield: [mine.map((c) => placed(c, {})), []], hands: [[spell], []] });
    const one = on(coin('Coin 1'));
    one.cast(0, 'Offer', say(true));
    expect([one.life(0) - start, left(one)]).toStrictEqual([0, ['Coin 1']]);
    const two = on(coin('Coin 1'), coin('Coin 2'));
    two.cast(0, 'Offer', say(true));
    expect([two.life(0) - start, left(two)]).toStrictEqual([5, []]);
  });

  it('a plan made by hand that uses the chosen permanent is refused before anything is paid', () => {
    const t = table(maker('{1}, Sacrifice another artifact'), coin('Coin 1'), coin('Coin 2'));
    const chosen = t.sc.id('Coin 1');
    t.d.act(0, { t: 'activate', obj: t.sc.id('Maker'), ability: 0 });
    for (let p = t.sc.state.pending?.prompts[0]; p && p.body.k !== 'pay'; p = t.sc.state.pending?.prompts[0]) t.d.act(0, { t: 'answer', prompt: p.id, answer: p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [chosen] } : p.default });
    const pay = t.sc.state.pending!.prompts[0]!;
    if (pay.body.k !== 'pay' || !pay.body.plan) throw new Error('no plan proposed');
    expect(pay.body.plan.taps.map((x) => x.source)).toStrictEqual([t.sc.id('Coin 2')]);
    const plan = clone(pay.body.plan);
    plan.taps[0]!.source = chosen;
    expect(t.d.refuse(0, { t: 'answer', prompt: pay.id, answer: { k: 'pay', plan } })).toContain('another part of the same cost');
    expect(left(t)).toStrictEqual(['Coin 1', 'Coin 2', 'Maker']);
    t.settle();
    expect(left(t)).toStrictEqual(['Maker']);
  });
});

describe('a stack of tokens counts as what it stands for (swarm.ts)', () => {
  const stack = (many: number, cost: string): PlayTable => {
    const t = table(maker(cost), coin('Gem'));
    setMany(t.sc.find('Gem'), many);
    return t;
  };
  it('one of them for mana and another for the sacrifice', () => {
    expect(offered(stack(1, '{1}, Sacrifice another artifact'))).toBe(false);
    expect(offered(stack(2, '{1}, Sacrifice another artifact'))).toBe(true);
  });
});
