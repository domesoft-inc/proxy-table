// A token combo as it is played at a table (loops.ts, docs section 2.7): several ways to play one round, opponents who do something meanwhile,
// and corrections by hand between the rounds.
import { describe, expect, it } from 'vitest';
import type { FixOp } from './actions.js';
import { goOn } from './engine.js';
import type { Seat } from './state.js';
import { howMany, tally } from './state.js';
import { driver, everyoneStopsEverywhere } from './testing/harness.js';
import { readCard } from './testing/play.js';
import { basic, creature, scenario, type CardSpec } from './testing/scenario.js';
import { viewFor } from './view.js';

const foot = readCard('Mossfoot', 'Legendary Creature — Fungus', '{1}{B}{G}', 'Whenever a Saproling you control dies, ~ deals 1 damage to each opponent and you gain 1 life.\n{4}: Create a 1/1 green Saproling creature token.', '2/3');
const altar = readCard('Bone Altar', 'Artifact', '{3}', 'Sacrifice a creature: Add {C}{C}.');
const twice = readCard('Twice-Told Season', 'Enchantment', '{4}{G}', 'If an effect would create one or more tokens under your control, it creates twice that many of those tokens instead.');
const nuts = readCard('Nutfang', 'Legendary Creature — Squirrel', '{2}{G}', 'If one or more tokens would be created under your control, those tokens plus that many 1/1 green Squirrel creature tokens are created instead.', '3/3');
const mite = readCard('Their Mite', 'Artifact', '{1}', '{0}: You gain 1 life.');
type Food = 'Saproling' | 'Squirrel';

function combo(players: number, theirs: CardSpec[] = [], doubler = true) {
  const sc = scenario({
    players, life: Array.from({ length: players }, () => 4000), libraries: Array.from({ length: players }, () => Array.from({ length: 20 }, () => creature('Cow', '{1}', 1, 1))),
    battlefield: [[foot, altar, ...(doubler ? [twice] : []), nuts, ...Array.from({ length: 4 }, () => basic('Forest'))], ...Array.from({ length: players - 1 }, () => [basic('Forest'), ...theirs])],
  });
  everyoneStopsEverywhere(sc.state);
  const d = driver(sc);
  const offer = () => viewFor(sc.state, sc.lib, 0).loop;
  const ask = (food?: Food): boolean => {
    const s = sc.state;
    const p = s.pending?.prompts.find((_, j) => s.pending!.answers[j] === null);
    if (!p) return false;
    const pick = p.body.k === 'chooseObjects' ? p.body.from.find((id) => s.objects[id]!.tokenDef?.values.name === food) : undefined;
    d.act(p.seat, { t: 'answer', prompt: p.id, answer: pick ? { k: 'chooseObjects', objs: [pick] } : p.default });
    return true;
  };
  const settle = (): void => { for (let i = 0; i < 300; i++) { if (!ask()) { if (sc.state.zones.stack.length === 0) return; d.pass(sc.state.turn.priority!); } } };
  const use = (seat: Seat, name: string, food?: Food): void => {
    const ids = sc.all(name).map((o) => o.id);
    d.act(seat, viewFor(sc.state, sc.lib, seat).myActions.find((h) => h.action.t === 'activate' && ids.includes(h.obj!))!.action);
    while (ask(food));
  };
  /** wait: both are sacrificed before anything they set off resolves. */
  const round = (foods: readonly Food[], wait = false): void => {
    use(0, 'Mossfoot');
    settle();
    for (const f of foods) { use(0, 'Bone Altar', f); if (!wait) settle(); }
    settle();
  };
  const fix = (seat: Seat, op: FixOp): void => void d.act(seat, { t: 'fix', op });
  const repeat = (times: number): void => {
    d.act(0, { t: 'loop', id: offer()!.id, times });
    for (let i = 1; i < players; i++) d.act(i, { t: 'answer', prompt: sc.state.pending!.prompts.find((p) => p.seat === i)!.id, answer: { k: 'yesNo', yes: true } });
    for (let r = goOn(sc.state, sc.lib); r; r = goOn(sc.state, sc.lib)) sc.state = r.state;
  };
  const tokens = (name: Food): number => sc.state.zones.battlefield.map((id) => sc.state.objects[id]!).filter((o) => o.tokenDef?.values.name === name).reduce((n, o) => n + howMany(o), 0);
  /** The opponent answers the round with an ability of their own, when they get the chance. */
  const respond = (seat: Seat): void => {
    use(0, 'Mossfoot');
    while (sc.state.turn.priority !== seat) d.pass(sc.state.turn.priority!);
    const id = sc.all('Their Mite').find((o) => o.controller === seat)!.id;
    d.act(seat, viewFor(sc.state, sc.lib, seat).myActions.find((h) => h.action.t === 'activate' && h.obj === id)!.action);
    settle();
    for (const f of two) { use(0, 'Bone Altar', f); settle(); }
  };
  return { sc, d, offer, settle, use, respond, round, fix, repeat, tokens, life: () => sc.state.players.map((p) => p.life) };
}
const two: readonly Food[] = ['Saproling', 'Saproling'];
/** In which round it is offered; 0: not in so many. */
const offeredIn = (t: ReturnType<typeof combo>, play: (n: number) => void, most = 10): number => {
  for (let n = 1; n <= most; n++) { play(n); if (t.offer()) return n; }
  return 0;
};

