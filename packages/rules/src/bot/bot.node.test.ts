// The computer player: whole games between copies of it end by the rules, the same dice give the same
// game, refusals never trap it, it takes a win and avoids an obvious blunder, and its remarks hold
// nothing the table cannot see. Invented cards only.
import { describe, expect, it } from 'vitest';
import type { SeatView } from '../contracts.js';
import { apply, defaultAnswer, waitingOn } from '../engine.js';
import { dataSpan } from '../ir.js';
import { basic, commander, creature, expectInvariants, scenario, sorcery, type CardSpec, type Scenario } from '../testing/scenario.js';
import type { Table } from '../testing/harness.js';
import { newTable } from '../testing/table.js';
import { written } from '../testing/play.js';
import { viewFor } from '../view.js';
import { BOT_LEVELS, decide, LINES, newMemory, newTalk, notDoneRemark, refused, remark, type BotLevel } from './index.js';

/** The slow games, a table of four among them, are for the long run (RULES_PROPERTY_RUNS=30, as each night). */
const LONG = Number(process.env.RULES_PROPERTY_RUNS ?? '') > 0;

/** A small seeded [0, 1) source. */
function dice(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a * 1664525 + 1013904223) >>> 0;
    return a / 2 ** 32;
  };
}

const deck = (tag: string): CardSpec[] => [
  commander(tag + ' Elder', '{1}{G}', 3, 3),
  ...Array.from({ length: 17 }, (_, i) => basic('Forest', tag + ' Wood ' + i)),
  ...Array.from({ length: 22 }, (_, i) => creature(tag + ' Beast ' + i, ['{G}', '{1}{G}', '{2}{G}', '{3}{G}'][i % 4]!, 1 + (i % 4), 1 + (i % 4), i % 5 === 0 ? { keywords: ['trample'] } : {})),
];

/** Plays every seat with decide() until the game ends; the moves made, as text. */
function play(sc: Table, levels: BotLevel[], seed: number): { moves: string[]; refusals: number; winners: number[]; before: SeatView | null; made: { warriors: number; hidden: number; free: number } } {
  const made = { warriors: 0, hidden: 0, free: 0 };
  let state = sc.state;
  const memory = levels.map(newMemory);
  const roll = dice(seed);
  const moves: string[] = [];
  let refusals = 0;
  let before: SeatView | null = null;
  while (state.stage !== 'over') {
    if (moves.length > 4000) throw new Error('no end in 4000 moves');
    const seat = waitingOn(state)[0]!.seat;
    const view = viewFor(state, sc.lib, seat);
    const own = (name: string) => (name.includes('Wood') ? { manaCost: '', typeLine: 'Basic Land \u2014 Forest', text: '' } : { manaCost: '{2}{G}', typeLine: 'Creature \u2014 Beast', text: '' });
    const action = decide(view, memory[seat]!, { level: levels[seat]!, own, dice: roll }) ?? defaultAnswer(state, sc.lib, seat)!;
    const r = apply(state, sc.lib, seat, action, state.v);
    moves.push(seat + ' ' + JSON.stringify(action));
    if (!r.ok) {
      refusals += 1;
      refused(memory[seat]!);
      continue;
    }
    before = view;
    state = r.state;
    made.warriors = Math.max(made.warriors, state.zones.battlefield.filter((id) => state.objects[id]?.kind === 'token').length);
    made.hidden = Math.max(made.hidden, state.zones.exile.filter((id) => state.objects[id]?.status.faceDown).length);
    if (action.t === 'activate' && view.battlefield.find((o) => o.id === action.obj)?.def?.name.includes('Cave')) made.free += 1;
  }
  expectInvariants(state, sc.lib);
  return { moves, refusals, winners: state.result!.winners, before, made };
}

const table = (n: number, seed: number): Table => newTable(['Ash', 'Birch', 'Cedar', 'Dogwood'].slice(0, n).map(deck), seed);

