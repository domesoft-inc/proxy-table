// The loop shortcut (CR 733.2; loops.ts, docs section 2.7), with invented cards read from their text.
import { describe, expect, it } from 'vitest';
import type { Action } from './actions.js';
import { decide, newMemory } from './bot/index.js';
import { findNonJson } from './clone.js';
import { apply, goOn } from './engine.js';
import { describe as logLine } from './log.js';
import type { LoopOffer } from './loops.js';
import type { Seat } from './state.js';
import { tally } from './state.js';
import { driver, everyoneStopsEverywhere } from './testing/harness.js';
import { readCard } from './testing/play.js';
import { basic, creature, expectInvariants, scenario, type CardSpec, type ScenarioOptions } from './testing/scenario.js';
import { viewFor } from './view.js';

const drainer = readCard('Ledger of Thirst', 'Enchantment', '{4}{B}', 'Whenever an opponent loses life, you gain that much life.');
const giver = readCard('Ledger of Hunger', 'Enchantment', '{4}{B}', 'Whenever you gain life, target opponent loses that much life.');
const spark = readCard('Candle Mite', 'Artifact', '{1}', '{0}: You gain 1 life.');
const poker = readCard('Needle Mite', 'Artifact', '{1}', '{0}: Target opponent loses 1 life.');
const maker = readCard('Frog Kiln', 'Artifact', '{1}', '{0}: Create a 1/1 green Frog creature token.');
const eater = readCard('Frog Oven', 'Artifact', '{1}', 'Sacrifice a creature: Each opponent loses 1 life.');
const bell = (n: number): CardSpec => readCard('Bell ' + n, 'Artifact', '{1}', '{T}: Each opponent loses 1 life.');
const coin = readCard('Loud Page', 'Artifact', '{1}', '{0}: Draw a card.');

function table(opts: ScenarioOptions) {
  const libraries = Array.from({ length: opts.players ?? 2 }, () => Array.from({ length: 30 }, () => basic('Forest')));
  const sc = scenario({ libraries, ...opts });
  everyoneStopsEverywhere(sc.state);
  const d = driver(sc);
  const offer = (seat: Seat = 0): LoopOffer | undefined => viewFor(sc.state, sc.lib, seat).loop;
  const life = (): number[] => sc.state.players.map((p) => p.life);
  /** Everyone passes and target questions take the player `at`, until nothing is on the stack. */
  const settle = (at: Seat, max = 60): void => {
    for (let i = 0; i < max; i++) {
      const p = sc.state.pending?.prompts[0];
      if (p) d.act(p.seat, p.body.k === 'targets' ? { t: 'answer', prompt: p.id, answer: { k: 'targets', chosen: [[{ player: at }]] } } : { t: 'answer', prompt: p.id, answer: p.default });
      else if (sc.state.zones.stack.length > 0 && sc.state.turn.priority !== null) d.pass(sc.state.turn.priority);
      else return;
    }
  };
  const use = (name: string, at: Seat = 1): void => {
    const id = sc.id(name);
    const ability = viewFor(sc.state, sc.lib, 0).myActions.find((h) => h.action.t === 'activate' && h.obj === id)!.action as Extract<Action, { t: 'activate' }>;
    d.act(0, ability);
    settle(at);
  };
  const lines: string[] = [];
  let parts = 0;
  const say = (r: { events: ReturnType<typeof d.act>['events'] }): void => void lines.push(...r.events.map((e) => logLine(sc.state, sc.lib, e, ['Ann', 'Bob', 'Cy', 'Di']) ?? '').filter((l) => l !== ''));
  const propose = (times: number): void => say(d.act(0, { t: 'loop', id: offer()!.id, times }));
  const reply = (seat: Seat, yes: boolean): void => {
    const p = sc.state.pending!.prompts.find((x) => x.seat === seat)!;
    say(d.act(seat, { t: 'answer', prompt: p.id, answer: { k: 'yesNo', yes } }));
    parts = 0;
    for (let r = goOn(sc.state, sc.lib); r; r = goOn(sc.state, sc.lib)) {
      // While it is played nobody may act and nobody is waited for.
      expect(d.refuse(0, { t: 'pass' })).toContain('being played');
      expect(viewFor(sc.state, sc.lib, 0)).toMatchObject({ waiting: [], myActions: [] });
      sc.state = r.state;
      say(r);
      parts++;
    }
  };
  return { sc, d, offer, life, settle, use, parts: () => parts, propose, reply, lines };
}
const put = (...cards: CardSpec[]): CardSpec[][] => [cards, []];

