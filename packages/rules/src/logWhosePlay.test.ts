// The log says whose card it means when several seats have a card of the same name in sight (the
// same deck on two seats, a common token): "Ann's Test Bear blocks Bea's Test Bear." When only one
// seat has such a card the lines stay as short as they were, and a card nobody may see never
// changes how a line is worded.
import { describe, expect, it } from 'vitest';
import { defaultAnswer, waitingOn } from './engine.js';
import type { GameEvent } from './events.js';
import { describe as line } from './log.js';
import type { Answer, Prompt } from './prompts.js';
import type { ObjId } from './state.js';
import { playTable, written, type PlayTable } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';

const names = ['Ann', 'Bea'];
const bear = (text = ''): CardSpec => written('Test Bear', 'Creature — Bear', '{1}{G}', text, { pt: '2/2' });
const cub = (): CardSpec => written('Test Cub', 'Creature — Bear', '{G}', '', { pt: '1/1' });
const said = (t: PlayTable, events: readonly GameEvent[]): string[] => events.map((e) => line(t.sc.state, t.sc.lib, e, names)).filter((l): l is string => l !== null);
const of = (t: PlayTable, name: string, seat: number): ObjId => t.sc.find(name, { controller: seat }).id;

/** Seat 0's turn through combat: these attack seat 1, these block; everything else by default. */
function combat(t: PlayTable, attackers: ObjId[], blocks: [ObjId, ObjId][], choose: (p: Prompt) => Answer | undefined = () => undefined): string[] {
  // Each action's events are put into words with the game as it is after that action, as the server does.
  const events = { push: (...evs: GameEvent[]): void => { lines.push(...said(t, evs)); } };
  const lines: string[] = [];
  for (let i = 0; i < 300; i++) {
    const state = t.sc.state;
    if ((state.turn.step === 'main2' && state.zones.stack.length === 0 && !state.pending) || state.turn.active !== 0 || state.stage !== 'playing') return lines;
    const waiting = waitingOn(state)[0];
    if (!waiting) return lines;
    const fallback = defaultAnswer(state, t.sc.lib, waiting.seat);
    if (!fallback) throw new Error('no default');
    if (fallback.t !== 'answer') { events.push(...t.d.act(waiting.seat, fallback).events); continue; }
    const prompt = state.pending?.prompts.find((p) => p.id === fallback.prompt) as Prompt;
    const answer: Answer = prompt.body.k === 'attackers' ? { k: 'attackers', attacks: attackers.map((id) => ({ id, target: { player: 1 } })) }
      : prompt.body.k === 'blockers' ? { k: 'blockers', blocks: blocks.map(([id, attacker]) => ({ id, attackers: [attacker] })) }
      : choose(prompt) ?? fallback.answer;
    events.push(...t.d.act(waiting.seat, { t: 'answer', prompt: prompt.id, answer }).events);
  }
  throw new Error('the combat did not end');
}

describe('the same card on two seats', () => {
  it('attacks, blocks, damage and deaths say whose', () => {
    const t = playTable({ battlefield: [[bear()], [bear()]] });
    const lines = (combat(t, [of(t, 'Test Bear', 0)], [[of(t, 'Test Bear', 1), of(t, 'Test Bear', 0)]]));
    expect(lines).toContain("Ann's Test Bear attacks Bea.");
    expect(lines).toContain("Bea's Test Bear blocks Ann's Test Bear.");
    expect(lines).toContain("Ann's Test Bear deals 2 combat damage to Bea's Test Bear.");
    expect(lines).toContain("Bea's Test Bear deals 2 combat damage to Ann's Test Bear.");
    expect(lines).toContain("Ann's Test Bear is destroyed (from the battlefield to Ann's graveyard).");
    expect(lines).toContain("Bea's Test Bear is destroyed (from the battlefield to Bea's graveyard).");
    expect(lines.filter((l) => /(^|[^s] )Test Bear (attacks|blocks|deals)/.test(l))).toStrictEqual([]);
  });

  it('a trigger, its resolution and what it did say whose', () => {
    const t = playTable({ battlefield: [[bear('Whenever ~ attacks, you gain 1 life.')], [bear('Whenever ~ attacks, you gain 1 life.')]] });
    const lines = (combat(t, [of(t, 'Test Bear', 0)], []));
    expect(lines).toContain("Ann's Test Bear triggers: “Whenever Test Bear attacks, you gain 1 life.”");
    expect(lines).toContain("Ann gains 1 life from Ann's Test Bear (now 41).");
    // Once it has left the stack the table is told whose ability it was.
    expect(lines).toContain("Ann's Test Bear ability resolves: “Whenever Test Bear attacks, you gain 1 life.”");
  });

  it('a spell and its target: the other seat\'s card is said by its controller', () => {
    const murder = () => written('Test Murder', 'Instant', '{B}', 'Destroy target creature.');
    const t = playTable({ hands: [[murder()], []], battlefield: [[bear()], [bear()]] });
    const theirs = of(t, 'Test Bear', 1);
    const lines = said(t, t.cast(0, 'Test Murder', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: theirs }]] } : undefined)));
    expect(lines).toContain("Ann casts Test Murder from their hand, targeting Bea's Test Bear: “Destroy target creature.”");
    expect(lines).toContain("Test Murder destroys Bea's Test Bear (from the battlefield to Bea's graveyard).");
    expect(lines).toContain("Test Murder resolves, targeting Bea's Test Bear: “Destroy target creature.”");
  });

  it('tokens of the same name are told apart, and a player\'s own action names the player only', () => {
    const sprout = (name = 'Test Sprout') => written(name, 'Sorcery', '{G}', 'Create a 1/1 green Saproling creature token.');
    const snare = () => written('Test Snare', 'Instant', '{U}', 'Tap target creature.');
    const t = playTable({ hands: [[sprout(), snare()], [sprout('Test Bloom')]] });
    t.cast(0, 'Test Sprout');
    t.sc.state.turn.priority = 1;
    t.sc.state.turn.active = 1;
    const made = said(t, t.cast(1, 'Test Bloom'));
    expect(made).toContain('Bea creates Saproling (Test Bloom).');
    t.sc.state.turn.priority = 0;
    t.sc.state.turn.active = 0;
    const theirs = of(t, 'Saproling', 1);
    const lines = said(t, t.cast(0, 'Test Snare', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: theirs }]] } : undefined)));
    expect(lines).toContain("Test Snare taps Bea's Saproling.");
  });
});

describe('one seat only', () => {
  it('the lines are as short as they were', () => {
    const t = playTable({ battlefield: [[bear()], [cub()]] });
    const lines = (combat(t, [of(t, 'Test Bear', 0)], [[of(t, 'Test Cub', 1), of(t, 'Test Bear', 0)]]));
    expect(lines).toContain('Test Bear attacks Bea.');
    expect(lines).toContain('Test Cub blocks Test Bear.');
    expect(lines.filter((l) => /'s Test (Bear|Cub)/.test(l))).toStrictEqual([]);
  });

  it('the same card hidden in another seat\'s hand or library does not change a line', () => {
    const open = playTable({ battlefield: [[bear()], [cub()]] });
    const hidden = playTable({ battlefield: [[bear()], [cub()]], hands: [[], [bear()]], libraries: [[], [bear(), bear()]] });
    const play = (t: PlayTable) => (combat(t, [of(t, 'Test Bear', 0)], [[of(t, 'Test Cub', 1), of(t, 'Test Bear', 0)]]));
    expect(play(hidden).filter((l) => !/draws/.test(l))).toStrictEqual(play(open).filter((l) => !/draws/.test(l)));
  });
});