describe('whole games', () => {
  const game = (n: number, seed: number) => play(table(n, seed), Array.from({ length: n }, (_, i) => BOT_LEVELS[i % 2]!), seed);
  /** The first game's moves, kept for the test that plays it again. */
  let first: string[] | undefined;

  it.each(LONG ? [[2, 1], [2, 2], [3, 3], [4, 4]] : [[2, 1], [3, 3]])('%i copies of it finish a game (seed %i) without a fix or a trap', (n, seed) => {
    const { moves, refusals, winners } = game(n, seed);
    if (n === 2 && seed === 1) first = moves;
    expect(winners).toHaveLength(1);
    expect(refusals).toBeLessThan(5);
    expect(moves.filter((m) => m.includes('"t":"fix"') || m.includes('"t":"concede"'))).toEqual([]);
  });

  it('is the same game with the same dice', () => {
    // Against the first game above when it ran, so that only one more game is played here.
    expect(game(2, 1).moves).toEqual(first ?? game(2, 1).moves);
  });
});

describe('mobilize and hideaway (CR 702.181, 702.75)', () => {
  const orc = (name: string) => written(name, 'Creature \u2014 Orc', '{1}{G}', 'Mobilize 2', { pt: '1/3' });
  const cave = (name: string) => written(name, 'Land', '', name + ' enters tapped.\nHideaway 4\n{T}: Add {G}.\n{G}, {T}: You may play the exiled card without paying its mana cost if you attacked with three or more creatures this turn.');
  const kit = (tag: string): CardSpec[] => [
    ...deck(tag).slice(0, 28), ...Array.from({ length: 6 }, (_, i) => orc(tag + ' Orc ' + i)), ...Array.from({ length: 6 }, (_, i) => cave(tag + ' Cave ' + i)),
  ];

  it.each(LONG ? [2, 3] : [2])('whole games with both are played to the end, and both are used (seed %i)', (seed) => {
    const { moves, refusals, winners, made } = play(newTable([kit('Ash'), kit('Birch')], seed), ['steady', 'steady'], seed);
    expect(winners).toHaveLength(1);
    expect(refusals).toBeLessThan(5);
    expect(moves.filter((m) => m.includes('"t":"fix"'))).toEqual([]);
    expect([made.warriors > 0, made.hidden > 0, made.free > 0], JSON.stringify(made)).toStrictEqual([true, true, true]);
  });
});