/** Two permanents that trigger each other: plays the first k actions of the loop by hand. */
function endless(k: number, life = [40, 400]) {
  const t = table({ battlefield: put(spark, drainer, giver), life });
  const id = t.sc.id('Candle Mite');
  t.d.act(0, viewFor(t.sc.state, t.sc.lib, 0).myActions.find((h) => h.obj === id && h.action.t === 'activate')!.action);
  t.settle(1, k);
  return t;
}

describe('noticing a loop', () => {
  it('of an activated ability, after the third time and not before', () => {
    const t = table({ battlefield: put(spark), players: 4 });
    t.use('Candle Mite');
    t.use('Candle Mite');
    expect(t.offer()).toBeUndefined();
    t.use('Candle Mite');
    expect(t.offer()).toMatchObject({ changes: ['Seat 1 gains 1 life'] });
    expect(t.offer()!.steps.join()).toContain('Candle Mite');
    // Only the player whose loop it is hears of it.
    for (const seat of [1, 2, 3]) expect(t.offer(seat)).toBeUndefined();
    expect(viewFor(t.sc.state, t.sc.lib, null).loop).toBeUndefined();
    expect(findNonJson(t.sc.state)).toBeNull();
    const id = t.offer()!.id;
    t.use('Candle Mite');
    expect(t.offer()!.id).toBe(id);
  });

  it('of abilities with a target, only when the target is the same', () => {
    const t = table({ battlefield: put(poker), players: 3 });
    for (const at of [1, 2, 1]) t.use('Needle Mite', at);
    expect(t.offer()).toBeUndefined();
    for (const at of [1, 1]) t.use('Needle Mite', at);
    expect(t.offer()).toMatchObject({ changes: ['Seat 2 loses 1 life'] });
  });

  it('of mandatory triggers, where players only pass and choose', () => {
    const t = endless(24);
    for (let i = 0; i < 8 && !t.offer(); i++) t.settle(1, 1);
    expect(t.offer()!.changes.sort()).toEqual(['Seat 1 gains 1 life', 'Seat 2 loses 1 life']);
  });

  it('that makes a token and sacrifices it, a new one each time', () => {
    const t = table({ battlefield: put(maker, eater) });
    for (let i = 0; i < 3; i++) {
      t.use('Frog Kiln');
      t.use('Frog Oven');
    }
    expect(t.offer()).toMatchObject({ changes: ['Seat 2 loses 1 life'] });
    t.propose(10);
    t.reply(1, true);
    expect(t.life()).toEqual([40, 27]);
    expect(t.sc.state.zones.battlefield).toHaveLength(2);
  });

  it('not of actions that only look alike and use something up', () => {
    const t = table({ battlefield: put(bell(1), bell(1), bell(1), bell(1)) });
    const bells = t.sc.state.zones.battlefield.slice();
    for (const obj of bells) {
      t.d.act(0, { t: 'activate', obj, ability: 0 });
      t.settle(1);
      expect(t.offer()).toBeUndefined();
    }
  });

  it('starts again after a fix', () => {
    const t = table({ battlefield: put(spark) });
    t.use('Candle Mite');
    t.use('Candle Mite');
    t.d.act(1, { t: 'fix', op: { op: 'life', seat: 0, set: 40 } } as Action);
    t.use('Candle Mite');
    expect(t.offer()).toBeUndefined();
  });
});

