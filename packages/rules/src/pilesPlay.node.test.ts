// A trigger for each of a great many tokens is one pile on the stack (piles.ts): what it comes to is what as many single
// triggers would do, at any size. Invented cards.
import { describe, expect, it } from 'vitest';
import type { Action } from './actions.js';
import { apply, goOn } from './engine.js';
import type { Answer, Prompt } from './prompts.js';
import type { GameObject, GameState, ObjId, Seat } from './state.js';
import { howMany, stamp, tally } from './state.js';
import { chars } from './characteristics.js';
import { clone } from './clone.js';
import { setMany } from './swarm.js';
import { everyoneStopsEverywhere } from './testing/harness.js';
import { readCard, written } from './testing/play.js';
import { basic, creature, expectInvariants, scenario, type CardSpec } from './testing/scenario.js';
import { viewFor } from './view.js';

const LIFE = 9_000_000_000;
/** Cards in each library: more than the seven triggers of the small tables take. Every card more is looked at again for each trigger that is played. */
const LIBRARY = 8;
const BIG = [1001, 1_000_000, 2_000_000_000];
/** The longest one step may take, in ms. Far above what it takes (about two seconds at worst on a busy machine): it is there to catch a pile played one by one, which takes minutes. */
const SLOW = 15_000;
const kiln = readCard('Kiln', 'Artifact', '{1}', '{0}: Create a 1/1 green Frog creature token.');
const sweep = readCard('Dry Season', 'Artifact', '{1}', '{0}: Destroy all creatures with power 1.');
const hush = readCard('Hush', 'Artifact', '{1}', '{0}: Counter target activated or triggered ability.');
const beast = (text: string, i = 0): CardSpec => readCard('Beast ' + 'ABC'[i], 'Creature — Beast', '{1}', text, '0/9');
const DIES = 'Whenever a creature dies, ';

/** n Frogs, as a stack or (one: true) one by one, beside the cards; everyone's life is high. */
function table(n: number, texts: string[], more: { one?: boolean; mine?: CardSpec[]; theirs?: CardSpec[]; players?: number } = {}) {
  const seats = Array.from({ length: more.players ?? 2 }, (_, i) => i);
  const libraries = seats.map(() => Array.from({ length: LIBRARY }, () => basic('Forest')));
  const sc = scenario({ players: seats.length, libraries, battlefield: seats.map((s) => (s === 0 ? [kiln, sweep, ...texts.map((x, i) => beast(x, i)), ...more.mine ?? []] : s === 1 ? more.theirs ?? [] : [])), life: seats.map(() => LIFE) });
  everyoneStopsEverywhere(sc.state);
  const t = {
    sc, state: sc.state, asked: [] as Prompt[], slowest: 0,
    /** Called once, after the first part of a pile was played and before the next. */
    afterFirstPart: null as ((s: GameState) => void) | null,
    act(seat: Seat, action: Action): void {
      let from = performance.now();
      const r = apply(t.state, sc.lib, seat, action, t.state.v);
      if (!r.ok) throw new Error(r.reason);
      t.slowest = Math.max(t.slowest, performance.now() - from);
      t.state = r.state;
      for (;;) {
        from = performance.now();
        const next = goOn(t.state, sc.lib);
        if (!next) break;
        t.slowest = Math.max(t.slowest, performance.now() - from);
        t.state = next.state;
        if (t.afterFirstPart && t.state.pileRun) { t.afterFirstPart(t.state); t.afterFirstPart = null; }
      }
      expectInvariants(t.state, sc.lib);
    },
    use(name: string): void {
      const id = sc.id(name);
      t.act(0, viewFor(t.state, sc.lib, 0).myActions.find((h) => h.action.t === 'activate' && h.obj === id)!.action);
    },
    answer(choose?: (p: Prompt) => Answer | undefined): boolean {
      const p = t.state.pending?.prompts[0];
      if (!p) return false;
      t.asked.push(p);
      t.act(p.seat, { t: 'answer', prompt: p.id, answer: choose?.(p) ?? (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : p.default) });
      return true;
    },
    /** Everyone passes until the stack is empty, or stop says so. */
    settle(choose?: (p: Prompt) => Answer | undefined, stop: () => boolean = () => false): void {
      for (let i = 0; i < 200 && t.state.stage === 'playing' && !stop(); i++) {
        if (t.answer(choose)) continue;
        if (t.state.zones.stack.length === 0) return;
        t.act(t.state.turn.priority!, { t: 'pass' });
      }
    },
    /** The Frogs die, and what triggers is on the stack. */
    die(choose?: (p: Prompt) => Answer | undefined): void {
      t.use('Dry Season');
      t.settle(choose, () => t.triggers() > 0 && t.state.pending === null);
    },
    triggers: (): number => t.state.zones.stack.reduce((sum, id) => { const o = t.state.objects[id]!; return sum + (o.stack?.kind === 'triggered' ? howMany(o) : 0); }, 0),
    life: (s: Seat): number => t.state.players[s]!.life - LIFE,
    of: (name: string): GameObject => t.state.objects[sc.id(name)]!,
    plus: (name: string): number => t.of(name)?.counters['+1/+1'] ?? 0,
    tokens: (): number => tally(t.state.zones.battlefield.map((id) => t.state.objects[id]!).filter((o) => o.kind === 'token')),
    notes: (): string => t.state.events.flatMap((e) => (e.e.k === 'note' ? [e.e.text] : [])).join(' '),
  };
  t.use('Kiln');
  t.settle();
  const frog = t.state.zones.battlefield.map((id) => t.state.objects[id]!).find((o) => o.kind === 'token')!;
  if (!more.one) setMany(frog, n);
  else for (let i = 1; i < n; i++) {
    const id: ObjId = 'frog' + i;
    t.state.objects[id] = { ...clone(frog), id, timestamp: stamp(t.state) };
    t.state.zones.battlefield.push(id);
  }
  return t;
}
type Table = ReturnType<typeof table>;

