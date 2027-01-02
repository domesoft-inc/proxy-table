// A swarm (swarm.ts) must come to the same as its tokens one by one: every card here is played on both
// tables, and a loop here is played by hand and by the shortcut (loops.ts). A new effect that counts
// objects instead of what they stand for fails here: add its wording to the list.
import { describe, expect, it } from 'vitest';
import type { Action } from './actions.js';
import { whyNot } from './casting.js';
import { chars } from './characteristics.js';
import { clone } from './clone.js';
import { dealDamage } from './damage.js';
import { apply, goOn } from './engine.js';
import type { Answer, Prompt } from './prompts.js';
import type { GameObject } from './state.js';
import { howMany, MAX_POOL, stamp, tally, turnLog } from './state.js';
import type { CostSymbol } from '@proxytable/shared';
import { applyChanges, canPay } from './costs.js';
import type { CostIR } from './ir.js';
import { spellCostChanges, type CostChanges } from './playerRules.js';
import { extraLandDrops } from './rules.js';
import { ABILITY_KEYWORDS, expandKeywords } from './builtin.js';
import { canSwarm, divided, FOR_OTHERS, gather, separate, setMany, topUp } from './swarm.js';
import { driver, everyoneStopsEverywhere } from './testing/harness.js';
import { readCard } from './testing/play.js';
import { basic, creature, expectInvariants, scenario, token, type CardSpec } from './testing/scenario.js';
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

