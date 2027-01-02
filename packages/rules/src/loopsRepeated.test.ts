// What comes after a loop was repeated (loops.ts, docs section 2.7): the next offer, libraries that run out on the way, and an attack with the tokens it made.
import { describe, expect, it } from 'vitest';
import { goOn } from './engine.js';
import { describe as logLine } from './log.js';
import { driver, everyoneStopsEverywhere } from './testing/harness.js';
import { readCard } from './testing/play.js';
import { creature, scenario, type CardSpec, type ScenarioOptions } from './testing/scenario.js';
import { viewFor } from './view.js';

const filler = (n: number): CardSpec[] => Array.from({ length: n }, () => creature('Plain Cow', '{1}', 1, 1));
const gong = (text: string): CardSpec => readCard('Gong', 'Artifact', '{1}', '{0}: ' + text);

function table(cards: CardSpec[], opts: ScenarioOptions = {}) {
  const sc = scenario({ libraries: Array.from({ length: opts.players ?? 2 }, () => filler(30)), battlefield: [cards], ...opts });
  everyoneStopsEverywhere(sc.state);
  const d = driver(sc);
  const lines: string[] = [];
  const settle = (): void => {
    for (let i = 0; i < 300; i++) {
      const s = sc.state;
      const p = s.pending?.prompts.find((_, j) => s.pending!.answers[j] === null);
      if (p) d.act(p.seat, { t: 'answer', prompt: p.id, answer: p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [p.body.from.find((id) => s.objects[id]!.card !== null && id === sc.all('Grave Imp')[0]?.id) ?? p.body.from[0]!] } : p.default });
      else if (s.zones.stack.length > 0 && s.turn.priority !== null) d.pass(s.turn.priority);
      else return;
    }
  };
  const use = (kind: string, name: string): void => {
    const ids = sc.all(name).map((o) => o.id);
    d.act(0, viewFor(sc.state, sc.lib, 0).myActions.find((h) => h.action.t === kind && ids.includes(h.obj!))!.action);
    settle();
  };
  const offer = () => viewFor(sc.state, sc.lib, 0).loop;
  const repeat = (times: number): string => {
    d.act(0, { t: 'loop', id: offer()!.id, times });
    const tell = (events: Parameters<typeof logLine>[2][]): void => void lines.push(...events.map((e) => logLine(sc.state, sc.lib, e, ['Ann', 'Bob', 'Cy', 'Di']) ?? '').filter((l) => l.startsWith('The loop')));
    for (let i = 1; i < (opts.players ?? 2); i++) {
      const p = sc.state.pending!.prompts.find((x) => x.seat === i)!;
      tell(d.act(i, { t: 'answer', prompt: p.id, answer: { k: 'yesNo', yes: true } }).events);
    }
    for (let r = goOn(sc.state, sc.lib); r; r = goOn(sc.state, sc.lib)) { sc.state = r.state; tell(r.events); }
    return lines.at(-1) ?? '';
  };
  return { sc, d, settle, use, offer, repeat, life: () => sc.state.players.map((p) => p.life) };
}

const imp = readCard('Grave Imp', 'Creature — Imp', '{B}', 'You may cast ~ from your graveyard.', '2/1');
const altar = readCard('Black Altar', 'Artifact', '{3}', 'Sacrifice a creature: Add {B}.');
const recast = (t: ReturnType<typeof table>): void => { t.use('activate', 'Black Altar'); t.use('cast', 'Grave Imp'); };

describe('a stack divided while its player is asked about combat', () => {
  const asked = (t: ReturnType<typeof table>, k: 'attackers' | 'blockers') => { const b = t.sc.state.pending?.prompts[0]?.body; return b?.k === k ? b : null; };
  const stacks = (t: ReturnType<typeof table>): string[] => t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]!.many !== undefined);
  const army = (text: string, players: number, life: number[]) => {
    const t = table([gong('Create a 1/1 green Frog creature token' + text + '.')], { players, life });
    for (let i = 0; i < 3; i++) t.use('activate', 'Gong');
    t.repeat(1_000_000);
    return t;
  };
  const divide = (t: ReturnType<typeof table>, n: number): void => void t.d.act(0, { t: 'fix', op: { op: 'separate', obj: stacks(t).at(-1)!, n } });

  it('each part can attack another player', () => {
    const t = army(' with haste', 4, [40, 1000, 2000, 2_000_000]);
    while (!asked(t, 'attackers')) t.d.pass(t.sc.state.turn.priority!);
    divide(t, 1000);
    divide(t, 2000);
    const sizes = (): number[] => stacks(t).map((id) => t.sc.state.objects[id]!.many!);
    expect(sizes()).toEqual([1000, 2000, 1_000_003 - 3000 - (t.sc.state.zones.battlefield.length - 4)]);
    const rest = sizes()[2]!;
    const p = t.sc.state.pending!.prompts[0]!;
    t.d.act(0, { t: 'answer', prompt: p.id, answer: { k: 'attackers', attacks: stacks(t).map((id, i) => ({ id, target: { player: i + 1 } })) } });
    for (let i = 0; i < 60 && t.sc.state.turn.step !== 'main2'; i++) {
      const q = t.sc.state.pending?.prompts[0];
      if (q) t.d.act(q.seat, { t: 'answer', prompt: q.id, answer: q.default }); else t.d.pass(t.sc.state.turn.priority!);
    }
    expect(t.life()).toEqual([40, 0, 0, 2_000_000 - rest]);
  });
});