describe('repeating a loop', () => {
  const four = () => {
    const t = table({ battlefield: put(spark), players: 4 });
    for (let i = 0; i < 3; i++) t.use('Candle Mite');
    return t;
  };

  it('happens as many times as its player said, once everyone lets it', () => {
    const t = four();
    t.propose(100);
    expect(t.life()[0]).toBe(43);
    // The question is the same for all, and nobody may answer it with a number.
    const p = viewFor(t.sc.state, t.sc.lib, 2).myPrompt!;
    expect(p.body).toMatchObject({ k: 'yesNo', loop: { by: 0, times: 100, changes: ['Seat 1 gains 1 life'] } });
    expect(viewFor(t.sc.state, t.sc.lib, null).myPrompt).toBeNull();
    for (const seat of [2, 1]) t.reply(seat, true);
    expect(t.life()[0]).toBe(43);
    t.reply(3, true);
    expect(t.life()[0]).toBe(143);
    expect(t.parts()).toBeGreaterThan(1);
    expect(t.lines).toEqual(expect.arrayContaining(['Ann wants to repeat a loop 100 times. Each time: Ann gains 1 life.', 'Bob lets the loop run.', 'The loop was repeated 100 times.']));
    expect(t.offer()).toBeDefined();
  });

  it('is stopped by one who wants to respond, who then gets the chance, whatever their stops', () => {
    const t = four();
    const stops = t.sc.state.players[2]!.stops;
    t.d.act(2, { t: 'setStops', stops: { ...stops, own: [], opponents: [], onOpponentStack: false } });
    t.propose(100);
    t.reply(1, true);
    t.reply(2, false);
    // Nobody else is waited for: the ability is on the stack and it is that player's turn to speak.
    expect(t.sc.state.pending).toBeNull();
    expect(t.sc.state.turn.priority).toBe(2);
    expect(t.sc.state.zones.stack).toHaveLength(1);
    expect(t.life()[0]).toBe(43);
    t.d.pass(2);
    t.settle(1);
    expect(t.life()[0]).toBe(44);
  });

  it('repeats mandatory triggers and stops at the first death', () => {
    const t = endless(24, [40, 60]);
    for (let i = 0; i < 8 && !t.offer(); i++) t.settle(1, 1);
    t.propose(300);
    t.reply(1, true);
    expect(t.sc.state.stage).toBe('over');
    expect(t.life()[1]).toBe(0);
    expect(t.lines.at(-1)).toMatch(/^The loop stopped after \d+ of 300 repeats: the game is over\.$/);
  });

  it('stops when one of several players dies', () => {
    const t = table({ battlefield: put(poker), players: 3, life: [40, 10, 40] });
    for (let i = 0; i < 3; i++) t.use('Needle Mite', 1);
    t.propose(50);
    t.reply(1, true);
    t.reply(2, true);
    expect(t.life()).toEqual([40, 0, 40]);
    expect(t.lines.at(-1)).toBe('The loop stopped after 7 of 50 repeats: Bob is out of the game.');
    expect(t.sc.state.stage).toBe('playing');
  });

  it('is final when it showed hidden cards, and never takes away an answer nobody gave', () => {
    const t = table({ battlefield: put(coin) });
    for (let i = 0; i < 3; i++) t.use('Loud Page');
    t.propose(2);
    const p = t.sc.state.pending!.prompts[0]!;
    const r = apply(t.sc.state, t.sc.lib, 1, { t: 'answer', prompt: p.id, answer: { k: 'yesNo', yes: true } }, t.sc.state.v);
    expect(r).toMatchObject({ ok: true, final: true });
  });

  it('is ended by a fix or by someone leaving while it is played', () => {
    for (const end of [{ t: 'fix', op: { op: 'life', seat: 3, set: 30 } }, { t: 'concede' }] as unknown as Action[]) {
      const t = four();
      t.propose(400);
      for (const seat of [1, 2, 3]) {
        const p = t.sc.state.pending!.prompts.find((x) => x.seat === seat)!;
        t.d.act(seat, { t: 'answer', prompt: p.id, answer: { k: 'yesNo', yes: true } });
      }
      const now = t.life()[0]!;
      expect(now).toBeGreaterThan(43);
      expect(now).toBeLessThan(443);
      t.d.act(3, end);
      expect(goOn(t.sc.state, t.sc.lib)).toBeNull();
      expect(t.life()[0]).toBe(now);
      expect(t.sc.state.turn.priority).toBe(0);
    }
  });

  it('refuses a number that is none, a loop that is gone and a loop of another player', () => {
    const t = four();
    const id = t.offer()!.id;
    for (const times of [0, -1, 1.5, 2 ** 53, Infinity]) expect(t.d.refuse(0, { t: 'loop', id, times })).toContain('Repeat it 1 to');
    expect(t.d.refuse(0, { t: 'loop', id: 'x', times: 2 })).toContain('no loop of yours');
    expect(t.d.refuse(1, { t: 'loop', id, times: 2 })).toContain('no loop of yours');
  });

  it('is dropped when the table is fixed while the others think', () => {
    const t = four();
    t.propose(5);
    t.d.act(1, { t: 'fix', op: { op: 'life', seat: 0, set: 20 } } as Action);
    for (const seat of [1, 2, 3]) t.reply(seat, true);
    expect(t.life()[0]).toBe(20);
    expect(t.lines.at(-1)).toBe('The table changed, so the loop is not repeated.');
  });
});

