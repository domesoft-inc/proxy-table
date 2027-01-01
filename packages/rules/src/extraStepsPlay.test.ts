// Extra beginning phases, upkeep steps and end steps (CR 500.8, 500.9, 500.10): which steps are played, in what order, what
// triggers in them, and that the turn then goes on where it would have.
import { describe, expect, it } from 'vitest';
import type { PlayTable } from './testing/play.js';
import { aimAt, both, fight, playedWhole, readings, say, written } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';

const wood = (tag: string): ReturnType<typeof basic>[] => Array.from({ length: 12 }, (_x, i) => basic('Forest', tag + i));
const chime = written('Test Chime', 'Enchantment', '{W}', 'At the beginning of your upkeep, you gain 1 life.');
const sun = written('Test Sun', 'Creature \u{2014} Sphinx', '{6}', 'At the beginning of each of your postcombat main phases, there is an additional beginning phase after this phase.', { pt: '6/6' });
const seconds = written('Test Seconds', 'Creature \u{2014} Ogre', '{3}', 'Whenever ~ deals combat damage to a player, you get that many additional upkeep steps after this phase.', { pt: '3/3' });
const seer = written('Test Seer', 'Creature \u{2014} Cat', '{3}', "At the beginning of your end step, you gain 1 life. Then if it's the first end step of the turn, there is an additional end step after this step.", { pt: '2/2' });

/** The steps of this turn from now on, in order. */
function steps(t: PlayTable, choose = say(true)): string[] {
  const turn = t.sc.state.turn.number;
  const seen: string[] = [];
  const from = t.sc.state.events.length;
  for (let i = 0; i < 60 && t.sc.state.turn.number === turn; i++) { t.settle(choose); if (t.sc.state.turn.priority === null) break; t.d.pass(t.sc.state.turn.priority); }
  for (const ev of t.sc.state.events.slice(from)) if (ev.e.k === 'step' && ev.e.turn === turn) seen.push(ev.e.step);
  return seen;
}

describe('read and said', () => {
  it.each([
    [sun, /there is an additional beginning phase/], [seconds, /you get that many additional upkeep steps after this phase/], [seer, /If it's the first end step of the turn, there is an additional end step after this step/],
  ])('%#', (card, want) => { expect(readings(card)).toEqual(['understood']); expect(explainAbility(card.extra[0]!)).toMatch(want); });
  it.each(['At the beginning of your upkeep, there is an additional draw step after this step.', 'At the beginning of your upkeep, each opponent gets an additional upkeep step after this phase.'])('not read: %s', (text) =>
    expect(readings(written('Test Host', 'Enchantment', '{0}', text))).not.toEqual(['understood']));
});

describe('played', () => {
  it('a whole beginning phase after the second main phase: untap, upkeep, draw, then the end step', () => {
    const t = playedWhole({ battlefield: [[sun, chime, basic('Forest', 'F')], []], libraries: [wood('A'), wood('B')], turn: { active: 0, step: 'endCombat', priority: 0 } });
    t.sc.find('F').status.tapped = true;
    const [hand, life] = [t.hand(0).length, t.life(0)];
    expect(steps(t)).toEqual(['main2', 'untap', 'upkeep', 'draw', 'end', 'cleanup']);
    expect([t.hand(0).length - hand, t.life(0) - life, t.sc.find('F').status.tapped]).toEqual([1, 1, false]);
  });
  it('as many upkeep steps as damage dealt, nothing untaps and nothing is drawn, then the second main phase', () => {
    const t = playedWhole({ battlefield: [[seconds, chime], []], libraries: [wood('A'), wood('B')] });
    const [hand, life] = [t.hand(0).length, t.life(0)];
    const from = t.sc.state.events.length;
    fight(t, [['Test Seconds', 1]]);
    const seen = t.sc.state.events.slice(from).flatMap((ev) => (ev.e.k === 'step' ? [ev.e.step] : []));
    expect(seen.slice(seen.indexOf('endCombat'))).toEqual(['endCombat', 'upkeep', 'upkeep', 'upkeep', 'main2']);
    expect([t.hand(0).length - hand, t.life(0) - life, t.sc.find('Test Seconds').status.tapped]).toEqual([0, 3, true]);
  });
  it('one more end step, where it triggers again but adds no third', () => {
    const t = playedWhole({ battlefield: [[seer], []], libraries: [wood('A'), wood('B')], turn: { active: 0, step: 'main2', priority: 0 } });
    const life = t.life(0);
    expect(steps(t)).toEqual(['end', 'end', 'cleanup']);
    expect(t.life(0) - life).toBe(2);
    // The next turn of the same player counts afresh.
    steps(t);
    expect(steps(t).filter((s) => s === 'end')).toEqual(['end', 'end']);
  });
  it('a creature exiled and returned in the first is there for the second', () => {
    const fuller = written('Test Fuller', 'Creature \u{2014} Cat', '{3}', "At the beginning of your end step, exile target creature you control, then return it to the battlefield under its owner's control. Then if it's the first end step of the turn, there is an additional end step after this step.", { pt: '2/2' });
    const t = playedWhole({ battlefield: [[fuller, creature('Test Elk', '{G}', 2, 2)], []], libraries: [wood('A'), wood('B')], turn: { active: 0, step: 'main2', priority: 0 } });
    const before = t.sc.id('Test Elk');
    expect(steps(t, both(aimAt(['Test Elk']), say(true)))).toEqual(['end', 'end', 'cleanup']);
    expect([t.sc.find('Test Elk').zone, t.sc.id('Test Elk') === before]).toEqual(['battlefield', false]);
  });
  it('"if you pay" after energy', () => {
    const runner = written('Test Runner', 'Creature \u{2014} Human', '{3}', 'Whenever ~ attacks, you get {E}{E}, then you may pay four {E}. If you pay, untap all creatures you control, and after this phase, there is an additional combat phase.', { pt: '2/2' });
    const t = playedWhole({ battlefield: [[runner], []], libraries: [wood('A'), wood('B')] });
    t.sc.state.players[0]!.counters = { energy: 2 };
    const from = t.sc.state.events.length;
    fight(t, [['Test Runner', 1]], [], say(true));
    expect([t.sc.state.events.slice(from).filter((ev) => ev.e.k === 'step' && ev.e.step === 'beginCombat').length, t.sc.state.players[0]!.counters?.energy ?? 0]).toEqual([2, 2]);
  });
});
