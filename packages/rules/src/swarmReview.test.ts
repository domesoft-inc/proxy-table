// More of what a swarm (swarm.ts) must come to the same in as its tokens one by one: where a count was read too
// late, and words that few cards have.
import { describe, expect, it } from 'vitest';
import type { Action } from './actions.js';
import { chars } from './characteristics.js';
import { clone } from './clone.js';
import { apart, canPay } from './costs.js';
import { apply, goOn } from './engine.js';
import type { Prompt, Answer } from './prompts.js';
import { howMany, MAX_BATTLEFIELD, stamp, tally, turnLog, type GameObject } from './state.js';
import { MAX_SWARM, separate, setMany } from './swarm.js';
import { driver, everyoneStopsEverywhere } from './testing/harness.js';
import { playTable, readCard } from './testing/play.js';
import { basic, creature, expectInvariants, scenario, token, type CardSpec } from './testing/scenario.js';
import { viewFor } from './view.js';
import { tokensAtOnce } from './zones.js';

const device = (text: string, name = 'Device', type = 'Artifact'): CardSpec => readCard(name, type, '{0}', text);
const C = 'Creatures you control have ';

/** n Frogs as a swarm or one by one, and the cards beside them. */
function table(cards: CardSpec[], n = 0, many = true, subtypes = ['Frog'], counters = 0, hand: CardSpec[] = []) {
  const frog = { ...token('Frog', 1, 1, { colors: ['G'], subtypes }) };
  const sc = scenario({ libraries: [0, 1].map(() => Array.from({ length: 30 }, () => basic('Forest'))), battlefield: [[...(n > 0 ? [counters > 0 ? { spec: frog, counters: { '+1/+1': counters } } : frog] : []), ...cards], []], hands: [hand, []], life: [400, 4000] });
  everyoneStopsEverywhere(sc.state);
  const d = driver(sc);
  const answer = (pick?: (p: Prompt) => Answer | undefined): boolean => {
    const group = sc.state.pending;
    const p = group?.prompts.find((_, i) => !group.answers[i]);
    if (p) d.act(p.seat, { t: 'answer', prompt: p.id, answer: pick?.(p) ?? p.default });
    return p !== undefined;
  };
  const settle = (): void => { for (let i = 0; i < 3000; i++) if (!answer()) { if (sc.state.zones.stack.length === 0) return; d.pass(sc.state.turn.priority!); } };
  const start = (name: string): void => { const id = sc.id(name); d.act(0, viewFor(sc.state, sc.lib, 0).myActions.find((h) => h.action.t === 'activate' && h.obj === id)!.action as Action); };
  const use = (name = 'Device'): void => { start(name); settle(); };
  const tokens = (): GameObject[] => sc.state.zones.battlefield.map((id) => sc.state.objects[id]!).filter((o) => o.kind === 'token');
  if (n > 0) {
    const first = tokens()[0]!;
    if (many) setMany(first, n);
    else for (let i = 1; i < n; i++) { const id = 'frog' + i; sc.state.objects[id] = { ...clone(first), id, timestamp: stamp(sc.state) }; sc.state.zones.battlefield.push(id); }
  }
  const sum = () => {
    const sizes: Record<string, number> = {};
    for (const o of tokens()) { const c = chars(sc.state, sc.lib, o.id); const key = c.name + ' ' + c.power + '/' + c.toughness; sizes[key] = (sizes[key] ?? 0) + howMany(o); }
    return { sizes, life: sc.state.players.map((p) => p.life), devices: Object.values(sc.state.objects).filter((o) => o.kind === 'card' && o.zone === 'battlefield').map((o) => o.counters) };
  };
  const loop = (times: number): void => {
    d.act(0, { t: 'loop', id: viewFor(sc.state, sc.lib, 0).loop!.id, times });
    d.act(1, { t: 'answer', prompt: sc.state.pending!.prompts[0]!.id, answer: { k: 'yesNo', yes: true } });
    for (let r = goOn(sc.state, sc.lib); r; r = goOn(sc.state, sc.lib)) sc.state = r.state;
  };
  return { sc, d, start, settle, use, tokens, sum, loop };
}
/** The same done on both tables. */
const both = (cards: CardSpec[], n: number, go: (t: ReturnType<typeof table>) => void, subtypes = ['Frog']) => {
  const [swarm, single] = [true, false].map((many) => { const t = table(cards, n, many, subtypes); go(t); expectInvariants(t.sc.state, t.sc.lib); return t.sum(); });
  expect(swarm).toEqual(single);
  return swarm!;
};