describe('more repeats than anyone could play', () => {
  const HUGE = Number.MAX_SAFE_INTEGER;
  const thrice = (t: ReturnType<typeof table>, ...names: string[]) => {
    for (let i = 0; i < 3; i++) for (const name of names) t.use(name);
    return t;
  };

  it('come out exactly as many, in the life total and in what the turn counts', () => {
    const t = thrice(table({ battlefield: put(spark) }), 'Candle Mite');
    expect(t.offer()!.max).toBe(HUGE);
    t.propose(1_000_000_000_000);
    t.reply(1, true);
    expect(t.life()[0]).toBe(1_000_000_000_043);
    expect(t.sc.state.turn.log!.lifeGained[0]).toBe(1_000_000_000_003);
    expect(t.lines.at(-1)).toBe('The loop was repeated 1,000,000,000,000 times.');
    // The table goes on as before.
    t.use('Candle Mite');
    expect(t.life()[0]).toBe(1_000_000_000_044);
  });

  it('are the same as playing each round, on both sides of where counting begins', () => {
    for (const times of [499, 500, 501, 604, 605, 700]) {
      const t = thrice(table({ battlefield: put(maker, eater, spark) }), 'Frog Kiln', 'Frog Oven', 'Candle Mite');
      t.propose(times);
      t.reply(1, true);
      expect(t.sc.state.players.map((p) => p.life)[0]).toBe(43 + Math.min(times, 36));
    }
    const t = thrice(table({ battlefield: put(maker, eater), life: [40, 2000] }), 'Frog Kiln', 'Frog Oven');
    t.propose(1500);
    t.reply(1, true);
    expect(t.life()).toEqual([40, 497]);
    expect(t.sc.state.turn.log!.creaturesDied[0]).toBe(1503);
  });

  it('add up counters on a permanent', () => {
    const t = thrice(table({ battlefield: put(readCard('Growing Newt', 'Creature — Newt', '{G}', '{0}: Put a +1/+1 counter on ~.', '1/1')) }), 'Growing Newt');
    t.propose(5_000_000);
    t.reply(1, true);
    expect(t.sc.state.objects[t.sc.id('Growing Newt')]!.counters['+1/+1']).toBe(5_000_003);
  });

  it('stop at the round that ends a player, however many were asked for', () => {
    const t = thrice(table({ battlefield: put(poker), players: 3, life: [40, 100_000, 40] }), 'Needle Mite');
    t.propose(HUGE);
    t.reply(1, true);
    t.reply(2, true);
    expect(t.life()).toEqual([40, 0, 40]);
    expect(t.lines.at(-1)).toMatch(/^The loop stopped after 99,997 of 9,007,199,254,740,991 repeats: Bob is out/);
  });

  it('stop when a number is as high as it can be exact', () => {
    const t = thrice(table({ battlefield: put(spark) }), 'Candle Mite');
    t.propose(HUGE);
    t.reply(1, true);
    expect(t.life()[0]).toBe(HUGE);
    expect(t.lines.at(-1)).toContain('a number is as high as the game can count');
  });

  it('do not leap over the point where the table starts to do something else', () => {
    // From 1000 life on each gain also makes the opponent lose life.
    const late = readCard('Late Bell', 'Enchantment', '{1}', 'Whenever you gain life, if you have 1000 or more life, target opponent loses 1 life.');
    const t = thrice(table({ battlefield: put(spark, late) }), 'Candle Mite');
    t.propose(1_000_000);
    t.reply(1, true);
    expect(t.life()[0]).toBe(1000);
    expect(t.life()[1]).toBe(40);
    expect(t.lines.at(-1)).toMatch(/^The loop stopped after/);
  });

  it('are only as many as cards can be moved, where each round draws one', () => {
    const t = thrice(table({ battlefield: put(coin) }), 'Loud Page');
    expect(t.offer()!.max).toBe(500);
  });

  it('make tokens and mana in one step, like those that were made by hand', () => {
    const kiln = readCard('Mana Kiln', 'Artifact', '{1}', '{0}: Create a 1/1 green Frog creature token. You gain 1 life.');
    const t = thrice(table({ battlefield: put(kiln) }), 'Mana Kiln');
    t.propose(400);
    t.reply(1, true);
    expect(t.lines.at(-1)).toBe('The loop was repeated 400 times.');
    const frogs = t.sc.state.zones.battlefield.map((id) => t.sc.state.objects[id]!).filter((o) => o.kind === 'token');
    // Most of them are one token with a number on it (swarm.ts).
    expect(tally(frogs)).toBe(403);
    expect(frogs.length).toBeLessThan(40);
    expect(t.life()[0]).toBe(443);
    expect(t.sc.state.turn.log!.tokensCreated![0]).toBe(403);
    expectInvariants(t.sc.state, t.sc.lib);
  });
});