describe('a decision', () => {
  const ask = (sc: Scenario, seat: number, level: BotLevel = 'steady') => decide(viewFor(sc.state, sc.lib, seat), Object.assign(newMemory(), { stopsSet: true }), { level, own: () => undefined, dice: () => 0.99 });

  it('hides away the card that costs the most, not a land (CR 702.75)', () => {
    const costly = sorcery('Vast Rite', '{6}{G}');
    const sc = scenario({ players: 2, hands: [[basic('Forest'), sorcery('Small Rite', '{G}'), costly], []] });
    const view = viewFor(sc.state, sc.lib, 0);
    const text = 'Choose a card to exile face down. The rest go on the bottom of your library in a random order.';
    const from = view.hand.map((o) => o.id);
    const myPrompt = { id: 'p1', seat: 0, for: null, title: 'choosing a card to hide away', body: { k: 'chooseObjects', from, min: 1, max: 1, text }, default: { k: 'chooseObjects', objs: from.slice(0, 1) } } as unknown as NonNullable<SeatView['myPrompt']>;
    const own = (name: string) => ({ manaCost: name === 'Vast Rite' ? '{6}{G}' : name === 'Small Rite' ? '{G}' : '' }) as never;
    const move = decide({ ...view, myPrompt, waiting: [{ seat: 0, what: 'choosing' }] } as SeatView, Object.assign(newMemory(), { stopsSet: true }), { level: 'steady', own, dice: () => 0.99 });
    expect(move).toMatchObject({ t: 'answer', answer: { k: 'chooseObjects', objs: [view.hand.find((o) => o.def!.name === 'Vast Rite')!.id] } });
  });

  it('leaves the view as it was and does not act out of turn', () => {
    const sc = scenario({ players: 2, battlefield: [[creature('Oak Bear', '{1}{G}', 2, 2)], []] });
    const view = viewFor(sc.state, sc.lib, 0);
    const copy = JSON.parse(JSON.stringify(view)) as typeof view;
    decide(view, newMemory(), { level: 'steady', own: () => undefined, dice: () => 0 });
    expect(view).toEqual(copy);
    expect(ask(sc, 1)).toBeNull();
    expect(decide(viewFor(sc.state, sc.lib, null), newMemory(), { level: 'steady', own: () => undefined, dice: () => 0 })).toBeNull();
  });

  /** Seat 0's attack from this board, as the names it attacks with. */
  function attack(mine: CardSpec[], theirs: CardSpec[], life: number[]): string[] {
    const sc = scenario({ players: 2, battlefield: [mine, theirs], life, libraries: [[basic('Forest')], [basic('Forest', 'Far Wood')]] });
    let state = sc.state;
    for (let i = 0; i < 60; i++) {
      const seat = waitingOn(state)[0]!.seat;
      const view = viewFor(state, sc.lib, seat);
      const action = decide(view, Object.assign(newMemory(), { stopsSet: true }), { level: 'steady', own: () => undefined, dice: () => 0.99 })!;
      if (action.t === 'answer' && action.answer.k === 'attackers') return action.answer.attacks.map((a) => view.battlefield.find((o) => o.id === a.id)!.def!.name);
      const r = apply(state, sc.lib, seat, action, state.v);
      if (!r.ok) throw new Error(r.reason);
      state = r.state;
      if (state.turn.active !== 0) return [];
    }
    return [];
  }

  /** Seat 0 casts the card; the computer player answers what seat 0 is asked, everyone else takes defaults. Returns its answers and the end state. */
  function castAndAnswer(card: CardSpec, trustPartial = false, moves = 0) {
    const sc = scenario({ players: 2, hands: [[card], []], pools: ['G', ''], libraries: [Array.from({ length: 9 }, (_, i) => basic('Forest', 'Wood ' + i)), [basic('Forest', 'Far Wood')]], settings: { trustPartial } });
    let state = sc.state;
    const answers: unknown[] = [];
    const step = (seat: number, action: Parameters<typeof apply>[3]): void => {
      const r = apply(state, sc.lib, seat, action, state.v);
      if (!r.ok) throw new Error(r.reason);
      state = r.state;
    };
    step(0, { t: 'cast', obj: sc.id(card.card.name), face: 'front' });
    for (let i = 0; i < 40 && (state.zones.stack.length > 0 || state.pending); i++) {
      const seat = waitingOn(state)[0]!.seat;
      const view = viewFor(state, sc.lib, seat);
      const mine = seat === 0 && view.myPrompt ? decide(view, Object.assign(newMemory(), { stopsSet: true, turn: view.turn.number, moves }), { level: 'steady', own: () => undefined, dice: () => 0.99 }) : null;
      if (mine?.t === 'answer') answers.push(mine.answer);
      step(seat, mine ?? defaultAnswer(state, sc.lib, seat)!);
    }
    return { answers, state, hand: state.zones.hand[0]!.length };
  }
  const draws = (conf: 'understood' | 'partial'): CardSpec => sorcery('Odd Rite', '{G}', { text: 'Draw seven cards.', abilities: [{ kind: 'spell', conf, span: dataSpan('Draw seven cards.'), effect: { steps: [{ op: 'draw', who: 'you', n: 7 }] } }] });

  it('declines a reading the engine doubts, and does not pretend to have carried the card out by hand', () => {
    const sure = castAndAnswer(draws('understood'));
    expect(sure.hand).toBe(7);
    const doubt = castAndAnswer(draws('partial'));
    expect(doubt.answers.filter((a) => (a as { k: string }).k !== 'pay')).toStrictEqual([{ k: 'confirmReading', apply: false }, { k: 'resolveByHand', done: true }]);
    expect(doubt.hand).toBe(0);
    // The engine says that nothing happened (the table's cue to use a fix).
    expect(doubt.state.events.some((e) => e.e.k === 'noEffect')).toBe(true);
    // Where the room trusts such readings nobody is asked, and it is carried out.
    expect(castAndAnswer(draws('partial'), true).hand).toBe(7);
  });

  it('declines a doubted reading also when it has made too many moves this turn and takes defaults', () => {
    const tired = castAndAnswer(draws('partial'), false, 500);
    expect(tired.answers.filter((a) => (a as { k: string }).k !== 'pay')).toStrictEqual([{ k: 'confirmReading', apply: false }, { k: 'resolveByHand', done: true }]);
    expect(tired.hand).toBe(0);
  });

  it('answers "done" to a card that is by hand as a whole, and to a part of one, without doing it', () => {
    const whole = castAndAnswer(sorcery('Odd Rite', '{G}', { text: 'Each player dances.' }));
    expect(whole.answers.filter((a) => (a as { k: string }).k !== 'pay')).toStrictEqual([{ k: 'resolveByHand', done: true }]);
    const part = castAndAnswer(sorcery('Odd Rite', '{G}', { text: 'Draw two cards. Each other player dances.', abilities: [{ kind: 'spell', conf: 'partial', span: dataSpan('Draw two cards. Each other player dances.'), effect: { steps: [{ op: 'draw', who: 'you', n: 2 }, { op: 'manual', text: 'Each other player dances.' }] } }] }));
    expect(part.answers.filter((a) => (a as { k: string }).k !== 'pay')).toStrictEqual([{ k: 'resolveByHand', done: true }]);
    expect(part.hand).toBe(2);
  });

  it('attacks for the win', () => {
    expect(attack([creature('Oak Bear', '{1}{G}', 2, 2), creature('Elm Bear', '{1}{G}', 2, 2)], [], [20, 4]).sort()).toEqual(['Elm Bear', 'Oak Bear']);
  });

  it('does not throw a small creature at a big one', () => {
    expect(attack([creature('Oak Cub', '{G}', 1, 1)], [creature('Stone Giant', '{4}{G}', 6, 6)], [20, 20])).toEqual([]);
  });
});