const C = 'Creatures you control have ';
/** Enough for a stack with the LOOSE beside it (swarm.ts). Single tokens that each trigger take time by the square of how many they are. */
const FEW = 41;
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

  it.each<[string, string[], number?, Pick?]>([
    ['more damage from each source', ['If a source you control would deal damage to an opponent, it deals that much damage plus 1 instead.', '{0}: Each creature you control deals 1 damage to each opponent.']],
    ['an ability of each that does two things', ['Creatures you control have "When this creature becomes tapped, put a +1/+1 counter on it. You gain 1 life."', '{0}: Tap all creatures you control.'], FEW],
    ['a cost of thirty', ['Sacrifice thirty creatures: You gain 1 life.']],
    ['lifelink, and what sees each gain', ['Creatures you control have lifelink.', 'Whenever you gain life, each opponent loses 1 life.', '{0}: Each creature you control deals 1 damage to each opponent.']],
    ['a limit on how often it triggers', ['Whenever a creature you control becomes tapped, put a +1/+1 counter on it. This ability triggers only twice each turn.', '{0}: Tap all creatures you control.']],
    ['a trigger that only reads its own power', [C + '"Whenever this creature becomes tapped, you gain life equal to its power."', '{0}: Tap all creatures you control.'], 9],
    ['as much life as each of them dealt', [C + '"Whenever this creature deals damage to an opponent, you gain that much life."', '{0}: Each creature you control deals 2 damage to each opponent.'], 9],
    ['as much life as any of them dealt', ['Whenever a creature you control deals damage to an opponent, you gain that much life.', '{0}: Each creature you control deals 2 damage to each opponent.'], 9],
    ['as much life as so many dealt together', ['Whenever a creature you control deals damage to an opponent, you gain that much life.', '{0}: Each creature you control deals 1 damage to each opponent.'], 99],
    ['counters put on each', ['Whenever one or more +1/+1 counters are put on a creature you control, you gain 1 life.', '{0}: Put two +1/+1 counters on each creature you control.'], FEW],
    ['counters put on each, and more on it', ['Whenever one or more +1/+1 counters are put on a creature you control, tap that creature. You gain 1 life.', '{0}: Put a +1/+1 counter on each creature you control.'], FEW],
    ['triggers of each for each of the others', [C + '"Whenever a creature you control becomes tapped, you gain 1 life."', '{0}: Tap all creatures you control.'], 9],
    ['counters on each by each', [C + '"Whenever a creature you control becomes tapped, put a +1/+1 counter on it."', '{0}: Tap all creatures you control.'], 9],
    ['two abilities, each doing something to itself', [C + '"Whenever this creature becomes tapped, put a +1/+1 counter on it." and "Whenever this creature becomes tapped, put a +1/+1 counter on it. You gain life equal to its power."', '{0}: Tap all creatures you control.'], 9],
    ['once each turn, on one of many', ['Whenever a creature you control becomes tapped, put a +1/+1 counter on it. This ability triggers only once each turn.', '{0}: Tap all creatures you control.']],
    ['three times each turn, two for each', ['Whenever a +1/+1 counter is put on a creature you control, put a -1/-1 counter on it. You gain 1 life. This ability triggers only three times each turn.', '{0}: Put two +1/+1 counters on each creature you control.']],
    ['any number of those that got a counter', ['{0}: Put a +1/+1 counter on each creature you control. Then choose any number of creatures you control that had a counter put on them this way. Destroy them.'], 10, everything],
    ['two parts of a cost that meet in one of them', ['Sacrifice 120 creatures, Remove a +1/+1 counter from among creatures you control: You gain 1 life.'], 120],
    ['counters taken off', ['{0}: Remove a +1/+1 counter from each creature you control. You gain 1 life for each counter removed this way.']],
  ])('%s', (_name, texts, size = 80, pick = undefined) => {
    const [swarm, single] = [true, false].map((many) => {
      const t = table([kiln, ...texts.map((x, i) => device(x, i === texts.length - 1 ? 'Device' : 'Helper'))]);
      t.crowd(size, many, 2);
      const before = t.sum();
      t.use('Device', pick);
      expect(t.sum()).not.toEqual(before);
      expectInvariants(t.sc.state, t.sc.lib);
      return t.sum();
    });
    expect(swarm).toEqual(single);
  });

  it('each of them adds what its static ability adds', () => {
    for (const text of ['Creatures you control get +1/+1.', 'Other creatures you control get +1/+1.']) {
      const [swarm, single] = [true, false].map((many) => {
        const t = table([kiln, creature('Bear', '{1}', 2, 2)]);
        t.crowd(30, many);
        for (const o of t.frogs()) { o.tokenDef!.values.abilities = device(text).extra; expect(canSwarm(o)).toBe(true); }
        stamp(t.sc.state);
        return [t.sum().sizes, chars(t.sc.state, t.sc.lib, t.sc.id('Bear')).power];
      });
      expect(swarm).toEqual(single);
      expect(swarm![1]).toBe(32);
    }
  });

  it('deals damage at random to others of its own', () => {
    const spite = device('{0}: Each creature you control deals 1 damage to each creature.');
    const ir = spite.extra[0]!;
    if (ir.kind !== 'activated' || ir.effect.steps[0]?.op !== 'damage') throw new Error('not read');
    ir.effect.steps[0].random = true;
    const t = table([kiln, spite]);
    t.crowd(20, true);
    t.use('Device');
    // Each draws among all the others, also what an earlier draw was taken out of.
    expect(tally(t.frogs())).toBeGreaterThan(0);
    expect(tally(t.frogs())).toBeLessThan(16);
    expectInvariants(t.sc.state, t.sc.lib);
  });

  it('draws also among what an earlier draw was taken out of', () => {
    const spite = device('{0}: Each creature you control deals 1 damage to each creature.');
    const ir = spite.extra[0]!;
    if (ir.kind !== 'activated' || ir.effect.steps[0]?.op !== 'damage') throw new Error('not read');
    const step = ir.effect.steps[0];
    step.random = true;
    if (step.from?.t !== 'each' || step.to.t !== 'each') throw new Error('not read');
    step.from.filter = { subtypes: ['Frog'], controller: 'you' };
    step.to.filter = { subtypes: ['Toad'] };
    const t = table([kiln, spite]);
    t.crowd(26, true);
    const rest = separate(t.sc.state, t.frogs()[0]!.id, 6)!;
    t.sc.state.objects[rest]!.tokenDef!.values.subtypes = ['Toad'];
    stamp(t.sc.state);
    t.use('Device');
    // Six draws among twenty: not all of them the same one.
    expect(tally(t.frogs())).toBeLessThan(25);
    expect(tally(t.frogs())).toBeGreaterThanOrEqual(20);
  });

  it('does to each what triggers of one kind do to another, and to what has them', () => {
    const [swarm, single] = [true, false].map((many) => {
      const t = table([kiln, device('{0}: Tap all creatures you control.')]);
      t.crowd(7, many);
      const ability = device('Whenever an artifact you control becomes tapped, put a +1/+1 counter on it. Put a +1/+1 counter on this creature.').extra;
      // Four of the seven are artifacts too, and the other three have the ability.
      if (many) separate(t.sc.state, t.frogs()[0]!.id, 4);
      for (const [i, o] of t.frogs().entries()) {
        if (many ? i === 0 : i < 4) o.tokenDef!.values.types = ['artifact', 'creature'];
        else o.tokenDef!.values.abilities = ability;
      }
      stamp(t.sc.state);
      t.use('Device');
      return t.sum();
    });
    expect(swarm!.sizes).toEqual({ 'Frog 4/4 tapped': 4, 'Frog 5/5 tapped': 3 });
    expect(swarm).toEqual(single);
  });

  it('a repeated loop leaves tokens that triggered as often as they would have', () => {
    const maker = device('{0}: Create a 1/1 green Frog creature token with "Whenever a creature enters, you gain 1 life. This ability triggers only twice each turn."', 'Maker');
    const [loop, hand] = [true, false].map((short) => {
      const t = table([maker]);
      for (let i = 0; i < (short ? 4 : 24); i++) t.use('Maker');
      if (short) t.loop(20);
      t.use('Maker');
      return [tally(t.frogs()), t.sc.state.players[0]!.life];
    });
    expect(loop).toEqual(hand);
  });

  it('a repeated loop takes no more counters off one creature than it has', () => {
    const t = table([device('{0}: Move a +1/+1 counter from target creature you control onto another target creature you control. You gain 1 life.'), { ...creature('Bear', '{1}', 2, 2) }, { ...creature('Bear', '{1}', 2, 2) }]);
    const bears = t.sc.state.zones.battlefield.map((id) => t.sc.state.objects[id]!).filter((o) => chars(t.sc.state, t.sc.lib, o.id).name === 'Bear').map((o) => o.id);
    t.sc.state.objects[bears[0]!]!.counters = { '+1/+1': 700 };
    stamp(t.sc.state);
    const pick: Pick = (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: bears[0]! }], [{ obj: bears[1]! }]] } : undefined);
    for (let i = 0; i < 3; i++) t.use('Device', pick);
    const has = (): number[] => bears.map((id) => t.sc.state.objects[id]!.counters['+1/+1'] ?? 0);
    t.loop(2000);
    expect(Math.min(...has())).toBeGreaterThanOrEqual(0);
    expect(has()[0]! + has()[1]!).toBe(700);
  });

  /** What player 0 gained, one gain after the other. */
  const gained = (t: ReturnType<typeof table>, from: number): number[] => t.sc.state.events.flatMap((e) => (e.seq >= from && e.e.k === 'life' && e.e.cause === 'gain' ? [e.e.delta] : []));

  it('tells each trigger what its own token dealt past a shield, and has none for one that dealt nothing', () => {
    for (const text of [C + '"Whenever this creature deals damage to an opponent, you gain that much life."', 'Whenever a creature you control deals damage to an opponent, you gain that much life.']) {
      for (const [shield, gains] of [[1, [1, 2, 2]], [2, [2, 2]], [3, [1, 2]]] as const) {
        for (const many of [true, false]) {
          const t = table([kiln, device(text, 'Helper'), device('{0}: Each creature you control deals 2 damage to each opponent.')]);
          t.crowd(3, many);
          t.sc.state.shields = [{ id: 'sh1', turn: t.sc.state.turn.number, combat: false, objs: [], side: 'to', left: shield, seats: [1] }];
          const from = t.sc.state.eventSeq;
          t.use('Device');
          expect([...gained(t, from)].sort()).toEqual([...gains].sort());
        }
      }
    }
  });

  it('of more than trigger one by one, what they dealt together is gained once', () => {
    const t = table([kiln, device('Whenever a creature you control deals damage to an opponent, you gain that much life.', 'Helper'), device('{0}: Each creature you control deals 1 damage to each opponent.')]);
    t.crowd(500, true);
    t.use('Device');
    expect(t.sc.state.players.map((p) => p.life)).toEqual([900, 3500]);
  });

  it('reads each token as it is when its own trigger resolves', () => {
    const [swarm, single] = [true, false].map((many) => {
      const t = table([kiln, device(C + '"Whenever this creature becomes tapped, you gain life equal to its power."', 'Helper'), device('{0}: Tap all creatures you control.')]);
      t.crowd(3, many);
      let grown = false;
      // In response one of them grows, once the triggers are there.
      const grow = (): void => {
        if (grown || t.sc.state.zones.stack.length < 3) return;
        grown = true;
        if (many) expect(t.frogs()).toHaveLength(3);
        t.frogs()[0]!.counters = { '+1/+1': 1 };
        stamp(t.sc.state);
      };
      const id = t.sc.id('Device');
      t.d.act(0, viewFor(t.sc.state, t.sc.lib, 0).myActions.find((h) => h.action.t === 'activate' && h.obj === id)!.action as Action);
      for (let i = 0; i < 100; i++) if (!t.answer()) {
        grow();
        if (t.sc.state.zones.stack.length === 0) break;
        t.d.pass(t.sc.state.turn.priority!);
      }
      expect(grown).toBe(true);
      return t.sc.state.players[0]!.life;
    });
    expect([swarm, single]).toEqual([404, 404]);
  });

  it('what is done to all of them together reaches also those a later trigger takes out', () => {
    const all = 'Whenever one or more creatures you control attack, put a +1/+1 counter on them.';
    const each = C + '"Whenever this creature attacks, put a +1/+1 counter on it."';
    for (const texts of [[all, each], [each, all]]) {
      for (const many of [true, false]) {
        const t = table([kiln, ...texts.map((text, i) => device(text, 'Helper' + i))]);
        t.crowd(3, many);
        const asked = () => t.sc.state.pending?.prompts.find((p) => p.body.k === 'attackers');
        for (let i = 0; i < 100 && !asked(); i++) if (!t.answer()) t.d.pass(t.sc.state.turn.priority!);
        t.d.act(0, { t: 'answer', prompt: asked()!.id, answer: { k: 'attackers', attacks: t.frogs().map((o) => ({ id: o.id, target: { player: 1 } })) } });
        for (let i = 0; i < 100 && (t.sc.state.zones.stack.length > 0 || t.sc.state.pending); i++) if (!t.answer()) t.d.pass(t.sc.state.turn.priority!);
        expect(t.sum().sizes).toEqual({ 'Frog 3/3 tapped': 3 });
      }
    }
  });

  it('knows which of them dealt what when they divide it', () => {
    const t = table([kiln], [creature('Ox', '{1}', 0, 9), creature('Elk', '{1}', 0, 9)]);
    t.crowd(3, true, 1);
    t.frogs()[0]!.tokenDef!.values.abilities = device('Lifelink').extra;
    stamp(t.sc.state);
    const src = chars(t.sc.state, t.sc.lib, t.frogs()[0]!.id);
    const from = t.sc.state.eventSeq;
    dealDamage(t.sc.state, t.sc.lib, [{ src, to: { obj: t.sc.id('Ox') }, n: 3, ...divided(0, 3, 2) }, { src, to: { obj: t.sc.id('Elk') }, n: 3, ...divided(3, 3, 2) }], true);
    expect(gained(t, from)).toEqual([2, 2, 2]);
    expect(t.sc.state.events.flatMap((e) => (e.seq >= from && e.e.k === 'damage' ? [e.e.shares] : []))).toEqual([[[2, 1], [1, 1]], [[0, 1], [1, 1], [2, 1]]]);
  });

  it('changes what each of them deals by itself when they divide it', () => {
    const MORE = 'If a source you control would deal damage, it deals that much damage plus 3 instead.';
    const LESS = 'If a source would deal damage to a creature, prevent 1 of that damage.';
    for (const [rule, gains] of [[MORE, [5, 8, 5]], [LESS, [1, 1]]] as const) {
      for (const ability of ['Lifelink', 'Whenever this creature deals damage, you gain that much life.']) {
        for (const many of [true, false]) {
          const t = table([kiln, device(rule, 'Rule'), device('{0}: Untap all creatures you control.')], [creature('Ox', '{1}', 0, 30), creature('Elk', '{1}', 0, 30)]);
          t.crowd(3, many, 1);
          for (const o of t.frogs()) o.tokenDef!.values.abilities = device(ability).extra;
          stamp(t.sc.state);
          const srcs = t.frogs().map((o) => chars(t.sc.state, t.sc.lib, o.id));
          const [ox, elk] = ['Ox', 'Elk'].map((name) => ({ obj: t.sc.id(name) }));
          const from = t.sc.state.eventSeq;
          dealDamage(t.sc.state, t.sc.lib, many
            ? [{ src: srcs[0]!, to: ox!, n: 3, ...divided(0, 3, 2) }, { src: srcs[0]!, to: elk!, n: 3, ...divided(3, 3, 2) }]
            : [{ src: srcs[0]!, to: ox!, n: 2 }, { src: srcs[1]!, to: ox!, n: 1 }, { src: srcs[1]!, to: elk!, n: 1 }, { src: srcs[2]!, to: elk!, n: 2 }], true);
          t.use('Device');
          expect([ability, many, gained(t, from).sort()]).toEqual([ability, many, [...gains].sort()]);
        }
      }
    }
  });

  it('holds each of them to its own limit, whichever dealt damage first', () => {
    for (const [limit, gains] of [['once', [2, 2, 2]], ['twice', [2, 2, 2, 2, 2, 2]]] as const) {
      for (const many of [true, false]) {
        const t = table([kiln, device(C + '"Whenever this creature deals damage to an opponent, you gain that much life. This ability triggers only ' + limit + ' each turn."', 'Helper'), device('{0}: Untap all creatures you control.')]);
        t.crowd(3, many);
        const srcs = t.frogs().map((o) => chars(t.sc.state, t.sc.lib, o.id));
        const from = t.sc.state.eventSeq;
        // The middle one deals none at first, then all do, three times over: read together.
        const hits = (who: number[]) => (many
          ? [{ src: srcs[0]!, to: { player: 1 }, n: 2 * who.length, sources: 3, shares: [0, 1, 2].map((i): [number, number] => [who.includes(i) ? 2 : 0, 1]) }]
          : who.map((i) => ({ src: srcs[i]!, to: { player: 1 }, n: 2 })));
        for (const who of [[0, 2], [0, 1, 2], [0, 1, 2]]) dealDamage(t.sc.state, t.sc.lib, hits(who), false);
        t.use('Device');
        expect([limit, many, gained(t, from)]).toEqual([limit, many, gains]);
        dealDamage(t.sc.state, t.sc.lib, t.frogs().map((o) => ({ src: chars(t.sc.state, t.sc.lib, o.id), to: { player: 1 }, n: 2 * howMany(o), ...(howMany(o) > 1 ? { sources: howMany(o) } : {}) })), false);
        t.use('Device');
        expect(gained(t, from)).toEqual(gains);
      }
    }
  });

  it('has enough of them stand alone to block, whatever others like them cannot', () => {
    const drake = { ...creature('Drake', '{1}', 2, 2), extra: [...device('Flying').extra, ...device('Menace').extra] };
    const t = table([kiln, drake, creature('Ox', '{1}', 2, 2)]);
    t.crowd(7, false);
    const [first, ...others] = t.frogs();
    for (const o of t.frogs()) { o.owner = 1; o.controller = 1; }
    for (const o of others.slice(0, 2)) { delete t.sc.state.objects[o.id]; t.sc.state.zones.battlefield.splice(t.sc.state.zones.battlefield.indexOf(o.id), 1); }
    setMany(first!, 3);
    first!.tokenDef!.values.abilities = device('Flying').extra;
    stamp(t.sc.state);
    const until = (k: string): Prompt => {
      for (let i = 0; i < 40 && t.sc.state.pending?.prompts[0]?.body.k !== k; i++) if (!t.answer()) t.d.pass(t.sc.state.turn.priority!);
      return t.sc.state.pending!.prompts[0]!;
    };
    t.d.act(0, { t: 'answer', prompt: until('attackers').id, answer: { k: 'attackers', attacks: ['Drake', 'Ox'].map((name) => ({ id: t.sc.id(name), target: { player: 1 } })) } });
    const ask = until('blockers');
    expect(ask.body.k === 'blockers' && ask.body.options.filter((o) => o.canBlock.includes(t.sc.id('Drake'))).length).toBe(3);
  });

  it.each([[5, 'by hand'], [150, 'gathered']] as const)('%i creatures that have to block can (%s)', (n, how) => {
    const t = table([kiln, { ...creature('Ox', '{1}', 6, 6), extra: device('All creatures able to block this creature do so.').extra }]);
    t.crowd(n, how === 'by hand');
    for (const o of t.frogs()) { o.owner = 1; o.controller = 1; }
    if (how === 'gathered') gather(t.sc.state);
    expect(t.frogs().length).toBeLessThan(n);
    const until = (k: string): Prompt => {
      for (let i = 0; i < 40 && t.sc.state.pending?.prompts[0]?.body.k !== k; i++) if (!t.answer()) t.d.pass(t.sc.state.turn.priority!);
      return t.sc.state.pending!.prompts[0]!;
    };
    t.d.act(0, { t: 'answer', prompt: until('attackers').id, answer: { k: 'attackers', attacks: [{ id: t.sc.id('Ox'), target: { player: 1 } }] } });
    const ask = until('blockers');
    expect(t.d.refuse(1, { t: 'answer', prompt: ask.id, answer: { k: 'blockers', blocks: [] } })).toContain('blocks Ox if able');
    t.answer();
    expect(t.sc.state.turn.combat!.blockers).toHaveLength(Math.min(n, 100));
    expectInvariants(t.sc.state, t.sc.lib);
  });

  it.each([
    ['an ability', '{0}: Up to fifty target creatures each get +1/+1 until end of turn.'],
    ['a trigger', '{0}: You gain 1 life.\nWhenever you gain life, up to fifty target creatures each get +1/+1 until end of turn.'],
  ])('a stack gives as many targets as may be chosen (%s)', (_name, text) => {
    const [swarm, single] = [true, false].map((many) => {
      const t = table([kiln, device(text)]);
      t.crowd(80, many);
      t.use('Device', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: p.body.legal.map((l, i) => l.slice(0, (p.body as { reqs: { max: number }[] }).reqs[i]!.max)) } : undefined));
      expectInvariants(t.sc.state, t.sc.lib);
      return t.sum();
    });
    expect(single!.sizes['Frog 2/2']).toBe(50);
    expect(swarm).toEqual(single);
  });

  it('counts only tokens that have to block as standing in for a stack that has to', () => {
    // A stack of Frogs that have to block, and a hundred single ones that only may.
    const t = table([kiln, creature('Ox', '{1}', 6, 6)]);
    t.crowd(101, false);
    for (const o of t.frogs()) { o.owner = 1; o.controller = 1; }
    const flock = t.frogs()[0]!;
    setMany(flock, 130);   // (More than topUp takes out of it at rest.)
    flock.tokenDef!.values.abilities = device('This creature blocks each combat if able.').extra;
    stamp(t.sc.state);
    const until = (k: string): Prompt => {
      for (let i = 0; i < 40 && t.sc.state.pending?.prompts[0]?.body.k !== k; i++) if (!t.answer()) t.d.pass(t.sc.state.turn.priority!);
      return t.sc.state.pending!.prompts[0]!;
    };
    t.d.act(0, { t: 'answer', prompt: until('attackers').id, answer: { k: 'attackers', attacks: [{ id: t.sc.id('Ox'), target: { player: 1 } }] } });
    const ask = until('blockers');
    expect(t.d.refuse(1, { t: 'answer', prompt: ask.id, answer: { k: 'blockers', blocks: [] } })).toContain('blocks this combat if able');
    t.answer();
    expect(t.sc.state.turn.combat!.blockers.length).toBeGreaterThanOrEqual(100);
  });

  it.each([
    ['from among', 'Remove a +1/+1 counter from among creatures you control, Remove a +1/+1 counter from a creature you control: You gain 1 life.', 2],
    ['the other order', 'Remove a +1/+1 counter from a creature you control, Remove a +1/+1 counter from among creatures you control: You gain 1 life.', 2],
    ['two off one each', 'Remove a +1/+1 counter from a creature you control, Remove a +1/+1 counter from a creature you control: You gain 1 life.', 2],
    ['too few', 'Remove two +1/+1 counters from among creatures you control, Remove a +1/+1 counter from a creature you control: You gain 1 life.', 2],
    ['just enough', 'Remove two +1/+1 counters from among creatures you control, Remove a +1/+1 counter from a creature you control: You gain 1 life.', 3],
  ])('two parts of a cost that each take counters (%s)', (name, text, n) => {
    for (const many of [true, false]) {
      const t = table([kiln, device(text)]);
      t.crowd(n, many, 1);
      const offered = viewFor(t.sc.state, t.sc.lib, 0).myActions.some((h) => h.action.t === 'activate' && h.obj === t.sc.id('Device'));
      expect([many, offered]).toEqual([many, name !== 'too few']);
      if (!offered) continue;
      t.use('Device');
      expect([many, t.sum()]).toEqual([many, { sizes: { 'Frog 1/1': n }, life: [401, 4000] }]);
      expectInvariants(t.sc.state, t.sc.lib);
    }
  });

  it('tokens with a keyword that speaks of the others stay apart', () => {
    const speaks = ABILITY_KEYWORDS.filter((kw) => {
      const d = { types: [], subtypes: [], keywords: [kw], abilities: [{ ir: { kind: 'keyword', kw, n: 1, cost: { mana: [], parts: [] }, conf: 'understood', span: { line: 0, from: 0, to: 0, text: kw } }, origin: { k: 'printed' } }] };
      expandKeywords(d as never);
      return JSON.stringify(d.abilities).includes('"other":true');
    });
    expect(speaks).toContain('battleCry');
    expect(speaks.filter((kw) => !FOR_OTHERS.has(kw))).toEqual([]);
    const t = table([kiln]);
    t.crowd(1, false);
    const [frog] = t.frogs();
    expect(canSwarm(frog!)).toBe(true);
    frog!.tokenDef!.values.abilities = device('Battle cry').extra;
    expect(canSwarm(frog!)).toBe(false);
  });

  it('pays with the counters of each of them, and takes them off as few as that needs', () => {
    const among = (cost: string) => 'Remove ' + cost + ' +1/+1 counters from among creatures you control: You gain 1 life.';
    for (const [cost, n, sizes] of [[among('three'), 2, { 'Frog 1/1': 1, 'Frog 2/2': 1, 'Frog 3/3': 10 }], [among('ten'), 2, { 'Frog 1/1': 5, 'Frog 3/3': 7 }], ['Remove a +1/+1 counter from a creature you control: You gain 1 life.', 1, { 'Frog 1/1': 1, 'Frog 2/2': 11 }]] as const) {
      const t = table([kiln, device(cost)]);
      t.crowd(12, true, n);
      t.use('Device');
      expect(t.sum()).toEqual({ sizes, life: [401, 4000] });
      expectInvariants(t.sc.state, t.sc.lib);
    }
  });

  it('each of them connives', () => {
    const t = table([kiln, device('{0}: Each creature you control connives.')]);
    t.crowd(5, true);
    t.use('Device');
    expect(t.sc.state.events.filter((e) => e.e.k === 'acted')).toHaveLength(5);
    expect(t.sc.state.zones.graveyard[0]).toHaveLength(5);
  });

  it('gives each lifelink source what it dealt past a shield', () => {
    const gains = [true, false].map((many) => {
      const t = table([kiln, device('Creatures you control have lifelink.', 'Helper'), device('{0}: Each creature you control deals 2 damage to each opponent.')], [device('{0}: Prevent the next 1 damage that would be dealt to you this turn.', 'Ward')]);
      t.crowd(3, many);
      t.sc.state.shields = [{ id: 'sh1', turn: t.sc.state.turn.number, combat: false, objs: [], side: 'to', left: 1, seats: [1] }];
      const from = t.sc.state.eventSeq;
      t.use('Device');
      return t.sc.state.events.flatMap((e) => (e.seq >= from && e.e.k === 'life' && e.e.cause === 'gain' ? [e.e.delta] : []));
    });
    expect(gains[0]).toEqual([1, 2, 2]);
    expect(gains[1]).toEqual([1, 2, 2]);
  });

  it('does not take tokens together that used up different parts of a limit', () => {
    const t = table([kiln]);
    t.crowd(101, false);
    const counts = Object.fromEntries(t.frogs().slice(0, 100).map((o) => [o.id + ':t0', 2]));
    t.sc.state.turn.log = { ...(t.sc.state.turn.log ?? {}), turn: t.sc.state.turn.number, counts } as never;
    gather(t.sc.state);
    expect(t.frogs()).toHaveLength(101);
  });

  it('pays a cost of more than are chosen one by one', () => {
    const t = table([kiln, device('Sacrifice 250 creatures: You gain 1 life.')]);
    t.crowd(1000, true);
    t.use('Device');
    expect([tally(t.frogs()), t.sc.state.players[0]!.life]).toEqual([750, 401]);
    expectInvariants(t.sc.state, t.sc.lib);
  });

  it('pays for two things, one of them from the hand', () => {
    const t = table([kiln, device('Sacrifice three creatures, Discard a card: You gain 1 life.')]);
    t.crowd(3, true);
    for (const id of t.sc.state.zones.library[0]!.splice(-5)) { t.sc.state.objects[id]!.zone = 'hand'; t.sc.state.zones.hand[0]!.push(id); }
    stamp(t.sc.state);
    t.use('Device');
    expect([tally(t.frogs()), t.sc.state.players[0]!.life]).toEqual([0, 401]);
  });

  it('keeps what was chosen already when a part of it is taken apart meanwhile', () => {
    for (const text of ['{0}: Each player sacrifices 400 creatures.', 'Sacrifice 400 creatures: You gain 1 life.']) {
      const t = table([kiln, device(text)]);
      t.crowd(1000, true);
      let cut = false;
      t.use('Device', () => {
        const big = t.frogs().filter((o) => howMany(o) === 300)[0];
        if (big && !cut) { separate(t.sc.state, big.id, 1); cut = true; }
        return undefined;
      });
      expect(cut).toBe(true);
      expect(tally(t.frogs())).toBe(600);
    }
  });

  it('divided, it has done what it did, and a trigger for several happens once', () => {
    const t = table([kiln]);
    t.crowd(3, true);
    const one = t.frogs()[0]!.id;
    t.sc.state.turn.log = { ...(t.sc.state.turn.log ?? {}), turn: t.sc.state.turn.number, counts: { [one + ':t0']: 2 } } as never;
    t.sc.state.delayed.push({ id: 'd1', bindings: { it: { obj: 'x' }, also1: { obj: one } } } as never, { id: 'd2', bindings: { it: { obj: one } } } as never);
    const rest = separate(t.sc.state, one, 1)!;
    expect((t.sc.state.turn as { log?: { counts?: unknown } }).log?.counts).toEqual({ [one + ':t0']: 2, [rest + ':t0']: 2 });
    expect(t.sc.state.delayed.map((d) => d.bindings)).toEqual([{ it: { obj: 'x' }, also1: { obj: one }, also2: { obj: rest } }, { it: { obj: one } }, { it: { obj: rest } }]);
  });

  it('what is said of a swarm stays with both parts, and one that tells itself from others stands alone', () => {
    const t = table([kiln]);
    t.crowd(80, true);
    const one = t.frogs()[0]!;
    t.sc.state.ruleEffects.push({ id: 'r1', rule: 'cantBlock', objs: [one.id], controller: 0, duration: 'nextUntap', createdTurn: 1 });
    const rest = separate(t.sc.state, one.id, 1)!;
    expect(t.sc.state.ruleEffects[0]!.objs).toEqual([one.id, rest]);
    expect(canSwarm(one)).toBe(true);
    one.tokenDef!.values.abilities = device('Whenever another creature dies, you gain 1 life.').extra;
    expect(canSwarm(one)).toBe(false);
    one.tokenDef!.values.abilities = device('Other creatures you control have exalted.').extra;
    expect(canSwarm(one)).toBe(false);
    one.tokenDef!.values.abilities = device('Other creatures you control have flying.').extra;
    expect(canSwarm(one)).toBe(true);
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
  const both = (cards: CardSpec[], round: readonly string[], times: number) => {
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
    // (The first makes more than CROWD tokens, all of one name: those of two sizes are no stack.)
    for (const [times, round] of [[50, ['Frog Kiln', 'Big Kiln']], [20, ['Big Kiln', 'Frog Kiln']]] as const) {
      expect(both([kiln, big], round, times).sizes).toEqual({ 'Frog 1/1': times + 3, 'Frog 5/5': times + 3 });
    }
  });

  it('with tokens that are bigger each time', () => {
    const { sizes } = both([device('{0}: Create an X/X green Ooze creature token, where X is the number of creatures you control plus one.')], ['Device'], 40);
    expect(Object.keys(sizes)).toHaveLength(43);
  });

  it('and does not count past what happens only between two numbers', () => {
    const spring = device('{0}: You gain 1 life.', 'Spring');
    const pond = device('Whenever you gain life, if you have 500 or more life, create a 1/1 green Frog creature token.', 'Pond');
    const ir = pond.extra[0]!;
    if (ir.kind !== 'triggered' || !ir.ifCond) throw new Error('not read');
    ir.ifCond = { c: 'all', conds: [ir.ifCond, { c: 'not', cond: { c: 'compare', a: { yours: 'life' } as never, cmp: '>=', b: 511 } }] };
    const t = table([spring, pond]);
    for (let i = 0; i < 3; i++) t.use('Spring');
    t.loop(600);
    // It stops where the first of them comes, which still waits on the stack.
    for (let i = 0; i < 40 && t.sc.state.zones.stack.length > 0; i++) if (!t.answer()) t.d.pass(t.sc.state.turn.priority!);
    const life = t.sc.state.players[0]!.life;
    expect(life).toBeGreaterThan(480);
    expect(tally(t.frogs())).toBe(Math.max(0, Math.min(life, 510) - 499));
  });

  it('and one that ends by itself is not called endless', () => {
    const t = table([device('{0}: You gain 1 life.', 'Spring'), device('Whenever you gain life, if you have 412 or less life, you gain 1 life.', 'Well')]);
    t.use('Spring');
    expect(t.sc.state.stage).toBe('playing');
    expect(t.sc.state.players[0]!.life).toBe(413);
  });

  it('and a number asked of another player does not hide that it is endless', () => {
    const more = (life: number, name: string) => device('Whenever you gain life, if you have ' + life + ' or more life, you gain 1 life.', name);
    const asked = (mine: CardSpec[], theirs: CardSpec[]): string => {
      const t = table([device('{0}: You gain 1 life.', 'Spring'), ...mine], theirs);
      let text = '';
      // (The draw that is agreed to ends the game, and nobody is left to pass.)
      try { t.use('Spring', (p) => { if (p.body.k === 'yesNo') text = p.body.text; return undefined; }); } catch { expect(t.sc.state.stage).toBe('over'); }
      return text;
    };
    expect(asked([device('Whenever you gain life, you gain 1 life.', 'Well')], [more(1_000_000, 'Far Well')])).toContain('never ends');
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

describe('what playtesting found of any creatures', () => {
  it('"one or more creatures become tapped" speaks of all of them', () => {
    const bell = device('Whenever one or more creatures you control become tapped, put a +1/+1 counter on each of them.', 'Bell');
    const gong = device('{0}: Tap all creatures you control.', 'Gong');
    for (const swarm of [true, false]) {
      const t = table([kiln, bell, gong]);
      t.crowd(5, swarm);
      t.use('Gong');
      expect(t.sum().sizes).toEqual({ 'Frog 2/2 tapped': 5 });
    }
  });

  it('"each creature deals 1 damage to its controller" is dealt by each to its own', () => {
    for (const swarm of [true, false]) {
      const t = table([kiln, device('{0}: Each creature deals 1 damage to its controller.', 'Thorns')], [creature('Bear', '{1}', 2, 2)]);
      t.crowd(5, swarm);
      t.use('Thorns');
      expect(t.sum().life).toEqual([395, 3999]);
    }
  });
});

describe('a choice of what to sacrifice, and a fix meanwhile', () => {
  const pit = device('{0}: Sacrifice three creatures.', 'Pit');
  it('takes as many as it says, also when a stack was divided or a chosen one is gone', () => {
    for (const change of ['separate', 'remove']) {
      const t = table([kiln, pit, creature('Bear', '{1}', 2, 2)]);
      t.crowd(1000, true);
      let asked = false;
      t.use('Pit', (p) => {
        if (p.body.k !== 'chooseObjects' || asked) return undefined;
        asked = true;
        const big = t.frogs().sort((a, b) => howMany(b) - howMany(a))[0]!;
        t.d.act(0, { t: 'fix', op: change === 'separate' ? { op: 'separate', obj: big.id, n: 400 } : { op: 'move', obj: t.sc.id('Bear'), to: 'exile', pos: 'top', controller: 0, tapped: false } } as never);
        return undefined;
      });
      expect(asked).toBe(true);
      const bear = t.sc.state.zones.battlefield.filter((id) => chars(t.sc.state, t.sc.lib, id).name === 'Bear').length;
      expect(tally(t.frogs()) + bear).toBe(change === 'separate' ? 998 : 997);
    }
  });
});

describe('a cost in coloured mana for each of very many', () => {
  it('is paid by hand, and never cut down', () => {
    const tax = device('Spells you cast cost {G} more to cast for each creature you control.', 'Tax');
    const t = table([kiln, tax]);
    t.crowd(MAX_POOL, true);
    const ways = () => applyChanges([], 0, spellCostChanges(t.sc.state, t.sc.lib, chars(t.sc.state, t.sc.lib, t.sc.id('Frog Kiln')), 0, 0));
    expect(ways()[0]).toHaveLength(MAX_POOL);
    setMany(t.frogs()[0]!, MAX_POOL + 1);
    expect(ways()).toEqual([]);
  });
});

describe('an ability each of a stack was given', () => {
  const given = (text: string): CardSpec => device('Creatures you control have "' + text + '"', 'Giver');
  it.each([
    ['Other creatures you control get +1/+1.', '{0}: You gain 1 life.'],
    ['Whenever you gain life, put a +1/+1 counter on each other creature you control.', '{0}: You gain 1 life.'],
    ['Whenever another creature dies, you gain 1 life.', '{0}: Sacrifice two creatures.'],
    ['If you would gain life, you gain that much life plus 1 instead.', '{0}: You gain 1 life.'],
    ['If you would gain life, you gain twice that much life instead.', '{0}: You gain 1 life.'],
    ['If one or more +1/+1 counters would be put on a creature you control, that many plus one +1/+1 counters are put on it instead.', '{0}: Put a +1/+1 counter on each creature you control.'],
    ['If one or more tokens would be created under your control, twice that many of those tokens are created instead.', '{0}: Create a 1/1 green Frog creature token.'],
    ['If a source you control would deal damage to a player, it deals that much damage plus 1 to that player instead.', '{0}: This artifact deals 1 damage to each opponent.'],
    ['If a source would deal damage to you, prevent 1 of that damage.', '{0}: This artifact deals 9 damage to you.'],
    ['Other creatures you control enter with an additional +1/+1 counter on them.', '{0}: Create a 1/1 green Frog creature token.'],
    ['If a triggered ability of a permanent you control triggers, that ability triggers an additional time.', '{0}: You gain 1 life.'],
  ])('counts once for each of them: %s', (text, doing) => {
    const [one, other] = [true, false].map((swarm) => {
      const t = table([kiln, given(text), device('Whenever you gain life, each opponent loses 1 life.', 'Well'), device(doing, 'Go')]);
      t.crowd(5, swarm);
      t.use('Go');
      return t.sum();
    });
    expect(one).toEqual(other);
  });

  it('changes what a spell costs, and how many lands may be played, as often', () => {
    for (const swarm of [true, false]) {
      const t = table([kiln, given('Spells you cast cost {G} more to cast.'), device('Creatures you control have "You may play an additional land on each of your turns."', 'Path')]);
      t.crowd(5, swarm);
      const d = chars(t.sc.state, t.sc.lib, t.sc.id('Frog Kiln'));
      expect(applyChanges([], 0, spellCostChanges(t.sc.state, t.sc.lib, d, 0, 0))[0]).toHaveLength(5);
      expect(extraLandDrops(t.sc.state, t.sc.lib, 0)).toBe(5);
    }
  });
});

describe('what takes several tokens one by one', () => {
  const offered = (t: ReturnType<typeof table>, name: string): boolean => viewFor(t.sc.state, t.sc.lib, 0).myActions.some((h) => (h.action.t === 'activate' || h.action.t === 'cast') && h.obj === t.sc.id(name));
  const spring = device('{0}: You gain 1 life.', 'Spring');

  it('finds them beside a stack once an action is over', () => {
    const t = table([kiln, spring, device('{0}: Destroy two target creatures.', 'Pit'), device('Creatures you control have "{T}: Add {G}."', 'Grove'), device('{20}: You gain 5 life.', 'Feast')]);
    t.crowd(300, true);
    t.use('Spring');
    expect(offered(t, 'Pit')).toBe(true);
    expect(offered(t, 'Feast')).toBe(true);
    for (let i = 0; i < 15; i++) t.use('Pit');
    expect(tally(t.frogs())).toBe(270);
    expect(offered(t, 'Pit')).toBe(true);
    t.use('Feast');
    expect(t.frogs().filter((o) => o.status.tapped)).toHaveLength(20);
    expectInvariants(t.sc.state, t.sc.lib);
  });

  it('never takes a whole stack for one that a fix took away during the choice', () => {
    const pit = device('{0}: Choose two creatures you control. Destroy them.', 'Pit');
    for (const swarm of [true, false]) {
      const t = table([kiln, pit]);
      t.crowd(40, swarm);
      let asked = false;
      t.use('Pit', (p) => {
        if (p.body.k !== 'chooseObjects' || asked) return undefined;
        asked = true;
        t.d.act(0, { t: 'fix', op: { op: 'move', obj: p.body.from[0], to: 'hand', pos: 'top', controller: 0, tapped: false } } as never);
        return undefined;
      });
      expect(asked).toBe(true);
      expect(tally(t.frogs().filter((o) => o.zone === 'battlefield'))).toBe(37);
    }
  });
});

describe('what a stack was divided for', () => {
  const offered = (t: ReturnType<typeof table>, name: string): boolean => viewFor(t.sc.state, t.sc.lib, 0).myActions.some((h) => h.action.t === 'activate' && h.obj === t.sc.id(name));
  /** "Tap all creatures you control. Exile so many of them." */
  const pick = (how: { n: number; upTo?: true; random?: true }): CardSpec => {
    const spec = clone(device("{0}: Tap all creatures you control. Return them to their owner's hand.", 'Pit'));
    const steps = (spec.extra[0] as unknown as { effect: { steps: object[] } }).effect.steps;
    expect(steps).toHaveLength(2);
    steps[1] = { op: 'move', what: { t: 'it' }, to: 'exile', pick: how };
    return spec;
  };

  it.each([2, 150, 299, 300, 400])('%i of them go, and not the rest of the stack with them', (n) => {
    const t = table([kiln, pick({ n })]);
    t.crowd(300, true);
    t.use('Pit');
    expect(tally(t.frogs())).toBe(Math.max(0, 300 - n));
    expectInvariants(t.sc.state, t.sc.lib);
  });

  it('those the player chose go, and as many as chance takes', () => {
    const t = table([kiln, pick({ n: 3, upTo: true })]);
    t.crowd(50, true);
    let chosen: string[] = [];
    t.use('Pit', (p) => {
      if (p.body.k !== 'chooseObjects') return undefined;
      chosen = p.body.from.filter((id) => howMany(t.sc.state.objects[id]) === 1).slice(-2);
      return { k: 'chooseObjects', objs: chosen };
    });
    expect(chosen).toHaveLength(2);
    expect(chosen.filter((id) => t.sc.state.objects[id])).toEqual([]);
    expect(tally(t.frogs())).toBe(48);
    const r = table([kiln, pick({ n: 3, random: true })]);
    r.crowd(50, true);
    r.use('Pit');
    expect(tally(r.frogs())).toBe(47);
  });

  it('is offered what needs as many targets as there are tokens', () => {
    for (const many of [2, 1]) {
      const t = table([kiln, device('{0}: Destroy two target creatures.', 'Pit')]);
      t.crowd(many, true);
      expect(offered(t, 'Pit')).toBe(many === 2);
      if (many === 2) t.use('Pit');
      expect(tally(t.frogs())).toBe(many === 2 ? 0 : 1);
    }
  });

  it('counters of a second kind come off all its parts', () => {
    const t = table([kiln, device('{0}: Remove any number of counters from among permanents on the battlefield. You draw cards and lose life equal to the number of counters removed this way.', 'Pit')]);
    t.crowd(10, true);
    t.frogs()[0]!.counters = { '+1/+1': 1, charge: 1 };
    const take = [4, 9];
    t.use('Pit', (p) => (p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n: take.shift()! } : undefined));
    const left = (kind: string): number => t.frogs().reduce((n, o) => n + (o.counters[kind] ?? 0) * howMany(o), 0);
    expect([left('+1/+1'), left('charge'), t.sum().life[0]]).toEqual([6, 1, 387]);
  });

  it('life for each that would die is not cut off at a hundred', () => {
    const t = table([kiln, device('If a creature you control would die, instead exile it and you gain 2 life.', 'Stone'), device('{0}: Destroy all creatures.', 'Pit')]);
    t.crowd(180, true);
    t.use('Pit');
    expect(t.sum().life[0]).toBe(760);
  });

  it('thousands of mana more and thousands less are told apart', () => {
    const t = table([kiln, device('Spells you cast cost {G} more to cast for each creature you control.', 'Tax'), device('Spells you cast cost {G} less to cast for each creature you control with power 2 or greater.', 'Gift')]);
    t.crowd(5000, true);
    separate(t.sc.state, t.frogs()[0]!.id, 2000);
    t.frogs()[0]!.counters = { '+1/+1': 1 };
    const d = chars(t.sc.state, t.sc.lib, t.sc.id('Frog Kiln'));
    // 3000 more and not 1001 less 1001: too much to be paid by itself.
    expect(applyChanges([], 0, spellCostChanges(t.sc.state, t.sc.lib, d, 0, 0))).toEqual([]);
    setMany(t.frogs()[1]!, 2500);
    setMany(t.frogs()[0]!, 400);
    t.frogs()[1]!.counters = { '+1/+1': 1 };
    t.frogs()[0]!.counters = {};
    expect(applyChanges([], 0, spellCostChanges(t.sc.state, t.sc.lib, d, 0, 0))[0]).toHaveLength(400);
  });

  it('very many symbols are paid by hand wherever they come from, and up to that every way to pay is there', () => {
    const color = (c: 'G' | 'W') => ({ kind: 'color' as const, c });
    const [G, W] = [color('G'), color('W')];
    const hybrid = (...options: (number | 'G' | 'W' | 'U')[]) => ({ kind: 'hybrid' as const, options });
    const [gw, wg, gu] = [hybrid('G', 'W'), hybrid('W', 'G'), hybrid('G', 'U')];
    const ways = (base: CostSymbol[], add: CostChanges['add'], more: Partial<CostChanges> = {}): number[] => applyChanges(base, 0, { add, reduce: [], notes: [], ...more }).map((w) => w.length);
    expect(ways([], [{ s: G, times: 600 }, { s: G, times: 400 }])).toEqual([MAX_POOL]);
    expect(ways([G], [{ s: G, times: MAX_POOL }])).toEqual([]);
    // All of them count together, so that it is the same whichever symbols they are and however those are written.
    for (const [a, b] of [[G, G], [G, W], [gw, wg], [gw, gu], [hybrid(12, 'W'), hybrid(21, 'W')]] as const) {
      expect(ways([], [{ s: a, times: 600 }, { s: b, times: 400 }])).toEqual([MAX_POOL]);
      expect(ways([], [{ s: a, times: 600 }, { s: b, times: 401 }])).toEqual([]);
    }
    // {G} less may come off either kind: both ways are offered up to the limit, and past it neither.
    const colored = [{ s: G, times: 1 }];
    expect(ways([gu], [{ s: gw, times: 500 }, { s: gw, times: 499 }], { colored })).toEqual([MAX_POOL - 1, MAX_POOL - 1]);
    expect(ways([gu], [{ s: gw, times: 500 }, { s: gw, times: 500 }], { colored })).toEqual([]);
    // What is sure to come off is counted first, and generic mana has no limit.
    expect(ways([], [{ s: G, times: 5000 }, { s: { kind: 'generic', n: 1 }, times: 5000 }], { colored: [{ s: G, times: 4998 }] })).toEqual([3]);
  });

  it.each([
    ['Sacrifice 150 creatures, Discard a card: You gain 1 life.', 150],
    ['{0}: Tap up to 300 creatures you control.', 300],
    ['{0}: Tap all creatures. Return up to 150 creatures tapped this way to their owners\' hands.', 150],
  ])('many stacks together give what a choice needs, and do not fill the table: %s', (text, n) => {
    for (const sizes of [Array<number>(20).fill(5000), [3, 9, 5000], Array<number>(4).fill(n - 30)]) {
      const t = table([kiln, device(text)]);
      t.sc.state.zones.library[0]!.splice(0, 5).forEach((id) => { t.sc.state.objects[id]!.zone = 'hand'; t.sc.state.zones.hand[0]!.push(id); });
      t.crowd(sizes.length, false);
      t.frogs().forEach((o, i) => { setMany(o, sizes[i]!); o.counters = { '+1/+1': i + 1 }; });
      const all = tally(t.frogs());
      let asked = 0;
      t.use('Device', (p) => {
        if (p.body.k !== 'chooseObjects' || p.body.max < 2) return undefined;
        asked = p.body.max;
        expect(t.sc.state.zones.battlefield.length).toBeLessThan(2000);
        return { k: 'chooseObjects', objs: p.body.from.slice(0, p.body.max) };
      });
      expect(asked).toBe(n);
      const tapped = t.frogs().filter((o) => o.status.tapped);
      expect(text.startsWith('{0}: Tap up') ? tally(tapped) : all - tally(t.frogs())).toBe(n);
    }
  });

  it('eight parts that each take a counter off one of a stack are worked out at once', () => {
    const t = table([kiln]);
    t.crowd(8, true);
    const frogs = t.frogs()[0]!;
    frogs.counters = { '+1/+1': 1 };
    const cost: CostIR = { parts: Array.from({ length: 8 }, () => ({ k: 'removeCounters' as const, kind: '+1/+1', n: 1, among: { types: ['creature' as const] }, one: true as const })) };
    expect(canPay(t.sc.state, t.sc.lib, 0, cost, null)).toBe(true);
    setMany(frogs, 7);
    expect(canPay(t.sc.state, t.sc.lib, 0, cost, null)).toBe(false);
    frogs.counters = { '+1/+1': 2 };
    expect(canPay(t.sc.state, t.sc.lib, 0, cost, null)).toBe(true);
  });

  it.each([[false, false], [true, false], [false, true], [true, true]])('a spell that costs more of a colour than is worked out: refused, with the way to do it by hand (attack: %s, two sources: %s)', (attack, two) => {
    const free = readCard('Hymn', 'Sorcery', '{0}', 'You gain 1 life.');
    const libraries = [0, 1].map(() => Array.from({ length: 30 }, () => basic('Forest')));
    const tax = [attack ? "Creatures can't attack you unless their controller pays {G} for each of those creatures." : 'Spells you cast cost {G} more to cast for each creature you control.'].flatMap((text) => (two && !attack ? [device(text, 'Tax'), device(text, 'Toll')] : [device(text, 'Tax')]));
    const sc = scenario({ libraries, hands: [[free], []], battlefield: [[token('Frog', 1, 1), ...(two && attack ? [token('Newt', 1, 1)] : []), ...(attack ? [] : tax)], attack ? tax : []], life: [40, 40], turn: attack ? { step: 'beginCombat' } : {} });
    everyoneStopsEverywhere(sc.state);
    const frog = sc.find('Frog');
    const all = two && attack ? [frog, sc.find('Newt')] : [frog];
    for (const o of all) { setMany(o, two ? 750 : 1500); o.controlSinceTurn = -1; }
    sc.state.players[0]!.pool = Array.from({ length: 1200 }, () => ({ type: 'G' as const, snow: false, source: null, restriction: null }));
    const d = driver(sc);
    if (!attack) {
      const id = sc.id('Hymn');
      expect(viewFor(sc.state, sc.lib, 0).myActions.some((h) => h.obj === id)).toBe(false);
      const no = apply(sc.state, sc.lib, 0, { t: 'cast', obj: id, face: 'front' }, sc.state.v);
      expect(no).toMatchObject({ ok: false, reason: expect.stringContaining('by hand'), fix: { op: 'move', to: 'stack' } });
      expect(whyNot(sc.state, sc.lib, 0, id).join()).toContain('by hand');
      return;
    }
    for (let i = 0; i < 6 && sc.state.pending?.prompts[0]?.body.k !== 'attackers'; i++) d.pass(sc.state.turn.priority!);
    const ask = sc.state.pending!.prompts[0]!;
    d.act(0, { t: 'answer', prompt: ask.id, answer: { k: 'attackers', attacks: all.map((o) => ({ id: o.id, target: { player: 1 as const } })) } });
    const pay = sc.state.pending!.prompts[0]!;
    expect(pay).toMatchObject({ body: { k: 'pay', plan: null }, default: { back: true } });
    expect(d.refuse(0, { t: 'answer', prompt: pay.id, answer: { k: 'pay', plan: null } })).toContain('more than the game can work out');
  });

  it('reductions apply in their order, those of colored mana only last, however many there are', () => {
    const [G, W] = (['G', 'W'] as const).map((c) => ({ kind: 'color' as const, c }));
    const either = { kind: 'hybrid' as const, options: ['G' as const, 'W' as const] };
    const left = (base: NonNullable<Parameters<typeof applyChanges>[0]>, more: Partial<CostChanges>): string => applyChanges(base, 0, { add: [], reduce: [], notes: [], ...more })[0]!.map((s) => (s.kind === 'color' ? s.c : s.kind === 'generic' ? s.n : s.kind)).join(' ');
    for (const times of [1, MAX_POOL]) {
      const both = [{ s: G!, times }, { s: W!, times }];
      // {G} less, then {G/W} less: the {G} is gone, so the other takes the {W}. The other way round it takes the {G}, and {G} less takes generic mana.
      expect(left([{ kind: 'generic', n: times }], { add: both, reduce: [{ s: G!, times }, { s: either, times }] })).toBe(String(times));
      expect(left([{ kind: 'generic', n: times }], { add: both, reduce: [{ s: either, times }, { s: G!, times }] })).toBe(Array<string>(times).fill('W').join(' '));
      // {G} less of colored mana only waits for {G/W} less, which takes the {G}.
      expect(left([], { add: [{ s: G!, times }, { s: W!, times: 2 }], reduce: [{ s: either, times }], colored: [{ s: G!, times }] })).toBe('W W');
    }
    expect(left([], { add: [{ s: G!, times: 5000 }], reduce: [{ s: either, times: 2500 }, { s: G!, times: 2498 }] })).toBe('G G');
    expect(left([], { add: [{ s: either, times: MAX_POOL }], colored: [{ s: G!, times: MAX_POOL - 3 }] })).toBe('hybrid hybrid hybrid');
    // {G} less could take a {G/W} that {W} less needs: it takes the {G/U} instead, and all of it goes.
    const other = { kind: 'hybrid' as const, options: ['G' as const, 'U' as const] };
    for (const many of [2, MAX_POOL - 2]) expect(left([], { add: [{ s: either, times: many }, { s: other, times: 2 }], colored: [{ s: G!, times: 2 }, { s: W!, times: many }] })).toBe('');
  });

  it('has the uses of "only once each turn" it had, divided or made one again', () => {
    const t = table([kiln]);
    t.crowd(150, true);
    const id = t.frogs()[0]!.id;
    const counts: Record<string, number> = { [id + ':0:done']: 3, [id + ':0']: 1 };
    turnLog(t.sc.state).counts = counts;
    const done = (): number => Object.entries(turnLog(t.sc.state).counts!).reduce((n, [k, x]) => n + (k.endsWith(':done') ? x : 0), 0);
    const other = separate(t.sc.state, id, 2)!;
    expect(turnLog(t.sc.state).counts).toEqual({ [id + ':0:done']: 2, [id + ':0']: 1, [other + ':0:done']: 1, [other + ':0']: 1 });
    for (let i = 0; i < 3; i++) topUp(t.sc.state, () => false);
    expect(done()).toBe(3);
    expect(t.frogs().length).toBeLessThan(25);
    const one = table([kiln]);
    one.crowd(130, false);
    turnLog(one.sc.state).counts = Object.fromEntries(one.frogs().map((o) => [o.id + ':0:done', 1]));
    gather(one.sc.state);
    const big = one.frogs().find((o) => howMany(o) > 1)!;
    expect(turnLog(one.sc.state).counts![big.id + ':0:done']).toBe(howMany(big));
  });
});