describe('a swarm comes to the same as its tokens one by one', () => {
  it('"other" in one part of what an ability is about leaves out each itself only', () => {
    const { sizes } = both([device(C + '"Skeletons you control and other Zombies you control get +1/+1."')], 3, () => {}, ['Zombie']);
    expect(sizes).toEqual({ 'Frog 3/3': 3 });
    // One that is both has it from its own too.
    expect(both([device(C + '"Skeletons you control and other Zombies you control get +1/+1."')], 3, () => {}, ['Zombie', 'Skeleton']).sizes).toEqual({ 'Frog 4/4': 3 });
  });

  it('each adds its bonus for each time a creature attacked', () => {
    const go = (t: ReturnType<typeof table>): void => { turnLog(t.sc.state).attacked = [t.sc.id('Orc')]; };
    const orc = (many: boolean): number | null => { const t = table([device(C + '"Each creature you control gets +1/+0 for each time it has attacked this turn."'), creature('Orc', '{1}', 2, 2)], 3, many); go(t); return chars(t.sc.state, t.sc.lib, t.sc.id('Orc')).power; };
    expect([orc(true), orc(false)]).toEqual([6, 6]);
  });

  it('the counters of each are taken and counted', () => {
    const size = (many: boolean): number | null => {
      const t = table([], 5, many, ['Frog'], 3, [readCard('Taker', 'Creature — Vampire', '{0}', 'As ~ enters, remove all counters from all permanents. ~ enters with a +1/+1 counter on it for each counter removed this way.', '1/1')]);
      t.d.act(0, viewFor(t.sc.state, t.sc.lib, 0).myActions.find((h) => h.action.t === 'cast')!.action as Action);
      t.settle();
      return chars(t.sc.state, t.sc.lib, t.sc.id('Taker')).power;
    };
    expect([size(true), size(false)]).toEqual([16, 16]);
  });

  it('each adds as many tokens as there are lands, however many were made before', () => {
    const more = device(C + '"If one or more tokens would be created under your control, those tokens plus a 1/1 green Frog creature token are created instead."');
    const counts = device('{0}: You gain 1 life for each land you control.').extra[0]!;
    const n = counts.kind === 'activated' ? (counts.effect.steps[0] as { n: unknown }).n : null;
    const set = (v: unknown): void => { if (typeof v === 'object' && v !== null) { if ((v as { k?: string }).k === 'also') (v as { n: unknown }).n = n; for (const x of Object.values(v)) set(x); } };
    set(more.extra);
    const { sizes } = both([more, basic('Forest'), basic('Forest'), device('{0}: Create a 1/1 green Frog creature token.', 'Kiln')], 2, (t) => t.use('Kiln'));
    expect(sizes).toEqual({ 'Frog 1/1': 7 });
  });

  it('each adds its own fixed number of tokens, and twice as many only of "that many"', () => {
    const { sizes } = both([device(C + '"If one or more tokens would be created under your control, those tokens plus a 1/1 green Frog creature token are created instead."'), device('{0}: Create a 1/1 green Frog creature token.', 'Kiln')], 2, (t) => t.use('Kiln'));
    expect(sizes).toEqual({ 'Frog 1/1': 5 });
  });

  it('with lifelink each gains for what it deals to itself', () => {
    const cards = [device(C + 'lifelink.', 'Font'), device('Creatures you control get +0/+5.', 'Wall'), device('Whenever you gain life, put a charge counter on this artifact.', 'Jar'), device('{0}: Each creature you control deals 1 damage to itself.')];
    const t = both(cards, 3, (x) => x.use());
    expect(t.life[0]).toBe(403);
    expect(t.devices).toContainEqual({ charge: 3 });
  });

  it('"once each turn" of each of them saves as many as there are, and no more', () => {
    for (const texts of [1, 2]) {
      const savers = Array.from({ length: texts }, (_, i) => device('Once each turn, if a creature you control would die, instead return it to the battlefield tapped.', 'Saver ' + i));
      const t = table([...savers, device('{0}: Destroy all creatures.')], 180);
      t.use();
      expect(tally(t.tokens()), String(texts)).toBe(texts);
    }
  });
});

