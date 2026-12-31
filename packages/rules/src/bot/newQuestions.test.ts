// The computer player and questions that came later than its own code: how a card with bestow is cast, what
// is chosen in private from a hand or a library by everybody at once, two modes or none, and creatures
// kept under a total. Every seat is a computer player; an answer the engine refuses fails the test.
import { describe, expect, it } from 'vitest';
import { chars } from '../characteristics.js';
import { apply, waitingOn } from '../engine.js';
import type { Answer, Prompt } from '../prompts.js';
import type { ObjId } from '../state.js';
import { readCard } from '../testing/play.js';
import { basic, creature, scenario, type CardSpec } from '../testing/scenario.js';
import { viewFor } from '../view.js';
import { decide, newMemory } from './index.js';

const woods = (n: number, tag: string): CardSpec[] => Array.from({ length: n }, (_, i) => basic('Forest', 'Wood ' + tag + i));
interface Asked { seat: number; prompt: Prompt; answer: Answer }

/** Seat 0 casts the card (or, without one, plays on until a trigger asks for modes); all seats are computer players until nothing is left to resolve. */
function play(opts: { cast?: CardSpec; hands?: CardSpec[][]; battlefield?: CardSpec[][]; libraries?: CardSpec[][]; pool?: string }) {
  const hands = [0, 1].map((s) => [...(s === 0 && opts.cast ? [opts.cast] : []), ...(opts.hands?.[s] ?? [])]);
  const libraries = [0, 1].map((s) => opts.libraries?.[s] ?? woods(4, 'L' + s));
  const sc = scenario({ players: 2, hands, libraries, battlefield: [0, 1].map((s) => opts.battlefield?.[s] ?? []), pools: [opts.pool ?? 'WWWWWW', ''] });
  const all = [...hands, ...libraries, ...(opts.battlefield ?? [])].flat();
  const own = (name: string) => { const c = all.find((x) => x.card.name === name)?.card; return c ? { manaCost: c.manaCost ?? '', typeLine: c.typeLine ?? '', text: c.text ?? '' } : undefined; };
  let state = sc.state;
  const asked: Asked[] = [];
  const act = (seat: number, action: Parameters<typeof apply>[3]): void => {
    const r = apply(state, sc.lib, seat, action, state.v);
    if (!r.ok) throw new Error('seat ' + seat + ' ' + JSON.stringify(action) + ' refused: ' + r.reason);
    state = r.state;
  };
  if (opts.cast) act(0, { t: 'cast', obj: sc.id(opts.cast.card.name), face: 'front' });
  const memories = [0, 1].map(() => Object.assign(newMemory(), { stopsSet: true, turn: state.turn.number }));
  const busy = (): boolean => state.zones.stack.length > 0 || state.pending !== null || state.casting !== null || (!opts.cast && !asked.some((a) => a.prompt.body.k === 'modes'));
  let n = 0;
  for (; n < 60 && state.stage === 'playing' && busy(); n++) {
    const seat = waitingOn(state)[0]!.seat;
    const view = viewFor(state, sc.lib, seat);
    if (!view.myPrompt) { act(seat, { t: 'pass' }); continue; }
    const move = decide(view, memories[seat]!, { level: 'steady', own, dice: () => 0.99 });
    if (move?.t !== 'answer') throw new Error('no answer to ' + view.myPrompt.title + ': ' + JSON.stringify(move));
    asked.push({ seat, prompt: view.myPrompt, answer: move.answer });
    act(seat, move);
  }
  expect(n).toBeLessThan(60);
  const name = (id: ObjId): string => chars(state, sc.lib, id).name;
  const inZone = (zone: string, seat: number): string[] => Object.values(state.objects).filter((o) => o.zone === zone && (zone === 'battlefield' ? o.controller : o.owner) === seat).map((o) => name(o.id)).sort();
  return { state, asked, inZone, kinds: asked.map((a) => a.seat + ' ' + a.prompt.body.k) };
}

const bear = creature('Test Bear', '{1}{G}', 2, 2);
const ox = creature('Test Ox', '{3}{G}', 4, 4);

describe('a card with bestow', () => {
  const spirit = readCard('Test Spirit', 'Enchantment Creature — Spirit', '{1}{W}', 'Bestow {3}{W}\nFlying\nEnchanted creature gets +2/+3 and has flying.', '2/3');
  it('is finished either way it is cast, and never put on another player\'s creature', () => {
    for (const battlefield of [[[bear], []], [[], [ox]], [[bear], [ox]]]) for (const pool of ['WW', 'WWWW']) {
      const r = play({ cast: spirit, battlefield, pool });
      expect(r.inZone('battlefield', 0)).toContain('Test Spirit');
      const on = Object.values(r.state.objects).find((o) => o.zone === 'battlefield' && o.attachedTo !== null)?.attachedTo;
      if (on) expect(r.state.objects[(on as { obj: ObjId }).obj]?.controller).toBe(0);
    }
  });
});

