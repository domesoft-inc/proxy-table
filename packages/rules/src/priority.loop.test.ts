// The loop guard of priority.advance (CR 104.4b, 733.4; docs 2.1).
//
// Its subject needs isolation: Stage 1 carries out no effects, so no invented card can make a
// loop, and the guard would go untested. Two functions of the real neighbours are wrapped so a
// test can make them misbehave (triggers.putPendingTriggers, sba.performSBAs); with the hooks
// unset they are the real ones, and everything else is real.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SbaModule, TriggersModule } from './contracts.js';
import * as engine from './engine.js';
import { advance, HASH_AFTER_ROUNDS, LOOP_TEXT, MAX_ROUNDS } from './priority.js';
import type { GameState, Seat } from './state.js';
import { driver, everyoneStopsEverywhere } from './testing/harness.js';
import { eventsOf as kinds } from './testing/play.js';
import { creature, expectInvariants, scenario, type ScenarioOptions } from './testing/scenario.js';
import { createStackAbility } from './zones.js';

const hooks = vi.hoisted(() => ({
  putTriggers: null as TriggersModule['putPendingTriggers'] | null,
  sba: null as SbaModule['performSBAs'] | null,
}));

vi.mock('./triggers.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('./triggers.js')>();
  return { ...real, putPendingTriggers: ((state, lib) => (hooks.putTriggers ?? real.putPendingTriggers)(state, lib)) as TriggersModule['putPendingTriggers'] };
});
vi.mock('./sba.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('./sba.js')>();
  return { ...real, performSBAs: ((state, lib) => (hooks.sba ?? real.performSBAs)(state, lib)) as SbaModule['performSBAs'] };
});

beforeEach(() => {
  hooks.putTriggers = null;
  hooks.sba = null;
});

function table(opts: ScenarioOptions = {}, stopAll = true) {
  const sc = scenario(opts);
  if (stopAll) everyoneStopsEverywhere(sc.state);
  return { sc, d: driver(sc) };
}

const out = (state: GameState, seat: Seat): void => {
  Object.assign(state.players[seat] as object, { status: 'lost', lossReason: 'life' });
};

describe('the loop guard (CR 104.4b, 733.4; docs 2.1)', () => {
  const endless = (): void => {
    hooks.putTriggers = (s, lib) => {
      createStackAbility(s, lib, { kind: 'triggered', controller: s.turn.active, source: null, ability: null, abilityIndex: null, text: 'Again.', confidence: 'understood', bindings: {}, sourceLki: null });
      return true;
    };
  };

  it('stops an endless chain of triggers after ' + MAX_ROUNDS + ' rounds and asks the active player', () => {
    const t = table({ players: 3, turn: { active: 1 } });
    endless();
    const r = t.d.pass(1);
    expect(kinds(r.events, 'loop')).toHaveLength(1);
    const prompt = t.sc.state.pending?.prompts[0];
    expect(prompt).toMatchObject({ seat: 1, body: { k: 'resolveByHand', obj: null, text: LOOP_TEXT }, default: { k: 'resolveByHand', done: true } });
    expect(engine.waitingOn(t.sc.state)).toStrictEqual([{ seat: 1, what: 'sorting out a loop' }]);
    expect(t.sc.state.zones.stack.length).toBeGreaterThan(MAX_ROUNDS - 10);
    expect(t.sc.state.zones.stack.length).toBeLessThanOrEqual(MAX_ROUNDS);

    // Still looping after "Done": it stops again instead of hanging.
    const again = t.d.answerDefault(1);
    expect(kinds(again.events, 'loop')).toHaveLength(1);
    expect(t.sc.state.pending?.prompts[0]?.body.k).toBe('resolveByHand');

    // Once the loop is broken, Done lets the game carry on where it was.
    hooks.putTriggers = null;
    t.d.answerDefault(1);
    expect(t.sc.state.pending).toBeNull();
    expect(t.sc.state.turn).toMatchObject({ step: 'main1', priority: 2, passes: [1] });
  });

  it('stops a loop that changes nothing as soon as a state repeats', () => {
    const t = table();
    let calls = 0;
    hooks.sba = () => {
      calls += 1;
      return true;
    };
    const r = t.d.pass(0);
    expect(kinds(r.events, 'loop')).toHaveLength(1);
    expect(calls).toBeLessThan(HASH_AFTER_ROUNDS + 5);
    expect(t.sc.state.pending?.prompts[0]).toMatchObject({ seat: 0, body: { k: 'resolveByHand', obj: null } });
    hooks.sba = null;
    t.d.answerDefault(0);
    expect(t.sc.state.turn.priority).toBe(1);
  });

  it('asks the next player when the active player has left', () => {
    const t = table({ players: 3 });
    out(t.sc.state, 0);
    t.sc.state.turn.priority = 1;
    endless();
    t.d.pass(1);
    expect(t.sc.state.pending?.prompts[0]?.seat).toBe(1);
  });

  it('does not trip on a long quiet game: everybody passing for many turns', () => {
    const filler = Array.from({ length: 30 }, (_, i) => creature('Filler ' + i, '{1}', 1, 1));
    const t = table({ players: 4, libraries: [filler, filler, filler, filler] }, false);
    for (const p of t.sc.state.players) p.maxHandSize = null;
    const start = t.sc.state.turn.number;
    const events = t.d.run((s) => s.turn.number >= start + 20);
    expect(t.sc.state.turn.number).toBe(start + 20);
    expect(kinds(events, 'loop')).toHaveLength(0);
    expectInvariants(t.sc.state, t.sc.lib);
  });

  it('advance on a state that waits for an answer does nothing', () => {
    const t = table();
    endless();
    t.d.pass(0);
    const before = JSON.stringify(t.sc.state);
    advance(t.sc.state, t.sc.lib);
    expect(JSON.stringify(t.sc.state)).toBe(before);
  });
});

