// Swarms: one token that stands for many (swarm.ts), with invented cards read from their text.
import { describe, expect, it } from 'vitest';
import type { Action } from './actions.js';
import { goOn } from './engine.js';
import type { GameObject, Seat } from './state.js';
import { howMany, stamp, tally } from './state.js';
import { clone } from './clone.js';
import { LOOSE, gather, separate, setMany } from './swarm.js';
import { driver, everyoneStopsEverywhere } from './testing/harness.js';
import { readCard } from './testing/play.js';
import { basic, creature, expectInvariants, scenario, type CardSpec } from './testing/scenario.js';
import { chars } from './characteristics.js';
import { viewFor } from './view.js';

const kiln = readCard('Frog Kiln', 'Artifact', '{1}', '{0}: Create a 1/1 green Frog creature token.');
const oven = readCard('Frog Oven', 'Artifact', '{1}', 'Sacrifice a creature: Each opponent loses 1 life.');
const count = readCard('Pond Census', 'Artifact', '{1}', '{0}: You gain 1 life for each creature you control.');
const totem = readCard('Pond Totem', 'Enchantment', '{1}', 'Creatures you control get +1/+1.');
const mourner = readCard('Pond Mourner', 'Enchantment', '{1}', 'Whenever a creature dies, each opponent loses 1 life.');
const edict = readCard('Small Toll', 'Artifact', '{1}', '{0}: Target player sacrifices a creature.');
const sweep = readCard('Dry Season', 'Artifact', '{1}', '{0}: Destroy all creatures.');
const mirror = readCard('Pond Mirror', 'Artifact', '{1}', '{0}: Create a number of 1/1 green Frog creature tokens equal to the number of creatures you control.');
const cradle = readCard('Pond Cradle', 'Artifact', '{1}', '{0}: Add {G} for each creature you control.');
const stinger = readCard('Dart', 'Artifact', '{1}', '{0}: This artifact deals 1 damage to target creature.');
const BIG = 2_000_000_000;

function table(cards: CardSpec[], many: number, theirs: CardSpec[] = []) {
  const libraries = [0, 1].map(() => Array.from({ length: 30 }, () => basic('Forest')));
  const sc = scenario({ libraries, battlefield: [[kiln, ...cards], theirs], life: [40, 40] });
  everyoneStopsEverywhere(sc.state);
  const d = driver(sc);
  const settle = (): void => {
    for (let i = 0; i < 1000; i++) {
      const p = sc.state.pending?.prompts[0];
      if (p) d.act(p.seat, { t: 'answer', prompt: p.id, answer: p.default });
      else if (sc.state.zones.stack.length > 0 && sc.state.turn.priority !== null) d.pass(sc.state.turn.priority);
      else return;
    }
  };
  const begin = (name: string): void => {
    const id = sc.id(name);
    d.act(0, viewFor(sc.state, sc.lib, 0).myActions.find((h) => (h.action.t === 'activate' || h.action.t === 'manaAbility') && h.obj === id)!.action as Action);
  };
  const use = (name: string): void => { begin(name); settle(); };
  const frogs = (): GameObject[] => sc.state.zones.battlefield.map((id) => sc.state.objects[id]!).filter((o) => o.kind === 'token');
  const swarm = (): GameObject => frogs().find((o) => howMany(o) > 1)!;
  use('Frog Kiln');
  if (many > 1) setMany(frogs()[0]!, many);
  // As if it had been there since the turn began, so that it can attack.
  frogs()[0]!.controlSinceTurn = -1;
  return { sc, d, settle, begin, use, frogs, swarm, life: (s: Seat) => sc.state.players[s]!.life };
}

