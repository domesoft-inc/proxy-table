// A swarm (swarm.ts) must come to the same as its tokens one by one: every card here is played on both
// tables, and a loop here is played by hand and by the shortcut (loops.ts). A new effect that counts
// objects instead of what they stand for fails here: add its wording to the list.
import { describe, expect, it } from 'vitest';
import type { Action } from './actions.js';
import { chars } from './characteristics.js';
import { clone } from './clone.js';
import { goOn } from './engine.js';
import type { Answer, Prompt } from './prompts.js';
import type { GameObject } from './state.js';
import { howMany, stamp, tally } from './state.js';
import { setMany } from './swarm.js';
import { driver, everyoneStopsEverywhere } from './testing/harness.js';
import { readCard } from './testing/play.js';
import { basic, creature, expectInvariants, scenario, type CardSpec } from './testing/scenario.js';
import { viewFor } from './view.js';

type Pick = (p: Prompt) => Answer | undefined;
const kiln = readCard('Frog Kiln', 'Artifact', '{1}', '{0}: Create a 1/1 green Frog creature token.');
const device = (text: string, name = 'Device'): CardSpec => readCard(name, 'Artifact', '{1}', text);

function table(cards: CardSpec[], theirs: CardSpec[] = []) {
  const libraries = [0, 1].map(() => Array.from({ length: 30 }, () => basic('Forest')));
  const sc = scenario({ libraries, battlefield: [cards, theirs], life: [400, 4000] });
  everyoneStopsEverywhere(sc.state);
  const d = driver(sc);
  const answer = (pick?: Pick): boolean => {
    const group = sc.state.pending;
    const p = group?.prompts.find((_, i) => !group.answers[i]);
    if (p) d.act(p.seat, { t: 'answer', prompt: p.id, answer: pick?.(p) ?? p.default });
    return p !== undefined;
  };
  const use = (name: string, pick?: Pick): void => {
    const id = sc.id(name);
    d.act(0, viewFor(sc.state, sc.lib, 0).myActions.find((h) => h.action.t === 'activate' && h.obj === id)!.action as Action);
    for (let i = 0; i < 1000; i++) if (!answer(pick)) {
      if (sc.state.zones.stack.length === 0) return;
      d.pass(sc.state.turn.priority!);
    }
  };
  const frogs = (): GameObject[] => sc.state.zones.battlefield.map((id) => sc.state.objects[id]!).filter((o) => o.kind === 'token');
  /** n Frogs with so many counters each, there since before the turn: as one swarm, or one by one. */
  const crowd = (n: number, swarm: boolean, counters = 0): void => {
    use('Frog Kiln');
    const first = frogs()[0]!;
    first.controlSinceTurn = -1;
    if (counters > 0) first.counters = { '+1/+1': counters };
    delete sc.state.turn.log;
    if (swarm) return setMany(first, n);
    for (let i = 1; i < n; i++) {
      const id = 'frog' + i;
      sc.state.objects[id] = { ...clone(first), id, timestamp: stamp(sc.state) };
      sc.state.zones.battlefield.push(id);
    }
  };
  /** How many tokens of each size there are, and everyone's life. */
  const sum = () => {
    const sizes: Record<string, number> = {};
    for (const o of frogs()) {
      const c = chars(sc.state, sc.lib, o.id);
      const key = c.name + ' ' + c.power + '/' + c.toughness + (o.status.tapped ? ' tapped' : '');
      sizes[key] = (sizes[key] ?? 0) + howMany(o);
    }
    return { sizes, life: sc.state.players.map((p) => p.life) };
  };
  const loop = (times: number): void => {
    d.act(0, { t: 'loop', id: viewFor(sc.state, sc.lib, 0).loop!.id, times });
    d.act(1, { t: 'answer', prompt: sc.state.pending!.prompts[0]!.id, answer: { k: 'yesNo', yes: true } });
    for (let r = goOn(sc.state, sc.lib); r; r = goOn(sc.state, sc.lib)) sc.state = r.state;
  };
  return { sc, d, answer, use, frogs, crowd, sum, loop };
}

const everything: Pick = (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.slice(0, p.body.max) } : undefined);