describe('what the eighth review found', () => {
  const sweep = device('{0}: Destroy all creatures with power 1.');
  const spark = device('{0}: Each creature you control with power 1 deals 1 damage to each opponent.');

  it('+1/+1 for each other of the same name', () => {
    const all = both([device('Each creature you control gets +1/+1 for each other creature you control with the same name as that creature.', 'Banner'), readCard('Ox', 'Creature — Ox', '{1}', '', '2/2')], 3, () => undefined);
    expect(all.sizes).toEqual({ 'Frog 3/3': 3 });
  });

  it('"one or more ... die": that many, and their total power', () => {
    both([sweep, device('Whenever one or more creatures you control die, you gain that much life.', 'Count')], 3, (t) => { t.use(); });
    both([device('{0}: Destroy all creatures.'), device('Creatures you control get +1/+0.', 'Might'), device('Whenever one or more creatures die, you gain life equal to the total power of those creatures.', 'Sum')], 3, (t) => { t.use(); expect(t.sum().life[0]).toBe(406); });
  });

  it('"whenever this creature deals damage ... that much", of very many: one for each', () => {
    const t = table([spark, device(C + '"Whenever this creature deals damage to an opponent, you gain that much life."', 'Gift')], 1500);
    t.use();
    expect(t.sum().life).toEqual([1900, 2500]);
  });

  it('a tax of billions of lands is refused at once', () => {
    const t = table([device(C + '"This creature can\'t attack unless you sacrifice a land."', 'Toll')], 2_000_000_000);
    expect(apart([{ from: [], n: 2_000_000_000 }])).toBeNull();
    expect(t.tokens()).toHaveLength(1);
  });

  it('each tapped one untaps and each untapped one taps, of more than a hundred too', () => {
    const t = table([device('{0}: Each creature that is tapped becomes untapped and each that is untapped becomes tapped.')], 250);
    t.use();
    expect(t.tokens().filter((o) => o.status.tapped).reduce((n, o) => n + howMany(o), 0)).toBe(250);
  });

  it('who sacrificed enough is not one who could not', () => {
    both([device('{0}: Each player sacrifices two creatures. Each opponent who can\'t loses 3 life.')], 2, (t) => { t.sc.state.objects[t.tokens()[0]!.id]!.controller = 0; t.use(); });
  });

  it('damage below the threshold of a replacement is left alone, one by one', () => {
    both([spark, device('If a source would deal 4 or more damage to a permanent or player, it deals 3 damage to that permanent or player instead.', 'Ward')], 5, (t) => { t.use(); expect(t.sum().life[1]).toBe(3995); });
  });

  it('a counted token got its counter this turn, as one made by hand', () => {
    const t = table([device('{0}: Create a 1/1 green Frog creature token. Put a +1/+1 counter on it.')]);
    for (let i = 0; i < 3; i++) t.use();
    t.loop(20);
    t.settle();
    const got = t.sc.state.turn.log?.gotCounters ?? [];
    expect(t.tokens().every((o) => got.includes(o.id))).toBe(true);
    const put = t.sc.state.turn.log?.plusPut ?? [];
    expect(t.tokens().every((o) => put.some((x) => x.at === o.id && x.by === 0))).toBe(true);
    expect(put.reduce((n, x) => n + x.n, 0)).toBe(23);
  });

  it('a counted token has its counters from every player who put some on the one it is made after', () => {
    const t = table([device('{0}: Create a 1/1 green Frog creature token. Put a +1/+1 counter on it.'), device('Whenever a creature enters the battlefield under an opponent\'s control, put a +1/+1 counter on it.', 'Rain', 'Enchantment')]);
    t.sc.state.objects[t.sc.id('Rain')]!.controller = 1;
    for (let i = 0; i < 3; i++) t.use();
    t.loop(20);
    t.settle();
    const put = t.sc.state.turn.log?.plusPut ?? [];
    expect(t.tokens()).toHaveLength(23);
    // Counted and not played: those have no counters of their own in the list, only who put them.
    expect(t.tokens().filter((o) => put.every((x) => x.at !== o.id || x.n === 0)).length).toBeGreaterThan(10);
    for (const by of [0, 1]) expect(t.tokens().every((o) => put.some((x) => x.at === o.id && x.by === by))).toBe(true);
    expect(put.reduce((n, x) => n + x.n, 0)).toBe(46);
  });

  it('no more than one creature can attack: a stack is as many as it stands for', () => {
    for (const many of [true, false]) {
      const t = table([device('No more than one creature can attack each combat.', 'Gate')], 3, many);
      for (let i = 0; i < 20 && t.sc.state.pending?.prompts[0]?.body.k !== 'attackers'; i++) if (!t.d.act) break; else t.d.pass(t.sc.state.turn.priority!);
      const p = t.sc.state.pending!.prompts[0]!;
      const body = p.body as Extract<typeof p.body, { k: 'attackers' }>;
      const all = body.options.map((o) => ({ id: o.id, target: o.targets[0]! }));
      expect(() => t.d.act(0, { t: 'answer', prompt: p.id, answer: { k: 'attackers', attacks: all } })).toThrow('No more than 1 creature');
    }
  });

  it('one of a stack can be chosen to attack alone, with another creature beside the stack', () => {
    const t = table([device('No more than one creature can attack each combat.', 'Gate'), readCard('Ox', 'Creature — Ox', '{1}', '', '2/2')], 4);
    // (And one of the same name, which has grown.)
    const [frog] = t.tokens();
    const grown = separate(t.sc.state, frog!.id, 1)!;
    const big = [frog!.id, grown].find((id) => howMany(t.sc.state.objects[id]) === 1)!;
    t.sc.state.objects[big]!.counters = { '+1/+1': 1 };
    stamp(t.sc.state);
    for (let i = 0; i < 20 && t.sc.state.pending?.prompts[0]?.body.k !== 'attackers'; i++) t.d.pass(t.sc.state.turn.priority!);
    const p = t.sc.state.pending!.prompts[0]!;
    const one = (p.body as Extract<typeof p.body, { k: 'attackers' }>).options.find((o) => t.sc.state.objects[o.id]!.kind === 'token' && howMany(t.sc.state.objects[o.id]) === 1 && o.id !== big)!;
    t.d.act(0, { t: 'answer', prompt: p.id, answer: { k: 'attackers', attacks: [{ id: one.id, target: one.targets[0]! }] } });
    expect(t.sc.state.turn.combat!.attackers.map((a) => a.id)).toEqual([one.id]);
  });

  it('a gain that becomes a loss is a loss for each', () => {
    const t = table([spark, device(C + 'lifelink.', 'Link'), device('If an opponent would gain life, that player loses that much life instead.', 'Curse'), device('Whenever you lose life, put a charge counter on ~.', 'Tally')], 1500);
    t.sc.state.objects[t.sc.id('Curse')]!.controller = 1;
    t.sc.state.players[0]!.life = 5000;
    t.use();
    expect([t.sum().life[0], t.sc.state.objects[t.sc.id('Tally')]!.counters]).toEqual([5000 - 1500, { charge: 1500 }]);
  });

  it('"that died this way" when not all of a stack went the same way', () => {
    const all = both([device('Once each turn, if a creature you control would die, instead return it to the battlefield tapped.', 'Saver'), device('{0}: Destroy all creatures. You lose 2 life for each creature that died this way.')], 3, (t) => { t.use(); });
    expect([all.sizes, all.life[0]]).toEqual([{ 'Frog 1/1': 1 }, 396]);
  });

  it('each of a stack that makes a spell cost less for life asks for its own life (CR 601.2b)', () => {
    const words = 'As an additional cost to cast green permanent spells, you may pay 2 life. Those spells cost {G} less to cast if you paid life this way. This effect reduces only the amount of green mana you pay.';
    const font = token('Font', 1, 1, { abilities: readCard('Font', 'Artifact', '{2}', words).extra! });
    const t = playTable({ hands: [[readCard('Test Oak', 'Creature — Plant', '{G}{G}{G}', '', '3/3')], []], battlefield: [[font], []] });
    setMany(Object.values(t.sc.state.objects).find((o) => o.kind === 'token')!, 5);
    let offered = 0;
    t.cast(0, 'Test Oak', (p) => {
      if (p.body.k !== 'modes') return undefined;
      offered = p.body.texts.length;
      return { k: 'modes', modes: [0, 1, 2] };
    });
    expect([offered, t.life(0), t.sc.state.zones.battlefield.includes(t.sc.id('Test Oak'))]).toEqual([5, 34, true]);
  });

  it('what chance decided in a loop cannot be taken back', () => {
    const sc = scenario({ players: 3, libraries: [[basic('Forest')], [basic('Forest')], [basic('Forest')]], battlefield: [[device('{0}: You gain 1 life. If you have 44 or more life, choose an opponent at random. That player gains 1 life.')], [], []], life: [40, 40, 40] });
    everyoneStopsEverywhere(sc.state);
    const d = driver(sc);
    for (let i = 0; i < 3; i++) {
      d.act(0, viewFor(sc.state, sc.lib, 0).myActions.find((h) => h.action.t === 'activate')!.action as Action);
      while (sc.state.zones.stack.length > 0 || sc.state.pending) {
        const open = sc.state.pending?.prompts[0];
        if (open) d.act(open.seat, { t: 'answer', prompt: open.id, answer: open.default });
        else d.pass(sc.state.turn.priority!);
      }
    }
    d.act(0, { t: 'loop', id: viewFor(sc.state, sc.lib, 0).loop!.id, times: 20 });
    const first = sc.state.pending!.prompts[0]!;
    d.act(first.seat, { t: 'answer', prompt: first.id, answer: { k: 'yesNo', yes: true } });
    const p = sc.state.pending!.prompts.find((x) => x.seat !== first.seat)!;
    const r = apply(sc.state, sc.lib, p.seat, { t: 'answer', prompt: p.id, answer: { k: 'yesNo', yes: true } }, sc.state.v);
    let final = r.ok && r.final;
    for (let next = r.ok ? goOn(r.state, sc.lib) : null; next; next = goOn(next.state, sc.lib)) final ||= next.final;
    expect(final).toBe(true);
  });
});