/** What each of the triggers comes to, all together: [words, what is read off the table, what it is for n of them]. */
const SIMPLE: [string, string[], (t: Table) => unknown, (n: number) => unknown][] = [
  ['counters', [DIES + 'put a +1/+1 counter on this creature.'], (t) => t.plus('Beast A'), (n) => n],
  ['life lost', [DIES + 'each opponent loses 2 life.'], (t) => t.life(1), (n) => -2 * n],
  ['life gained', [DIES + 'you gain 1 life.'], (t) => t.life(0), (n) => n],
  ['damage', [DIES + 'this creature deals 1 damage to each opponent.'], (t) => t.life(1), (n) => -n],
  ['tokens', [DIES + 'create a Treasure token.'], (t) => t.tokens(), (n) => n],
  ['mana, as much as a pool holds', [DIES + 'add {R}.'], (t) => t.state.players[0]!.pool.length, (n) => Math.min(n, 1000)],
  ['cards milled, as many as there are', [DIES + 'each opponent mills a card.'], (t) => t.state.zones.library[1]!.length, (n) => Math.max(0, LIBRARY - n)],
  ['a bonus until end of turn', [DIES + 'this creature gets +0/+1 until end of turn.'], (t) => chars(t.state, t.sc.lib, t.sc.id('Beast A')).toughness, (n) => 9 + n],
  ['a target, asked for once', [DIES + 'target opponent loses 1 life.'], (t) => t.life(1), (n) => -n],
  ['what only may be done', [DIES + 'you may gain 1 life.'], (t) => t.life(0), (n) => n],
  ['a chain of two', [DIES + 'you gain 1 life.', 'Whenever you gain life, put a +1/+1 counter on this creature.'], (t) => [t.life(0), t.plus('Beast B')], (n) => [n, n]],
  ['a chain of three', [DIES + 'you gain 1 life.', 'Whenever you gain life, each opponent loses 2 life.', 'Whenever an opponent loses life, put a +1/+1 counter on this creature.'], (t) => [t.life(0), t.life(1), t.plus('Beast C')], (n) => [n, -2 * n, n]],
  ['two that each do their own', [DIES + 'you gain 3 life.', DIES + 'put a +1/+1 counter on this creature.'], (t) => [t.life(0), t.plus('Beast B')], (n) => [3 * n, n]],
];