describe('its remarks', () => {
  const o = { names: ['Ann', 'the bot'], dice: () => 0 };

  it('greets once, by the name on the seat, and has a last word', () => {
    const talk = newTalk();
    const sc = table(2, 2);
    const view = viewFor(sc.state, sc.lib, 1);
    expect(remark(null, view, talk, o)).toContain('Ann');
    expect(remark(view, view, talk, o)).toBeNull();
    const over: SeatView = { ...view, stage: 'over', result: { winners: [0], draw: false } };
    expect(remark(view, over, talk, o)).toContain('Ann');
    expect(remark(over, over, talk, o)).toBeNull();
  });

  it('names a card with $& in a player\'s name without trouble', () => {
    const sc = table(2, 2);
    expect(remark(null, viewFor(sc.state, sc.lib, 1), newTalk(), { names: ['$&', 'x'], dice: () => 0 })).toContain('$&');
  });

  it('says what it did not carry out, every time: the card by name and its words', () => {
    const line = notDoneRemark('Oak Bear', 'Each other player   draws\nseven cards.');
    expect(line).toContain('Oak Bear');
    expect(line).toContain('"Each other player draws seven cards."');
    expect(notDoneRemark('Oak Bear', 'Each other player draws seven cards.')).toBe(line);
    expect(notDoneRemark(null, 'Dance.')).toContain('an effect');
    // "$&" in a name or a text is only that, and a long text still fits a chat message (500).
    expect(notDoneRemark('$&', "$' $1")).toContain('$&: "$\' $1"');
    // A name that is itself a slot of the line stays a name, and the line still fits a chat message.
    const slot = notDoneRemark('{text}', 'x'.repeat(300));
    expect(slot).toContain('{text}');
    expect(slot.length).toBeLessThanOrEqual(500);
    expect(notDoneRemark('{card}', 'Dance.')).toContain('{card}');
    expect(notDoneRemark('Oak Bear', 'word '.repeat(200)).length).toBeLessThan(500);
    // A long card name comes out of what is quoted, not on top of it.
    const long = notDoneRemark('Long Name '.repeat(10), 'word '.repeat(200));
    expect(long.length).toBeLessThanOrEqual(500);
    expect(long).toContain('Long Name '.repeat(10));
    expect(notDoneRemark('N'.repeat(600), 'word '.repeat(200)).length).toBeLessThanOrEqual(500);
  });

  it('never depends on its own hand', () => {
    const sc = table(2, 3);
    const view = viewFor(sc.state, sc.lib, 1);
    const later = { ...view, stage: 'playing' as const };
    const bare = { ...later, hand: [], myPrompt: null, myActions: [] };
    const talk = () => Object.assign(newTalk(), { said: ['hello'] });
    expect(remark(later, later, talk(), o)).toEqual(remark(bare, bare, talk(), o));
    for (const line of Object.values(LINES).flat()) expect(line.length).toBeLessThan(160);
  });
});