describe('a card with mutate', () => {
  const drake = readCard('Test Drake', 'Creature — Drake', '{4}{G}', 'Mutate {G}\nFlying', '2/5');
  it('is cast for its mutate cost onto its own creature when that is all it can pay, the bigger of the two on top', () => {
    for (const [mine, top] of [[bear, 'Test Drake'], [creature('Test Giant', '{G}', 9, 9), 'Test Giant']] as const) {
      const r = play({ cast: drake, battlefield: [[mine], [ox]], pool: 'G' });
      expect([r.inZone('battlefield', 0), r.inZone('battlefield', 1)]).toStrictEqual([[top], ['Test Ox']]);
    }
  });
  it('is a creature of its own when it can pay for that', () => {
    expect(play({ cast: drake, battlefield: [[bear], []], pool: 'GGGGG' }).inZone('battlefield', 0)).toStrictEqual(['Test Bear', 'Test Drake']);
  });
});

describe('questions that say what follows the choice', () => {
  it('keeps as many of its creatures as it may, the best ones, when the rest are sacrificed', () => {
    const cull = readCard('Test Cull', 'Sorcery', '{1}', 'Target opponent chooses up to two creatures they control, then sacrifices the rest.');
    const r = play({ cast: cull, battlefield: [[], [creature('Test Elf', '{G}', 1, 1), bear, ox]] });
    expect(r.inZone('battlefield', 1)).toStrictEqual(['Test Bear', 'Test Ox']);
  });
  it('votes against another player\'s permanent, and not for its own best one', () => {
    const verdict = readCard('Test Verdict', 'Sorcery', '{1}', 'Will of the council — Starting with you, each player votes for a creature. Exile each creature with the most votes or tied for most votes.');
    const r = play({ cast: verdict, battlefield: [[ox], [bear]] });
    expect(r.asked.flatMap((a) => (a.answer.k === 'chooseObjects' ? [a.answer.objs.length] : []))).toStrictEqual([1, 1]);
    expect([r.inZone('exile', 0), r.inZone('exile', 1)]).toStrictEqual([['Test Ox'], ['Test Bear']]);
  });
});

describe('choices everybody makes at once', () => {
  it('puts its best creature from its hand onto the battlefield', () => {
    const wake = readCard('Test Wake', 'Sorcery', '{1}', 'Each player may put a creature card from their hand onto the battlefield.');
    const r = play({ cast: wake, hands: [[bear, ox], [creature('Test Elf', '{G}', 1, 1)]] });
    expect([r.inZone('battlefield', 0), r.inZone('battlefield', 1)]).toStrictEqual([['Test Ox'], ['Test Elf']]);
  });
  it('gives back its worst card when it must', () => {
    const ebb = readCard('Test Ebb', 'Sorcery', '{1}', 'Each player puts a card from their hand on the bottom of their library.');
    const r = play({ cast: ebb, hands: [[creature('Test Elf', '{G}', 1, 1), ox], [bear, ox]] });
    expect([r.inZone('hand', 0).length, r.inZone('hand', 1).length]).toStrictEqual([1, 1]);
  });
  it('finds a card when all search together', () => {
    const quest = readCard('Test Quest', 'Sorcery', '{1}', 'Each player searches their library for a creature card, puts it onto the battlefield, then shuffles.');
    const r = play({ cast: quest, libraries: [[bear, ox, ...woods(2, 'A')], woods(3, 'B')] });
    expect([r.inZone('battlefield', 0), r.inZone('battlefield', 1)]).toStrictEqual([['Test Ox'], []]);
  });
});

describe('two modes or none', () => {
  it('takes both or neither, never one', () => {
    const bard = (a: string, b: string, c: string): CardSpec => readCard('Test Bard', 'Creature — Bard', '{1}', 'At the beginning of combat on your turn, you may choose two —\n• ' + a + '\n• ' + b + '\n• ' + c, '1/1');
    const some = play({ battlefield: [[bard('You gain 5 life.', 'Draw a card.', 'You lose 5 life.')], []] });
    expect(some.asked.find((a) => a.prompt.body.k === 'modes')?.answer).toStrictEqual({ k: 'modes', modes: [0, 1] });
    for (const bad of [bard('You lose 9 life.', 'You gain 1 life.', 'You lose 7 life.'), bard('You lose 5 life.', 'You lose 6 life.', 'You lose 7 life.')]) {
      const r = play({ battlefield: [[bad], []] });
      const answer = r.asked.find((a) => a.prompt.body.k === 'modes')?.answer;
      expect(answer?.k === 'modes' && answer.modes).toStrictEqual([]);
    }
  });
});

describe('creatures kept under a total', () => {
  it('keeps as much as fits', () => {
    const cull = readCard('Test Cull', 'Sorcery', '{1}', 'Each player chooses any number of creatures they control with total power 4 or less, then sacrifices all other creatures they control.');
    const r = play({ cast: cull, battlefield: [[ox, bear], [bear, creature('Test Elf', '{G}', 1, 1)]] });
    expect([r.inZone('battlefield', 0), r.inZone('battlefield', 1)]).toStrictEqual([['Test Ox'], ['Test Bear', 'Test Elf']]);
  });
});