describe.each([2, 4])('the token combo with %i players', (players) => {
  it.each([
    ['two Saprolings', two, false], ['two at once', two, true], ['two Squirrels', ['Squirrel', 'Squirrel'], false], ['one of each', ['Saproling', 'Squirrel'], false],
    ['all four', ['Saproling', 'Saproling', 'Squirrel', 'Squirrel'], true],
  ] as const)('is offered after three rounds of %s, and repeated exactly', (_name, foods, wait) => {
    const t = combo(players);
    expect(offeredIn(t, () => t.round(foods, wait))).toBe(3);
    const saps = foods.filter((f) => f === 'Saproling').length;
    t.repeat(100);
    expect(t.life()).toEqual([4000 + 103 * saps, ...Array.from({ length: players - 1 }, () => 4000 - 103 * saps)]);
    expect([t.tokens('Saproling'), t.tokens('Squirrel')]).toEqual([103 * (2 - saps), 103 * (2 - (foods.length - saps))]);
  });

  it.each([['Saproling', 1], ['Squirrel', 0]] as const)('has its rounds counted, though each leaves only some of its tokens (two of %s sacrificed)', (food, drains) => {
    const t = combo(players);
    for (const p of t.sc.state.players) p.life = 4_000_000_000;
    for (let i = 0; i < 3; i++) t.round([food, food]);
    t.repeat(1_000_000);
    expect(t.life()).toEqual([4_000_000_000 + 2_000_006 * drains, ...Array.from({ length: players - 1 }, () => 4_000_000_000 - 2_000_006 * drains)]);
    expect([t.tokens('Saproling'), t.tokens('Squirrel')]).toEqual(food === 'Saproling' ? [0, 2_000_006] : [2_000_006, 0]);
    // Played one by one they would fill the table.
    expect(t.sc.state.zones.battlefield.length).toBeLessThan(100);
    const log = t.sc.state.turn.log!;
    expect([log.tokensCreated![0], log.creaturesDied[0]]).toEqual([4_000_012, 2_000_006]);
    expect(tally(log.asEntered!)).toBe(4_000_012);
    expect(log.asEntered!.filter((d) => d.name === 'Squirrel').reduce((n, d) => n + howMany(d), 0)).toBe(2_000_006);
    expect(tally(log.asDied!)).toBe(2_000_006);
  });

  it('is offered and counted without the doubler too, where each round makes just what it sacrifices', () => {
    const t = combo(players, [], false);
    for (const p of t.sc.state.players) p.life = 4_000_000_000;
    expect(offeredIn(t, () => t.round(['Saproling', 'Squirrel']))).toBe(3);
    t.repeat(1_000_000);
    expect(t.life()).toEqual([4_001_000_003, ...Array.from({ length: players - 1 }, () => 3_998_999_997)]);
    expect([t.tokens('Saproling'), t.tokens('Squirrel')]).toEqual([0, 0]);
  });

  it('is offered though an opponent does something once', () => {
    const t = combo(players, [mite]);
    expect(offeredIn(t, (n) => (n === 2 ? t.respond(players - 1) : t.round(two)))).toBeGreaterThan(0);
  });

  it.each([1, 2, 3])('is offered though something else is corrected every %i rounds', (every) => {
    const t = combo(players);
    expect(offeredIn(t, (n) => { if (n % every === 0) t.fix(players - 1, { op: 'life', seat: players - 1, set: 3000 - n }); t.round(two); })).toBe(3);
    const mine = t.life()[0]!;
    t.repeat(5);
    expect(t.life()[0]).toBe(mine + 10);
  });
});

describe('a correction by hand between the rounds', () => {
  it('that takes away what the loop needs: nothing is offered', () => {
    const t = combo(2);
    t.round(two);
    t.round(two);
    t.use(0, 'Mossfoot');
    t.settle();
    t.use(0, 'Bone Altar', 'Saproling');
    t.settle();
    t.fix(1, { op: 'move', obj: t.sc.id('Mossfoot'), to: 'exile', pos: 'top', controller: 0, tapped: false });
    t.use(0, 'Bone Altar', 'Saproling');
    t.settle();
    expect(t.offer()).toBeUndefined();
  });

  it('that is a part of each round itself: nothing is offered, for it could not be repeated', () => {
    const t = combo(2);
    const lamp = t.sc.all('Forest').find((o) => o.controller === 0)!.id;
    const gain = (): void => {
      t.d.act(0, viewFor(t.sc.state, t.sc.lib, 0).myActions.find((h) => h.action.t === 'manaAbility' && h.obj === lamp)!.action);
      t.fix(0, { op: 'tap', obj: lamp, tapped: false });
    };
    expect(offeredIn(t, gain, 6)).toBe(0);
  });
});

describe('a loop that never ends, corrected by hand', () => {
  const thirst = readCard('Ledger of Thirst', 'Enchantment', '{4}{B}', 'Whenever you gain life, put a charge counter on ~.');
  const echo = readCard('Ledger of Echoes', 'Enchantment', '{4}{B}', 'Whenever one or more charge counters are put on a permanent you control, you gain 1 life.');
  it('is asked about only after three rounds that nobody touched (CR 104.4b)', () => {
    const passes = (correct: boolean): number => {
      const sc = scenario({ libraries: [[basic('Forest')], [basic('Forest')]], battlefield: [[mite, thirst, echo], []] });
      everyoneStopsEverywhere(sc.state);
      const d = driver(sc);
      d.act(0, viewFor(sc.state, sc.lib, 0).myActions.find((h) => h.action.t === 'activate')!.action);
      for (let n = 0; n < 80; n++) {
        if (sc.state.pending) return n;
        if (correct && n === 10) d.act(1, { t: 'fix', op: { op: 'life', seat: 1, set: 30 } });
        d.pass(sc.state.turn.priority!);
      }
      return 0;
    };
    const plain = passes(false);
    expect(plain).toBeGreaterThan(10);
    expect(passes(true)).toBeGreaterThanOrEqual(10 + 12);
  });
});