describe('a swarm comes to the same as its tokens one by one', () => {
  it.each<[string, number?, Pick?]>([
    ['{0}: Each player sacrifices half the creatures they control, rounded up.'],
    ['{0}: Each player sacrifices a third of the creatures they control, rounded up.'],
    ['{0}: Sacrifice ten creatures.'],
    ['{0}: Choose two creatures you control. Destroy them.'],
    ['{0}: Tap up to three creatures you control.', undefined, everything],
    ['{0}: Each player chooses a creature they control, then sacrifices the rest.'],
    ['{0}: Each player chooses from among the permanents they control an artifact, a creature, an enchantment, and a land, then sacrifices the rest.'],
    ['{0}: Destroy all creatures. You gain 1 life for each creature destroyed this way.'],
    ['{0}: Exile all creatures. You gain 1 life for each creature exiled this way.'],
    ["{0}: Return all creatures to their owners' hands. You gain 1 life for each creature returned this way."],
    ['{0}: Tap all creatures you control. You gain 1 life for each creature tapped this way.'],
    ['{0}: Each creature you control deals 1 damage to each opponent.'],
    ['{0}: Each creature you control deals damage equal to its power to each opponent.', 2],
    ['{0}: You gain life equal to the number of +1/+1 counters on creatures you control.', 2],
    ['{0}: You gain life equal to the total power of creatures you control.', 2],
    ['{0}: Proliferate.', 2, everything],
    ['{0}: Put a +1/+1 counter on each creature you control.'],
    ['{0}: For each creature you control, create a 1/1 green Frog creature token.'],
  ])('%s', (text, counters, pick) => {
    const [swarm, single] = [true, false].map((many) => {
      const t = table([kiln, device(text)]);
      t.crowd(80, many, counters);
      const before = t.sum();
      t.use('Device', pick);
      expect(t.sum()).not.toEqual(before);
      expectInvariants(t.sc.state, t.sc.lib);
      return t.sum();
    });
    expect(swarm).toEqual(single);
  });

  it('also where more must be sacrificed than are chosen one by one', () => {
    for (const [have, go] of [[1000, 400], [401, 400], [400, 400], [300, 150], [50, 400]] as const) {
      const t = table([kiln, device('{0}: Each player sacrifices X creatures, where X is your life total.')]);
      t.crowd(have, true);
      t.sc.state.players[0]!.life = go;
      t.use('Device');
      expect(tally(t.frogs())).toBe(Math.max(0, have - go));
      expectInvariants(t.sc.state, t.sc.lib);
    }
  });

  it('when each of several creatures blocks a different one of them', () => {
    const walls = [0, 1, 2].map((i) => creature('Wall ' + i, '{1}', 0, 9));
    const through = [true, false].map((swarm) => {
      const t = table([kiln], walls);
      t.crowd(80, swarm);
      const until = (k: string): Prompt => {
        for (let i = 0; i < 40 && t.sc.state.pending?.prompts[0]?.body.k !== k; i++) if (!t.answer()) t.d.pass(t.sc.state.turn.priority!);
        return t.sc.state.pending!.prompts[0]!;
      };
      t.d.act(0, { t: 'answer', prompt: until('attackers').id, answer: { k: 'attackers', attacks: t.frogs().map((o) => ({ id: o.id, target: { player: 1 } })) } });
      const ask = until('blockers');
      const from = ask.body.k === 'blockers' ? ask.body.options[0]!.canBlock : [];
      t.d.act(1, { t: 'answer', prompt: ask.id, answer: { k: 'blockers', blocks: walls.map((_, i) => ({ id: t.sc.id('Wall ' + i), attackers: [from[i]!] })) } });
      for (let i = 0; i < 40 && t.sc.state.players[1]!.life === 4000; i++) if (!t.answer()) t.d.pass(t.sc.state.turn.priority!);
      expectInvariants(t.sc.state, t.sc.lib);
      return 4000 - t.sc.state.players[1]!.life;
    });
    expect(through).toEqual([77, 77]);
  });
});

describe('a loop repeated by the shortcut comes to the same as by hand', () => {
  const both = (cards: CardSpec[], round: string[], times: number) => {
    const [byHand, short] = [table(cards), table(cards)];
    for (let i = 0; i < times + 3; i++) for (const name of round) byHand.use(name);
    for (let i = 0; i < 3; i++) for (const name of round) short.use(name);
    short.loop(times);
    expect(short.sum()).toEqual(byHand.sum());
    expectInvariants(short.sc.state, short.sc.lib);
    return short.sum();
  };

  it('with tokens of one name and two sizes, whichever is made last', () => {
    const big = device('{0}: Create a 5/5 green Frog creature token.', 'Big Kiln');
    for (const round of [['Frog Kiln', 'Big Kiln'], ['Big Kiln', 'Frog Kiln']]) {
      expect(both([kiln, big], round, 60).sizes).toEqual({ 'Frog 1/1': 63, 'Frog 5/5': 63 });
    }
  });

  it('with tokens that are bigger each time', () => {
    const { sizes } = both([device('{0}: Create an X/X green Ooze creature token, where X is the number of creatures you control plus one.')], ['Device'], 40);
    expect(Object.keys(sizes)).toHaveLength(43);
  });

  it('and never uses up a creature that only has the name of what was used up', () => {
    const altar = device('{0}, Sacrifice a creature: Create a 1/1 green Frog creature token. You gain 1 life.', 'Altar');
    for (const at of [0, 1, 2, 3]) {
      const t = table([kiln, altar]);
      for (let i = 0; i < 4; i++) t.use('Frog Kiln');
      const kept = t.frogs()[at]!.id;
      t.sc.state.objects[kept]!.counters = { '+1/+1': 9 };
      for (let i = 0; i < 3; i++) t.use('Altar', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [p.body.from.find((id) => id !== kept)!] } : undefined));
      t.loop(50);
      expect(t.sum()).toEqual({ sizes: { 'Frog 10/10': 1, 'Frog 1/1': 3 }, life: [453, 4000] });
    }
  });
});