describe('what was made or taken is counted as it was', () => {
  it('tokens that are gone again before anyone counts them', () => {
    const t = table([device('{0}: Create 500 1/1 green Frog creature tokens. Destroy all creatures. You gain life equal to the number of tokens you created this turn.')]);
    t.use();
    expect(t.sum()).toMatchObject({ sizes: {}, life: [900, 4000] });
  });

  it('tokens up to the last the table holds', () => {
    const t = table([device('{0}: Create 1000 1/1 green Frog creature tokens.')], 5);
    setMany(t.tokens()[0]!, MAX_SWARM - 200);
    t.use();
    const total = (): bigint => t.sc.state.zones.battlefield.reduce((n, id) => n + BigInt(howMany(t.sc.state.objects[id])), 0n);
    expect(total()).toBe(BigInt(MAX_SWARM));
    t.use();
    expect(total()).toBe(BigInt(MAX_SWARM));
  });

  it('tokens made in the middle of a move, as many objects as there is room for', () => {
    // (Nearly full already: each token that is made looks at all that is there.)
    const t = table([device('{0}: You gain 1 life.')], 850, false);
    for (let i = 0; i < 20; i++) tokensAtOnce(t.sc.state, t.sc.lib, 0, { name: 'Imp ' + i, power: 1, toughness: 1, colors: [], supertypes: [], types: ['creature'], subtypes: ['Imp'], keywords: [], abilities: [] } as never, 200);
    expect(t.sc.state.zones.battlefield.length).toBeLessThanOrEqual(MAX_BATTLEFIELD);
    expect(t.sc.state.zones.battlefield.length).toBeGreaterThan(MAX_BATTLEFIELD - 50);
  });

  it('no token is made past the number that can be counted', () => {
    const t = table([device('{0}: You gain 1 life.')], 2);
    const all = (): number => tally(t.sc.state.zones.battlefield.map((id) => t.sc.state.objects[id]!));
    setMany(t.tokens()[0]!, MAX_SWARM - 2);
    expect(all()).toBe(MAX_SWARM - 1);
    const imp = { name: 'Imp', power: 1, toughness: 1, colors: [], supertypes: [], types: ['creature'], subtypes: ['Imp'], keywords: [], abilities: [] } as never;
    for (const n of [5, 1, 3]) { tokensAtOnce(t.sc.state, t.sc.lib, 0, imp, n); expect(all()).toBe(MAX_SWARM); }
    expect(t.tokens()).toHaveLength(2);
  });

  it('counters of a token that was sacrificed for mana pay for nothing else', () => {
    const plans = [true, false].map((many) => {
      const t = table([device(C + '"{T}, Sacrifice this creature: Add {C}."'), device('{1}, Remove a +1/+1 counter from among creatures you control, Remove a +1/+1 counter from among creatures you control: You gain 1 life.', 'Well')], 2, many, ['Frog'], 1);
      for (const o of t.tokens()) o.controlSinceTurn = -1;
      const well = t.sc.id('Well');
      const ir = chars(t.sc.state, t.sc.lib, well).abilities[0]!.ir;
      if (ir.kind !== 'activated' || ir.cost.parts.length !== 2) throw new Error('not read');
      return canPay(t.sc.state, t.sc.lib, 0, ir.cost, well);
    });
    expect(plans).toEqual([false, false]);
  });
});