describe('a loop that never ends', () => {
  // Every land is a creature and every token a land, and each land makes a token.
  const mix = readCard('Moss and Root', 'Enchantment', '{3}{G}', 'All Forests and all Saprolings are 1/1 green Saproling creatures and Forest lands in addition to their other types.');
  const mound = readCard('Root Heap', 'Creature — Fungus', '{3}{G}{G}', 'Whenever a land you control enters, create a 1/1 green Saproling creature token.', '3/3');
  const sprout = (players: number, quiet = false) => {
    const t = table({ battlefield: put(mix, mound), players, hands: [[basic('Forest')], ...Array.from({ length: players - 1 }, () => [])] });
    if (quiet) for (const p of t.sc.state.players) p.stops = { ...p.stops, onOpponentStack: false };
    return t;
  };
  const start = (t: ReturnType<typeof table>): void => void t.d.act(0, { t: 'playLand', obj: t.sc.state.zones.hand[0]!.find((id) => t.sc.state.objects[id]!.kind === 'card')! } as Action);
  const asked = (t: ReturnType<typeof table>): boolean => t.sc.state.pending?.prompts[0]?.body.k === 'yesNo';
  const spin = (t: ReturnType<typeof table>): number => {
    let n = 0;
    while (!asked(t) && n++ < 60) t.settle(1, 1);
    return n;
  };

  it('asks everyone after the third round, and is a draw when all agree', () => {
    const t = sprout(3);
    start(t);
    expect(spin(t)).toBeLessThan(20);
    expect(t.sc.state.pending!.prompts.map((p) => p.seat)).toEqual([0, 1, 2]);
    expect(t.offer()).toBeUndefined();
    for (const seat of [0, 1]) t.reply(seat, true);
    expect(t.sc.state.stage).toBe('playing');
    t.reply(2, true);
    expect(t.sc.state.result).toEqual({ winners: [], draw: true });
    expect(t.sc.state.stage).toBe('over');
  });

  it('goes on for one who can stop it, and asks again only after three more rounds', () => {
    const t = sprout(3);
    start(t);
    spin(t);
    t.reply(1, false);
    expect(t.sc.state.pending).toBeNull();
    expect(t.sc.state.stage).toBe('playing');
    expect(spin(t)).toBeGreaterThan(8);
  });

  it('is found too when everybody passes by themselves', () => {
    const t = sprout(4, true);
    start(t);
    t.d.act(0, { t: 'setStops', stops: { ...t.sc.state.players[0]!.stops, passUntil: { k: 'endOfTurn', turn: t.sc.state.turn.number } } });
    expect(asked(t)).toBe(true);
    expect(t.sc.state.zones.battlefield.length).toBeLessThan(30);
    // One who can stop it gets the chance, though their settings pass.
    t.reply(2, false);
    for (let i = 0; i < 6 && t.sc.state.turn.priority !== 2; i++) t.settle(1, 1);
    expect(t.sc.state.turn.priority).toBe(2);
    expect(t.sc.state.pending).toBeNull();
  });

  it('is none when it kills somebody, or when somebody chooses to go on', () => {
    const drain = endless(24);
    for (let i = 0; i < 8 && !drain.offer(); i++) drain.settle(1, 1);
    expect(drain.offer()).toBeDefined();
    const t = table({ battlefield: put(spark) });
    for (let i = 0; i < 5; i++) t.use('Candle Mite');
    expect(t.sc.state.pending).toBeNull();
    expect(t.offer()).toBeDefined();
  });
});

describe('what a loop tells', () => {
  it('a computer player, who lets it run', () => {
    const t = table({ battlefield: put(spark) });
    for (let i = 0; i < 3; i++) t.use('Candle Mite');
    t.propose(3);
    const move = decide(viewFor(t.sc.state, t.sc.lib, 1), Object.assign(newMemory(), { stopsSet: true }), { level: 'steady', own: () => undefined, dice: () => 0.99 });
    expect(move).toMatchObject({ t: 'answer', answer: { k: 'yesNo', yes: true } });
  });

  it('nothing of hidden cards: the question names only what is public', () => {
    const t = table({ battlefield: put(spark), hands: [[creature('Secret Heron', '{1}{U}', 2, 2)], [creature('Quiet Otter', '{1}{U}', 1, 1)]] });
    for (let i = 0; i < 3; i++) t.use('Candle Mite');
    t.propose(3);
    const seen = JSON.stringify([viewFor(t.sc.state, t.sc.lib, 1), t.lines]);
    expect(seen).not.toContain('Secret Heron');
    t.reply(1, true);
    expect(JSON.stringify(viewFor(t.sc.state, t.sc.lib, null))).not.toMatch(/Secret Heron|Quiet Otter/);
  });
});

