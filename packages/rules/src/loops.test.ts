// The loop shortcut (CR 733.2; loops.ts, docs section 2.7), with invented cards read from their text.
import { describe, expect, it } from 'vitest';
import type { Action } from './actions.js';
import { decide, newMemory } from './bot/index.js';
import { allChars, chars } from './characteristics.js';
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
  const reply = (seat: Seat, yes: boolean, after?: number): void => {
    const p = sc.state.pending!.prompts.find((x) => x.seat === seat)!;
    say(d.act(seat, { t: 'answer', prompt: p.id, answer: { k: 'yesNo', yes, ...(after === undefined ? {} : { after }) } }));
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

  it('goes on after a fix that changes only a number, and starts again after one that does more', () => {
    for (const [op, offered] of [[{ op: 'life', seat: 0, set: 40 }, true], [{ op: 'setStep', step: 'main2', active: null }, false]] as const) {
      const t = table({ battlefield: put(spark) });
      t.use('Candle Mite');
      t.use('Candle Mite');
      t.d.act(1, { t: 'fix', op } as Action);
      t.use('Candle Mite');
      expect(t.offer() !== undefined, op.op).toBe(offered);
    }
  });
});

describe('a loop whose rounds are not played in the same order', () => {
  // {4} makes two tokens, each is sacrificed for {C}{C}, and each that dies drains.
  const foot = readCard('Mossfoot', 'Creature — Fungus', '{1}{B}{G}', 'Whenever a Saproling you control dies, ~ deals 1 damage to each opponent and you gain 1 life.\n{4}: Create a 1/1 green Saproling creature token.', '2/3');
  const twice = readCard('Twice-Told Season', 'Enchantment', '{4}{G}', 'If an effect would create one or more tokens under your control, it creates twice that many of those tokens instead.');
  const altar = readCard('Bone Altar', 'Artifact', '{3}', 'Sacrifice a creature: Add {C}{C}.');
  type Way = 'both' | 'each' | 'hold';

  function combo(players = 2, life?: number[], more: CardSpec[] = []) {
    const t = table({ players, battlefield: put(foot, twice, altar, ...more, ...Array.from({ length: 4 }, () => basic('Forest'))), ...(life ? { life } : {}) });
    const start = (name: string): void => {
      const id = t.sc.id(name);
      t.d.act(0, viewFor(t.sc.state, t.sc.lib, 0).myActions.find((h) => h.obj === id && h.action.t === 'activate')!.action);
    };
    const sacrifice = (): void => {
      start('Bone Altar');
      const token = t.sc.state.zones.battlefield.find((id) => t.sc.state.objects[id]!.kind === 'token')!;
      t.d.act(0, { t: 'answer', prompt: t.sc.state.pending!.prompts[0]!.id, answer: { k: 'chooseObjects', objs: [token] } });
      // Several triggers of one death are put in order first.
      while (t.sc.state.pending) t.settle(1, 1);
    };
    /** both: sacrificed at once. each: one after the other. hold: the drains wait on the stack while the next tokens are made. */
    const round = (way: Way): void => {
      start('Mossfoot');
      t.settle(1);
      sacrifice();
      if (way === 'each') t.settle(1);
      sacrifice();
      if (way !== 'hold') t.settle(1);
    };
    /** Only the new tokens are let resolve: the drains of all rounds stay on the stack. */
    const pile = (makes = 1, eats = 2): void => {
      for (let n = 0; n < makes; n++) make();
      for (let n = 0; n < eats; n++) sacrifice();
    };
    const make = (): void => {
      const waiting = t.sc.state.zones.stack.length;
      start('Mossfoot');
      for (let i = 0; i < 90 && (t.sc.state.pending || t.sc.state.zones.stack.length > waiting); i++) t.settle(1, 1);
    };
    return { ...t, round, start, pile };
  }

  it('is noticed the third time, however the rounds are mixed', () => {
    const ways: Way[][] = [['both', 'both', 'both'], ['each', 'both', 'each'], ['both', 'each', 'both'], ['both', 'both', 'each']];
    const ids = new Set<string>();
    for (const players of [2, 4]) {
      for (const mix of ways) {
        const t = combo(players);
        for (const way of mix) {
          expect(t.offer()).toBeUndefined();
          t.round(way);
        }
        const others = Array.from({ length: players - 1 }, (_, i) => 'Seat ' + (i + 2) + ' loses 2 life');
        expect(t.offer(), mix.join()).toMatchObject({ changes: ['Seat 1 gains 2 life', ...others] });
        ids.add(t.offer()!.id);
      }
    }
    // Turned down once, it does not come back as another loop because of the order.
    expect(ids.size).toBe(1);
  });

  it('is noticed when the drains of a round wait on the stack while the next tokens are made', () => {
    for (const mix of [['hold', 'each', 'both'], ['each', 'hold', 'both'], ['both', 'each', 'hold'], ['hold', 'hold', 'hold']] as Way[][]) {
      const t = combo();
      for (const way of mix) t.round(way);
      // With drains still to come a round cannot be told from others: at the latest once the next tokens are there.
      t.settle(1);
      if (!t.offer()) {
        t.start('Mossfoot');
        t.settle(1);
      }
      expect(t.offer(), mix.join()).toMatchObject({ changes: ['Seat 1 gains 2 life', 'Seat 2 loses 2 life'] });
      const [mine, theirs] = t.life() as [number, number];
      t.propose(5);
      t.reply(1, true);
      expect(t.life(), mix.join()).toEqual([mine + 10, theirs - 10]);
    }
  });

  it('is noticed when the drains are never let resolve, but pile up on the stack', () => {
    for (const players of [2, 4]) {
      const t = combo(players);
      for (let i = 0; i < 3; i++) {
        expect(t.offer()).toBeUndefined();
        t.pile();
      }
      // Nobody has lost anything yet.
      expect(t.life()).toEqual(Array.from({ length: players }, () => 40));
      expect(t.sc.state.zones.stack).toHaveLength(6);
      const others = Array.from({ length: players - 1 }, (_, i) => 'Seat ' + (i + 2) + ' loses 2 life');
      expect(t.offer()).toMatchObject({ changes: ['Seat 1 gains 2 life', ...others], max: Number.MAX_SAFE_INTEGER });
      expect(t.offer()!.steps[0]).toBe('First, everything waiting on the stack resolves.');
      const { id } = t.offer()!;
      t.pile();
      expect(t.offer()!.id).toBe(id);
      t.propose(5);
      for (let seat = 1; seat < players; seat++) t.reply(seat, true);
      // Eight drains were waiting, and five rounds have two each.
      expect(t.life()).toEqual([58, ...Array.from({ length: players - 1 }, () => 22)]);
      expect(t.sc.state.zones.stack).toHaveLength(0);
      expect(t.lines.at(-1)).toBe('The loop was repeated 5 times.');
    }
  });

  it('resolves what waits before it runs as often as an opponent lets it', () => {
    const t = combo();
    for (let i = 0; i < 3; i++) t.pile();
    t.propose(12);
    t.reply(1, false, 4);
    // Six drains were waiting, then four rounds of two; the fifth round has begun.
    expect(t.life()).toEqual([54, 26]);
    expect(t.sc.state.turn.priority).toBe(1);
    expect(t.sc.state.zones.stack.length).toBeGreaterThan(0);
  });

  it('kills with drains that piled up, and lets an opponent respond while they wait', () => {
    const t = combo(2, [40, 100_000]);
    for (let i = 0; i < 3; i++) t.pile();
    t.propose(1_000_000);
    t.reply(1, true);
    expect(t.sc.state.stage).toBe('over');

    const u = combo(2);
    for (let i = 0; i < 3; i++) u.pile();
    u.propose(1_000_000);
    u.reply(1, false);
    expect(u.sc.state.turn.priority).toBe(1);
    expect(u.sc.state.zones.stack).toHaveLength(6);
    expect(u.life()).toEqual([40, 40]);
  });

  /** Lets n of the waiting drains resolve, and no more. */
  const resolve = (t: ReturnType<typeof combo>, n: number): void => {
    const left = t.sc.state.zones.stack.length - n;
    for (let i = 0; i < 90 && (t.sc.state.pending || t.sc.state.zones.stack.length > left); i++) t.settle(1, 1);
  };
  const thrice = readCard('Thrice-Told Season', 'Enchantment', '{4}{G}', 'If an effect would create one or more tokens under your control, it creates twice that many of those tokens instead.');

  it('is noticed when a different number of drains is let resolve each round', () => {
    for (const players of [2, 4]) for (const lets of [[0, 1, 0], [1, 0, 2], [2, 1, 0], [0, 2, 1]]) {
      const t = combo(players);
      for (const n of lets) {
        expect(t.offer()).toBeUndefined();
        t.pile();
        resolve(t, n);
      }
      expect(t.offer(), lets.join()).toMatchObject({ changes: expect.arrayContaining(['Seat 1 gains 2 life', 'Seat 2 loses 2 life']) });
      // It stays while the rest of the drains resolve.
      const { id } = t.offer()!;
      t.settle(1);
      expect(t.offer()?.id).toBe(id);
      const [mine, theirs] = t.life() as [number, number];
      t.propose(5);
      for (let seat = 1; seat < players; seat++) t.reply(seat, true);
      expect(t.life().slice(0, 2), lets.join()).toEqual([mine + 10, theirs - 10]);
    }
  });

  it('is noticed with so many triggers a round that the passes alone are more than forty', () => {
    const mourners = [1, 2, 3, 4].map((i) => readCard('Mourner ' + i, 'Creature — Human', '{1}{B}', 'Whenever a creature you control dies, each opponent loses 1 life and you gain 1 life.', '1/1'));
    for (const way of ['round', 'pile'] as const) {
      const t = combo(4, [400, 400, 400, 400], mourners);
      for (let i = 0; i < 3; i++) {
        if (way === 'round') {
          t.round('both');
          t.settle(1, 200);
        } else t.pile();
      }
      expect(t.offer(), way).toMatchObject({ changes: ['Seat 1 gains 10 life', 'Seat 2 loses 10 life', 'Seat 3 loses 10 life', 'Seat 4 loses 10 life'] });
    }
  });

  it('is noticed when each round is bigger than the last', () => {
    const t = combo(2, [400, 400], [thrice]);
    t.pile(1, 4);
    expect(t.offer()).toBeUndefined();
    t.pile(2, 8);
    expect(t.offer()).toMatchObject({ changes: ['Seat 1 gains 4 life', 'Seat 1 adds 4 colorless mana', 'Seat 2 loses 4 life'] });
  });

  it('is noticed when the drains that wait are already enough to kill', () => {
    const t = combo(2, [40, 5]);
    for (let i = 0; i < 3; i++) t.pile();
    expect(t.offer()).toMatchObject({ changes: ['Seat 1 gains 2 life', 'Seat 2 loses 2 life'] });
    expect(t.life()).toEqual([40, 5]);
    t.propose(5);
    t.reply(1, true);
    expect(t.sc.state.stage).toBe('over');
  });

  it('is repeated like its last round, until everyone else is out', () => {
    const t = combo(2, [40, 100_000]);
    for (const way of ['each', 'both', 'each'] as const) t.round(way);
    t.propose(1_000_000);
    t.reply(1, true);
    expect(t.sc.state.stage).toBe('over');
    expect(t.life()[1]).toBeLessThanOrEqual(0);
    expect(t.lines.at(-1)).toMatch(/^The loop stopped after 49,997 of 1,000,000 repeats: the game is over/);
  });

  it('is none when a round changed something else, or did other things', () => {
    const t = table({ battlefield: put(spark, poker, maker) });
    for (const name of ['Candle Mite', 'Needle Mite', 'Candle Mite', 'Frog Kiln', 'Needle Mite', 'Candle Mite', 'Frog Kiln', 'Frog Kiln']) {
      t.use(name);
      expect(t.offer()).toBeUndefined();
    }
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

  it('runs as often as the one who wants to respond soonest lets it, who then gets the chance, whatever their stops', () => {
    for (const [asked, second, third, runs, first] of [[100, 30, 10, 10, 3], [1_000_000, 200_000, 700_000, 200_000, 2]] as const) {
      const t = four();
      for (const seat of [1, 2, 3]) t.d.act(seat, { t: 'setStops', stops: { ...t.sc.state.players[seat]!.stops, own: [], opponents: [], onOpponentStack: false } });
      t.propose(asked);
      t.reply(2, false, second);
      // Everyone is still asked: somebody may want to respond sooner.
      expect(t.sc.state.pending!.prompts).toHaveLength(3);
      t.reply(1, true);
      t.reply(3, false, third);
      expect(t.life()[0]).toBe(43 + runs);
      expect(t.lines.join()).toContain('lets the loop run ' + runs.toLocaleString('en-US') + ' times, then wants to respond.');
      expect(t.lines.at(-1)).toBe('The loop was repeated ' + runs.toLocaleString('en-US') + ' times.');
      // The next round has begun, and is theirs to respond to.
      expect(t.sc.state.pending).toBeNull();
      expect(t.sc.state.zones.stack).toHaveLength(1);
      expect(t.sc.state.turn.priority).toBe(first);
    }
  });

  it('gives everyone who said the same number their chance, whatever their stops', () => {
    const t = four();
    for (const seat of [1, 2, 3]) t.d.act(seat, { t: 'setStops', stops: { ...t.sc.state.players[seat]!.stops, own: [], opponents: [], onOpponentStack: false } });
    t.propose(100);
    t.reply(1, true);
    t.reply(2, false, 10);
    t.reply(3, false, 10);
    expect(t.life()[0]).toBe(53);
    expect(t.sc.state.turn.priority).toBe(2);
    t.d.pass(2);
    expect(t.sc.state.zones.stack).toHaveLength(1);
    expect(t.sc.state.turn.priority).toBe(3);
    t.d.pass(3);
    t.settle(1);
    expect(t.life()[0]).toBe(54);
  });

  it('is stopped at once by a plain no, whatever number another said', () => {
    const t = four();
    t.propose(100);
    t.reply(1, false, 50);
    t.reply(3, false);
    expect(t.life()[0]).toBe(43);
    expect(t.sc.state.turn.priority).toBe(3);
  });

  it('takes only a number below what was asked for, and only with a no to a loop', () => {
    const t = four();
    t.propose(20);
    const p = t.sc.state.pending!.prompts[0]!;
    for (const answer of [{ yes: false, after: 0 }, { yes: false, after: 20 }, { yes: false, after: 1.5 }, { yes: true, after: 3 }]) {
      expect(t.d.refuse(p.seat, { t: 'answer', prompt: p.id, answer: { k: 'yesNo', ...answer } })).not.toBe('');
    }
    t.reply(1, false, 19);
    t.reply(2, true);
    t.reply(3, true);
    expect(t.life()[0]).toBe(62);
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
    for (const end of [{ t: 'fix', op: { op: 'life', seat: 3, set: 30 } }, { t: 'fix', op: { op: 'life', seat: 3, set: 0 } }, { t: 'concede' }] as unknown as Action[]) {
      const t = four();
      t.propose(400);
      for (const seat of [1, 2, 3]) {
        const p = t.sc.state.pending!.prompts.find((x) => x.seat === seat)!;
        t.d.act(seat, { t: 'answer', prompt: p.id, answer: { k: 'yesNo', yes: true } });
      }
      const now = t.life()[0]!;
      expect(now).toBeGreaterThan(43);
      expect(now).toBeLessThan(443);
      // Whoever watches is told all that came of it, also what the game did once the loop was over.
      const from = t.sc.state.eventSeq;
      const r = apply(t.sc.state, t.sc.lib, 3, end, t.sc.state.v);
      expect(r.ok && r.events).toEqual(r.ok && r.state.events.filter((e) => e.seq >= from));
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
    expect(t.offer()!.max).toBe(t.sc.state.zones.library[0]!.length);
    t.propose(t.offer()!.max);
    t.reply(1, true);
    expect(t.sc.state.zones.library[0]).toEqual([]);
    expect(t.lines.at(-1)).toMatch(/^The loop was repeated \d+ times\.$/);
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

  /** The rounds (tokens made) until everyone is asked again. */
  const untilAsked = (t: ReturnType<typeof table>): number => {
    const before = saprolings(t);
    expect(asked(t)).toBe(false);
    spin(t);
    expect(asked(t)).toBe(true);
    return saprolings(t) - before;
  };
  const question = (t: ReturnType<typeof table>) => {
    const body = t.sc.state.pending!.prompts[0]!.body;
    return body.k === 'yesNo' ? body.loop : undefined;
  };

  it.each([false, true])('goes on for one who can stop it, and asks everyone again when they let three rounds go by (settings pass: %s)', (quiet) => {
    const t = sprout(3, quiet);
    start(t);
    spin(t);
    expect(question(t)!.again).toBeUndefined();
    // As often as they say so: wrong or not, there is always a way to the draw.
    for (let time = 0; time < 3; time++) {
      t.reply(1, false);
      expect([t.sc.state.pending, t.sc.state.stage]).toEqual([null, 'playing']);
      const rounds = untilAsked(t);
      expect([rounds >= 3, rounds <= 4]).toEqual([true, true]);
      expect(t.sc.state.pending!.prompts.map((p) => p.seat)).toEqual([0, 1, 2]);
      expect(question(t)).toMatchObject({ draw: true, again: true });
    }
    for (const seat of [0, 1, 2]) t.reply(seat, true);
    expect(t.sc.state.result).toEqual({ winners: [], draw: true });
  });

  it('counts the three rounds anew after a number said first, also when nobody says anything else', () => {
    for (const n of [7, 5000]) {
      const t = withAltar(true);
      const before = saprolings(t);
      t.reply(0, false, n);
      t.reply(1, true);
      expect(saprolings(t) - before).toBe(n);
      const rounds = untilAsked(t);
      expect([rounds >= 3, rounds <= 4]).toEqual([true, true]);
      for (const seat of [0, 1]) t.reply(seat, true);
      expect(t.sc.state.result).toEqual({ winners: [], draw: true });
    }
  });

  it('counts them anew when the one who can stop it does something else first', () => {
    const t = withAltar(true);
    t.reply(0, false);
    t.d.pass(0);
    t.d.pass(0);
    // One of the tokens, not what makes them: the loop goes on.
    const altarId = t.sc.id('Bone Altar');
    t.d.act(0, viewFor(t.sc.state, t.sc.lib, 0).myActions.find((h) => h.obj === altarId)!.action);
    const p = t.sc.state.pending!.prompts[0]!;
    t.d.act(0, { t: 'answer', prompt: p.id, answer: { k: 'chooseObjects', objs: [t.sc.state.zones.battlefield.find((id) => t.sc.state.objects[id]!.kind === 'token')!] } });
    expect(untilAsked(t)).toBeGreaterThanOrEqual(3);
  });

  const altar = readCard('Bone Altar', 'Artifact', '{3}', 'Sacrifice a creature: Add {C}{C}.');
  /** With the altar on the table; quiet: everybody's settings pass. */
  const withAltar = (quiet: boolean, players = 2) => {
    const t = table({ battlefield: put(mix, mound, altar), players, hands: [[basic('Forest')], ...Array.from({ length: players - 1 }, () => [])] });
    start(t);
    if (quiet) {
      for (const p of t.sc.state.players) p.stops = { ...p.stops, onOpponentStack: false };
      t.d.act(0, { t: 'setStops', stops: { ...t.sc.state.players[0]!.stops, passUntil: { k: 'endOfTurn', turn: t.sc.state.turn.number } } });
    } else spin(t);
    return t;
  };
  const saprolings = (t: ReturnType<typeof table>): number => tally(t.sc.state.zones.battlefield.map((id) => t.sc.state.objects[id]!).filter((o) => o.kind === 'token'));
  const sacrificeMound = (t: ReturnType<typeof table>): void => {
    const id = t.sc.id('Bone Altar');
    t.d.act(0, viewFor(t.sc.state, t.sc.lib, 0).myActions.find((h) => h.obj === id)!.action);
    const p = t.sc.state.pending?.prompts[0];
    if (p) t.d.act(0, { t: 'answer', prompt: p.id, answer: { k: 'chooseObjects', objs: [t.sc.id('Root Heap')] } });
  };

  it.each([[false, 1], [false, 7], [false, 5000], [true, 1], [true, 7], [true, 5000]])('runs as often as the one who can stop it says, then waits for them (everybody passing by themselves: %s; %i times)', (quiet, n) => {
    const t = withAltar(quiet);
    expect(asked(t)).toBe(true);
    const before = saprolings(t);
    t.reply(0, false, n);
    t.reply(1, true);
    expect(t.lines).toContain(n === 1 ? 'The loop was repeated once.' : 'The loop was repeated ' + n.toLocaleString('en-US') + ' times.');
    expect(saprolings(t)).toBe(before + n);
    expect([t.sc.state.pending, t.sc.state.turn.priority, t.sc.state.stage]).toEqual([null, 0, 'playing']);
    // Their chance: without what makes the tokens, the last trigger is the end of it.
    sacrificeMound(t);
    for (let i = 0; i < 20 && t.sc.state.zones.stack.length > 0; i++) t.settle(1, 1);
    expect(t.sc.state.zones.stack).toHaveLength(0);
    expect(saprolings(t)).toBe(before + n + 1);
    expect(t.sc.state.result).toBeNull();
    expectInvariants(t.sc.state, t.sc.lib);
  });

  it('stops for the one who can stop it each round, though their settings pass, also after they were asked again', () => {
    const t = withAltar(true);
    t.reply(0, false);
    for (let i = 0; i < 12; i++) {
      if (asked(t)) t.reply(0, false);
      expect([asked(t), t.sc.state.turn.priority]).toEqual([false, 0]);
      const before = saprolings(t);
      t.d.pass(0);
      expect(saprolings(t)).toBe(before + 1);
    }
    if (asked(t)) t.reply(0, false);
    sacrificeMound(t);
    t.settle(1);
    expect([t.sc.state.zones.stack.length, t.sc.state.result]).toEqual([0, null]);
  });

  it('holds nobody up when a number is said after all and somebody responds at once', () => {
    const t = withAltar(true);
    t.reply(0, false);
    spin(t);
    t.reply(0, false, 10);
    t.reply(1, false);
    expect(t.sc.state.loops?.hold).toBeUndefined();
  });

  it('the earliest to stop it decides, and the question names the loop and how often it can run', () => {
    const t = withAltar(true, 3);
    const body = t.sc.state.pending!.prompts[0]!.body;
    if (body.k !== 'yesNo' || !body.loop) throw new Error('not the question');
    expect(body.loop.steps.join(' ')).toContain('Root Heap');
    expect(body.loop.times).toBeGreaterThan(1_000_000);
    const before = saprolings(t);
    const p = t.sc.state.pending!.prompts[0]!;
    expect(t.d.refuse(0, { t: 'answer', prompt: p.id, answer: { k: 'yesNo', yes: false, after: body.loop.times + 1 } })).toContain('times before you respond');
    t.reply(0, false, 9);
    t.reply(1, true);
    t.reply(2, false, 4);
    expect([saprolings(t) - before, t.sc.state.turn.priority]).toEqual([4, 2]);
    // They let it go on after all: then the other who can stop it has the chance, without being asked again.
    t.d.pass(2);
    expect([asked(t), t.sc.state.turn.priority]).toEqual([false, 0]);
    sacrificeMound(t);
    t.settle(1);
    expect([t.sc.state.zones.stack.length, t.sc.state.result]).toEqual([0, null]);
  });

  it('the same number twice: each of them gets their chance; at once comes before any number', () => {
    const same = withAltar(true, 3);
    const before = saprolings(same);
    same.reply(0, false, 4);
    same.reply(1, false, 4);
    same.reply(2, true);
    expect([saprolings(same) - before, same.sc.state.turn.priority]).toEqual([4, 0]);
    same.d.pass(0);
    expect(same.sc.state.turn.priority).toBe(1);
    const now = withAltar(true, 3);
    const had = saprolings(now);
    now.reply(0, false, 4);
    now.reply(1, false);
    expect([saprolings(now) - had, now.sc.state.pending, now.sc.state.turn.priority]).toEqual([0, null, 1]);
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


describe('a loop that leaves something behind each round', () => {
  it.each([
    ['prevention shields', '{0}: Prevent the next 1 damage that would be dealt to you this turn. You gain 1 life.', (s: { shields?: { left?: number }[] }) => s.shields?.reduce((n, x) => n + (x.left ?? 0), 0)],
    ['regeneration shields', '{0}: Regenerate target creature. You gain 1 life.', (s: { objects: Record<string, { regeneration?: { n: number } }> }) => Object.values(s.objects).reduce((n, o) => n + (o.regeneration?.n ?? 0), 0)],
  ] as const)('has all of its %s after many repeats, as by hand', (_name, text, count) => {
    const t = table({ battlefield: put(readCard('Ward Mite', 'Artifact', '{1}', text), creature('Test Cow', '{1}', 1, 1)) });
    const cow = t.sc.id('Test Cow');
    const use = (): void => {
      const id = t.sc.id('Ward Mite');
      t.d.act(0, viewFor(t.sc.state, t.sc.lib, 0).myActions.find((h) => h.action.t === 'activate' && h.obj === id)!.action);
      for (let p = t.sc.state.pending?.prompts[0]; p; p = t.sc.state.pending?.prompts[0]) t.d.act(0, { t: 'answer', prompt: p.id, answer: p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: cow }]] } : p.default });
      t.settle(1);
    };
    for (let i = 0; i < 3; i++) use();
    t.propose(600);
    t.reply(1, true);
    expect(t.lines.at(-1)).toBe('The loop was repeated 600 times.');
    expect([t.life()[0], count(t.sc.state as never)]).toEqual([643, 603]);
  });
});

describe('a loop that leaves the same effect each round', () => {
  const MANY = 1_000_000_000_000;
  const loopOf = (text: string, ...more: CardSpec[]) => {
    const t = table({ battlefield: put(readCard('Mirror Newt', 'Creature — Newt', '{1}', text, '1/1'), ...more) });
    const at = (name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
    const use = (on = 'Mirror Newt'): void => {
      const id = t.sc.id('Mirror Newt');
      t.d.act(0, viewFor(t.sc.state, t.sc.lib, 0).myActions.find((h) => h.action.t === 'activate' && h.obj === id)!.action);
      for (let p = t.sc.state.pending?.prompts[0]; p; p = t.sc.state.pending?.prompts[0]) t.d.act(p.seat, { t: 'answer', prompt: p.id, answer: p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id(on) }]] } : p.default });
      t.settle(1);
    };
    return { ...t, at, use };
  };
  const size = (d: { power?: number | null; toughness?: number | null }): unknown[] => [d.power, d.toughness];

  it('adds its bonuses up to one, which ends with the turn', () => {
    const t = loopOf('{0}: This creature gets +1/+2 until end of turn.');
    for (let i = 0; i < 3; i++) t.use();
    t.propose(MANY);
    t.reply(1, true);
    expect(t.lines.at(-1)).toBe('The loop was repeated 1,000,000,000,000 times.');
    expect(t.parts()).toBe(0);
    expect(t.sc.state.effects.length).toBeLessThan(5);
    expect(size(t.at('Mirror Newt'))).toEqual([MANY + 4, 2 * MANY + 7]);
    // The table goes on as before.
    t.use();
    expect(size(t.at('Mirror Newt'))).toEqual([MANY + 5, 2 * MANY + 9]);
    const turn = t.sc.state.turn.number;
    for (let i = 0; i < 60 && t.sc.state.turn.number === turn; i++) { const p = t.sc.state.pending?.prompts[0]; if (p) t.d.act(p.seat, { t: 'answer', prompt: p.id, answer: p.default }); else t.d.pass(t.sc.state.turn.priority!); }
    expect(size(t.at('Mirror Newt'))).toEqual([1, 1]);
  });

  it('is the same as by hand, for bonuses to everyone and with a trigger for each', () => {
    const font = readCard('Loud Font', 'Enchantment', '{1}', 'Whenever you gain life, creatures you control get +1/+1 until end of turn.');
    const [hand, loop] = [0, 1].map(() => loopOf('{0}: You gain 1 life.', font, creature('Test Cow', '{1}', 1, 1))) as [ReturnType<typeof loopOf>, ReturnType<typeof loopOf>];
    for (let i = 0; i < 43; i++) hand.use();
    for (let i = 0; i < 3; i++) loop.use();
    loop.propose(40);
    loop.reply(1, true);
    for (const name of ['Mirror Newt', 'Test Cow']) expect(size(loop.at(name))).toEqual(size(hand.at(name)));
    expect(loop.life()).toEqual(hand.life());
    expect(loop.sc.state.effects.length).toBeLessThan(hand.sc.state.effects.length);
  });

  it('stops at the round that kills the creature', () => {
    const t = loopOf('{0}: Target creature gets -0/-1 until end of turn.', creature('Test Ox', '{1}', 0, 50_000));
    for (let i = 0; i < 3; i++) t.use('Test Ox');
    t.propose(MANY);
    t.reply(1, true);
    expect(t.sc.state.zones.graveyard[0]).toHaveLength(1);
    expect(t.lines.at(-1)).toMatch(/^The loop stopped after 49,99[67] of/);
  });

  it('stops where a bonus sets something else off', () => {
    const late = readCard('Late Horn', 'Enchantment', '{1}', 'Whenever you gain life, if you control a creature with power 1000 or greater, target opponent loses 1 life.');
    const t = loopOf('{0}: This creature gets +1/+0 until end of turn. You gain 1 life.', late);
    for (let i = 0; i < 3; i++) t.use();
    t.propose(MANY);
    t.reply(1, true);
    expect(size(t.at('Mirror Newt'))).toEqual([1000, 1]);
    expect(t.lines.at(-1)).toMatch(/^The loop stopped after 99[67] of/);
  });

  it.each([
    ['flying', '{0}: This creature gains flying until end of turn.'],
    ['a rule', "{0}: Target creature can't be blocked this turn. You gain 1 life."],
    ['a colour', '{0}: This creature becomes blue until end of turn. You gain 1 life.'],
    ['a size', '{0}: This creature has base power and toughness 5/5 until end of turn. You gain 1 life.'],
  ])('keeps %s once', (_name, text) => {
    const t = loopOf(text);
    for (let i = 0; i < 3; i++) t.use();
    t.propose(MANY);
    t.reply(1, true);
    expect(t.lines.at(-1)).toBe('The loop was repeated 1,000,000,000,000 times.');
    expect(t.sc.state.effects.length + t.sc.state.ruleEffects.length).toBeLessThan(5);
  });

  it('does not add up what grows by more each time', () => {
    const t = loopOf('{0}: Double the power of target creature until end of turn.');
    for (let i = 0; i < 3; i++) t.use();
    t.propose(30);
    t.reply(1, true);
    expect(size(t.at('Mirror Newt'))).toEqual([2 ** 33, 1]);
  });

  it('is offered no more often than effects that stay apart fit on the table', () => {
    const t = loopOf('{0}: You gain 1 life at the beginning of the next end step.');
    for (let i = 0; i < 3; i++) t.use();
    expect(t.offer()!.max).toBe(497);
  });

  it('is played in short parts where every token comes out different', () => {
    const t = loopOf('{0}: Create a 1/1 green Frog creature token. Creatures you control get +1/+0 until end of turn.');
    for (let i = 0; i < 3; i++) t.use();
    t.propose(60);
    t.reply(1, true);
    expect(t.parts()).toBeGreaterThan(5);
    const powers = allChars(t.sc.state, t.sc.lib).filter((o) => o.name === 'Frog').map((o) => o.power).sort((a, b) => a! - b!);
    expect(powers).toEqual(Array.from({ length: 63 }, (_, i) => i + 2));
  });
});

describe('no loop is seen where things only happen several times', () => {
  const sap = (n: number): CardSpec[] => Array.from({ length: n }, (_, i) => creature('Sprig ' + i, '{G}', 1, 1));
  const gain = 'you gain 1 life.';
  const go = (text: string): CardSpec => readCard('Gong', 'Artifact', '{1}', '{0}: ' + text);
  /** What can be noticed by now: a repeat offered to anyone, or a question about a loop. */
  const seen = (t: ReturnType<typeof table>): string | null => {
    if (t.sc.state.pending?.prompts.some((p) => p.body.k === 'yesNo' && p.body.loop !== undefined)) return 'a question';
    return ([0, 1] as Seat[]).some((s) => t.offer(s) !== undefined) ? 'an offer' : null;
  };
  it.each<[name: string, cards: CardSpec[], gained: number]>([
    ['three creatures enter together', [go('Create three 1/1 green Frog creature tokens.'), readCard('Font', 'Enchantment', '{1}', 'Whenever a creature enters, ' + gain)], 3],
    ['forty creatures enter together', [go('Create forty 1/1 green Frog creature tokens.'), readCard('Font', 'Enchantment', '{1}', 'Whenever a creature enters, ' + gain)], 40],
    ['ten creatures die together', [go('Destroy all creatures.'), ...sap(10), readCard('Font', 'Enchantment', '{1}', 'Whenever a creature dies, ' + gain)], 10],
    ['five permanents see the same thing', [go('Create a 1/1 green Frog creature token.'), ...Array.from({ length: 5 }, (_, i) => readCard('Font ' + i, 'Enchantment', '{1}', 'Whenever a creature enters, ' + gain))], 5],
    ['five of one name see the same thing', [go('Create a 1/1 green Frog creature token.'), ...Array.from({ length: 5 }, () => readCard('Font', 'Enchantment', '{1}', 'Whenever a creature enters, ' + gain))], 5],
    ['one sets off the next, and stops at a limit', [go('You gain 1 life.'), readCard('Font', 'Enchantment', '{1}', 'Whenever you gain life, ' + gain + ' This ability triggers only three times each turn.')], 4],
    ['one sets off the next, until no creature is left', [go('Sacrifice a creature.'), ...sap(12), readCard('Font', 'Enchantment', '{1}', 'Whenever a creature dies, sacrifice a creature. You gain 1 life.')], 12],
  ])('%s', (_name, cards, gained) => {
    const t = table({ battlefield: put(...cards), life: [40, 40] });
    const id = t.sc.id('Gong');
    t.d.act(0, viewFor(t.sc.state, t.sc.lib, 0).myActions.find((h) => h.action.t === 'activate' && h.obj === id)!.action);
    for (let i = 0; i < 500; i++) {
      expect(seen(t)).toBeNull();
      if (!t.sc.state.pending && t.sc.state.zones.stack.length === 0) break;
      t.settle(1, 1);
    }
    expect(t.life()[0]).toBe(40 + gained);
  });

  it.each([null, 3, 1000])('an ability that sets itself off until a number is reached is no draw, and repeating it (%s) never goes past the number', (times) => {
    const t = table({ battlefield: put(go('You gain 1 life.'), readCard('Font', 'Enchantment', '{1}', 'Whenever you gain life, if you have 64 or less life, ' + gain)), life: [40, 40] });
    const id = t.sc.id('Gong');
    t.d.act(0, viewFor(t.sc.state, t.sc.lib, 0).myActions.find((h) => h.action.t === 'activate' && h.obj === id)!.action);
    let offered = false;
    for (let i = 0; i < 500 && (t.sc.state.pending || t.sc.state.zones.stack.length > 0); i++) {
      expect(seen(t)).not.toBe('a question');
      if (t.offer() && !offered) {
        offered = true;
        if (times !== null) {
          t.propose(times);
          t.reply(1, true);
          continue;
        }
      }
      t.settle(1, 1);
    }
    expect([offered, t.life()[0], t.sc.state.stage]).toEqual([true, 65, 'playing']);
  });

  it('three attackers that each trigger, in three turns running', () => {
    const t = table({ battlefield: put(...sap(3), readCard('Font', 'Enchantment', '{1}', 'Whenever a creature you control attacks, ' + gain)), life: [40, 400] });
    for (let i = 0; i < 400 && t.life()[0]! < 49; i++) {
      expect(seen(t)).toBeNull();
      const p = t.sc.state.pending?.prompts[0];
      if (p?.body.k === 'attackers') t.d.act(p.seat, { t: 'answer', prompt: p.id, answer: { k: 'attackers', attacks: p.body.options.map((o) => ({ id: o.id, target: o.targets[0]! })) } });
      else if (p) t.d.act(p.seat, { t: 'answer', prompt: p.id, answer: p.default });
      else t.d.pass(t.sc.state.turn.priority!);
    }
    expect(t.life()[0]).toBe(49);
  });
});