describe('damage dealt to a swarm', () => {
  it('is counted for as many as were dealt it, also when one is gone as the trigger looks', () => {
    const text = "{0}: This artifact deals 1 damage to each creature, then you sacrifice a creature.\nWhenever this artifact deals damage, you gain that much life.";
    for (const n of [3, 120]) expect(both([device(text), device('Creatures you control get +0/+4.', 'Wall')], n, (t) => t.use()).life).toEqual([400 + n, 4000]);
  });

  it('by each to itself is as many sources', () => {
    const cards = [device(C + '"Whenever this creature deals damage, you gain 1 life."', 'Bell'), device('Creatures you control get +0/+4.', 'Wall'), device('{0}: Each creature you control deals 1 damage to itself.')];
    expect(both(cards, 3, (t) => t.use()).life).toEqual([403, 4000]);
  });

  it('gives life with a bonus for each that gained it, however many there are', () => {
    const cards = [device('If you would gain life, you gain that much life plus 1 instead.', 'Font'), device(C + 'lifelink.', 'Bell'), device('Creatures you control get +0/+4.', 'Wall'), device('{0}: Each creature you control deals 1 damage to target opponent.')];
    for (const n of [3, 180]) expect(both(cards, n, (t) => t.use()).life).toEqual([400 + 2 * n, 4000 - n]);
  });

  it('is told with how many were dealt it', () => {
    const t = table([device('{0}: This artifact deals 1 damage to each creature.')], 5);
    t.start('Device');
    const said: unknown[] = [];
    for (let i = 0; i < 4 && t.sc.state.zones.stack.length > 0; i++) said.push(...t.d.pass(t.sc.state.turn.priority!).events.flatMap((e) => (e.e.k === 'damage' ? [[e.e.n, e.e.many]] : [])));
    expect(said).toEqual([[1, 5]]);
  });
});