describe('a swarm of tokens', () => {
  it('comes from a loop repeated two billion times, in one step', () => {
    const t = table([], 1);
    t.use('Frog Kiln');
    t.use('Frog Kiln');
    const offer = viewFor(t.sc.state, t.sc.lib, 0).loop!;
    // (Less the three there are, and the kiln.)
    expect(offer.max).toBe(Number.MAX_SAFE_INTEGER - 4);
    t.d.act(0, { t: 'loop', id: offer.id, times: BIG });
    const p = t.sc.state.pending!.prompts[0]!;
    t.d.act(1, { t: 'answer', prompt: p.id, answer: { k: 'yesNo', yes: true } });
    for (let r = goOn(t.sc.state, t.sc.lib); r; r = goOn(t.sc.state, t.sc.lib)) t.sc.state = r.state;
    expect(tally(t.frogs())).toBe(BIG + 3);
    // Some are left on their own, and the whole is a small thing to send.
    expect(t.frogs().length).toBeLessThan(40);
    const view = viewFor(t.sc.state, t.sc.lib, 1);
    expect(view.battlefield.filter((o) => (o.many ?? 1) > 1)).toHaveLength(1);
    expect(JSON.stringify(view).length).toBeLessThan(100_000);
    expect(t.sc.state.turn.log!.tokensCreated![0]).toBe(BIG + 3);
    expectInvariants(t.sc.state, t.sc.lib);
  });

  it('goes up to the highest number that can be counted, and every count stays right there', () => {
    const MOST = Number.MAX_SAFE_INTEGER;
    const t = table([oven, count, mirror, stinger, totem], 1, [creature('Wall', '{1}', 0, 9)]);
    t.use('Frog Kiln');
    t.use('Frog Kiln');
    const offer = viewFor(t.sc.state, t.sc.lib, 0).loop!;
    t.d.act(0, { t: 'loop', id: offer.id, times: offer.max });
    t.d.act(1, { t: 'answer', prompt: t.sc.state.pending!.prompts[0]!.id, answer: { k: 'yesNo', yes: true } });
    for (let r = goOn(t.sc.state, t.sc.lib); r; r = goOn(t.sc.state, t.sc.lib)) t.sc.state = r.state;
    // With the seven others the table is full.
    expect([tally(t.frogs()), tally(t.sc.state.zones.battlefield.map((id) => t.sc.state.objects[id]!))]).toEqual([MOST - 7, MOST]);
    // One fewer is one fewer, also of so many.
    t.use('Frog Oven');
    expect([tally(t.frogs()), t.life(1)]).toEqual([MOST - 8, 39]);
    // Nothing goes past it: as many again, and life for each of them, which can still be lost one by one.
    t.use('Pond Mirror');
    expect(tally(t.frogs())).toBeGreaterThan(MOST - 8);
    expect(t.frogs().every((o) => Number.isSafeInteger(howMany(o)))).toBe(true);
    t.use('Pond Census');
    expect(t.life(0)).toBe(MOST);
    expectInvariants(t.sc.state, t.sc.lib);
  });

  it('attacks for more than can be counted: each still deals its own damage', () => {
    const t = table([totem], Number.MAX_SAFE_INTEGER, [creature('Wall', '{1}', 0, 9)]);
    for (let i = 0; i < 20 && t.sc.state.pending?.prompts[0]?.body.k !== 'attackers'; i++) t.d.pass(t.sc.state.turn.priority!);
    t.d.act(0, { t: 'answer', prompt: t.sc.state.pending!.prompts[0]!.id, answer: { k: 'attackers', attacks: [{ id: t.swarm().id, target: { player: 1 } }] } });
    for (let i = 0; i < 30 && t.sc.state.stage === 'playing'; i++) {
      const p = t.sc.state.pending?.prompts[0];
      if (p) t.d.act(p.seat, { t: 'answer', prompt: p.id, answer: p.default }); else t.d.pass(t.sc.state.turn.priority!);
    }
    expect([t.sc.state.stage, t.sc.state.result?.winners]).toEqual(['over', [0]]);
    const hit = t.sc.state.events.map((e) => e.e).find((e) => e.k === 'damage' && e.shares !== undefined);
    expect(hit?.k === 'damage' && hit.shares?.every(([each]) => each <= 2) && hit.shares.some(([each]) => each === 2)).toBe(true);
  });

  it('goes with the tokens it was made like: all of them are exiled at the end step', () => {
    const smith = readCard('Brief Kiln', 'Artifact', '{1}', '{0}: Create a 1/1 green Frog creature token. Exile it at the beginning of the next end step.');
    const t = table([smith], 1);
    for (let i = 0; i < 3; i++) t.use('Brief Kiln');
    const offer = viewFor(t.sc.state, t.sc.lib, 0).loop!;
    t.d.act(0, { t: 'loop', id: offer.id, times: 1_000_000 });
    t.d.act(1, { t: 'answer', prompt: t.sc.state.pending!.prompts[0]!.id, answer: { k: 'yesNo', yes: true } });
    for (let r = goOn(t.sc.state, t.sc.lib); r; r = goOn(t.sc.state, t.sc.lib)) t.sc.state = r.state;
    expect(tally(t.frogs())).toBe(1_000_004);
    for (let i = 0; i < 400 && t.sc.state.turn.active === 0 && t.frogs().length > 1; i++) {
      const p = t.sc.state.pending?.prompts[0];
      if (p) t.d.act(p.seat, { t: 'answer', prompt: p.id, answer: p.default });
      else t.d.pass(t.sc.state.turn.priority!);
    }
    // Only the one the other kiln made is left.
    expect(tally(t.frogs())).toBe(1);
    expectInvariants(t.sc.state, t.sc.lib);
  });

  it('is counted for as many as it is', () => {
    const t = table([count], BIG);
    t.use('Pond Census');
    expect(t.life(0)).toBe(40 + BIG);
  });

  it('is made when an instruction makes more than are made one by one', () => {
    const t = table([mirror], 5000);
    t.use('Pond Mirror');
    expect(tally(t.frogs())).toBe(10_000);
    expect(t.frogs().length).toBeLessThanOrEqual(102 + LOOSE);
    expect(t.sc.state.turn.log!.tokensCreated![0]).toBe(5001);
    // What is said of it says how many, for the match statistics.
    expect(t.sc.state.events.reduce((n, { e }) => n + (e.k === 'created' ? e.many ?? 1 : 0), 0)).toBe(5001);
    expectInvariants(t.sc.state, t.sc.lib);
  });

  it('fills a pool only so far', () => {
    const t = table([cradle], BIG);
    t.use('Pond Cradle');
    expect(t.sc.state.players[0]!.pool).toHaveLength(1000);
  });

  it('gives one of its own to a cost, a target or an edict, and stays', () => {
    const t = table([oven, stinger], BIG);
    t.begin('Frog Oven');
    t.settle();
    expect(tally(t.frogs())).toBe(BIG - 1);
    expect(t.life(1)).toBe(39);
    t.use('Dart');
    expect(tally(t.frogs())).toBe(BIG - 2);
    expectInvariants(t.sc.state, t.sc.lib);
    const u = table([edict], BIG);
    u.begin('Small Toll');
    const p = u.sc.state.pending!.prompts[0]!;
    u.d.act(0, { t: 'answer', prompt: p.id, answer: { k: 'targets', chosen: [[{ player: 0 }]] } });
    u.settle();
    expect(tally(u.frogs())).toBe(BIG - 1);
  });

  it('dies as one, triggers a hundred times and says that it should be more', () => {
    const t = table([mourner, sweep], BIG);
    t.use('Dry Season');
    expect(t.frogs()).toHaveLength(0);
    expect(t.sc.state.turn.log!.creaturesDied[0]).toBe(BIG);
    expect(t.life(1)).toBeLessThanOrEqual(0);
    expect(t.sc.state.events.some((e) => e.e.k === 'note' && e.e.text.includes('Pond Mourner triggers 100 times'))).toBe(true);
  });

  it('attacks as one for the power of all, and a blocker stops one of them', () => {
    for (const [many, left] of [[BIG - LOOSE, null], [10, 40 - 9 * 2]] as const) {
      // (As many as LOOSE stay beside it, and do not attack here.)
      const t = table([totem], many + LOOSE, [creature('Wall', '{1}', 0, 9)]);
      for (let i = 0; i < 20 && t.sc.state.pending?.prompts[0]?.body.k !== 'attackers'; i++) t.d.pass(t.sc.state.turn.priority!);
      const ask = t.sc.state.pending!.prompts[0]!;
      const id = t.swarm().id;
      t.d.act(0, { t: 'answer', prompt: ask.id, answer: { k: 'attackers', attacks: [{ id, target: { player: 1 } }] } });
      expect(t.sc.state.turn.log!.attackedWith[0]).toBe(many);
      expect(t.sc.state.events.flatMap(({ e }) => (e.k === 'attack' ? [e.many] : []))).toEqual([many]);
      for (let i = 0; i < 20 && t.sc.state.pending?.prompts[0]?.body.k !== 'blockers'; i++) t.d.pass(t.sc.state.turn.priority!);
      const block = t.sc.state.pending!.prompts[0]!;
      t.d.act(1, { t: 'answer', prompt: block.id, answer: { k: 'blockers', blocks: [{ id: t.sc.id('Wall'), attackers: [id] }] } });
      expect(howMany(t.sc.state.objects[id])).toBe(1);
      expect(t.sc.state.turn.combat!.attackers.map((a) => [howMany(t.sc.state.objects[a.id]), a.blocked])).toEqual([[1, true], [many - 1, false]]);
      expectInvariants(t.sc.state, t.sc.lib);
      for (let i = 0; i < 20 && t.life(1) === 40 && t.sc.state.stage === 'playing'; i++) t.d.pass(t.sc.state.turn.priority!);
      expect(t.life(1)).toBe(left ?? 40 - (many - 1) * 2);
    }
  });

  it('can be divided with a fix, and what lasts on it lasts on both parts', () => {
    const t = table([], BIG);
    const id = t.swarm().id;
    t.d.act(0, { t: 'fix', op: { op: 'pt', obj: id, mode: 'add', power: 3, toughness: 3, until: 'endOfTurn' } });
    t.d.act(0, { t: 'fix', op: { op: 'separate', obj: id, n: 500 } });
    expect(t.frogs().map((o) => howMany(o)).sort((a, b) => b - a)).toEqual([BIG - 500 - LOOSE, 500, ...Array.from({ length: LOOSE }, () => 1)]);
    expect(howMany(t.sc.state.objects[id])).toBe(500);
    expect(new Set(t.frogs().map((o) => chars(t.sc.state, t.sc.lib, o.id).power))).toEqual(new Set([4]));
    expect(t.d.refuse(0, { t: 'fix', op: { op: 'separate', obj: id, n: 500 } })).toContain('1 to 499');
    expect(separate(t.sc.state, t.sc.id('Frog Kiln'), 1)).toBeNull();
    expectInvariants(t.sc.state, t.sc.lib);
  });
});