describe('a pile of triggers', () => {
  describe.each(SIMPLE)('%s', (_name, texts, read, want) => {
    it('a few: as single tokens', () => {
      for (const one of [true, false]) {
        const t = table(7, texts, { one });
        t.use('Dry Season');
        t.settle();
        expect([one, read(t)]).toEqual([one, want(7)]);
      }
    });
    it.each(BIG)('%s, exactly, and no step of it is slow', (n) => {
      const t = table(n, texts);
      t.use('Dry Season');
      t.settle();
      expect(read(t)).toEqual(want(n));
      expect([t.state.zones.stack, t.state.piles, t.state.stage]).toEqual([[], undefined, 'playing']);
      expect(t.asked.length).toBeLessThanOrEqual(1);
      // (About 50 ms on the machine this was written on.)
      expect(t.slowest).toBeLessThan(SLOW);
    });
  });

  it('is one thing on the stack, which says how many it is', () => {
    const t = table(1_000_000, [DIES + 'you gain 1 life.']);
    t.die();
    expect(viewFor(t.state, t.sc.lib, 1).stack.map((s) => s.many)).toEqual([1_000_000]);
  });

  it('draws until the library is empty, which loses the game (CR 704.5b)', () => {
    const t = table(1_000_000, [DIES + 'you draw a card.']);
    t.use('Dry Season');
    t.settle();
    expect([t.state.stage, t.state.players[0]!.status, t.state.zones.library[0]]).toEqual(['over', 'lost', []]);
  });

  it('stops when the last opponent has lost', () => {
    const t = table(1_000_000, [DIES + 'each opponent loses 1 life.']);
    t.state.players[1]!.life = 400;
    t.use('Dry Season');
    t.settle();
    expect([t.state.stage, t.state.players[1]!.life]).toEqual(['over', 0]);
  });

  it('sees what changes on the way: "if you have 500 or more life"', () => {
    const t = table(1_000_000, [DIES + 'you gain 1 life. Then if you have ' + (LIFE + 5000) + ' or more life, put a +1/+1 counter on this creature.']);
    t.use('Dry Season');
    t.settle();
    expect([t.life(0), t.plus('Beast A')]).toEqual([1_000_000, 995_001]);
  });

  it('countering one leaves the others (CR 701.6a)', () => {
    for (const n of [3, ...BIG]) {
      const t = table(n, [DIES + 'you gain 1 life.'], { mine: [hush] });
      t.die();
      const top = t.state.zones.stack.at(-1)!;
      t.use('Hush');
      t.settle((p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: top }]] } : undefined));
      expect([n, t.life(0)]).toEqual([n, n - 1]);
    }
  });

  it('copying one copies one (CR 707.10)', () => {
    const echo = readCard('Echo', 'Artifact', '{1}', '{0}: Copy target triggered ability you control.');
    for (const n of [3, ...BIG]) {
      const t = table(n, [DIES + 'you gain 1 life.'], { mine: [echo] });
      t.die();
      const top = t.state.zones.stack.at(-1)!;
      t.use('Echo');
      t.settle((p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: top }]] } : undefined));
      expect([n, t.life(0)]).toEqual([n, n + 1]);
    }
  });

  it('a player can act in the middle: the pile is divided, and the part on top resolves first', () => {
    const t = table(1_000_000, [DIES + 'you gain 1 life.']);
    t.die();
    const id = t.state.zones.stack.at(-1)!;
    t.act(1, { t: 'fix', op: { op: 'separate', obj: id, n: 250_000 } });
    expect(t.state.zones.stack.map((x) => howMany(t.state.objects[x]))).toEqual([750_000, 250_000]);
    t.settle(undefined, () => t.state.zones.stack.length === 1);
    expect([t.life(0), t.triggers()]).toEqual([250_000, 750_000]);
    t.settle();
    expect(t.life(0)).toBe(1_000_000);
  });

  it('several targets share the pile evenly', () => {
    const t = table(1_000_000, [DIES + 'put a +1/+1 counter on target creature an opponent controls.'], { theirs: ['Ox', 'Cow', 'Elk'].map((x) => creature(x, '{1}', 0, 5)) });
    t.use('Dry Season');
    t.settle((p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [p.body.legal[0]!] } : undefined));
    expect(['Ox', 'Cow', 'Elk'].map((x) => t.plus(x)).sort((a, b) => b - a)).toEqual([333_334, 333_333, 333_333]);
    expect(t.asked).toHaveLength(1);
  });

  it('does nothing more once its target is gone (CR 608.2b)', () => {
    const t = table(1_000_000, [DIES + 'this creature deals 1 damage to target creature an opponent controls. You gain 1 life.'], { theirs: [creature('Ox', '{1}', 0, 5)] });
    t.use('Dry Season');
    t.settle();
    expect([t.life(0), t.state.zones.stack]).toEqual([5, []]);
  });

  /** Near the most that are played of a pile, as if so many more had been. The first in the list below goes all the way. */
  const nearly = (s: GameState): void => {
    const m = s.piles![0]!;
    expect([m.played! > 20, m.played! < 9000]).toEqual([true, true]);
    m.played = 9900;
  };
  /** As if 400 more of them had left the effect that the first ones did. */
  const crowded = (s: GameState): void => {
    expect([s.effects.length > 20, s.effects.length < 100]).toEqual([true, true]);
    const last = s.effects.at(-1)!;
    for (let i = 0; i < 400; i++) s.effects.push({ ...clone(last), id: 'more' + i, timestamp: stamp(s) });
  };
  it.each<[string, string, string, ((s: GameState) => void)?]>([
    ['each does more than the one before', DIES + 'put a +1/+1 counter on this creature. Then you gain life equal to this creature\'s power.', 'comes out differently'],
    ['a coin', DIES + 'flip a coin. If you win the flip, you gain 1 life.', 'chance or hidden cards', nearly],
    ['an ability that stays apart', DIES + 'creatures you control gain "Whenever this creature attacks, you gain 1 life" until end of turn.', 'an effect that counts by itself', crowded],
  ])('is not guessed at: %s', (_name, text, why, jump) => {
    const t = table(1_000_000, [text]);
    t.afterFirstPart = jump ?? null;
    t.use('Dry Season');
    t.settle(undefined, () => t.notes().includes('cannot be worked out'));
    expect(t.notes()).toContain(why);
    expect(t.afterFirstPart).toBeNull();
    // What was not done is still there.
    expect(t.triggers()).toBeGreaterThan(900_000);
    expect(t.slowest).toBeLessThan(SLOW);
  }, 60_000);

  it('a thousand and one of those are played, each as it is', () => {
    const t = table(1001, [DIES + 'put a +1/+1 counter on this creature. Then you gain life equal to this creature\'s power.']);
    t.use('Dry Season');
    t.settle();
    expect(t.life(0)).toBe((1001 * 1002) / 2);
  }, 30_000);

  it('the order of what one of them sets off is asked for once', () => {
    const t = table(1_000_000, [DIES + 'you gain 1 life.', 'Whenever you gain life, put a +1/+1 counter on this creature.', 'Whenever you gain life, each opponent loses 1 life.']);
    t.use('Dry Season');
    t.settle();
    expect([t.plus('Beast B'), t.life(1)]).toEqual([1_000_000, -1_000_000]);
    expect(t.asked.length).toBeLessThanOrEqual(1);
  });

  it('goes on when one of several opponents has lost', () => {
    const t = table(1_000_000, [DIES + 'each opponent loses 1 life. You gain 1 life.'], { players: 4 });
    t.state.players[2]!.life = 300;
    t.use('Dry Season');
    t.settle();
    expect([t.life(0), t.life(1), t.state.players[2]!.status, t.life(3)]).toEqual([1_000_000, -1_000_000, 'lost', -1_000_000]);
  });

  it('ends with the player whose it is (CR 800.4a)', () => {
    const t = table(1_000_000, [DIES + 'each opponent loses 1 life.'], { players: 3 });
    t.die();
    t.act(0, { t: 'concede' });
    t.settle();
    expect([t.triggers(), t.state.piles, t.life(1)]).toEqual([0, undefined, 0]);
  });

  it('a pile that each of a pile sets off comes before the next of it', () => {
    const t = table(3000, [DIES + 'create X 0/2 blue Newt creature tokens, where X is the number of +1/+1 counters on this creature.', 'Whenever a token you control enters, you gain 1 life.']);
    t.of('Beast A').counters = { '+1/+1': 1500 };
    t.use('Dry Season');
    t.settle();
    expect([t.tokens(), t.life(0), t.state.zones.stack]).toEqual([4_500_000, 4_500_000 + 1, []]);
    expect(t.slowest).toBeLessThan(SLOW);
  }, 60_000);

  it('each of a stack with lifelink gains life by itself (CR 702.15e), which triggers for each', () => {
    for (const n of [7, ...BIG]) {
      const t = table(n, ['Creatures you control have lifelink.', 'Whenever you gain life, put a +1/+1 counter on this creature.'], { mine: [readCard('Spark', 'Artifact', '{1}', '{0}: Each creature you control with power 1 deals 1 damage to each opponent.')] });
      t.use('Spark');
      t.settle();
      expect([n, t.life(1), t.life(0), t.plus('Beast B')]).toEqual([n, -n, n, n]);
    }
  });

  it('each that deals damage speaks of what it dealt itself', () => {
    for (const n of [7, ...BIG]) {
      const t = table(n, ['Whenever a creature you control deals damage to an opponent, you gain that much life.', 'Whenever you gain life, put a +1/+1 counter on this creature.'], { mine: [readCard('Spark', 'Artifact', '{1}', '{0}: Each creature you control with power 1 deals 1 damage to each opponent.')] });
      t.use('Spark');
      t.settle();
      expect([n, t.life(0), t.plus('Beast B')]).toEqual([n, n, n]);
    }
  });

  it('what triggers only once each turn does so once, and no is no for all of them', () => {
    const once = table(1_000_000, [DIES + 'you gain 1 life. This ability triggers only once each turn.']);
    once.use('Dry Season');
    once.settle();
    expect(once.life(0)).toBe(1);
    const no = table(1_000_000, [DIES + 'you may gain 1 life.']);
    no.use('Dry Season');
    no.settle((p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: false } : undefined));
    expect([no.life(0), no.asked.length]).toEqual([0, 1]);
  });

  it('a fix while it is played ends it, and the rest waits on the stack', () => {
    const t = table(1_000_000, [DIES + 'flip a coin. If you win the flip, you gain 1 life.']);
    t.die();
    let r = apply(t.state, t.sc.lib, t.state.turn.priority!, { t: 'pass' }, t.state.v);
    for (let i = 0; i < 4 && r.ok && r.state.pileRun !== true; i++) { t.state = r.state; r = apply(t.state, t.sc.lib, t.state.turn.priority!, { t: 'pass' }, t.state.v); }
    if (!r.ok) throw new Error(r.reason);
    expect(r.state.pileRun).toBe(true);
    t.state = r.state;
    t.act(1, { t: 'fix', op: { op: 'life', seat: 1, set: 7 } });
    expect([t.state.pileRun, t.state.piles, t.state.players[1]!.life]).toEqual([undefined, undefined, 7]);
    expect(t.triggers()).toBeGreaterThan(900_000);
  });

  const COMBO = ['Whenever you gain life, each opponent loses 1 life.', 'Whenever an opponent loses life, you gain 1 life.'];

  it('the first of them starts an endless combo: it is a loop like any other, and ends the game', () => {
    const t = table(1_000_000, [DIES + 'you gain 1 life.', ...COMBO]);
    t.state.players[1]!.life = 30;
    t.use('Dry Season');
    t.settle();
    expect([t.state.stage, t.state.players[1]!.status]).toEqual(['over', 'lost']);
  });

  it('one on the way starts an endless combo: the table is given back to the players', () => {
    const t = table(1_000_000, [DIES + 'you gain 1 life.', 'Whenever you gain life, if you have ' + (LIFE + 50_000) + ' or more life, you gain 1 life.']);
    t.use('Dry Season');
    t.settle(undefined, () => t.notes().includes('does not end by itself'));
    expect(t.notes()).toContain('does not end by itself');
    expect([t.state.piles, t.state.pileRun, t.triggers() > 940_000, t.life(0) > 50_000]).toEqual([undefined, undefined, true, true]);
    expect(t.slowest).toBeLessThan(SLOW);
  });

  it('what is done by hand is asked for once, for all of them', () => {
    const t = table(1_000_000, [], { mine: [written('Bard', 'Creature — Bard', '{1}', DIES + 'sing a song of sixpence.', { pt: '0/9' })] });
    t.use('Dry Season');
    t.settle();
    expect([t.asked.length <= 1, t.state.zones.stack]).toEqual([true, []]);
  });
});