describe('a swarm divided while a trigger speaks of all of it', () => {
  it('the trigger still speaks of every part', () => {
    for (const many of [true, false]) {
      const t = table([device('Whenever one or more creatures you control become tapped, put a +1/+1 counter on each of them.', 'Bell'), device('{0}: Tap all creatures you control.')], 6, many);
      if (many) separate(t.sc.state, t.tokens()[0]!.id, 2);
      t.start('Device');
      for (let i = 0; i < 20 && t.sc.state.objects[t.sc.state.zones.stack.at(-1) ?? '']?.stack?.kind !== 'triggered'; i++) t.d.pass(t.sc.state.turn.priority!);
      const big = t.tokens().find((o) => howMany(o) > 1);
      if (big) separate(t.sc.state, big.id, 1);
      t.settle();
      expect(t.sum().sizes, String(many)).toEqual({ 'Frog 2/2': 6 });
    }
  });
});

describe('a token leaves its swarm while a trigger that does something to all of it waits', () => {
  const tap = '{0}: Tap all creatures you control.';
  it.each([
    ['once for all of them', 'Whenever one or more creatures you control become tapped, put a +1/+1 counter on each of them.'],
    ['for each of them', 'Whenever a creature you control becomes tapped, put a +1/+1 counter on it.'],
    ['from each of them', C + '"Whenever this creature becomes tapped, put a +1/+1 counter on it."'],
    ['a bonus from each of them', C + '"Whenever this creature becomes tapped, it gets +1/+1 until end of turn."'],
  ])('the others still have it done to them: %s', (_name, text) => {
    // (The many are more than MAX_SWARM_TRIGGERS, also with two of them gone.)
    for (const n of [6, 103]) {
      const { sizes } = both([device(text, 'Bell'), device(tap), device('Sacrifice a creature: Add {C}.', 'Altar')], n, (t) => {
        t.start('Device');
        for (let i = 0; i < 500 && (t.sc.state.pending || t.sc.state.objects[t.sc.state.zones.stack.at(-1) ?? '']?.stack?.kind !== 'triggered'); i++) {
          const ask = t.sc.state.pending?.prompts[0];
          if (ask) t.d.act(ask.seat, { t: 'answer', prompt: ask.id, answer: ask.default });
          else t.d.pass(t.sc.state.turn.priority!);
        }
        for (let i = 0; i < 2; i++) {
          t.start('Altar');
          // (With one swarm there is nothing to choose.)
          const ask = t.sc.state.pending?.prompts[0];
          if (ask) t.d.act(0, { t: 'answer', prompt: ask.id, answer: { k: 'chooseObjects', objs: [t.tokens()[0]!.id] } });
        }
        t.settle();
      });
      expect(sizes).toEqual({ 'Frog 2/2': n - 2 });
    }
  });
});