describe('tokens that came one by one', () => {
  /** So many more Frogs like the first, there since before the turn. */
  const crowd = (n: number, cards: CardSpec[] = []) => {
    const t = table(cards, 1);
    const first = t.frogs()[0]!;
    for (let i = 1; i < n; i++) {
      const id = 'frog' + i;
      t.sc.state.objects[id] = { ...clone(first), id, timestamp: stamp(t.sc.state), controlSinceTurn: i % 2 ? -1 : 0 };
      t.sc.state.zones.battlefield.push(id);
    }
    // A turn log that knows of the first only: it stays apart.
    delete t.sc.state.turn.log;
    return t;
  };
  const sizes = (t: ReturnType<typeof table>): number[] => t.frogs().map(howMany).sort((a, b) => a - b);

  it('are left alone up to a hundred, and are one swarm and twenty others past that', () => {
    const few = crowd(100, [count]);
    few.use('Pond Census');
    expect(few.frogs()).toHaveLength(100);
    const t = crowd(300, [count]);
    t.use('Pond Census');
    expect(sizes(t)).toEqual([...Array(20).fill(1), 280]);
    // As many as before, by every count.
    expect(t.life(0)).toBe(340);
    t.use('Pond Census');
    expect(t.life(0)).toBe(640);
    expectInvariants(t.sc.state, t.sc.lib);
  });

  it('stay as they are while something speaks of one, or one is not like the others', () => {
    const t = crowd(300, [count]);
    t.sc.state.objects.frog1!.status.tapped = true;
    t.sc.state.objects.frog2!.counters = { '+1/+1': 1 };
    t.sc.state.delayed.push({ id: 'dx', created: 0, controller: 0, source: null, when: { ev: 'dies' } as never, effect: { steps: [] }, bindings: { it: { obj: 'frog3' } }, once: true, duration: 'permanent', confidence: 'understood', text: '' });
    t.sc.state.objects[t.sc.id('Pond Census')]!.attachedTo = { obj: 'frog4' };
    gather(t.sc.state);
    for (const id of ['frog1', 'frog2', 'frog3', 'frog4']) expect(howMany(t.sc.state.objects[id])).toBe(1);
    expect(tally(t.frogs())).toBe(300);
    expect(t.swarm().many).toBe(276);
  });

  it('are not gathered in combat, or while a spell or a question may name them', () => {
    const t = crowd(300, [count]);
    t.begin('Pond Census');
    expect(t.sc.state.zones.stack).toHaveLength(1);
    expect(t.frogs()).toHaveLength(300);
    t.settle();
    expect(t.frogs()).toHaveLength(21);
  });
});