describe('a stack that attacks, divided while blocks are asked for', () => {
  it('each part can be blocked', () => {
    const t = table([gong('Create a 1/1 green Frog creature token with haste.')], { life: [40, 4_000_000], battlefield: [[gong('Create a 1/1 green Frog creature token with haste.')], [creature('Guard', '{1}', 1, 1)]] });
    for (let i = 0; i < 3; i++) t.use('activate', 'Gong');
    t.repeat(1_000_000);
    const body = () => t.sc.state.pending?.prompts[0]?.body;
    for (let i = 0; i < 40 && body()?.k !== 'blockers'; i++) {
      const p = t.sc.state.pending?.prompts[0];
      if (p?.body.k === 'attackers') t.d.act(0, { t: 'answer', prompt: p.id, answer: { k: 'attackers', attacks: p.body.options.map((o) => ({ id: o.id, target: o.targets[0]! })) } });
      else t.d.pass(t.sc.state.turn.priority!);
    }
    const stacks = (): string[] => t.sc.state.zones.battlefield.filter((id) => t.sc.state.objects[id]!.many !== undefined);
    t.d.act(0, { t: 'fix', op: { op: 'separate', obj: stacks()[0]!, n: 1000 } });
    expect(stacks()).toHaveLength(2);
    const b = body();
    expect(b?.k === 'blockers' && stacks().every((id) => b.options[0]!.canBlock.includes(id))).toBe(true);
  });
});

describe('the offer after repeating', () => {
  it.each([[1000, 1000, 1000], [5, 700, 30], [1_000_000, 4, 2_000_000_000]])('says what one round does, each time (%i, %i, %i)', (...times) => {
    const t = table([altar, imp, readCard('Blood Book', 'Enchantment', '{1}', 'Whenever a creature dies, each opponent loses 1 life.')], { life: [40, 4_000_000_000] });
    for (let i = 0; i < 3; i++) recast(t);
    let left = 4_000_000_000 - 3;
    for (const n of times) {
      expect(t.offer()!.changes).toEqual(['Seat 2 loses 1 life']);
      expect(t.repeat(n)).toMatch(/^The loop was repeated [\d,]+ times\.$/);
      left -= n;
      expect(t.life()[1]).toBe(left);
    }
    expect(t.offer()!.changes).toEqual(['Seat 2 loses 1 life']);
  });
});

describe('a loop that mills several players', () => {
  const sizes = (t: ReturnType<typeof table>): number[] => t.sc.state.zones.library.map((l) => l.length);
  const mill = (text: string, libraries: number[], ...more: CardSpec[]) => {
    const t = table([gong(text), ...more], { players: 3, libraries: libraries.map(filler) });
    for (let i = 0; i < 3; i++) t.use('activate', 'Gong');
    return t;
  };

  it('goes on with the others when one library is empty', () => {
    const t = mill('Each opponent mills a card.', [30, 10, 40]);
    expect(t.offer()!.max).toBe(37);
    expect(t.repeat(37)).toBe('The loop was repeated 37 times.');
    expect(sizes(t)).toEqual([30, 0, 0]);
    expect(t.sc.state.zones.graveyard.map((g) => g.length)).toEqual([0, 10, 40]);
  });

  it('also when the last cards of a library are fewer than a round mills (CR 701.17b)', () => {
    const t = mill('Each opponent mills two cards.', [30, 11, 21]);
    expect(t.repeat(t.offer()!.max)).toBe('The loop was repeated 8 times.');
    expect(sizes(t)).toEqual([30, 0, 0]);
  });

  it('but stops where something else came out differently', () => {
    const t = mill('Each opponent mills a card.', [30, 10, 40], readCard('Mill Book', 'Enchantment', '{1}', 'Whenever a card is put into an opponent\'s graveyard from anywhere, you gain 1 life.'));
    expect(t.repeat(37)).toMatch(/^The loop stopped after 7 of 37 repeats/);
    t.settle();
    expect(sizes(t)).toEqual([30, 0, 29]);
    expect(t.life()[0]).toBe(40 + 10 + 11);
  });

  it('a loop that draws ends with the cards of who draws', () => {
    const t = mill('Draw a card. Each opponent mills a card.', [12, 30, 40]);
    expect(t.offer()!.max).toBe(9);
  });
});