describe('a loop that is counted', () => {
  it('leaves only the one itself out of what "other" creatures did this turn', () => {
    // Two enter each round and one of them stays: what is remembered of the one that stays is that one only.
    const t = table([device('{0}, Sacrifice a creature: Create two 1/1 green Frog creature tokens. You gain 1 life.', 'Altar')], 1);
    let uses = 0;
    while (!viewFor(t.sc.state, t.sc.lib, 0).loop && uses < 12) { t.use('Altar'); uses++; }
    t.loop(50_000);
    const entered = turnLog(t.sc.state).asEntered!;
    expect(tally(entered)).toBe(2 * (50_000 + uses));
    for (const o of t.tokens()) expect(tally(entered.filter((d) => d.id === o.id))).toBeLessThanOrEqual(howMany(o));
  });

  it('is none where each round adds a turn', () => {
    const t = table([device('{0}: Take an extra turn after this one. You gain 1 life.')]);
    for (let i = 0; i < 4; i++) t.use();
    expect(viewFor(t.sc.state, t.sc.lib, 0).loop).toBeFalsy();
  });

  it('remembers every creature that died and entered in it', () => {
    const count = '{0}: You gain 1 life for each creature that died this turn.';
    const urn = device(count, 'Urn');
    const ir = urn.extra[0]!;
    // (Of a kind: read off what the turn remembers of each, not off a number.)
    if (ir.kind === 'activated') (ir.effect.steps[0] as { n: unknown }).n = { turned: 'died', who: 'anyone', filter: { types: ['creature'], subtypes: ['Frog'] } };
    const t = table([device('{0}, Sacrifice a creature: Create a 1/1 green Frog creature token. You gain 1 life.', 'Altar'), urn], 1);
    for (let i = 0; i < 3; i++) t.use('Altar');
    t.loop(50_000);
    expect(t.sum().life[0]).toBe(50_403);
    t.use('Urn');
    expect(t.sum().life[0]).toBe(100_406);
  });
});
